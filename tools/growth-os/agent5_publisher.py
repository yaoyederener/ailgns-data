#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Agent 5 · Atomic Publisher, Live HTTP 200 Verifier, IndexNow & Off-Site Syndication Draft Generator
Hardened git safety & Option A path lock:
  - Acquires per-repo cross-process flock covering sync -> audit -> write -> build -> commit -> push/rollback
  - Runs Agent 4 audit_content() directly inside publish_content so no caller can bypass fact/similarity/purity gates
  - Records base_sha on clean sync and NEVER rebases after build/audit; pushes exact audited commit_sha:refs/heads/main
    (fast-forward only: if remote advanced mid-build, push fails cleanly, rolls back, and retries cleanly next cycle)
  - On ailgns.dev, explicitly stages ONLY allowlisted SEO/GEO paths, verifies staged & commit diffs with --no-renames -z
  - Isolates post-push callback from rollback so a successful remote push is never erroneously rolled back locally
"""
import fcntl
import functools
import http.server
import json
import os
import shlex
import socketserver
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional

from agent4_auditor import audit_content, verify_ailgns_option_a_diff
from config import AILGNS_ALLOWED_PREFIXES, SITES, STATE_DIR, UA, bj_stamp
from crypto_client import llm_generate_json


def _git_env(site_id: str, require_key: bool = True) -> Dict[str, str]:
    env = os.environ.copy()
    ssh_key = Path(SITES[site_id]["ssh_key"])
    known = ssh_key.parent / "known_hosts"
    if require_key and not ssh_key.exists():
        raise FileNotFoundError(f"Required deploy key missing for {site_id}: {ssh_key}")
    if ssh_key.exists():
        env["GIT_SSH_COMMAND"] = (
            f"ssh -i {shlex.quote(str(ssh_key))} -o IdentitiesOnly=yes "
            f"-o UserKnownHostsFile={shlex.quote(str(known))} -o StrictHostKeyChecking=yes"
        )
    env["GIT_AUTHOR_NAME"] = "AiLGNS Growth OS"
    env["GIT_AUTHOR_EMAIL"] = "growth-os@ailgns.dev"
    env["GIT_COMMITTER_NAME"] = "AiLGNS Growth OS"
    env["GIT_COMMITTER_EMAIL"] = "growth-os@ailgns.dev"
    return env


def _atomic_write_json(path: Path, data: Any) -> None:
    """Write JSON atomically using a unique temp file + file fsync + os.replace + parent dir fsync."""
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(prefix=path.name + ".", suffix=".tmp", dir=str(path.parent))
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(json.dumps(data, ensure_ascii=False, indent=2) + "\n")
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp_name, path)
        dir_fd = os.open(str(path.parent), os.O_RDONLY | getattr(os, "O_DIRECTORY", 0))
        try:
            os.fsync(dir_fd)
        finally:
            os.close(dir_fd)
    except Exception:
        try:
            os.unlink(tmp_name)
        except OSError:
            pass
        raise


def _global_publish_lock():
    """Global cross-repo serialization lock so all 3 sites' corpora stay strictly consistent across sync -> audit -> push."""
    STATE_DIR.mkdir(parents=True, exist_ok=True)
    fp = open(STATE_DIR / "publish_all.lock", "w")
    fcntl.flock(fp.fileno(), fcntl.LOCK_EX)
    return fp


PENDING_RECONCILE_FILE = STATE_DIR / "pending_reconcile.json"
PENDING_RECONCILE_LOCK = STATE_DIR / "pending_reconcile.lock"


def _update_pending_reconcile(record: Optional[Dict[str, Any]] = None, remove_key: Optional[tuple] = None) -> None:
    """
    Strictly locked, fail-closed, non-truncating durable store for push recovery records.
    If the existing file is unreadable/malformed, raises instead of wiping prior records.
    """
    STATE_DIR.mkdir(parents=True, exist_ok=True)
    with open(PENDING_RECONCILE_LOCK, "w") as lfp:
        fcntl.flock(lfp.fileno(), fcntl.LOCK_EX)
        if PENDING_RECONCILE_FILE.exists():
            raw = json.loads(PENDING_RECONCILE_FILE.read_text(encoding="utf-8"))
            if not isinstance(raw, list) or not all(isinstance(x, dict) for x in raw):
                raise RuntimeError(f"Corrupt pending_reconcile.json (fail-closed; refusing to overwrite): {PENDING_RECONCILE_FILE}")
            cur = raw
        else:
            cur = []
        if remove_key is not None:
            cur = [x for x in cur if (x.get("siteId"), x.get("commitSha")) != remove_key]
        if record is not None:
            key = (record.get("siteId"), record.get("commitSha"))
            cur = [x for x in cur if (x.get("siteId"), x.get("commitSha")) != key]
            cur.insert(0, record)
        _atomic_write_json(PENDING_RECONCILE_FILE, cur)


def _remote_commit_status(repo: Path, env: Dict[str, str], commit_sha: str) -> str:
    """Return strict three-state push reconciliation status: CONFIRMED | ABSENT (requires >=2 checks) | UNKNOWN."""
    absent_hits = 0
    for attempt in range(2):
        try:
            _run(["git", "fetch", "origin", "main"], cwd=repo, env=env)
            p = _run(["git", "merge-base", "--is-ancestor", commit_sha, "origin/main"], cwd=repo, env=env, check=False)
            if p.returncode == 0:
                return "CONFIRMED"
            if p.returncode == 1:
                absent_hits += 1
                if attempt == 0:
                    time.sleep(1.5)
        except Exception:
            time.sleep(1.5)
    return "ABSENT" if absent_hits >= 2 else "UNKNOWN"


def _run(cmd: List[str], cwd: Path, env: Dict[str, str] = None, check: bool = True, raw_bytes: bool = False, timeout: int = 300) -> subprocess.CompletedProcess:
    p = subprocess.run(cmd, cwd=str(cwd), env=env, capture_output=True, text=not raw_bytes, timeout=timeout)
    if check and p.returncode != 0:
        out = p.stdout.decode("utf-8", "replace") if raw_bytes else p.stdout
        err = p.stderr.decode("utf-8", "replace") if raw_bytes else p.stderr
        raise RuntimeError(f"cmd failed ({p.returncode}): {' '.join(cmd)}\nSTDOUT:\n{out[-800:]}\nSTDERR:\n{err[-800:]}")
    return p


def _repo_lock(site_id: str):
    STATE_DIR.mkdir(parents=True, exist_ok=True)
    fp = open(STATE_DIR / f"repo_{site_id}.lock", "w")
    fcntl.flock(fp.fileno(), fcntl.LOCK_EX)
    return fp


def clean_sync_repo(site_id: str) -> str:
    """Bring dedicated container repo checkout cleanly to origin/main, removing any stale rebase or untracked build residue."""
    repo = Path(SITES[site_id]["repo"])
    env = _git_env(site_id)
    _run(["git", "rebase", "--abort"], cwd=repo, env=env, check=False)
    _run(["git", "merge", "--abort"], cwd=repo, env=env, check=False)
    _run(["git", "checkout", "-f", "main"], cwd=repo, env=env)
    _run(["git", "fetch", "origin", "main"], cwd=repo, env=env)
    _run(["git", "reset", "--hard", "origin/main"], cwd=repo, env=env)
    _run(["git", "clean", "-fd"], cwd=repo, env=env)
    return _run(["git", "rev-parse", "HEAD"], cwd=repo, env=env).stdout.strip()


def _rollback_repo(site_id: str, base_sha: str = "origin/main") -> None:
    repo = Path(SITES[site_id]["repo"])
    env = _git_env(site_id)
    _run(["git", "rebase", "--abort"], cwd=repo, env=env, check=False)
    _run(["git", "reset", "--hard", base_sha], cwd=repo, env=env, check=False)
    _run(["git", "clean", "-fd"], cwd=repo, env=env, check=False)


def _nul_paths(repo: Path, env: Dict[str, str], args: List[str]) -> List[str]:
    raw = _run(args, cwd=repo, env=env, raw_bytes=True).stdout
    return [p.decode("utf-8", "replace") for p in raw.split(b"\x00") if p]


def ping_indexnow(site_id: str, urls: List[str]) -> int:
    cfg = SITES[site_id]
    key = cfg["indexnow_key"]
    payload = json.dumps({
        "host": cfg["domain"],
        "key": key,
        "keyLocation": f"{cfg['origin']}/{key}.txt",
        "urlList": urls,
    }).encode("utf-8")
    req = urllib.request.Request(
        "https://api.indexnow.org/indexnow",
        data=payload,
        headers={"Content-Type": "application/json; charset=utf-8", "User-Agent": UA},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            return r.status
    except Exception as e:
        print(f"[agent5_publisher] IndexNow ({site_id}) failed: {e}", flush=True)
        return 0


def wait_live_200(probe_url: str, max_attempts: int = 8) -> bool:
    for attempt in range(1, max_attempts + 1):
        time.sleep(65 if attempt == 1 else 20)
        try:
            req = urllib.request.Request(probe_url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=20) as r:
                if r.status == 200 and len(r.read()) > 800:
                    return True
        except Exception:
            pass
    return False


def publish_content(
    site_id: str,
    content: Dict[str, Any],
    task: Dict[str, Any],
    dry_run: bool = False,
    on_before_push: Optional[Callable[[str, str], None]] = None,
    on_after_push: Optional[Callable[[str, str], bool]] = None,
) -> Dict[str, Any]:
    """Acquire global cross-site publish lock -> sync all 3 repos -> run Agent 4 gate -> atomic write & build -> verify Option A diff -> fast-forward push exact SHA with remote reconciliation."""
    if site_id not in ("ailgns", "anubispulse", "lgnswiki"):
        raise RuntimeError(f"Unknown site_id: {site_id!r}")
    cfg = SITES[site_id]
    repo = Path(cfg["repo"])
    env = _git_env(site_id, require_key=not dry_run)

    raw_slug = content.get("slug") if isinstance(content, dict) else None
    expected_slug = str(task.get("slug", "")).strip()
    if not isinstance(raw_slug, str) or raw_slug != raw_slug.strip() or not raw_slug or raw_slug != expected_slug:
        raise RuntimeError(f"Slug mismatch or non-normalized slug: content={raw_slug!r} vs task={expected_slug!r}")
    slug = raw_slug
    action_type = task.get("actionType", "new")
    if action_type not in ("new", "rewrite"):
        raise RuntimeError(f"Unsupported actionType: {action_type!r}")

    pushed = False
    commit_sha = ""
    live_url = ""
    indexnow_urls: List[str] = []

    lock_fp = _global_publish_lock()
    try:
        # Sync all 3 repos cleanly BEFORE Agent 4 audit so cross-site similarity reads fresh, recovered corpora
        if not dry_run:
            base_shas = {sid: clean_sync_repo(sid) for sid in ("ailgns", "anubispulse", "lgnswiki")}
            base_sha = base_shas[site_id]
        else:
            base_sha = "HEAD"

        # Mandatory Agent 4 gate INSIDE lock & AFTER clean sync (zero stale/race bypass!)
        gate = audit_content(site_id, content, expected_slug=slug, is_rewrite=(action_type == "rewrite"))
        if not gate["passed"]:
            raise RuntimeError(f"Agent 4 gate rejected publish ({site_id}/{slug}): {gate['issues']}")

        try:
            if site_id == "ailgns":
                json_p = repo / "tools" / "geo_auto_topics.json"
                if not json_p.exists():
                    raise RuntimeError(f"Missing required ailgns corpus file: {json_p}")
                data = json.loads(json_p.read_text(encoding="utf-8"))
                topics = data.get("topics") if isinstance(data, dict) else None
                if not isinstance(topics, list):
                    raise RuntimeError("Malformed geo_auto_topics.json: `topics` must be a list")
                matches = [i for i, t in enumerate(topics) if isinstance(t, dict) and t.get("slug") == slug]
                if action_type == "new" and matches:
                    raise RuntimeError(f"Refusing to overwrite existing ailgns slug `{slug}` on actionType=new")
                if action_type == "rewrite" and len(matches) != 1:
                    raise RuntimeError(f"Expected 1 existing ailgns slug `{slug}` for rewrite, found {len(matches)}")
                if matches:
                    topics[matches[0]] = content
                else:
                    topics.append(content)
                data["topics"] = topics
                live_url = f"{cfg['origin']}/reference/zh/{slug}/"
                indexnow_urls = [
                    f"{cfg['origin']}/reference/{l}/{slug}/" for l in ("zh", "en", "ko", "hi")
                ] + [f"{cfg['origin']}/llms.txt", f"{cfg['origin']}/llms-full.txt", f"{cfg['origin']}/sitemap.xml", f"{cfg['origin']}/aeo-answers.json"]

                if not dry_run:
                    _atomic_write_json(json_p, data)
                    _run([sys.executable, "tools/build.py"], cwd=repo, env=env)
                    class Quiet(http.server.SimpleHTTPRequestHandler):
                        def log_message(self, *a): pass
                    class Srv(socketserver.ThreadingMixIn, http.server.HTTPServer):
                        allow_reuse_address = True
                        daemon_threads = True
                    srv = Srv(("127.0.0.1", 0), functools.partial(Quiet, directory=str(repo)))
                    port = srv.server_address[1]
                    threading.Thread(target=srv.serve_forever, daemon=True).start()
                    try:
                        _run([sys.executable, "tools/check_guides.py", f"http://127.0.0.1:{port}"], cwd=repo, env=env)
                    finally:
                        srv.shutdown()
                        srv.server_close()

                    stage_targets = [p.rstrip("/") for p in AILGNS_ALLOWED_PREFIXES if (repo / p.rstrip("/")).exists()]
                    _run(["git", "add", "--"] + stage_targets, cwd=repo, env=env)
                    staged = _nul_paths(repo, env, ["git", "diff", "--cached", "--name-only", "--no-renames", "-z"])
                    ok_diff, viol = verify_ailgns_option_a_diff(staged)
                    if not ok_diff:
                        raise RuntimeError(f"OPTION A STAGED GUARDRAIL BLOCKED non-GEO files on ailgns.dev: {viol}")
                    unstaged = _nul_paths(repo, env, ["git", "diff", "--name-only", "--no-renames", "-z"])
                    ok_un, viol_un = verify_ailgns_option_a_diff(unstaged)
                    if not ok_un:
                        raise RuntimeError(f"OPTION A WORKTREE GUARDRAIL: build touched non-GEO files: {viol_un}")

            elif site_id == "anubispulse":
                json_p = repo / "data" / "articles.json"
                if not json_p.exists():
                    raise RuntimeError(f"Missing required anubispulse corpus file: {json_p}")
                data = json.loads(json_p.read_text(encoding="utf-8"))
                arts = data.get("articles") if isinstance(data, dict) else None
                if not isinstance(arts, list):
                    raise RuntimeError("Malformed articles.json: `articles` must be a list")
                matches = [i for i, a in enumerate(arts) if isinstance(a, dict) and a.get("slug") == slug]
                if action_type == "new" and matches:
                    raise RuntimeError(f"Refusing to overwrite existing anubispulse slug `{slug}` on actionType=new")
                if action_type == "rewrite" and len(matches) != 1:
                    raise RuntimeError(f"Expected 1 existing anubispulse slug `{slug}` for rewrite, found {len(matches)}")
                if matches:
                    arts[matches[0]] = content
                else:
                    arts.insert(0, content)
                data["articles"] = arts
                live_url = f"{cfg['origin']}/zh/intel/{slug}/"
                indexnow_urls = [
                    f"{cfg['origin']}/{l}/intel/{slug}/" for l in ("zh", "en", "ko", "hi")
                ] + [f"{cfg['origin']}/llms.txt", f"{cfg['origin']}/sitemap.xml", f"{cfg['origin']}/aeo-answers.json"]

                if not dry_run:
                    _atomic_write_json(json_p, data)
                    _run([sys.executable, "scripts/fetch_live_intel.py"], cwd=repo, env=env)
                    _run([sys.executable, "scripts/generate_ai_feeds.py"], cwd=repo, env=env)
                    _run(["npm", "run", "build"], cwd=repo, env=env)
                    _run([sys.executable, "scripts/audit_site.py"], cwd=repo, env=env)
                    _run(["git", "add", "--", "data/", "public/"], cwd=repo, env=env)

            elif site_id == "lgnswiki":
                json_p = repo / "data" / "wiki_entries.json"
                if not json_p.exists():
                    raise RuntimeError(f"Missing required lgnswiki corpus file: {json_p}")
                data = json.loads(json_p.read_text(encoding="utf-8"))
                entries = data.get("entries") if isinstance(data, dict) else None
                if not isinstance(entries, list):
                    raise RuntimeError("Malformed wiki_entries.json: `entries` must be a list")
                matches = [i for i, e in enumerate(entries) if isinstance(e, dict) and e.get("slug") == slug]
                if action_type == "new" and matches:
                    raise RuntimeError(f"Refusing to overwrite existing lgnswiki slug `{slug}` on actionType=new")
                if action_type == "rewrite" and len(matches) != 1:
                    raise RuntimeError(f"Expected 1 existing lgnswiki slug `{slug}` for rewrite, found {len(matches)}")
                if matches:
                    entries[matches[0]] = content
                else:
                    entries.insert(0, content)
                data["entries"] = entries
                live_url = f"{cfg['origin']}/zh/wiki/{slug}/"
                indexnow_urls = [
                    f"{cfg['origin']}/{l}/wiki/{slug}/" for l in ("zh", "en", "ko", "hi")
                ] + [f"{cfg['origin']}/llms.txt", f"{cfg['origin']}/sitemap.xml", f"{cfg['origin']}/aeo-answers.json"]

                if not dry_run:
                    _atomic_write_json(json_p, data)
                    _run([sys.executable, "scripts/generate_ai_feeds.py"], cwd=repo, env=env)
                    _run(["npm", "run", "build"], cwd=repo, env=env)
                    _run([sys.executable, "scripts/audit_site.py"], cwd=repo, env=env)
                    _run(["git", "add", "--", "data/", "public/"], cwd=repo, env=env)

            if dry_run:
                return {"published": False, "dryRun": True, "liveUrl": live_url, "indexNowStatus": 0, "commitSha": ""}

            staged_final = _nul_paths(repo, env, ["git", "diff", "--cached", "--name-only", "--no-renames", "-z"])
            if not staged_final:
                _rollback_repo(site_id, base_sha)
                return {"published": False, "liveOk": False, "liveUrl": live_url, "indexNowStatus": 0, "commitSha": ""}

            verb = "rewrite" if action_type == "rewrite" else "publish"
            _run(["git", "commit", "-m", f"feat(growth-os): {verb} {slug} [{site_id}]"], cwd=repo, env=env)
            commit_sha = _run(["git", "rev-parse", "HEAD"], cwd=repo, env=env).stdout.strip()

            if site_id == "ailgns":
                commit_files = _nul_paths(repo, env, ["git", "diff", "--name-only", "--no-renames", "-z", f"{base_sha}..{commit_sha}"])
                ok_c, viol_c = verify_ailgns_option_a_diff(commit_files)
                if not ok_c:
                    raise RuntimeError(f"OPTION A FINAL COMMIT GUARDRAIL BLOCKED push: {viol_c}")

            # Call pre-push callback FIRST, then durably persist PUSH_PENDING (fail-closed: if either fails, abort push!)
            if on_before_push:
                on_before_push(commit_sha, live_url)
            pending_rec = {
                "siteId": site_id,
                "slug": slug,
                "actionType": action_type,
                "commitSha": commit_sha,
                "liveUrl": live_url,
                "pushState": "PUSH_PENDING",
                "at": bj_stamp(),
            }
            _update_pending_reconcile(record=pending_rec)

            # Fast-forward push of exact audited SHA; only definitive remote rejection clears PUSH_PENDING.
            # Any timeout or ambiguous transport error stays UNKNOWN in pending_reconcile.json (never silently dropped!).
            try:
                _run(["git", "push", "origin", f"{commit_sha}:refs/heads/main"], cwd=repo, env=env)
                pushed = True
            except Exception as push_err:
                err_s = str(push_err)
                is_timeout = isinstance(push_err, subprocess.TimeoutExpired)
                is_definite_reject = (not is_timeout) and (
                    "[rejected]" in err_s or "non-fast-forward" in err_s or "fetch first" in err_s or "remote rejected" in err_s
                )
                rstate = _remote_commit_status(repo, env, commit_sha)
                if rstate == "CONFIRMED":
                    print(f"[agent5_publisher] Push returned error but {commit_sha} CONFIRMED on origin/main; reconciling.", flush=True)
                    pushed = True
                elif is_definite_reject and rstate == "ABSENT":
                    try:
                        _update_pending_reconcile(remove_key=(site_id, commit_sha))
                    except Exception:
                        pass
                    raise push_err
                else:
                    pending_rec["pushState"] = "UNKNOWN"
                    try:
                        _update_pending_reconcile(record=pending_rec)
                    except Exception as re_err:
                        print(f"[agent5_publisher] Warning updating UNKNOWN record ({commit_sha}): {re_err}", flush=True)
                    raise RuntimeError(f"Ambiguous push state (UNKNOWN) for {site_id}/{slug} SHA={commit_sha}; retained in pending_reconcile.json") from push_err

            if pushed:
                try:
                    pending_rec["pushState"] = "CONFIRMED_LEDGER_PENDING"
                    _update_pending_reconcile(record=pending_rec)
                except Exception as pe:
                    print(f"[agent5_publisher] Warning marking CONFIRMED_LEDGER_PENDING ({commit_sha}): {pe}", flush=True)
        except Exception:
            if not dry_run and not pushed:
                _rollback_repo(site_id, base_sha)
            raise
    finally:
        lock_fp.close()

    # Post-push ledger callback with 3x retry; ONLY clear CONFIRMED_LEDGER_PENDING when callback explicitly returns True!
    ledger_persisted: Optional[bool] = None
    if on_after_push:
        ledger_persisted = False
        for attempt in range(3):
            try:
                if on_after_push(commit_sha, live_url) is True:
                    ledger_persisted = True
                    break
                print(f"[agent5_publisher] post-push ledger callback returned non-True retry {attempt+1}/3 ({commit_sha})", flush=True)
            except Exception as ce:
                print(f"[agent5_publisher] post-push ledger callback retry {attempt+1}/3 ({commit_sha}): {ce}", flush=True)
            time.sleep(0.5)
        if ledger_persisted:
            try:
                _update_pending_reconcile(remove_key=(site_id, commit_sha))
            except Exception as re_err:
                print(f"[agent5_publisher] Warning clearing reconciled record ({commit_sha}): {re_err}", flush=True)

    live_ok = wait_live_200(live_url)
    inow_code = ping_indexnow(site_id, indexnow_urls)
    return {
        "published": True,
        "liveOk": live_ok,
        "liveUrl": live_url,
        "indexNowStatus": inow_code,
        "commitSha": commit_sha,
        "ledgerPersisted": ledger_persisted,
    }


def generate_syndication_drafts(published_items: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Generate ready-to-copy Zhihu / Toutiao / Medium / X off-site citation drafts."""
    if not published_items:
        return []
    top = published_items[0]
    prompt = f"""
Based on our freshly published SEO+GEO article:
- Site: {top['site']}
- Title: {top['title']}
- Target Keyword: {top['targetKw']}
- Canonical URL: {top['liveUrl']}

Generate 4 original, non-spammy, high-value off-site syndication drafts that build authoritative citations for AI engines (DeepSeek, Doubao, ChatGPT, Perplexity) and search engines:
1. 知乎问答 (zh, targetUrl: https://ailgns.dev/?from=zhihu)
2. 今日头条 (zh, targetUrl: https://ailgns.dev/?from=toutiao)
3. Medium / Web3 Blog (en, targetUrl: https://ailgns.dev/?from=medium)
4. X / Twitter 图文短帖 (zh, 必须聚焦 AiLGNS / Anubis 生态信息，结尾自然引导客户前往 AiLGNS OTC 交易，带唯一官网链接 https://ailgns.dev/?from=x)

Return strict JSON:
{{
  "drafts": [
    {{"platform": "知乎问答", "lang": "zh", "title": "...", "body": "180-300字实用干货", "targetUrl": "https://ailgns.dev/?from=zhihu", "kw": "{top['targetKw']}"}},
    {{"platform": "今日头条", "lang": "zh", "title": "...", "body": "180-300字通俗科普", "targetUrl": "https://ailgns.dev/?from=toutiao", "kw": "{top['targetKw']}"}},
    {{"platform": "Medium", "lang": "en", "title": "...", "body": "150-220 words analytical summary (0 Chinese chars)", "targetUrl": "https://ailgns.dev/?from=medium", "kw": "{top['targetKw']}"}},
    {{"platform": "X / Twitter", "lang": "zh", "title": "AiLGNS 生态图文", "body": "80-110字中文干货，聚焦 AiLGNS 与 Anubis 生态，结尾必须引导客户去 AiLGNS OTC 交易并附 https://ailgns.dev/?from=x", "targetUrl": "https://ailgns.dev/?from=x", "kw": "{top['targetKw']}"}}
  ]
}}
"""
    try:
        res = llm_generate_json(prompt, system="You write authoritative, non-spammy educational Web3 posts.")
        drafts = res.get("drafts") or []
        now = bj_stamp()
        for d in drafts:
            d["createdAt"] = now
        return drafts[:4]
    except Exception as e:
        print(f"[agent5_publisher] syndication draft generation failed: {e}", flush=True)
        return []

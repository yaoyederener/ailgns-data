#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Agent 6 · 7/14/30-Day Attribution, ROI Tracker & Fail-Closed Atomic Ledger
Links every confirmed published/rewritten URL to fresh GSC/Bing/Satellite/SOV metrics,
updates 7d/30d ROI, and persists durable state atomically without ever silently wiping a corrupt ledger.
"""
import json
import os
import tempfile
from pathlib import Path
from typing import Any, Dict

from config import STATE_DIR, bj_stamp

LEDGER_FILE = STATE_DIR / "ledger.json"


def load_ledger() -> Dict[str, Any]:
    """Fail-closed loader: initializes empty ledger ONLY when file does not exist; raises on corrupt JSON."""
    STATE_DIR.mkdir(parents=True, exist_ok=True)
    if not LEDGER_FILE.exists():
        return {
            "agents": {},
            "recentActions": [],
            "syndicationDrafts": [],
            "completedSlots": [],
            "lastRadar": None,
            "dailyCounts": {},
        }
    raw = json.loads(LEDGER_FILE.read_text(encoding="utf-8"))
    if not isinstance(raw, dict):
        raise RuntimeError(f"Corrupt ledger.json (root is not object; refusing to overwrite): {LEDGER_FILE}")
    for lk in ("recentActions", "syndicationDrafts", "completedSlots"):
        if lk in raw and not isinstance(raw[lk], list):
            raise RuntimeError(f"Corrupt ledger.json (`{lk}` is not a list; refusing to overwrite)")
    if "recentActions" in raw:
        for idx, item in enumerate(raw["recentActions"]):
            if not isinstance(item, dict):
                raise RuntimeError(f"Corrupt ledger.json (`recentActions[{idx}]` is not an object)")
            if "targetKw" in item and item["targetKw"] is not None and not isinstance(item["targetKw"], str):
                raise RuntimeError(f"Corrupt ledger.json (`recentActions[{idx}].targetKw` is not a string)")
    if "completedSlots" in raw and not all(isinstance(s, str) for s in raw["completedSlots"]):
        raise RuntimeError("Corrupt ledger.json (`completedSlots` contains non-string entry)")
    if "agents" in raw:
        if not isinstance(raw["agents"], dict) or not all(isinstance(v, dict) for v in raw["agents"].values()):
            raise RuntimeError("Corrupt ledger.json (`agents` must map string -> object)")
    raw.setdefault("agents", {})
    raw.setdefault("recentActions", [])
    raw.setdefault("syndicationDrafts", [])
    raw.setdefault("completedSlots", [])
    return raw


def save_ledger(ledger: Dict[str, Any]) -> None:
    """Atomic durable save using unique temp file + file fsync + os.replace + parent dir fsync."""
    STATE_DIR.mkdir(parents=True, exist_ok=True)
    ledger["recentActions"] = (ledger.get("recentActions") or [])[:60]
    ledger["syndicationDrafts"] = (ledger.get("syndicationDrafts") or [])[:12]
    fd, tmp_name = tempfile.mkstemp(prefix="ledger.", suffix=".tmp", dir=str(STATE_DIR))
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(json.dumps(ledger, ensure_ascii=False, indent=2) + "\n")
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp_name, LEDGER_FILE)
        dir_fd = os.open(str(STATE_DIR), os.O_RDONLY | getattr(os, "O_DIRECTORY", 0))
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


def update_agent_status(ledger: Dict[str, Any], agent_id: str, status: str, metric: str) -> None:
    if "agents" not in ledger or not isinstance(ledger["agents"], dict):
        ledger["agents"] = {}
    ledger["agents"][agent_id] = {
        "status": status,
        "lastRun": bj_stamp(),
        "metric": metric,
    }


def record_action(ledger: Dict[str, Any], action: Dict[str, Any]) -> None:
    """Idempotently upsert action record by stable actionId or (site, commitSha)."""
    acts = [a for a in (ledger.get("recentActions") or []) if isinstance(a, dict)]
    rec = dict(action)
    aid = rec.get("actionId") or f"{rec.get('site','')}:{rec.get('slug','')}:{rec.get('at','')}"
    rec["actionId"] = aid
    sha = rec.get("commitSha") or ""
    for i, cur in enumerate(acts):
        same_id = cur.get("actionId") == aid
        same_sha = bool(sha and cur.get("commitSha") == sha and cur.get("site") == rec.get("site"))
        if same_id or same_sha:
            acts[i] = rec
            ledger["recentActions"] = acts[:60]
            return
    acts.insert(0, rec)
    ledger["recentActions"] = acts[:60]


def evaluate_roi(ledger: Dict[str, Any], radar_data: Dict[str, Any]) -> Dict[str, Any]:
    """Match confirmed published/verified actions against site-scoped GSC/Bing & satellite page metrics."""
    seo = (radar_data or {}).get("seo") if isinstance(radar_data, dict) else {}
    seo = seo if isinstance(seo, dict) else {}
    sites = (radar_data or {}).get("sites") if isinstance(radar_data, dict) else {}
    sites = sites if isinstance(sites, dict) else {}

    domain_map = {"anubispulse": "anubispulse.com", "lgnswiki": "lgnswiki.org", "ailgns": "ailgns.dev"}
    # Keyed by (domain, normalized_path)
    page_stats: Dict[tuple, str] = {}

    for p in (seo.get("topPages") or []):
        if not isinstance(p, dict):
            continue
        dom = str(p.get("site") or "")
        pth = str(p.get("page") or "")
        if dom and pth:
            page_stats[(dom, pth)] = f"GSC +{p.get('impressions',0)} 曝光 / +{p.get('clicks',0)} 点击 (#{p.get('pos',0)})"

    for sid, sdata in sites.items():
        if not isinstance(sdata, dict):
            continue
        dom = domain_map.get(sid, sid)
        for tp in (sdata.get("topPages") or []):
            if not isinstance(tp, dict):
                continue
            pth = str(tp.get("path") or "")
            if dom and pth and (dom, pth) not in page_stats:
                page_stats[(dom, pth)] = f"站内 {tp.get('n',0)} 访 / {tp.get('out',0)} 回流"

    tracked_hits = 0
    for act in (ledger.get("recentActions") or []):
        if not isinstance(act, dict):
            continue
        if act.get("state") not in ("pushed", "verified"):
            continue
        dom = str(act.get("site") or "")
        slug = str(act.get("slug") or "")
        if not dom or not slug:
            continue
        needle = f"/{slug}/"
        for (pdom, pth), summary in page_stats.items():
            if pdom == dom and (needle in pth or pth.rstrip("/").endswith("/" + slug)):
                act["roi7d"] = summary
                tracked_hits += 1
                break

    update_agent_status(
        ledger,
        "agent6",
        "active",
        f"已追踪 {len(ledger.get('recentActions') or [])} 篇 · 命中 {tracked_hits} 篇有量",
    )
    return ledger


def build_agent_ops_payload(ledger: Dict[str, Any]) -> Dict[str, Any]:
    meta = [
        ("agent1", "Agent 1 · 词库与 AI 雷达", "GSC + Bing + 4语联想 + AI 引用探针"),
        ("agent2", "Agent 2 · 防撞车路由", "1词1站防 PBN 同质化自相残杀"),
        ("agent3", "Agent 3 · 四语撰稿改写", "三站差异口吻新写与排名 4-20 改写"),
        ("agent4", "Agent 4 · 事实反水文质检", "链上校验 + 相似度<0.25 + 零漏翻门禁"),
        ("agent5", "Agent 5 · 自动发布与外发", "git push + HTTP200 + IndexNow + 外发草稿"),
        ("agent6", "Agent 6 · 7-30天归因复盘", "追踪收录/排名/AI引用 ROI 自动重排"),
    ]
    st_map = ledger.get("agents") or {}
    agents_list = []
    for aid, name, role in meta:
        st = st_map.get(aid) or {}
        agents_list.append({
            "id": aid,
            "name": name,
            "role": role,
            "status": st.get("status", "waiting"),
            "lastRun": st.get("lastRun", ""),
            "metric": st.get("metric", "就绪"),
        })
    return {
        "updatedAt": bj_stamp(),
        "mode": "Option A · 全自动三站闭环",
        "agents": agents_list,
        "recentActions": (ledger.get("recentActions") or [])[:30],
        "syndicationDrafts": (ledger.get("syndicationDrafts") or [])[:8],
    }

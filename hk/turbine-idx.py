#!/usr/bin/env python3
"""
AiLGNS 香港主机「新生态涡轮（Helix 涡轮 0xe884…9bad）」每日增量索引器
- 只读扫描 Anubis 链上 Helix 涡轮 Activated 事件（topic0=0xacaa259a…），每 2 分钟增量更新，不触碰任何业务服务
- 将最近 9 个自然日（北京时间）分别打包为紧凑 36 字节定长二进制文件：
    /var/www/ailgns-turbine/YYYY-MM-DD.bin
    /var/www/ailgns-turbine/meta.json
- 二进制格式（小端 uint32）：
    Header (24 bytes): [magic=0x41495442("AITB"), version=1, fromBlock, toBlock, flags(bit0=final), count]
    Record (36 bytes × count): [20-byte addr, uint32 buyDaiCents, uint32 feeDaiCents, uint32 ail1e4, uint32 block]
- 前端浏览器 3–5 毫秒即可解码整天 5 万条记录，结合会员团队名单秒出「新生态涡轮业绩地址明细」。
"""
import concurrent.futures
import datetime
import json
import os
import struct
import sys
import time
import urllib.request

TURBINE = "0xe884a336550a4482ca6a17a3f93aa30ed4ed9bad"
ACT_TOPIC = "0xacaa259a17211f2c464e051f86e9a8b4fccdd520290cc654066eb91e6d23359a"
RPCS = [
    "https://rpc.anubispace.org",
    "https://rpc4.anubispace.org",
    "https://rpc2.anubispace.org",
    "https://rpc3.anubispace.org",
    "https://rpc.ailgns.dev",
]
FLOWS_URL = "https://raw.githubusercontent.com/yaoyederener/monita/main/data/ailgns_flows.json"
STATE_DIR = "/var/lib/ailgns-turbine"
OUT_DIR = "/var/www/ailgns-turbine"
DAYS_KEEP = 9
MAGIC = 0x41495442
TZ_BJ = datetime.timezone(datetime.timedelta(hours=8))


def rpc_call(method, params):
    body = json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params}).encode()
    last_err = None
    for url in RPCS:
        try:
            req = urllib.request.Request(
                url, data=body, headers={"Content-Type": "application/json", "User-Agent": "AiLGNS-TurbineIdx/1.0"}
            )
            with urllib.request.urlopen(req, timeout=18) as r:
                j = json.loads(r.read().decode())
                if "result" in j and j["result"] is not None:
                    return j["result"]
                last_err = j.get("error")
        except Exception as e:
            last_err = e
    raise RuntimeError(f"rpc {method} failed: {last_err}")


def rpc_batch(calls, rpc_idx=0):
    body = json.dumps([{"jsonrpc": "2.0", "id": i, "method": m, "params": p} for i, (m, p) in enumerate(calls)]).encode()
    last_err = None
    for k in range(len(RPCS) * 2):
        url = RPCS[(rpc_idx + k) % len(RPCS)]
        try:
            req = urllib.request.Request(
                url, data=body, headers={"Content-Type": "application/json", "User-Agent": "AiLGNS-TurbineIdx/1.0"}
            )
            with urllib.request.urlopen(req, timeout=25) as r:
                arr = json.loads(r.read().decode())
                if not isinstance(arr, list):
                    raise RuntimeError("non-list batch")
                arr.sort(key=lambda x: x["id"])
                out = []
                for x in arr:
                    if "error" in x or "result" not in x:
                        raise RuntimeError(str(x.get("error")))
                    out.append(x["result"])
                return out
        except Exception as e:
            last_err = e
            time.sleep(0.3)
    raise RuntimeError(f"rpc_batch failed: {last_err}")


def block_ts(n):
    b = rpc_call("eth_getBlockByNumber", [hex(n), False])
    return int(b["timestamp"], 16)


def find_block_at(target_ts, latest_n, latest_t):
    lo = max(1, latest_n - int((latest_t - target_ts) * 1.12) - 3000)
    hi = latest_n
    while block_ts(lo) >= target_ts and lo > 1:
        lo = max(1, lo - 120000)
    while hi - lo > 1:
        mid = (lo + hi) // 2
        if block_ts(mid) < target_ts:
            lo = mid
        else:
            hi = mid
    return hi


def load_day_ends():
    try:
        req = urllib.request.Request(FLOWS_URL, headers={"User-Agent": "AiLGNS-TurbineIdx/1.0"})
        with urllib.request.urlopen(req, timeout=10) as r:
            j = json.loads(r.read().decode())
        return {d["date"]: int(d["end_block"]) for d in j.get("days", []) if d.get("final") and d.get("end_block")}
    except Exception:
        return {}


def scan_range(from_blk, to_blk):
    if to_blk < from_blk:
        return []
    ranges = [(b, min(to_blk, b + 4999)) for b in range(from_blk, to_blk + 1, 5000)]
    groups = [ranges[i : i + 4] for i in range(0, len(ranges), 4)]
    records = []

    def work(args):
        idx, grp = args
        res = rpc_batch(
            [
                ("eth_getLogs", [{"address": TURBINE, "topics": [ACT_TOPIC], "fromBlock": hex(a), "toBlock": hex(b)}])
                for a, b in grp
            ],
            rpc_idx=idx,
        )
        out = []
        for logs in res:
            for l in logs:
                try:
                    addr_bytes = bytes.fromhex(l["topics"][1][-40:])
                    d = l["data"][2:]
                    ail_raw = int(d[0:64], 16)
                    buy_raw = int(d[64:128], 16)
                    fee_raw = int(d[128:192], 16)
                    blk = int(l["blockNumber"], 16)
                    buy_c = min(0xFFFFFFFF, (buy_raw + 5 * 10**15) // 10**16)
                    fee_c = min(0xFFFFFFFF, (fee_raw + 5 * 10**15) // 10**16)
                    ail_u = min(0xFFFFFFFF, (ail_raw + 5 * 10**13) // 10**14)
                    out.append(addr_bytes + struct.pack("<IIII", buy_c, fee_c, ail_u, blk))
                except Exception:
                    continue
        return out

    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as ex:
        for chunk in ex.map(work, enumerate(groups)):
            records.extend(chunk)
    return records


def read_bin(path):
    if not os.path.isfile(path):
        return None
    with open(path, "rb") as f:
        raw = f.read()
    if len(raw) < 24:
        return None
    magic, ver, fb, tb, flags, cnt = struct.unpack("<IIIIII", raw[:24])
    if magic != MAGIC or ver != 1 or len(raw) != 24 + cnt * 36:
        return None
    return {"from": fb, "to": tb, "final": bool(flags & 1), "count": cnt, "body": raw[24:]}


def write_bin(path, from_blk, to_blk, final, body_bytes):
    cnt = len(body_bytes) // 36
    hdr = struct.pack("<IIIIII", MAGIC, 1, from_blk, to_blk, 1 if final else 0, cnt)
    tmp = path + ".tmp"
    with open(tmp, "wb") as f:
        f.write(hdr)
        f.write(body_bytes)
    os.chmod(tmp, 0o644)
    os.replace(tmp, path)


def summarize_body(body):
    cnt = len(body) // 36
    buy_c = 0
    fee_c = 0
    ail_u = 0
    addrs = set()
    for off in range(0, len(body), 36):
        addrs.add(body[off : off + 20])
        b, f, a, _ = struct.unpack_from("<IIII", body, off + 20)
        buy_c += b
        fee_c += f
        ail_u += a
    return {
        "txs": cnt,
        "addrs": len(addrs),
        "buy": round(buy_c / 100.0, 2),
        "fee": round(fee_c / 100.0, 2),
        "total": round((buy_c + fee_c) / 100.0, 2),
        "ail": round(ail_u / 10000.0, 4),
    }


def main():
    os.makedirs(STATE_DIR, exist_ok=True)
    os.makedirs(OUT_DIR, exist_ok=True)

    latest_blk = rpc_call("eth_getBlockByNumber", ["latest", False])
    latest_n = int(latest_blk["number"], 16)
    latest_t = int(latest_blk["timestamp"], 16)

    now_bj = datetime.datetime.fromtimestamp(latest_t, tz=TZ_BJ)
    today_date = now_bj.date()
    dates = [(today_date - datetime.timedelta(days=i)).isoformat() for i in range(DAYS_KEEP)]
    # newest -> oldest so today & yesterday become available within seconds!

    day_ends = load_day_ends()
    # Persist discovered day boundary blocks locally so we never re-binary-search
    bounds_path = os.path.join(STATE_DIR, "bounds.json")
    try:
        with open(bounds_path, "r") as f:
            bounds = json.load(f)
    except Exception:
        bounds = {}
    bounds.update(day_ends)

    def get_end_block(date_str):
        if date_str in bounds:
            return int(bounds[date_str])
        d = datetime.date.fromisoformat(date_str)
        next_mid = int(datetime.datetime(d.year, d.month, d.day, tzinfo=TZ_BJ).timestamp()) + 86400
        if next_mid > latest_t:
            return None
        b = find_block_at(next_mid, latest_n, latest_t) - 1
        bounds[date_str] = b
        return b

    # Compute [from_blk, to_blk, is_final] for each date
    meta_days = {}
    today_str = today_date.isoformat()
    for date_str in dates:
        d = datetime.date.fromisoformat(date_str)
        prev_str = (d - datetime.timedelta(days=1)).isoformat()
        prev_end = get_end_block(prev_str)
        if prev_end is None:
            continue
        from_blk = prev_end + 1
        if date_str < today_str:
            to_blk = get_end_block(date_str)
            is_final = True
        else:
            to_blk = latest_n
            is_final = False
        if not to_blk or to_blk < from_blk:
            continue

        out_path = os.path.join(OUT_DIR, date_str + ".bin")
        ex = read_bin(out_path)
        if ex and ex["final"] and ex["from"] == from_blk and ex["to"] == to_blk:
            # Already finalized, skip scanning!
            body = ex["body"]
        elif ex and ex["from"] == from_blk and ex["to"] < to_blk:
            # Incremental append!
            delta = scan_range(ex["to"] + 1, to_blk)
            body = ex["body"] + b"".join(delta)
            write_bin(out_path, from_blk, to_blk, is_final, body)
        else:
            # Full day build
            recs = scan_range(from_blk, to_blk)
            body = b"".join(recs)
            write_bin(out_path, from_blk, to_blk, is_final, body)

        sm = summarize_body(body)
        meta_days[date_str] = {"from": from_blk, "to": to_blk, "final": is_final, **sm}
        print(f"[turbine-idx] {date_str} ({from_blk}..{to_blk}, final={is_final}): {sm['txs']} txs, {sm['total']:,.2f} DAI", flush=True)
        # Flush meta.json after every day so callers see newly completed days immediately
        meta = {
            "v": 1,
            "contract": TURBINE,
            "updated": int(time.time()),
            "latestBlock": latest_n,
            "days": meta_days,
        }
        meta_path = os.path.join(OUT_DIR, "meta.json")
        with open(meta_path + ".tmp", "w") as f:
            json.dump(meta, f, ensure_ascii=False)
        os.chmod(meta_path + ".tmp", 0o644)
        os.replace(meta_path + ".tmp", meta_path)

    # Save bounds & meta.json
    with open(bounds_path + ".tmp", "w") as f:
        json.dump(bounds, f)
    os.replace(bounds_path + ".tmp", bounds_path)

    meta = {
        "v": 1,
        "contract": TURBINE,
        "updated": int(time.time()),
        "latestBlock": latest_n,
        "days": meta_days,
    }
    meta_path = os.path.join(OUT_DIR, "meta.json")
    with open(meta_path + ".tmp", "w") as f:
        json.dump(meta, f, ensure_ascii=False)
    os.chmod(meta_path + ".tmp", 0o644)
    os.replace(meta_path + ".tmp", meta_path)

    # Prune stale .bin files older than DAYS_KEEP + 2
    keep_set = set(dates)
    for fn in os.listdir(OUT_DIR):
        if fn.endswith(".bin") and fn[:-4] not in keep_set:
            try:
                os.remove(os.path.join(OUT_DIR, fn))
            except Exception:
                pass


if __name__ == "__main__":
    main()

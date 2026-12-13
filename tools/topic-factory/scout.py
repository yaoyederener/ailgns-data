# -*- coding: utf-8 -*-
"""
Objective, pinned-historical, manipulation-resistant topic scout & verifier (v4).
- Crypto prices (BTC/ETH/SOL): exact historical 1m USDT candle close at resolveTime
  verified across BOTH Binance + OKX using exact Decimal math. Max divergence rule
  is explicitly committed in `spec.maxDivergencePct` and all 3 language rules, and
  only enforced when committed in the market's own spec.
- Anubis on-chain pairs (AiLGNS/DAI, LGNS/DAI): manipulation-resistant 5-block
  historical archive median over the 12 minutes ending at resolveTime (every 3m)
  queried with multi-RPC quorum, strict unique block progression, freshness checks,
  exact integer cross-multiplication outcome vote, and exact Fraction median ordering.
"""
import datetime
from decimal import Decimal
from fractions import Fraction
import json
import time
import urllib.request
from typing import Any, Dict, List, Optional, Tuple

from chain_ops import (
    AIL_PAIR,
    AILGNS,
    DAI,
    FINALITY_CONFIRMATIONS,
    LGNS,
    LGNS_PAIR,
    find_block_at_or_before_with_hash,
    get_anubis_spot_for_scouting,
    get_block_header_quorum,
    get_pair_reserves_at_block,
    get_quorum_head_block,
)

BJ_TZ = datetime.timezone(datetime.timedelta(hours=8))


def http_json(url: str, timeout: int = 12) -> Any:
    req = urllib.request.Request(url, headers={"User-Agent": "ailgns-topic-factory/4.0", "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8"))


def fetch_binance_server_time_ms(host: str) -> Optional[int]:
    try:
        d = http_json(f"{host}/api/v3/time", timeout=8)
        if isinstance(d, dict) and isinstance(d.get("serverTime"), int) and d["serverTime"] > 0:
            return int(d["serverTime"])
    except Exception:
        pass
    return None


def fetch_binance_1m_close(symbol: str, resolve_ts: int) -> Optional[Decimal]:
    """
    Exact historical CLOSED 1m USDT candle close for the minute ending at resolve_ts.
    Requires Binance exchange serverTime >= candle_close_ms + 5000ms BEFORE accepting klines,
    eliminating any risk of reading an open/in-progress candle whose scheduled closeTime matches.
    """
    candle_open_ms = (int(resolve_ts) - 60) * 1000
    candle_close_ms = candle_open_ms + 59_999
    sym = symbol.upper()
    for host in ("https://data-api.binance.vision", "https://api.binance.com"):
        try:
            srv_ms = fetch_binance_server_time_ms(host)
            if srv_ms is None or srv_ms < candle_close_ms + 5_000:
                continue
            url = f"{host}/api/v3/klines?symbol={sym}USDT&interval=1m&startTime={candle_open_ms}&limit=1"
            rows = http_json(url, timeout=10)
            if (
                isinstance(rows, list)
                and rows
                and isinstance(rows[0], list)
                and len(rows[0]) >= 7
                and int(rows[0][0]) == candle_open_ms
                and int(rows[0][6]) == candle_close_ms
            ):
                val = Decimal(str(rows[0][4]))
                if val.is_finite() and val > 0:
                    return val
        except Exception:
            continue
    return None


def fetch_okx_1m_close(symbol: str, resolve_ts: int) -> Optional[Decimal]:
    """Exact historical confirmed (confirm=='1') 1m USDT candle close for the minute ending at resolve_ts."""
    candle_open_ms = (int(resolve_ts) - 60) * 1000
    sym = symbol.upper()
    after_ms = candle_open_ms + 120_000
    for ep in ("history-candles", "candles"):
        try:
            url = f"https://www.okx.com/api/v5/market/{ep}?instId={sym}-USDT&bar=1m&after={after_ms}&limit=5"
            d = http_json(url, timeout=10)
            for row in d.get("data", []) or []:
                if (
                    isinstance(row, list)
                    and len(row) >= 9
                    and int(row[0]) == candle_open_ms
                    and str(row[8]) == "1"
                ):
                    val = Decimal(str(row[4]))
                    if val.is_finite() and val > 0:
                        return val
        except Exception:
            continue
    return None


def fetch_spot_for_scouting(symbol: str) -> Optional[float]:
    sym = symbol.upper()
    for host in ("https://data-api.binance.vision", "https://api.binance.com"):
        try:
            d = http_json(f"{host}/api/v3/ticker/price?symbol={sym}USDT", timeout=8)
            p = float(d["price"])
            if p > 0:
                return p
        except Exception:
            continue
    try:
        d = http_json(f"https://www.okx.com/api/v5/market/ticker?instId={sym}-USDT", timeout=8)
        p = float(d["data"][0]["last"])
        if p > 0:
            return p
    except Exception:
        pass
    return None


def nice_target(px: float, pct_shift: float) -> str:
    raw = px * (1.0 + pct_shift)
    if raw >= 10000:
        step = 500.0
    elif raw >= 1000:
        step = 20.0
    elif raw >= 100:
        step = 5.0
    elif raw >= 10:
        step = 0.5
    elif raw >= 1:
        step = 0.05
    else:
        step = 0.002
    val = round(raw / step) * step
    if abs(val - px) / max(px, 1e-9) < 0.005:
        val = val + (step if pct_shift >= 0 else -step)
    dec = 4 if step < 0.01 else 2 if step < 1 else 0
    s = f"{val:.{dec}f}"
    if "." in s:
        s = s.rstrip("0").rstrip(".")
    return s


def next_bj_slot(now_ts: int, target_hour: int, min_hours_ahead: float = 5.0) -> Tuple[int, str]:
    now_bj = datetime.datetime.fromtimestamp(now_ts, tz=BJ_TZ)
    cand = now_bj.replace(hour=target_hour, minute=0, second=0, microsecond=0)
    while (cand.timestamp() - now_ts) < min_hours_ahead * 3600:
        cand += datetime.timedelta(days=1)
    label = f"{cand.month}月{cand.day}日 {cand.hour:02d}:00"
    return int(cand.timestamp()), label


def build_candidate_topics(existing_keys: set) -> List[Dict[str, Any]]:
    now = int(time.time())
    try:
        anubis_px = get_anubis_spot_for_scouting()
    except Exception:
        anubis_px = {}
    ail_px = anubis_px.get("AiLGNS", 0.0)
    lgns_px = anubis_px.get("LGNS", 0.0)
    btc_px = fetch_spot_for_scouting("BTC")
    eth_px = fetch_spot_for_scouting("ETH")
    sol_px = fetch_spot_for_scouting("SOL")

    t_21, lbl_21 = next_bj_slot(now, 21, min_hours_ahead=4.0)
    t_08, lbl_08 = next_bj_slot(now, 8, min_hours_ahead=6.0)
    t_20, lbl_20 = next_bj_slot(now, 20, min_hours_ahead=8.0)

    cands: List[Dict[str, Any]] = []

    if ail_px > 10:
        tgt = nice_target(ail_px, 0.01)
        key = f"anubis_twap5:AiLGNS:{t_21}"
        if key not in existing_keys:
            cands.append({
                "key": key,
                "token": DAI,
                "cat": "community",
                "betCloseTime": t_21 - 1800,
                "resolveTime": t_21,
                "yesLabel": "会",
                "noLabel": "不会",
                "title": f"{lbl_21} AiLGNS 链上池价能否站上 {tgt} DAI？",
                "titleEn": f"Will AiLGNS 12m on-chain median price reach or exceed {tgt} DAI at {lbl_21} UTC+8?",
                "titleKo": f"{lbl_21} AiLGNS 온체인 12분 중앙값이 {tgt} DAI 이상일까요?",
                "rule": f"以北京时间 {lbl_21} 前 12 分钟内（每 3 分钟取样、共 5 个链上历史区块）Anubis 链 AiLGNS/DAI 官方池储备折算价中位数为准（防瞬时插针）：>= {tgt} DAI 判「会」，否则判「不会」。",
                "ruleEn": f"Resolved by 5-block median (every 3m over 12m ending {lbl_21} UTC+8) of Anubis AiLGNS/DAI pair reserves (>= {tgt} DAI = YES).",
                "ruleKo": f"{lbl_21}(UTC+8) 직전 12분간 3분 간격 5개 블록 Anubis AiLGNS/DAI 풀 중앙값 >= {tgt} DAI 기준 판정.",
                "sourceLabel": "Anubis 链上池",
                "sourceUrl": f"#/scan/address/{AIL_PAIR.lower()}",
                "spec": {"kind": "anubis_twap5", "asset": "AiLGNS", "op": ">=", "target": tgt, "unit": "DAI"},
            })

    if btc_px and btc_px > 1000:
        tgt = nice_target(btc_px, 0.015)
        tgt_fmt = f"{int(Decimal(tgt)):,}"
        key = f"kline2:BTC:{t_08}"
        if key not in existing_keys:
            cands.append({
                "key": key,
                "token": AILGNS,
                "cat": "crypto",
                "betCloseTime": t_08 - 1800,
                "resolveTime": t_08,
                "yesLabel": "看涨",
                "noLabel": "看跌",
                "title": f"{lbl_08} 比特币 BTC 现货价能否突破 ${tgt_fmt}？",
                "titleEn": f"Will BTC/USDT 1m close reach or exceed ${tgt_fmt} at {lbl_08} UTC+8?",
                "titleKo": f"{lbl_08} 비트코인(BTC) 현물 종가가 ${tgt_fmt} 이상일까요?",
                "rule": f"以北京时间 {lbl_08} 整点 Binance 与 OKX 的 BTC/USDT 历史 1 分钟 K 线收盘价双源独立核验为准：双源价差 <= 1% 且一致 >= ${tgt_fmt} 判「看涨」，一致 < ${tgt_fmt} 判「看跌」；双源价差超 1% 或压线分歧则 0% 抽水流局全退。",
                "ruleEn": f"Verified by exact historical 1m BTC/USDT candle close at {lbl_08} UTC+8 on BOTH Binance & OKX (<=1% spread & both >= ${tgt_fmt} = Bullish; >1% spread or split cancels at 0% fee).",
                "ruleKo": f"{lbl_08}(UTC+8) 바이낸스·OKX BTC/USDT 1분봉 종가 이중 일치 검증(가격차 1% 이하 & 모두 >= ${tgt_fmt} 시 상승; 1% 초과 괴리 또는 분기 시 수수료 0% 환불).",
                "sourceLabel": "Binance + OKX",
                "sourceUrl": "https://www.binance.com/en/trade/BTC_USDT",
                "spec": {"kind": "kline2_usdt", "asset": "BTC", "op": ">=", "target": tgt, "unit": "USDT", "maxDivergencePct": "1"},
            })

    if lgns_px > 0.001:
        tgt = nice_target(lgns_px, 0.015)
        key = f"anubis_twap5:LGNS:{t_21}"
        if key not in existing_keys:
            cands.append({
                "key": key,
                "token": LGNS,
                "cat": "community",
                "betCloseTime": t_21 - 1800,
                "resolveTime": t_21,
                "yesLabel": "会",
                "noLabel": "不会",
                "title": f"{lbl_21} LGNS 链上池价能否站稳 {tgt} DAI 以上？",
                "titleEn": f"Will LGNS 12m on-chain median price hold >= {tgt} DAI at {lbl_21} UTC+8?",
                "titleKo": f"{lbl_21} LGNS 온체인 12분 중앙값이 {tgt} DAI 이상을 유지할까요?",
                "rule": f"以北京时间 {lbl_21} 前 12 分钟内（每 3 分钟取样、共 5 个链上历史区块）Anubis 链 LGNS/DAI 官方池储备价中位数为准（防瞬时插针）：>= {tgt} DAI 判「会」，否则判「不会」。",
                "ruleEn": f"Resolved by 5-block median (every 3m over 12m ending {lbl_21} UTC+8) of Anubis LGNS/DAI pair reserves (>= {tgt} DAI = YES).",
                "ruleKo": f"{lbl_21}(UTC+8) 직전 12분간 5개 블록 Anubis LGNS/DAI 풀 중앙값 >= {tgt} DAI 기준 판정.",
                "sourceLabel": "Anubis 链上池",
                "sourceUrl": f"#/scan/address/{LGNS_PAIR.lower()}",
                "spec": {"kind": "anubis_twap5", "asset": "LGNS", "op": ">=", "target": tgt, "unit": "DAI"},
            })

    if eth_px and eth_px > 100:
        tgt = nice_target(eth_px, 0.015)
        tgt_fmt = f"{int(Decimal(tgt)):,}"
        key = f"kline2:ETH:{t_20}"
        if key not in existing_keys:
            cands.append({
                "key": key,
                "token": DAI,
                "cat": "x",
                "betCloseTime": t_20 - 1800,
                "resolveTime": t_20,
                "yesLabel": "会",
                "noLabel": "不会",
                "title": f"{lbl_20} 以太坊 ETH 现货价能否站上 ${tgt_fmt} 关口？",
                "titleEn": f"Will ETH/USDT 1m close reach or exceed ${tgt_fmt} at {lbl_20} UTC+8?",
                "titleKo": f"{lbl_20} 이더리움(ETH) 현물 종가가 ${tgt_fmt}을 돌파할까요?",
                "rule": f"以北京时间 {lbl_20} 整点 Binance 与 OKX 的 ETH/USDT 历史 1 分钟 K 线收盘价双源独立核验为准：双源价差 <= 1% 且一致 >= ${tgt_fmt} 判「会」，一致 < ${tgt_fmt} 判「不会」；价差超 1% 或压线分歧则 0% 抽水流局全退。",
                "ruleEn": f"Verified by exact historical 1m ETH/USDT candle close at {lbl_20} UTC+8 on BOTH Binance & OKX (<=1% spread & both >= ${tgt_fmt} = YES; >1% spread or split cancels at 0% fee).",
                "ruleKo": f"{lbl_20}(UTC+8) 바이낸스·OKX ETH/USDT 1분봉 종가 이중 검증(가격차 1% 이하 & 모두 >= ${tgt_fmt}; 1% 초과 괴리 또는 분기 시 수수료 0% 환불).",
                "sourceLabel": "Binance + OKX",
                "sourceUrl": "https://www.binance.com/en/trade/ETH_USDT",
                "spec": {"kind": "kline2_usdt", "asset": "ETH", "op": ">=", "target": tgt, "unit": "USDT", "maxDivergencePct": "1"},
            })

    if sol_px and sol_px > 5:
        tgt = nice_target(sol_px, 0.02)
        key = f"kline2:SOL:{t_20}"
        if key not in existing_keys:
            cands.append({
                "key": key,
                "token": LGNS,
                "cat": "x",
                "betCloseTime": t_20 - 1800,
                "resolveTime": t_20,
                "yesLabel": "会",
                "noLabel": "不会",
                "title": f"{lbl_20} Solana (SOL) 现货价能否突破 ${tgt}？",
                "titleEn": f"Will SOL/USDT 1m close break above ${tgt} at {lbl_20} UTC+8?",
                "titleKo": f"{lbl_20} 솔라나(SOL) 현물 종가가 ${tgt}을 돌파할까요?",
                "rule": f"以北京时间 {lbl_20} 整点 Binance 与 OKX 的 SOL/USDT 历史 1 分钟 K 线收盘价双源独立核验为准：双源价差 <= 1% 且一致 >= ${tgt} 判「会」，一致 < ${tgt} 判「不会」；价差超 1% 或压线分歧则 0% 抽水流局全退。",
                "ruleEn": f"Verified by exact historical 1m SOL/USDT candle close at {lbl_20} UTC+8 on BOTH Binance & OKX (<=1% spread & both >= ${tgt} = YES; >1% spread or split cancels at 0% fee).",
                "ruleKo": f"{lbl_20}(UTC+8) 바이낸스·OKX SOL/USDT 1분봉 종가 이중 검증(가격차 1% 이하 & 모두 >= ${tgt}; 1% 초과 괴리 또는 분기 시 수수료 0% 환불).",
                "sourceLabel": "Binance + OKX",
                "sourceUrl": "https://www.binance.com/en/trade/SOL_USDT",
                "spec": {"kind": "kline2_usdt", "asset": "SOL", "op": ">=", "target": tgt, "unit": "USDT", "maxDivergencePct": "1"},
            })

    return cands


def _decimal_to_rational(dec_str: str) -> Tuple[int, int]:
    d = Decimal(str(dec_str))
    sign, digits, exp = d.as_tuple()
    if sign or not isinstance(exp, int):
        raise ValueError(f"Invalid target: {dec_str}")
    num = int("".join(str(x) for x in digits))
    if exp >= 0:
        return num * (10**exp), 1
    return num, 10 ** (-exp)


def verify_spec_outcome(spec: Dict[str, Any], resolve_ts: int) -> Tuple[Optional[int], Dict[str, Any]]:
    """
    Deterministic historical verification pinned strictly to resolve_ts and committed spec.
    - Strictly validates spec.op == '>=', explicit finite positive spec.target, and asset/unit pairing;
      invalid or incomplete specs fail closed (return None so market is never mis-settled!).
    - For anubis_twap5, locks exact (block_hash, next_block_hash) at discovery AND collectively
      re-verifies ALL 5 boundary pairs + FINALITY_CONFIRMATIONS after sampling to defeat reorgs.
    Returns (outcome: 1=YES_WON | 2=NO_WON | 3=CANCELLED | None=retry, proof_core_dict)
    """
    if not isinstance(spec, dict):
        return None, {"error": "invalid_spec_type"}
    kind = str(spec.get("kind", "")).strip()
    asset = str(spec.get("asset", "")).strip().upper()
    op = str(spec.get("op", "")).strip()
    unit = str(spec.get("unit", "")).strip().upper()
    raw_target = spec.get("target")

    if op != ">=":
        return None, {"error": "unsupported_spec_op", "op": op}
    if raw_target is None or str(raw_target).strip() == "":
        return None, {"error": "missing_spec_target"}
    target_str = str(raw_target).strip()
    try:
        target_dec = Decimal(target_str)
    except Exception:
        return None, {"error": "malformed_spec_target", "target": target_str}
    if not target_dec.is_finite() or target_dec <= 0:
        return None, {"error": "nonpositive_spec_target", "target": target_str}

    if kind == "anubis_twap5":
        if asset not in ("AILGNS", "LGNS") or unit != "DAI":
            return None, {"error": "invalid_anubis_spec_asset_or_unit", "asset": asset, "unit": unit}
        pair_addr = AIL_PAIR if asset == "AILGNS" else LGNS_PAIR
        dec0 = 18 if asset == "AILGNS" else 9
        t_num, t_den = _decimal_to_rational(target_str)
        scale0 = 10 ** (18 - dec0)

        samples: List[Tuple[int, int, int, int, bool, Fraction, int, str, str]] = []
        for offset_s in (720, 540, 360, 180, 0):
            ts_point = int(resolve_ts) - offset_s
            try:
                blk_num, blk_ts, blk_hash, nxt_ts, nxt_hash = find_block_at_or_before_with_hash(ts_point, max_staleness_s=180)
                if not (blk_ts <= ts_point < nxt_ts):
                    return None, {"error": "boundary_mismatch", "block": blk_num}
                r0, r1 = get_pair_reserves_at_block(pair_addr, hex(blk_num), quorum=True)
                hdr_after = get_block_header_quorum(blk_num)
                if hdr_after["hash"] != blk_hash or int(hdr_after["timestamp"]) > ts_point:
                    return None, {"error": "reorg_detected", "block": blk_num}
                is_ge = (r1 * t_den) >= (r0 * scale0 * t_num)
                ratio = Fraction(r1, r0 * scale0)
                samples.append((blk_num, r0, r1, blk_ts, is_ge, ratio, ts_point, blk_hash, nxt_hash))
            except Exception as e:
                return None, {"error": "archive_sample_failed", "offset": offset_s, "detail": str(e)}

        for i in range(1, len(samples)):
            if samples[i][0] <= samples[i - 1][0]:
                return None, {
                    "error": "non_unique_sample_blocks",
                    "blocks": [x[0] for x in samples],
                }

        # Collective post-sampling finality, ABA-reorg reserve re-read & canonical boundary verification
        # across ALL 5 boundary pairs AFTER successor block (B + 1) has full FINALITY_CONFIRMATIONS depth!
        try:
            final_head, _ = get_quorum_head_block()
            if final_head < samples[-1][0] + 1 + FINALITY_CONFIRMATIONS:
                return None, {"error": "awaiting_finality", "boundary_next_block": samples[-1][0] + 1, "head": final_head}
            for blk_num, r0, r1, _bts, _ge, _rat, ts_point, blk_hash, nxt_hash in samples:
                h_cur = get_block_header_quorum(blk_num)
                h_nxt = get_block_header_quorum(blk_num + 1)
                if (
                    h_cur["hash"] != blk_hash
                    or h_nxt["hash"] != nxt_hash
                    or not (int(h_cur["timestamp"]) <= ts_point < int(h_nxt["timestamp"]))
                ):
                    return None, {"error": "collective_reorg_detected", "block": blk_num}
                r0_re, r1_re = get_pair_reserves_at_block(pair_addr, hex(blk_num), quorum=True)
                if (r0_re, r1_re) != (r0, r1):
                    return None, {"error": "reserve_reorg_mismatch", "block": blk_num}
                h_cur2 = get_block_header_quorum(blk_num)
                if h_cur2["hash"] != blk_hash:
                    return None, {"error": "post_reread_reorg_detected", "block": blk_num}
        except Exception as e:
            return None, {"error": "collective_finality_check_failed", "detail": str(e)}

        yes_won = sum(1 for x in samples if x[4]) >= 3
        ordered = sorted(samples, key=lambda x: x[5])
        med = ordered[2]
        if med[4] != yes_won:
            raise RuntimeError("Invariant violation between integer vote and Fraction median")
        med_px = Decimal(med[2]) / Decimal(med[1] * scale0)
        disp = f"{med_px:.4f}".rstrip("0").rstrip(".")
        blks_str = ",".join(str(x[0]) for x in samples)
        return (1 if yes_won else 2), {
            "actualValue": f"{disp} {unit}",
            "summary": f"Anubis 历史 5 区块（{blks_str}）多节点法定人数 12 分钟储备中位数实测 {asset} = {disp} {unit}（门槛 {target_str} {unit}），客观判定「{'会' if yes_won else '不会'}」胜出。",
            "sourceUrl": f"#/scan/address/{pair_addr.lower()}",
            "verifiedAt": int(resolve_ts) * 1000,
        }

    if kind == "kline2_usdt":
        if asset not in ("BTC", "ETH", "SOL") or unit != "USDT":
            return None, {"error": "invalid_kline_spec_asset_or_unit", "asset": asset, "unit": unit}
        if int(time.time()) < int(resolve_ts) + 10:
            return None, {"error": "awaiting_candle_publication", "resolve_ts": int(resolve_ts)}
        o_px = fetch_okx_1m_close(asset, resolve_ts)
        b_px = fetch_binance_1m_close(asset, resolve_ts)
        if b_px is None or o_px is None:
            return None, {"error": "kline_unavailable", "binance": str(b_px), "okx": str(o_px)}

        # Enforce maxDivergencePct strictly ONLY when explicitly committed in this market's spec
        max_div_raw = spec.get("maxDivergencePct")
        if max_div_raw is not None and str(max_div_raw).strip() != "":
            try:
                max_div_pct = Decimal(str(max_div_raw).strip())
            except Exception:
                return None, {"error": "malformed_maxDivergencePct", "val": str(max_div_raw)}
            if not max_div_pct.is_finite() or max_div_pct <= 0:
                return None, {"error": "nonpositive_maxDivergencePct", "val": str(max_div_raw)}
            max_div = max_div_pct / Decimal("100")
            hi = max(b_px, o_px)
            lo = min(b_px, o_px)
            if hi <= 0 or ((hi - lo) / hi) > max_div:
                return 3, {
                    "actualValue": f"Binance=${b_px} / OKX=${o_px}",
                    "summary": f"Binance（${b_px}）与 OKX（${o_px}）历史 1 分钟 K 线收盘价偏差超过规则约定上限 {max_div_raw}%，按规则 0% 抽水流局全退。",
                    "sourceUrl": f"https://www.binance.com/en/trade/{asset}_USDT",
                    "verifiedAt": int(resolve_ts) * 1000,
                }

        b_ge = b_px >= target_dec
        o_ge = o_px >= target_dec
        if b_ge != o_ge:
            return 3, {
                "actualValue": f"Binance=${b_px} / OKX=${o_px}",
                "summary": f"历史 1 分钟 K 线收盘价压线分歧（Binance=${b_px}，OKX=${o_px}，门槛 ${target_str}），按规则 0% 抽水流局全退。",
                "sourceUrl": f"https://www.binance.com/en/trade/{asset}_USDT",
                "verifiedAt": int(resolve_ts) * 1000,
            }

        yes_won = b_ge
        avg_disp = ((b_px + o_px) / Decimal("2")).quantize(Decimal("0.01"))
        return (1 if yes_won else 2), {
            "actualValue": f"${avg_disp:,.2f}",
            "summary": f"历史 1 分钟 K 线收盘双源一致核验（Binance=${b_px} / OKX=${o_px}，均价 ${avg_disp:,.2f}，门槛 ${target_str}），客观判定{'看涨/会' if yes_won else '看跌/不会'}胜出。",
            "sourceUrl": f"https://www.binance.com/en/trade/{asset}_USDT",
            "verifiedAt": int(resolve_ts) * 1000,
        }

    return None, {"error": "unsupported_spec_kind", "kind": kind}

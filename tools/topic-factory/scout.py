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
from decimal import Decimal, ROUND_HALF_UP
from fractions import Fraction
import json
import math
import statistics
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


EN_MONTHS = ("", "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")
LADDER_STEPS = (
    Decimal("0.00005"),
    Decimal("0.0001"),
    Decimal("0.0002"),
    Decimal("0.0005"),
    Decimal("0.001"),
    Decimal("0.002"),
    Decimal("0.005"),
    Decimal("0.01"),
    Decimal("0.02"),
    Decimal("0.05"),
    Decimal("0.1"),
    Decimal("0.2"),
    Decimal("0.5"),
    Decimal("1"),
    Decimal("2"),
    Decimal("5"),
    Decimal("10"),
    Decimal("20"),
    Decimal("50"),
    Decimal("100"),
    Decimal("200"),
    Decimal("250"),
    Decimal("500"),
    Decimal("1000"),
)


def _fmt_dec(val: Decimal, max_dp: int = 6) -> str:
    q = Decimal(10) ** (-max_dp)
    s = format(val.quantize(q, rounding=ROUND_HALF_UP), "f")
    if "." in s:
        s = s.rstrip("0").rstrip(".")
    return s


def _fmt_comma_num(dec_str: str) -> str:
    d = Decimal(str(dec_str))
    if d == d.to_integral_value():
        return f"{int(d):,}"
    whole, frac = format(d, "f").split(".", 1)
    frac = frac.rstrip("0")
    return f"{int(whole):,}.{frac}" if frac else f"{int(whole):,}"


def fetch_anubis_kline_stats(pair_addr: str, dec0: int, days: int = 7) -> Optional[Dict[str, Any]]:
    """
    Sample the last `days` of real 24h on-chain archive reserves from Anubis Chain
    to measure live spot price, 7d/3d trend slope (drift), dispersion, and whether
    the token is in a monotonic one-way uptrend (like AiLGNS).
    Scouting-only helper; returns None (fail closed) if fewer than 4 valid daily points exist.
    """
    try:
        head_num, head_ts = get_quorum_head_block()
        now_s = int(time.time())
        if head_num <= 20_000 or head_ts <= 0 or abs(now_s - head_ts) > 120:
            return None
        ref_blk = max(1, head_num - 10_000)
        ref_hdr = get_block_header_quorum(ref_blk)
        ref_ts = int(ref_hdr["timestamp"])
        if head_ts <= ref_ts:
            return None
        sec_per_blk = (head_ts - ref_ts) / float(head_num - ref_blk)
        if not math.isfinite(sec_per_blk) or sec_per_blk < 0.2 or sec_per_blk > 20.0:
            sec_per_blk = 1.05
        blks_per_day = max(100, int(round(86400.0 / sec_per_blk)))
        blks_per_min = max(10, int(round(60.0 / sec_per_blk)))
        scale0 = 10 ** (18 - dec0)

        # Anti-flash-manipulation scouting spot: 3-block quorum median over last ~2m at finalized depth
        anchor_blk = head_num - FINALITY_CONFIRMATIONS
        spot_samples: List[float] = []
        anchor_ts = 0
        for off in (2, 1, 0):
            sb = anchor_blk - off * blks_per_min
            if sb <= 0:
                return None
            sh = get_block_header_quorum(sb)
            sr0, sr1 = get_pair_reserves_at_block(pair_addr, hex(sb), quorum=True)
            if sr0 <= 0 or sr1 <= 0:
                return None
            spx = float(Decimal(sr1) / Decimal(sr0 * scale0))
            if not (math.isfinite(spx) and spx > 0):
                return None
            spot_samples.append(spx)
            if off == 0:
                anchor_ts = int(sh["timestamp"])
        if len(spot_samples) != 3 or anchor_ts <= 0 or abs(now_s - anchor_ts) > 180:
            return None
        spot = float(statistics.median(spot_samples))

        points: List[Tuple[int, float]] = []
        for d in range(days, 0, -1):
            b = anchor_blk - d * blks_per_day
            if b <= 0:
                continue
            try:
                hdr = get_block_header_quorum(b)
                ts = int(hdr["timestamp"])
                r0, r1 = get_pair_reserves_at_block(pair_addr, hex(b), quorum=True)
                if r0 <= 0 or r1 <= 0:
                    continue
                px = float(Decimal(r1) / Decimal(r0 * scale0))
                if math.isfinite(px) and px > 0:
                    if not points or ts > points[-1][0]:
                        points.append((ts, px))
            except Exception:
                continue
        # Mandatory fresh d=0 anchor point (never silently degrade to a stale 24h-old spot)
        if not points or anchor_ts <= points[-1][0]:
            return None
        points.append((anchor_ts, spot))

        if len(points) < 5:
            return None

        rets: List[float] = []
        deltas: List[float] = []
        for i in range(1, len(points)):
            t0, p0 = points[i - 1]
            t1, p1 = points[i]
            dt_s = t1 - t0
            if dt_s < 43200 or dt_s > 172800 or p0 <= 0 or p1 <= 0:
                continue
            ratio = p1 / p0
            if ratio <= 0.1 or ratio >= 10.0:
                continue
            r_24h = (ratio ** (86400.0 / float(dt_s))) - 1.0
            d_24h = (p1 - p0) * (86400.0 / float(dt_s))
            if math.isfinite(r_24h) and math.isfinite(d_24h):
                rets.append(r_24h)
                deltas.append(d_24h)

        if len(rets) < 4:
            return None

        spot = points[-1][1]
        med_ret = float(statistics.median(rets))
        recent_ret = float(statistics.median(rets[-3:]))
        # Blend 7d median + recent 3d median to track current slope without chasing single-day noise
        drift_24h = max(-0.08, min(0.08, 0.5 * med_ret + 0.5 * recent_ret))
        med_delta_24h = float(statistics.median(deltas))
        recent_delta_24h = float(statistics.median(deltas[-3:]))
        blended_delta_24h = 0.5 * med_delta_24h + 0.5 * recent_delta_24h
        mad_ret = float(statistics.median([abs(x - med_ret) for x in rets]))
        avg_abs_ret = sum(abs(x) for x in rets) / float(len(rets))
        up_days = sum(1 for x in rets if x > 0)
        monotonic_up = (up_days >= len(rets) - 1) and (drift_24h > 0.0005)
        return {
            "spot": spot,
            "drift_24h": drift_24h,
            "delta_24h": blended_delta_24h,
            "mad_ret": mad_ret,
            "avg_abs_ret": avg_abs_ret,
            "up_days": up_days,
            "sample_days": len(rets),
            "monotonic_up": monotonic_up,
        }
    except Exception:
        return None


def fetch_cex_kline_stats(symbol: str, days: int = 7) -> Optional[Dict[str, Any]]:
    """
    Fetch last `days` closed daily USDT candles from Binance (fallback OKX) plus live spot
    to calibrate 50/50 strikes to actual realized daily volatility instead of static % offsets.
    """
    spot = fetch_spot_for_scouting(symbol)
    if not spot or not math.isfinite(spot) or spot <= 0:
        return None
    sym = symbol.upper()
    rets: List[float] = []
    for host in ("https://data-api.binance.vision", "https://api.binance.com"):
        src_rets: List[float] = []
        seen_ts = set()
        try:
            rows = http_json(f"{host}/api/v3/klines?symbol={sym}USDT&interval=1d&limit={days + 1}", timeout=10)
            if isinstance(rows, list) and len(rows) >= 5:
                for r in rows[:-1]:
                    if not isinstance(r, list) or len(r) < 5:
                        continue
                    ots = int(r[0])
                    if ots in seen_ts:
                        continue
                    op = float(r[1])
                    cl = float(r[4])
                    if op > 0 and cl > 0 and math.isfinite(op) and math.isfinite(cl):
                        seen_ts.add(ots)
                        src_rets.append((cl - op) / op)
                if len(src_rets) >= 4:
                    rets = src_rets
                    break
        except Exception:
            continue
    if len(rets) < 4:
        src_rets = []
        seen_ts = set()
        try:
            d = http_json(f"https://www.okx.com/api/v5/market/candles?instId={sym}-USDT&bar=1D&limit={days + 1}", timeout=10)
            for r in reversed(d.get("data") or []):
                if isinstance(r, list) and len(r) >= 9 and str(r[8]) == "1":
                    ots = int(r[0])
                    if ots in seen_ts:
                        continue
                    op = float(r[1])
                    cl = float(r[4])
                    if op > 0 and cl > 0 and math.isfinite(op) and math.isfinite(cl):
                        seen_ts.add(ots)
                        src_rets.append((cl - op) / op)
            if len(src_rets) >= 4:
                rets = src_rets
        except Exception:
            pass
    if len(rets) < 4:
        return None

    med_ret = float(statistics.median(rets))
    mad_ret = float(statistics.median([abs(x - med_ret) for x in rets]))
    avg_abs_ret = sum(abs(x) for x in rets) / float(len(rets))
    # Major crypto spot is near-martingale: apply only a gentle momentum tilt around live spot
    drift_24h = max(-0.015, min(0.015, 0.25 * med_ret))
    return {
        "spot": spot,
        "drift_24h": drift_24h,
        "mad_ret": mad_ret,
        "avg_abs_ret": avg_abs_ret,
        "sample_days": len(rets),
        "monotonic_up": False,
    }


def kline_strike(
    spot: float,
    drift_24h: float,
    spread_ret: float,
    horizon_hours: float,
    monotonic_up: bool = False,
) -> str:
    """
    Compute a clean, human-readable ~50/50 strike directly from live K-line trend & dispersion.
    - Projects expected median price at resolveTime: spot * (1 + drift_24h * horizon_days).
    - Chooses rounding granularity proportional to actual K-line dispersion so tight-range or
      steady-uptrend assets (AiLGNS, LGNS) never get rounded into unreachable lopsided targets.
    """
    if not (math.isfinite(spot) and spot > 0):
        raise ValueError(f"Invalid spot: {spot}")
    if not math.isfinite(drift_24h):
        drift_24h = 0.0
    if not math.isfinite(spread_ret) or spread_ret < 0:
        spread_ret = 0.0
    horizon_days = max(0.05, min(7.0, float(horizon_hours) / 24.0))
    projected = spot * (1.0 + float(drift_24h) * horizon_days)
    if not (math.isfinite(projected) and projected > 0):
        projected = spot

    disp_abs = max(
        spot * max(0.0, float(spread_ret)) * math.sqrt(horizon_days),
        spot * abs(float(drift_24h)) * horizon_days * 0.25,
        spot * 0.0004,
    )
    if not (math.isfinite(disp_abs) and disp_abs > 0):
        disp_abs = spot * 0.001
    max_step = Decimal(f"{disp_abs * 1.15:.12f}")
    step = LADDER_STEPS[0]
    for s in LADDER_STEPS:
        if s <= max_step:
            step = s
        else:
            break

    proj_dec = Decimal(str(projected))
    spot_dec = Decimal(str(spot))
    val = (proj_dec / step).quantize(Decimal("1"), rounding=ROUND_HALF_UP) * step

    # For monotonic uptrend assets, strike must stay strictly above current spot
    if monotonic_up and val <= spot_dec:
        val = ((spot_dec / step).quantize(Decimal("1"), rounding=ROUND_HALF_UP) + Decimal("1")) * step
        while val <= spot_dec:
            val += step
    if val <= 0:
        val = step
    return _fmt_dec(val, max_dp=6)


def next_bj_slot(now_ts: int, target_hour: int, min_hours_ahead: float = 5.0) -> Tuple[int, str, str, str]:
    now_bj = datetime.datetime.fromtimestamp(now_ts, tz=BJ_TZ)
    cand = now_bj.replace(hour=target_hour, minute=0, second=0, microsecond=0)
    while (cand.timestamp() - now_ts) < min_hours_ahead * 3600:
        cand += datetime.timedelta(days=1)
    lbl_zh = f"{cand.month}月{cand.day}日 {cand.hour:02d}:00"
    lbl_en = f"{EN_MONTHS[cand.month]} {cand.day} {cand.hour:02d}:00"
    lbl_ko = f"{cand.month}월 {cand.day}일 {cand.hour:02d}:00"
    return int(cand.timestamp()), lbl_zh, lbl_en, lbl_ko


def build_candidate_topics(existing_keys: set) -> List[Dict[str, Any]]:
    now = int(time.time())
    ail_st = fetch_anubis_kline_stats(AIL_PAIR, 18, days=7)
    lgns_st = fetch_anubis_kline_stats(LGNS_PAIR, 9, days=7)
    btc_st = fetch_cex_kline_stats("BTC", days=7)
    eth_st = fetch_cex_kline_stats("ETH", days=7)
    sol_st = fetch_cex_kline_stats("SOL", days=7)

    t_21, lbl_21_zh, lbl_21_en, lbl_21_ko = next_bj_slot(now, 21, min_hours_ahead=4.0)
    t_08, lbl_08_zh, lbl_08_en, lbl_08_ko = next_bj_slot(now, 8, min_hours_ahead=6.0)
    t_20, lbl_20_zh, lbl_20_en, lbl_20_ko = next_bj_slot(now, 20, min_hours_ahead=8.0)

    cands: List[Dict[str, Any]] = []

    if ail_st and ail_st["spot"] > 10:
        hrs = (t_21 - now) / 3600.0
        spread_ret = max(ail_st["mad_ret"], 0.0005)
        tgt = kline_strike(ail_st["spot"], ail_st["drift_24h"], spread_ret, hrs, monotonic_up=ail_st["monotonic_up"])
        key = f"anubis_twap5_kline:AiLGNS:{t_21}"
        if key not in existing_keys:
            spot_disp = f"{ail_st['spot']:.2f}"
            delta_abs = abs(ail_st["delta_24h"])
            delta_disp = f"{delta_abs:.2f}"
            if ail_st["monotonic_up"]:
                title = f"{lbl_21_zh} AiLGNS 涨势加速能否站上 {tgt} DAI？"
                title_en = f"Will AiLGNS accelerate past {tgt} DAI by {lbl_21_en} UTC+8?"
                title_ko = f"{lbl_21_ko} AiLGNS 상승 가속으로 {tgt} DAI 돌파할까요?"
                rule = (
                    f"K线校准参考：开盘现价 {spot_disp} DAI，近 7 日中位日涨 +{delta_disp} DAI（单边慢涨，本题押注涨速能否跑赢近 7 日趋势）。"
                    f"以北京时间 {lbl_21_zh} 前 12 分钟内（每 3 分钟取样、共 5 个链上历史区块）Anubis 链 AiLGNS/DAI 官方池储备折算价中位数为准（防瞬时插针）：>= {tgt} DAI 判「会」，否则判「不会」。"
                )
                rule_en = (
                    f"K-line ref: spot {spot_disp} DAI at launch, 7d trend +{delta_disp} DAI/day (steady uptrend; bets on whether pace beats trend). "
                    f"Resolved by 5-block median (every 3m over 12m ending {lbl_21_en} UTC+8) of Anubis AiLGNS/DAI pair reserves (>= {tgt} DAI = YES)."
                )
                rule_ko = (
                    f"K선 참고: 오픈 시점 {spot_disp} DAI, 최근 7일 일추세 +{delta_disp} DAI/일(상승 가속 여부 대결). "
                    f"{lbl_21_ko}(UTC+8) 직전 12분간 3분 간격 5개 블록 Anubis AiLGNS/DAI 풀 중앙값 >= {tgt} DAI 기준 판정."
                )
            else:
                vol_pct = f"{ail_st['avg_abs_ret'] * 100:.2f}"
                title = f"{lbl_21_zh} AiLGNS 链上池价能否站上 {tgt} DAI？"
                title_en = f"Will AiLGNS 12m on-chain median reach {tgt} DAI at {lbl_21_en} UTC+8?"
                title_ko = f"{lbl_21_ko} AiLGNS 온체인 중앙값이 {tgt} DAI 이상일까요?"
                rule = (
                    f"K线校准参考：开盘现价 {spot_disp} DAI，近 7 日日均波动约 ±{vol_pct}%。"
                    f"以北京时间 {lbl_21_zh} 前 12 分钟内（每 3 分钟取样、共 5 个链上历史区块）Anubis 链 AiLGNS/DAI 官方池储备折算价中位数为准（防瞬时插针）：>= {tgt} DAI 判「会」，否则判「不会」。"
                )
                rule_en = (
                    f"K-line ref: spot {spot_disp} DAI at launch, 7d avg daily move ±{vol_pct}%. "
                    f"Resolved by 5-block median (every 3m over 12m ending {lbl_21_en} UTC+8) of Anubis AiLGNS/DAI pair reserves (>= {tgt} DAI = YES)."
                )
                rule_ko = (
                    f"K선 참고: 오픈 시점 {spot_disp} DAI, 최근 7일 일평균 변동 ±{vol_pct}%. "
                    f"{lbl_21_ko}(UTC+8) 직전 12분간 3분 간격 5개 블록 Anubis AiLGNS/DAI 풀 중앙값 >= {tgt} DAI 기준 판정."
                )
            cands.append({
                "key": key,
                "token": DAI,
                "cat": "community",
                "betCloseTime": t_21 - 1800,
                "resolveTime": t_21,
                "yesLabel": "会",
                "noLabel": "不会",
                "title": title,
                "titleEn": title_en,
                "titleKo": title_ko,
                "rule": rule,
                "ruleEn": rule_en,
                "ruleKo": rule_ko,
                "sourceLabel": "Anubis 链上池",
                "sourceUrl": f"#/scan/address/{AIL_PAIR.lower()}",
                "spec": {"kind": "anubis_twap5", "asset": "AiLGNS", "op": ">=", "target": tgt, "unit": "DAI"},
            })

    if btc_st and btc_st["spot"] > 1000:
        hrs = (t_08 - now) / 3600.0
        spread_ret = max(btc_st["mad_ret"], btc_st["avg_abs_ret"] * 0.65, 0.008)
        tgt = kline_strike(btc_st["spot"], btc_st["drift_24h"], spread_ret, hrs, monotonic_up=False)
        tgt_fmt = _fmt_comma_num(tgt)
        key = f"kline2:BTC:{t_08}"
        if key not in existing_keys:
            spot_fmt = f"{btc_st['spot']:,.0f}"
            vol_pct = f"{btc_st['avg_abs_ret'] * 100:.1f}"
            above = Decimal(tgt) > Decimal(f"{btc_st['spot']:.8f}")
            cands.append({
                "key": key,
                "token": AILGNS,
                "cat": "crypto",
                "betCloseTime": t_08 - 1800,
                "resolveTime": t_08,
                "yesLabel": "看涨",
                "noLabel": "看跌",
                "title": f"{lbl_08_zh} 比特币 BTC 现货价能否{'突破' if above else '守住'} ${tgt_fmt}？",
                "titleEn": f"Will BTC/USDT 1m close {'reach or exceed' if above else 'hold >= '} ${tgt_fmt} at {lbl_08_en} UTC+8?".replace("  ", " "),
                "titleKo": f"{lbl_08_ko} 비트코인(BTC) 현물 종가가 ${tgt_fmt} {'이상일까요' if above else '선을 지킬까요'}?",
                "rule": f"K线校准参考：开盘现价 ${spot_fmt}，近 7 日日均波动 ±{vol_pct}%。以北京时间 {lbl_08_zh} 整点 Binance 与 OKX 的 BTC/USDT 历史 1 分钟 K 线收盘价双源独立核验为准：双源价差 <= 1% 且一致 >= ${tgt_fmt} 判「看涨」，一致 < ${tgt_fmt} 判「看跌」；双源价差超 1% 或压线分歧则 0% 抽水流局全退。",
                "ruleEn": f"K-line ref: spot ${spot_fmt} at launch, 7d avg move ±{vol_pct}%. Verified by exact historical 1m BTC/USDT candle close at {lbl_08_en} UTC+8 on BOTH Binance & OKX (<=1% spread & both >= ${tgt_fmt} = Bullish; >1% spread or split cancels at 0% fee).",
                "ruleKo": f"K선 참고: 오픈 시점 ${spot_fmt}, 최근 7일 변동 ±{vol_pct}%. {lbl_08_ko}(UTC+8) 바이낸스·OKX BTC/USDT 1분봉 종가 이중 일치 검증(가격차 1% 이하 & 모두 >= ${tgt_fmt} 시 상승; 1% 초과 괴리 또는 분기 시 수수료 0% 환불).",
                "sourceLabel": "Binance + OKX",
                "sourceUrl": "https://www.binance.com/en/trade/BTC_USDT",
                "spec": {"kind": "kline2_usdt", "asset": "BTC", "op": ">=", "target": tgt, "unit": "USDT", "maxDivergencePct": "1"},
            })

    if lgns_st and lgns_st["spot"] > 0.001:
        hrs = (t_21 - now) / 3600.0
        spread_ret = max(lgns_st["mad_ret"], lgns_st["avg_abs_ret"] * 0.75, 0.001)
        tgt = kline_strike(lgns_st["spot"], lgns_st["drift_24h"], spread_ret, hrs, monotonic_up=lgns_st["monotonic_up"])
        key = f"anubis_twap5_kline:LGNS:{t_21}"
        if key not in existing_keys:
            spot_disp = f"{lgns_st['spot']:.4f}"
            vol_pct = f"{lgns_st['avg_abs_ret'] * 100:.2f}"
            cands.append({
                "key": key,
                "token": LGNS,
                "cat": "community",
                "betCloseTime": t_21 - 1800,
                "resolveTime": t_21,
                "yesLabel": "会",
                "noLabel": "不会",
                "title": f"{lbl_21_zh} LGNS 链上池价能否站稳 {tgt} DAI 以上？",
                "titleEn": f"Will LGNS 12m on-chain median hold >= {tgt} DAI at {lbl_21_en} UTC+8?",
                "titleKo": f"{lbl_21_ko} LGNS 온체인 12분 중앙값이 {tgt} DAI 이상을 유지할까요?",
                "rule": f"K线校准参考：开盘现价 {spot_disp} DAI，近 7 日日均波动约 ±{vol_pct}%。以北京时间 {lbl_21_zh} 前 12 分钟内（每 3 分钟取样、共 5 个链上历史区块）Anubis 链 LGNS/DAI 官方池储备价中位数为准（防瞬时插针）：>= {tgt} DAI 判「会」，否则判「不会」。",
                "ruleEn": f"K-line ref: spot {spot_disp} DAI at launch, 7d avg move ±{vol_pct}%. Resolved by 5-block median (every 3m over 12m ending {lbl_21_en} UTC+8) of Anubis LGNS/DAI pair reserves (>= {tgt} DAI = YES).",
                "ruleKo": f"K선 참고: 오픈 시점 {spot_disp} DAI, 최근 7일 변동 ±{vol_pct}%. {lbl_21_ko}(UTC+8) 직전 12분간 5개 블록 Anubis LGNS/DAI 풀 중앙값 >= {tgt} DAI 기준 판정.",
                "sourceLabel": "Anubis 链上池",
                "sourceUrl": f"#/scan/address/{LGNS_PAIR.lower()}",
                "spec": {"kind": "anubis_twap5", "asset": "LGNS", "op": ">=", "target": tgt, "unit": "DAI"},
            })

    if eth_st and eth_st["spot"] > 100:
        hrs = (t_20 - now) / 3600.0
        spread_ret = max(eth_st["mad_ret"], eth_st["avg_abs_ret"] * 0.65, 0.008)
        tgt = kline_strike(eth_st["spot"], eth_st["drift_24h"], spread_ret, hrs, monotonic_up=False)
        tgt_fmt = _fmt_comma_num(tgt)
        key = f"kline2:ETH:{t_20}"
        if key not in existing_keys:
            spot_fmt = f"{eth_st['spot']:,.0f}"
            vol_pct = f"{eth_st['avg_abs_ret'] * 100:.1f}"
            above = Decimal(tgt) > Decimal(f"{eth_st['spot']:.8f}")
            cands.append({
                "key": key,
                "token": DAI,
                "cat": "x",
                "betCloseTime": t_20 - 1800,
                "resolveTime": t_20,
                "yesLabel": "会",
                "noLabel": "不会",
                "title": f"{lbl_20_zh} 以太坊 ETH 现货价能否{'站上' if above else '守住'} ${tgt_fmt} 关口？",
                "titleEn": f"Will ETH/USDT 1m close {'reach or exceed' if above else 'hold >= '} ${tgt_fmt} at {lbl_20_en} UTC+8?".replace("  ", " "),
                "titleKo": f"{lbl_20_ko} 이더리움(ETH) 현물 종가가 ${tgt_fmt}을 {'돌파할까요' if above else '지킬까요'}?",
                "rule": f"K线校准参考：开盘现价 ${spot_fmt}，近 7 日日均波动 ±{vol_pct}%。以北京时间 {lbl_20_zh} 整点 Binance 与 OKX 的 ETH/USDT 历史 1 分钟 K 线收盘价双源独立核验为准：双源价差 <= 1% 且一致 >= ${tgt_fmt} 判「会」，一致 < ${tgt_fmt} 判「不会」；价差超 1% 或压线分歧则 0% 抽水流局全退。",
                "ruleEn": f"K-line ref: spot ${spot_fmt} at launch, 7d avg move ±{vol_pct}%. Verified by exact historical 1m ETH/USDT candle close at {lbl_20_en} UTC+8 on BOTH Binance & OKX (<=1% spread & both >= ${tgt_fmt} = YES; >1% spread or split cancels at 0% fee).",
                "ruleKo": f"K선 참고: 오픈 시점 ${spot_fmt}, 최근 7일 변동 ±{vol_pct}%. {lbl_20_ko}(UTC+8) 바이낸스·OKX ETH/USDT 1분봉 종가 이중 검증(가격차 1% 이하 & 모두 >= ${tgt_fmt}; 1% 초과 괴리 또는 분기 시 수수료 0% 환불).",
                "sourceLabel": "Binance + OKX",
                "sourceUrl": "https://www.binance.com/en/trade/ETH_USDT",
                "spec": {"kind": "kline2_usdt", "asset": "ETH", "op": ">=", "target": tgt, "unit": "USDT", "maxDivergencePct": "1"},
            })

    if sol_st and sol_st["spot"] > 5:
        hrs = (t_20 - now) / 3600.0
        spread_ret = max(sol_st["mad_ret"], sol_st["avg_abs_ret"] * 0.65, 0.01)
        tgt = kline_strike(sol_st["spot"], sol_st["drift_24h"], spread_ret, hrs, monotonic_up=False)
        key = f"kline2:SOL:{t_20}"
        if key not in existing_keys:
            spot_disp = f"{sol_st['spot']:.2f}"
            vol_pct = f"{sol_st['avg_abs_ret'] * 100:.1f}"
            above = Decimal(tgt) > Decimal(f"{sol_st['spot']:.8f}")
            cands.append({
                "key": key,
                "token": LGNS,
                "cat": "x",
                "betCloseTime": t_20 - 1800,
                "resolveTime": t_20,
                "yesLabel": "会",
                "noLabel": "不会",
                "title": f"{lbl_20_zh} Solana (SOL) 现货价能否{'突破' if above else '守住'} ${tgt}？",
                "titleEn": f"Will SOL/USDT 1m close {'break above' if above else 'hold >= '} ${tgt} at {lbl_20_en} UTC+8?".replace("  ", " "),
                "titleKo": f"{lbl_20_ko} 솔라나(SOL) 현물 종가가 ${tgt}을 {'돌파할까요' if above else '지킬까요'}?",
                "rule": f"K线校准参考：开盘现价 ${spot_disp}，近 7 日日均波动 ±{vol_pct}%。以北京时间 {lbl_20_zh} 整点 Binance 与 OKX 的 SOL/USDT 历史 1 分钟 K 线收盘价双源独立核验为准：双源价差 <= 1% 且一致 >= ${tgt} 判「会」，一致 < ${tgt} 判「不会」；价差超 1% 或压线分歧则 0% 抽水流局全退。",
                "ruleEn": f"K-line ref: spot ${spot_disp} at launch, 7d avg move ±{vol_pct}%. Verified by exact historical 1m SOL/USDT candle close at {lbl_20_en} UTC+8 on BOTH Binance & OKX (<=1% spread & both >= ${tgt} = YES; >1% spread or split cancels at 0% fee).",
                "ruleKo": f"K선 참고: 오픈 시점 ${spot_disp}, 최근 7일 변동 ±{vol_pct}%. {lbl_20_ko}(UTC+8) 바이낸스·OKX SOL/USDT 1분봉 종가 이중 검증(가격차 1% 이하 & 모두 >= ${tgt}; 1% 초과 괴리 또는 분기 시 수수료 0% 환불).",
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

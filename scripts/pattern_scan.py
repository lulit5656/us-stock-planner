#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""🦇 차트 패턴 스캐너 — 배트·가틀리 하모닉 + W자 쌍바닥.

`docs/data/hist/{종목}.json` 의 일봉(OHLC) 최근 180거래일을 피벗(ZigZag 5%)으로
자르고, 하모닉 5점(X-A-B-C-D) 및 쌍바닥 3점(L1-H1-L2)을 찾아
`docs/data/patterns.json` 을 만든다.

탐지 규칙(사용자 요청 기준)
- 🦇 배트(0.886) 정확: AB 0.30~0.60, BC 0.382~0.886, AD 0.80~0.98
- 🦇 배트 유사/M자   : AB 0.25~0.85, BC 0.30~1.05, AD 0.60~1.15
- 📐 가틀리(0.786) 정확: AB 0.55~0.72, BC 0.382~0.886, AD 0.70~0.86
- 📐 가틀리 유사      : AB 0.50~0.78, BC 0.30~1.05, AD 0.65~0.92
- 🇼 W자 쌍바닥      : L1→H1→L2(L2 가 L1 대비 ±4.5% 이내), L1→H1·H1→L2 각 3거래일↑,
                       H1 반등폭 6%↑, 현재가 L2의 0.97~1.05배(또는 L2→H1 진행률 35% 이내),
                       손익비 (H1-현재가)/(현재가-min(L1,L2)) 1.5↑

비율 정의(상승 패턴: X·B·D 저점, A·C 고점)
- AB = (A - B) / (A - X)  ← B가 XA를 되돌린 비율
- BC = (C - B) / (A - B)  ← C가 AB를 되돌린 비율
- AD = (A - D) / (A - X)  ← D가 XA를 되돌린 비율 (0.886 = 배트, 0.786 = 가틀리)

CLI:  python3 scripts/pattern_scan.py       (hist + stocks.json 로 patterns.json 재생성)
"""
import json
import os
import sys
from datetime import datetime, timedelta, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(ROOT, "docs", "data")
HIST_DIR = os.path.join(DATA_DIR, "hist")

WINDOW = 180          # 최근 180거래일 일봉
ZZ_PCT = 0.055        # 피벗 확정에 필요한 되돌림 폭 (5.5%)
MIN_SPAN = 10         # X → D 최소 거래일 간격
MIN_W_SPAN = 6        # L1 → L2 최소 거래일 간격 (두 다리 각 3거래일↑)
W_MIN_LEG = 3         # L1→H1 · H1→L2 각 최소 거래일 간격 (잔파동 제외)
W_MAX_SPAN = 60       # L1 → L2 최대 거래일 간격 (약 3개월)
D_RECENT_PIVOTS = 2   # D(L2)가 마지막 피벗에서 몇 번째 안이어야 하는지
NEAR_D = (0.97, 1.08) # 현재가 / D 허용 범위
BREAK_D = 0.97        # D 이후 저점이 D를 3% 넘게 깨면 무효
W_GAP = 0.045         # L2 - L1 허용 오차 (±4.5%)
W_HOLD = (0.97, 1.05) # 현재가 / L2 허용 범위 (아직 L2 부근)
W_PROGRESS = 0.35     # (현재가 - L2) / (H1 - L2) 허용 상한 (넥라인까지 35% 이내)
W_MIN_BOUNCE = 0.06   # H1 이 저점보다 최소 6% 높아야 함
W_MIN_RR = 1.5        # 손익비 최소 1:1.5

NOTE = "참고용 차트 패턴(실제 매수는 4중 필터·뉴스와 함께 확인)"


# ───────────────────────────────────────────────────────────── 피벗
def zigzag(highs, lows, pct=ZZ_PCT):
    """ZigZag 피벗. 반환: [(idx, 'H'|'L', price, confirmed)] — 마지막 하나는 미확정(진행 중)."""
    n = len(highs)
    piv = []
    last_low = (0, lows[0])
    last_high = (0, highs[0])
    dirn = 0
    ext_idx, ext_p = 0, 0.0
    for i in range(1, n):
        if dirn == 0:
            if highs[i] > last_low[1] * (1 + pct):
                piv.append((last_low[0], "L", last_low[1], True))
                dirn, ext_idx, ext_p = 1, i, highs[i]
            elif lows[i] < last_high[1] * (1 - pct):
                piv.append((last_high[0], "H", last_high[1], True))
                dirn, ext_idx, ext_p = -1, i, lows[i]
            else:
                if highs[i] > last_high[1]:
                    last_high = (i, highs[i])
                if lows[i] < last_low[1]:
                    last_low = (i, lows[i])
        elif dirn == 1:
            if highs[i] > ext_p:
                ext_idx, ext_p = i, highs[i]
            elif lows[i] <= ext_p * (1 - pct):
                piv.append((ext_idx, "H", ext_p, True))
                dirn, ext_idx, ext_p = -1, i, lows[i]
        else:
            if lows[i] < ext_p:
                ext_idx, ext_p = i, lows[i]
            elif highs[i] >= ext_p * (1 + pct):
                piv.append((ext_idx, "L", ext_p, True))
                dirn, ext_idx, ext_p = 1, i, highs[i]
    if dirn == 1:
        piv.append((ext_idx, "H", ext_p, False))
    elif dirn == -1:
        piv.append((ext_idx, "L", ext_p, False))
    return piv


# ───────────────────────────────────────────────────────────── 하모닉
def _min_after(arr, idx):
    """idx 이후 구간의 최솟값 (비어 있으면 inf)."""
    tail = arr[idx + 1:]
    return min(tail) if tail else float("inf")


def _ratio_ok(ab, bc, ad, lo_ab, hi_ab, lo_bc, hi_bc, lo_ad, hi_ad):
    return (lo_ab <= ab <= hi_ab) and (lo_bc <= bc <= hi_bc) and (lo_ad <= ad <= hi_ad)


def classify_harmonic(ab, bc, ad):
    """반환 (kind, grade) 또는 None. 정확 → 유사 순으로 판정."""
    # 🦇 배트
    if _ratio_ok(ab, bc, ad, 0.30, 0.60, 0.382, 0.886, 0.80, 0.98):
        return "bat", "exact"
    # 📐 가틀리
    if _ratio_ok(ab, bc, ad, 0.55, 0.72, 0.382, 0.886, 0.70, 0.86):
        return "gartley", "exact"
    # 유사 — 둘 다에 걸치면 이상 비율에 더 가까운 쪽
    cands = []
    if _ratio_ok(ab, bc, ad, 0.25, 0.85, 0.30, 1.05, 0.60, 1.15):
        score = abs(ab - 0.45) + abs(bc - 0.65) + abs(ad - 0.886)
        cands.append((score, "bat", "similar"))
    if _ratio_ok(ab, bc, ad, 0.50, 0.78, 0.30, 1.05, 0.65, 0.92):
        score = abs(ab - 0.618) + abs(bc - 0.6) + abs(ad - 0.786)
        cands.append((score, "gartley", "similar"))
    if cands:
        cands.sort()
        return cands[0][1], cands[0][2]
    return None


def find_harmonics(piv, highs, lows, closes, n):
    """상승(불리시) 5점 하모닉 후보를 찾는다. 반환: list of dict."""
    out = []
    px = closes[-1]
    last = len(piv) - 1
    for i in range(len(piv) - 4):
        seq = piv[i:i + 5]
        if [p[1] for p in seq] != ["L", "H", "L", "H", "L"]:
            continue
        if last - (i + 4) > D_RECENT_PIVOTS:
            continue
        xi, X = seq[0][0], seq[0][2]
        ai, A = seq[1][0], seq[1][2]
        bi, B = seq[2][0], seq[2][2]
        ci, C = seq[3][0], seq[3][2]
        di, D = seq[4][0], seq[4][2]
        if not (A > X and C > B and C < A and D < B and D > 0):
            continue
        if di - xi < MIN_SPAN:
            continue
        xa = A - X
        if xa <= 0 or (A / X - 1) < 0.06:      # XA 상승폭 최소 6%
            continue
        ab = (A - B) / xa
        bc = (C - B) / (A - B) if A > B else 0.0
        ad = (A - D) / xa
        if not (0.15 <= ab <= 0.95 and 0.2 <= bc <= 1.15 and 0.4 <= ad <= 1.25):
            continue
        hit = classify_harmonic(ab, bc, ad)
        if not hit:
            continue
        kind, grade = hit
        # 현재가가 아직 D 부근인지 — D 이후 D를 3% 넘게 깬 적이 없고, 현재가가 D 근처
        if _min_after(lows, di) < D * BREAK_D:
            continue
        if not (D * NEAR_D[0] <= px <= D * NEAR_D[1]):
            continue
        if px >= C:                             # C를 넘어 이미 패턴 무효
            continue
        out.append({
            "group": "harmonic", "kind": kind, "grade": grade,
            "pts": [("X", xi, X), ("A", ai, A), ("B", bi, B), ("C", ci, C), ("D", di, D)],
            "ratios": {"ab": round(ab, 3), "bc": round(bc, 3), "ad": round(ad, 3)},
            "target": A, "stop": X,
        })
    return out


# ───────────────────────────────────────────────────────────── W자 쌍바닥
def find_double_bottom(piv, highs, lows, closes, n):
    out = []
    px = closes[-1]
    last = len(piv) - 1
    low_pivs = [(k, p) for k, p in enumerate(piv) if p[1] == "L"]
    for pos, (k, L2p) in enumerate(low_pivs):
        j = L2p[0]
        L2 = L2p[2]
        if last - k > D_RECENT_PIVOTS:         # L2가 최근 피벗이어야
            continue
        # L2 이후 저점이 L2를 3% 넘게 깨면 무효
        if _min_after(lows, j) < L2 * BREAK_D:
            continue
        hi = px / L2
        if hi < W_HOLD[0]:                     # L2를 3% 넘게 깬 상태
            continue
        # 최근 L1부터 거슬러 올라가며 조건을 만족하는 첫 쌍을 찾는다
        for k2 in range(pos - 1, -1, -1):
            L1p = low_pivs[k2][1]
            i = L1p[0]
            if j - i > 120:
                break
            if j - i > W_MAX_SPAN:
                break
            L1 = L1p[2]
            if abs(L2 / L1 - 1) > W_GAP:
                continue
            if j - i < MIN_W_SPAN:             # 너무 짧은 잔물결은 제외
                continue
            seg_h = highs[i + 1:j]
            if not seg_h:
                continue
            h1_idx = i + 1 + max(range(len(seg_h)), key=lambda q: seg_h[q])
            H1 = highs[h1_idx]
            if h1_idx - i < W_MIN_LEG or j - h1_idx < W_MIN_LEG:
                continue                        # L1→H1 · H1→L2 각 3거래일 이상
            if H1 / max(L1, L2) - 1 < W_MIN_BOUNCE:
                continue
            # 두 바닥 사이에 더 깊은 저점이 있으면 W가 아니다
            seg_l = lows[i + 1:j]
            if seg_l and min(seg_l) < min(L1, L2) * (1 - W_GAP):
                continue
            if px >= H1:                        # 넥라인 넘어 이미 돌파된 경우는 제외
                continue
            prog = (px - L2) / (H1 - L2) if H1 > L2 else 1.0
            if not (hi <= W_HOLD[1] or prog <= W_PROGRESS):
                continue                        # 이미 L2에서 많이 뜬 경우 제외
            stop = min(L1, L2)
            if px <= stop:
                continue
            rr = (H1 - px) / (px - stop)        # 목표 H1까지 상승폭 ÷ 손절까지 하락폭
            if rr < W_MIN_RR:
                continue                        # 손익비 1:1.5 미만 제외
            out.append({
                "group": "w", "kind": "double_bottom", "grade": "w",
                "pts": [("L1", i, L1), ("H1", h1_idx, H1), ("L2", j, L2)],
                "ratios": {
                    "gap": round((L2 / L1 - 1) * 100, 1),      # L2 간격 %
                    "hold": round(hi, 3),                        # 현재가 / L2
                    "bounce": round((H1 / min(L1, L2) - 1) * 100, 1),  # H1 반등폭 %
                    "progress": round(prog, 3),                  # L2→H1 진행률
                    "rr": round(rr, 2),                          # 손익비
                },
                # 손절은 두 바닥 중 낮은 쪽 (L2가 L1보다 살짝 낮게 2차 바닥을 만든 경우)
                "target": H1, "stop": stop,
                "stop_k": "L1" if L1 <= L2 else "L2",
            })
            break
    return out


# ───────────────────────────────────────────────────────────── 종목 단위
KIND_ORDER = {"bat": 0, "gartley": 1, "double_bottom": 2}


def _grade_rank(it):
    if it["group"] == "w":
        return 2
    return 0 if it["grade"] == "exact" else 1


def scan_symbol(sym, meta, hist, n=WINDOW):
    """hist(dict) → 패턴 item 목록 (심볼당 하모닉 1 · W 1)."""
    d = hist.get("daily") or {}
    t, o, hi, lo, c, v = d.get("t") or [], d.get("o") or [], d.get("h") or [], d.get("l") or [], d.get("c") or [], d.get("v") or []
    if len(c) < 60:
        return []
    t, o, hi, lo, c, v = t[-n:], o[-n:], hi[-n:], lo[-n:], c[-n:], v[-n:]
    n = len(c)
    piv = zigzag(hi, lo, ZZ_PCT)
    if len(piv) < 5:
        return []
    cands = find_harmonics(piv, hi, lo, c, n) + find_double_bottom(piv, hi, lo, c, n)

    # 심볼당: 하모닉 1개(정확 우선 → 이상 비율 가까운 순 → 최근 D), W 1개(최근 L2 우선)
    best_h = None
    best_w = None
    for it in cands:
        if it["group"] == "harmonic":
            r = it["ratios"]
            score = (0 if it["grade"] == "exact" else 1,
                     0 if it["kind"] == "bat" else 1,
                     abs(r["ad"] - (0.886 if it["kind"] == "bat" else 0.786)),
                     -it["pts"][-1][1])
            if best_h is None or score < best_h[0]:
                best_h = (score, it)
        else:
            score = (-it["pts"][2][1],)          # L2 가 최근인 순
            if best_w is None or score < best_w[0]:
                best_w = (score, it)
    chosen = [x[1] for x in (best_h, best_w) if x]
    if not chosen:
        return []

    px = meta.get("price")
    if px is None:
        px = c[-1]
    curr = meta.get("currency") or ("KRW" if sym.endswith((".KS", ".KQ")) else "USD")
    items = []
    for it in chosen:
        pidx = [p[1] for p in it["pts"]]
        start = max(0, min(pidx) - 12)
        series = [round(x, 2) for x in c[start:]]
        pts = [{"k": p[0], "i": p[1] - start, "t": t[p[1]], "p": round(p[2], 2)} for p in it["pts"]]
        entry = round(px, 2)
        target = round(it["target"], 2)
        stop = round(it["stop"], 2)
        rr = None
        if entry > stop and target > entry:
            rr = round((target - entry) / (entry - stop), 2)
        up_pct = round((target / entry - 1) * 100, 1) if entry else None
        dn_pct = round((stop / entry - 1) * 100, 1) if entry else None
        item = {
            "symbol": sym,
            "market": meta.get("market"),
            "name": meta.get("name") or sym,
            "currency": curr,
            "group": it["group"],
            "kind": it["kind"],
            "grade": it["grade"],
            "price": entry,
            "change_pct": meta.get("change_pct"),
            "rsi14": meta.get("rsi14"),
            "wrsi": meta.get("weekly_rsi14"),
            "ratios": it["ratios"],
            "points": pts,
            "entry": entry,
            "target": target,
            "stop": stop,
            "stop_k": it.get("stop_k") or "X",
            "rr": rr,
            "up_pct": up_pct,
            "dn_pct": dn_pct,
            "s0": t[start],
            "series": series,
        }
        items.append(item)
    return items


# ───────────────────────────────────────────────────────────── 전체
def build_patterns(stocks, hist_dir=HIST_DIR, now=None):
    """stocks.json(dict)과 hist 폴더로 patterns.json dict를 만든다."""
    now = now or datetime.now(timezone.utc)
    items = []
    scanned = 0
    errors = []
    for mk in ("us", "kr"):
        for sym, st in ((stocks.get("markets") or {}).get(mk) or {}).get("stocks", {}).items():
            try:
                with open(os.path.join(hist_dir, f"{sym}.json"), encoding="utf-8") as f:
                    hist = json.load(f)
                scanned += 1
                items += scan_symbol(sym, st, hist)
            except Exception as e:  # noqa: BLE001
                errors.append(f"{sym}: {type(e).__name__} {e}")

    def rank(it):
        base = _grade_rank(it)
        if it["group"] == "w":
            return (base, -(it["ratios"].get("bounce") or 0))
        return (base, 0 if it["kind"] == "bat" else 1, -(it.get("rr") or 0))
    items.sort(key=rank)

    counts = {
        "scanned": scanned,
        "bat_exact": sum(1 for x in items if x["kind"] == "bat" and x["grade"] == "exact"),
        "bat_similar": sum(1 for x in items if x["kind"] == "bat" and x["grade"] == "similar"),
        "gartley_exact": sum(1 for x in items if x["kind"] == "gartley" and x["grade"] == "exact"),
        "gartley_similar": sum(1 for x in items if x["kind"] == "gartley" and x["grade"] == "similar"),
        "w": sum(1 for x in items if x["group"] == "w"),
    }
    counts["harmonic_exact"] = counts["bat_exact"] + counts["gartley_exact"]
    counts["harmonic_similar"] = counts["bat_similar"] + counts["gartley_similar"]
    counts["harmonic"] = counts["harmonic_exact"] + counts["harmonic_similar"]
    counts["total"] = len(items)
    counts["symbols"] = len({x["symbol"] for x in items})

    return {
        "generated_at": now.isoformat(timespec="seconds"),
        "generated_at_kst": now.astimezone(timezone(timedelta(hours=9))).strftime("%Y-%m-%d %H:%M KST"),
        "meta": {
            "window": WINDOW,
            "pivot_pct": round(ZZ_PCT * 100, 1),
            "note": NOTE,
            "scanned": scanned,
            "errors": errors,
        },
        "counts": counts,
        "items": items,
    }


def write_patterns(stocks, out_path=None, hist_dir=HIST_DIR):
    """patterns.json 파일로 저장. 반환: dict."""
    out_path = out_path or os.path.join(DATA_DIR, "patterns.json")
    res = build_patterns(stocks, hist_dir=hist_dir)
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(res, f, ensure_ascii=False, separators=(",", ":"))
    return res


def summary_line(res):
    c = res.get("counts") or {}
    return ("🦇 패턴 스캔: %d종목 · 배트 정확 %d / 유사 %d · 가틀리 정확 %d / 유사 %d · W자 쌍바닥 %d · 항목 %d개"
            % (c.get("scanned", 0), c.get("bat_exact", 0), c.get("bat_similar", 0),
               c.get("gartley_exact", 0), c.get("gartley_similar", 0), c.get("w", 0), c.get("total", 0)))


def main():
    with open(os.path.join(DATA_DIR, "stocks.json"), encoding="utf-8") as f:
        stocks = json.load(f)
    res = write_patterns(stocks)
    print(summary_line(res))
    for it in res["items"]:
        if it["group"] == "w":
            print("  W   %-10s %-12s L1 %s · H1 %s · L2 %s · gap %s%% · hold %s · RR %s · %s/%s/%s"
                  % (it["symbol"], it["name"], it["stop"], it["target"], it["points"][2]["p"],
                     it["ratios"].get("gap"), it["ratios"].get("hold"), it.get("rr"),
                     it["points"][0]["t"], it["points"][1]["t"], it["points"][2]["t"]))
        else:
            r = it["ratios"]
            print("  %-7s %-8s %-10s %-12s AB %.2f · BC %.2f · AD %.2f · 목표 %s · 손절 %s · RR %s"
                  % (it["kind"], it["grade"], it["symbol"], it["name"], r["ab"], r["bc"], r["ad"],
                     it["target"], it["stop"], it["rr"]))
    out = os.path.join(DATA_DIR, "patterns.json")
    print("저장: %s (%.1fKB)" % (out, os.path.getsize(out) / 1024))
    return 0


if __name__ == "__main__":
    sys.exit(main())

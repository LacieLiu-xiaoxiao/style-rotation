#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
风格轮动工作台 · 数据更新脚本
创业板50(399673) ÷ 红利低波100(930955) 比值轮动

用法:
  python scripts/update.py            # 抓取最新收盘 → 重算 → 写 data/data.json
  python scripts/update.py --offline  # 不联网，用 data/_cache 里的缓存（本地调试）

数据源:
  红利低波100 (930955): 中证指数官网 index-perf 接口（2016 至今完整）
  创业板50   (399673): 新浪财经日K接口 (datalen=3000, 2014 至今)
  兜底: 东方财富 push2his 日K接口
"""
import json
import math
import os
import sys
import time
import urllib.parse
import urllib.request
from datetime import date, datetime
from zoneinfo import ZoneInfo

CN_TZ = ZoneInfo("Asia/Shanghai")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(ROOT, "data")
CACHE_DIR = os.path.join(DATA_DIR, "_cache")
OUT = os.path.join(DATA_DIR, "data.json")

START = "2016-09-23"
LO, HI = 0.16, 0.28
LADDER = [(0.17, 33333), (0.15, 33333), (0.13, 33333)]
PRINCIPAL = 200000
WEEKLY = 1000
DIV_CYB = 0.006
DIV_DLV = 0.05
CASH_RATE = 0.0376

UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/122.0 Safari/537.36")


def http_get(url, headers=None, retries=3, timeout=20):
    hdr = {"User-Agent": UA, "Accept": "*/*"}
    if headers:
        hdr.update(headers)
    last = None
    for k in range(retries):
        try:
            req = urllib.request.Request(url, headers=hdr)
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return r.read().decode("utf-8", "ignore")
        except Exception as e:  # noqa
            last = e
            time.sleep(1.2 * (k + 1))
    raise last


def fetch_sina_cyb():
    url = ("https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/"
           "CN_MarketData.getKLineData?symbol=sz399673&scale=240&ma=no&datalen=3000")
    txt = http_get(url, {"Referer": "https://finance.sina.com.cn"})
    rows = json.loads(txt)
    return {r["day"]: float(r["close"]) for r in rows if r.get("close")}


def fetch_csindex_dlv():
    q = urllib.parse.urlencode({
        "indexCode": "930955", "startDate": "20160901",
        "endDate": date.today().strftime("%Y%m%d"),
    })
    url = f"https://www.csindex.com.cn/csindex-home/perf/index-perf?{q}"
    d = json.loads(http_get(url))
    out = {}
    for r in d.get("data", []):
        t = str(r["tradeDate"])
        out[f"{t[:4]}-{t[4:6]}-{t[6:8]}"] = float(r["close"])
    return out


def fetch_eastmoney(secid):
    url = ("https://push2his.eastmoney.com/api/qt/stock/kline/get?"
           f"secid={secid}&fields1=f1,f2,f3&fields2=f51,f52,f53&klt=101&fqt=1&beg=20160901&end=20500101")
    d = json.loads(http_get(url, {"Referer": "https://quote.eastmoney.com/"}))
    out = {}
    for line in d["data"]["klines"]:
        p = line.split(",")
        out[p[0]] = float(p[2])
    return out


def load_cache(name):
    p = os.path.join(CACHE_DIR, name)
    if os.path.exists(p):
        with open(p, "r", encoding="utf-8") as f:
            return json.load(f)
    return {}


def save_cache(name, obj):
    os.makedirs(CACHE_DIR, exist_ok=True)
    with open(os.path.join(CACHE_DIR, name), "w", encoding="utf-8") as f:
        json.dump(obj, f)


def load_old_series():
    """从已有 data.json 里继承历史（防止某次数据源临时缺数据）"""
    if not os.path.exists(OUT):
        return set(), {}, {}
    try:
        with open(OUT, "r", encoding="utf-8") as f:
            d = json.load(f)
        s = d["series"]
        return set(s["dates"]), dict(zip(s["dates"], s["cyb"])), dict(zip(s["dates"], s["dlv"]))
    except Exception:
        return set(), {}, {}


def merge(*dicts):
    out = {}
    for d in dicts:
        if d:
            out.update(d)
    return out


# ---------- 统计 ----------

def pct_rank(sorted_vals, x):
    """当前值在样本中的分位（<= 的占比，保留 1 位）"""
    n = len(sorted_vals)
    cnt = 0
    for v in sorted_vals:
        if v <= x:
            cnt += 1
    return round(cnt / n * 100, 1)


def weekly_last_days(dates):
    """每周最后一个交易日"""
    wk = []
    for d in dates:
        y, m, dd = map(int, d.split("-"))
        iso = date(y, m, dd).isocalendar()[:2]
        if wk and wk[-1][0] == iso:
            wk[-1] = (iso, d)
        else:
            wk.append((iso, d))
    return [d for _, d in wk]


def events_of(dates, ratio, week_ends):
    D = dict(zip(dates, ratio))
    # 周线高区上穿 / 低区下穿（交替状态机下的切换日）
    switches_hi, switches_lo = [], []
    state = "cyb"
    for d in week_ends:
        r = D[d]
        if state == "cyb" and r > HI:
            switches_hi.append({"date": d, "ratio": round(r, 4)})
            state = "dlv"
        elif state == "dlv" and r < LO:
            switches_lo.append({"date": d, "ratio": round(r, 4)})
            state = "cyb"
    # 阶梯：日线收盘首次跌破各档位（全部事件）
    ladder = {}
    for lvl, amt in LADDER:
        hits = [dates[i] for i in range(1, len(dates)) if ratio[i] < lvl and ratio[i - 1] >= lvl]
        ladder[str(lvl)] = hits
    # 按“高区切换”切周期，取每轮周期的首次触发
    starts = [dates[0]] + [x["date"] for x in switches_hi]
    ends = [x["date"] for x in switches_hi] + [dates[-1]]
    cycles = []
    for a, b in zip(starts, ends):
        seg = [(d, D[d]) for d in dates if a <= d <= b]
        trig = {}
        for lvl, _ in LADDER:
            t = next((d for d, r in seg if r < lvl), None)
            trig[str(lvl)] = t
        cycles.append({"start": a, "end": b, "triggers": trig})
    return switches_hi, switches_lo, ladder, cycles


# ---------- 回测 ----------

def xirr(flows):
    """flows: [(date_str, amount)]，流入持有为负、期末为正。二分法求年化。"""
    if not flows:
        return None
    t0 = datetime.strptime(flows[0][0], "%Y-%m-%d").date()

    def npv(r):
        s = 0.0
        for d, a in flows:
            t = (datetime.strptime(d, "%Y-%m-%d").date() - t0).days / 365.0
            s += a / ((1.0 + r) ** t)
        return s

    lo, hi = -0.95, 2.0
    f_lo, f_hi = npv(lo), npv(hi)
    if f_lo * f_hi > 0:
        return None
    for _ in range(200):
        mid = (lo + hi) / 2
        f = npv(mid)
        if abs(f) < 1e-6:
            return mid
        if f * f_lo < 0:
            hi = mid
        else:
            lo, f_lo = mid, f
    return (lo + hi) / 2


def run_backtest(dates, cyb, dlv, ratio, week_ends):
    n = len(dates)
    d0 = date.fromisoformat(dates[0])
    days = [(date.fromisoformat(d) - d0).days for d in dates]
    P_cyb = [cyb[i] * (1 + DIV_CYB) ** (days[i] / 365.0) for i in range(n)]
    P_dlv = [dlv[i] * (1 + DIV_DLV) ** (days[i] / 365.0) for i in range(n)]
    P_cash = [(1 + CASH_RATE) ** (days[i] / 365.0) for i in range(n)]
    wset = set(week_ends)

    def simulate(kind):
        # holdings in units of each total-return index
        hold = {"cyb": 0.0, "dlv": 0.0, "cash": 0.0}
        cash_flow = []          # 外部现金流
        invested = 0.0
        units = 0.0             # 用于算单位净值 / 回撤
        nav = 1.0
        peak, mdd = 1.0, 0.0
        switches = 0
        ladder_used = {lvl: False for lvl, _ in LADDER}
        ladder_pool = sum(a for _, a in LADDER)
        in_dlv = False
        entered = False        # 首次<0.16 是否已发生
        flat_done = 0.0
        monthly = []

        def value(i):
            return hold["cyb"] * P_cyb[i] + hold["dlv"] * P_dlv[i] + hold["cash"] * P_cash[i]

        def add_external(i, amt):
            nonlocal invested, units, nav
            hold["cash"] += amt
            cash_flow.append((dates[i], -amt))
            invested += amt
            # 份额按当日净值计入
            units += amt / nav

        # 初始 20 万
        add_external(0, PRINCIPAL)

        # 初始配置
        if kind in ("dca", "high_switch", "low_double"):
            v = hold["cash"]
            hold["cyb"] += v / P_cyb[0]
            hold["cash"] = 0.0
        elif kind in ("ladder20", "mixed"):
            # 现金池：阶梯 10 万 + 摊平 10 万
            pass

        # 为“单点0.16”保留初始现金；其余同

        for i in range(n):
            r = ratio[i]
            d = dates[i]
            is_week = d in wset

            # 1) 阶梯触发（日线收盘跌破）
            if kind in ("ladder20", "mixed"):
                for lvl, amt in LADDER:
                    if (not ladder_used[lvl]) and r < lvl and ladder_pool >= amt - 1e-6:
                        remain = amt
                        use_cash = min(hold["cash"], remain)
                        hold["cash"] -= use_cash
                        remain -= use_cash
                        if remain > 1e-6 and hold["dlv"] * P_dlv[i] > 0:
                            sell_val = min(remain, hold["dlv"] * P_dlv[i])
                            hold["dlv"] -= sell_val / P_dlv[i]
                            remain -= sell_val
                        funded = amt - remain
                        hold["cyb"] += funded / P_cyb[i]
                        ladder_pool -= amt
                        ladder_used[lvl] = True

            # 2) 摊平资金（首次 <0.16 / <0.15）
            if kind == "ladder20":
                if (not entered) and r < LO:
                    amt = PRINCIPAL - sum(a for _, a in LADDER)  # 10.0001 万摊平
                    use_cash = min(hold["cash"], amt)
                    hold["cash"] -= use_cash
                    hold["cyb"] += use_cash / P_cyb[i]
                    entered = True
            elif kind == "mixed":
                if flat_done < 2 and r < LO:
                    amt = 50000
                    use_cash = min(hold["cash"], amt)
                    hold["cash"] -= use_cash
                    hold["cyb"] += use_cash / P_cyb[i]
                    flat_done += 1
                    if flat_done == 1 and r < 0.155:
                        # 0.16 与 0.15 同日击穿：两笔一起打
                        use_cash = min(hold["cash"], 50000)
                        hold["cash"] -= use_cash
                        hold["cyb"] += use_cash / P_cyb[i]
                        flat_done += 1
                elif flat_done == 1 and r < 0.15:
                    use_cash = min(hold["cash"], 50000)
                    hold["cash"] -= use_cash
                    hold["cyb"] += use_cash / P_cyb[i]
                    flat_done += 1
            elif kind == "single_016":
                if (not entered) and r < LO:
                    v = hold["cash"]
                    hold["cyb"] += v / P_cyb[i]
                    hold["cash"] = 0.0
                    entered = True

            # 3) 周线切换
            if is_week:
                total = value(i)
                if kind != "dca":
                    if hold["cyb"] > 1e-9 and r > HI:
                        tradable = hold["cyb"] * P_cyb[i]
                        hold["dlv"] += tradable / P_dlv[i]
                        hold["cyb"] = 0.0
                        in_dlv = True
                        switches += 1
                        ladder_used = {lvl: False for lvl, _ in LADDER}
                        ladder_pool = sum(a for _, a in LADDER)

            # 4) 周定投（按区间：低区买创50并加倍、高区买红利、中间区停投进现金）
            if is_week:
                amt = WEEKLY
                if kind in ("low_double", "ladder20", "mixed") and r < LO:
                    amt += WEEKLY
                add_external(i, amt)
                if kind == "dca" or r < LO:
                    hold["cash"] -= amt
                    hold["cyb"] += amt / P_cyb[i]
                elif r > HI:
                    hold["cash"] -= amt
                    hold["dlv"] += amt / P_dlv[i]
                # 中间区：留在现金（511260 替代）

            # 5) 净值 / 回撤
            total = value(i)
            nav = total / units if units > 0 else 1.0
            if nav > peak:
                peak = nav
            dd = nav / peak - 1.0
            if dd < mdd:
                mdd = dd

            # 月末记录
            if i == n - 1 or dates[i + 1][:7] != dates[i][:7]:
                monthly.append((d, total))

        final = value(n - 1)
        cash_flow.append((dates[-1], final))
        return {
            "invested": round(invested),
            "final": round(final),
            "xirr": round((xirr(cash_flow) or 0) * 100, 2),
            "mdd": round(mdd * 100, 1),
            "switches": switches,
            "monthly": [(d, round(v / 10000, 1)) for d, v in monthly],
        }

    schemes = [
        ("dca", "纯定投（无切换）", "20 万开局买入创业板50，每周 1000 元定投，不做任何切换"),
        ("high_switch", "+ 高区切换", "纯定投基础上，比值周线 > 0.28 全切红利低波100，之后低区只做定投、不整仓切回"),
        ("low_double", "低区加倍 + 切换", "高区切换 + 比值 < 0.16 的周定投翻倍（2000 元）；中间区停投进现金"),
        ("single_016", "单点 0.16 满仓", "20 万现金等到首次 < 0.16 一次性买入，之后靠定投与切换"),
        ("ladder20", "三档阶梯 20 万", "20 万 = 三档阶梯 10 万（0.17/0.15/0.13 各 3.33 万）+ 10 万低区摊平，定投低区加倍"),
        ("mixed", "混合 10+10（推荐）", "20 万 = 10 万阶梯 + 10 万分两笔低区摊平（0.16/0.15 各 5 万），定投低区加倍"),
    ]
    out = []
    for key, name, desc in schemes:
        r = simulate(key)
        out.append({"key": key, "name": name, "desc": desc, **{k: v for k, v in r.items() if k != "monthly"}})
    # 推荐方案 & 基准的月度曲线
    rec = simulate("mixed")
    bench = simulate("dca")
    switches = []
    # 切换记录
    state = "cyb"
    D = dict(zip(dates, ratio))
    for d in week_ends:
        r = D[d]
        if state == "cyb" and r > HI:
            switches.append({"date": d, "ratio": round(r, 4), "to": "dlv"})
            state = "dlv"
        elif state == "dlv" and r < LO:
            switches.append({"date": d, "ratio": round(r, 4), "to": "cyb"})
            state = "cyb"
    return {
        "assumptions": {
            "start": dates[0], "end": dates[-1],
            "principal": PRINCIPAL, "weekly": WEEKLY,
            "div_cyb": DIV_CYB, "div_dlv": DIV_DLV, "cash": CASH_RATE,
            "note": "周频定投（每周最后交易日收盘）、周线收盘确认切换；含股息复投（红利 5.0% / 成长 0.6%）、现金 3.76%；未计交易费用与跟踪误差",
        },
        "schemes": out,
        "nav": {
            "recommended": {"dates": [d for d, _ in rec["monthly"]], "values": [v for _, v in rec["monthly"]]},
            "benchmark": {"dates": [d for d, _ in bench["monthly"]], "values": [v for _, v in bench["monthly"]]},
        },
        "switches": switches,
    }


# ---------- 主流程 ----------

def main():
    offline = "--offline" in sys.argv
    old_dates, old_cyb, old_dlv = load_old_series()

    cyb_fresh, dlv_fresh = {}, {}
    if offline:
        cyb_fresh = load_cache("sina_399673.json")
        dlv_fresh = load_cache("cs_930955.json")
    else:
        try:
            cyb_fresh = fetch_sina_cyb()
            print(f"[ok] sina 399673: {len(cyb_fresh)} rows")
        except Exception as e:
            print(f"[warn] sina failed: {e}")
        try:
            dlv_fresh = fetch_csindex_dlv()
            print(f"[ok] csindex 930955: {len(dlv_fresh)} rows")
        except Exception as e:
            print(f"[warn] csindex failed: {e}")
        if not cyb_fresh:
            try:
                cyb_fresh = fetch_eastmoney("0.399673")
                print(f"[ok] eastmoney 399673: {len(cyb_fresh)} rows")
            except Exception as e:
                print(f"[warn] eastmoney 399673 failed: {e}")
        if not dlv_fresh:
            try:
                dlv_fresh = fetch_eastmoney("2.930955")
                print(f"[ok] eastmoney 930955: {len(dlv_fresh)} rows")
            except Exception as e:
                print(f"[warn] eastmoney 930955 failed: {e}")

    cyb = merge(old_cyb, cyb_fresh)
    dlv = merge(old_dlv, dlv_fresh)
    dates = sorted(d for d in (set(cyb) & set(dlv)) if d >= START)
    if len(dates) < 100:
        print("!! not enough data, abort")
        sys.exit(1)
    if not offline:
        save_cache("sina_399673.json", cyb)
        save_cache("cs_930955.json", dlv)

    C = [cyb[d] for d in dates]
    L = [dlv[d] for d in dates]
    R = [C[i] / L[i] for i in range(len(dates))]
    n = len(dates)

    # 最新信号
    last, prev = n - 1, n - 2
    ratio = R[last]
    zone = "lo" if ratio < LO else ("hi" if ratio > HI else "mid")
    pct1500 = pct_rank(sorted(R[-1500:]), ratio)

    # 十年统计
    week_ends = weekly_last_days(dates)
    D = dict(zip(dates, R))
    wvals = [D[d] for d in week_ends]
    stats = {
        "days": n, "weeks": len(wvals),
        "mean": round(sum(R) / n, 4),
        "median": round(sorted(R)[n // 2], 4),
        "min": round(min(R), 4), "min_date": dates[R.index(min(R))],
        "max": round(max(R), 4), "max_date": dates[R.index(max(R))],
        "pct1500": pct1500,
        "zone_share": {
            "lo": round(sum(1 for v in wvals if v < LO) / len(wvals) * 100, 1),
            "mid": round(sum(1 for v in wvals if LO <= v <= HI) / len(wvals) * 100, 1),
            "hi": round(sum(1 for v in wvals if v > HI) / len(wvals) * 100, 1),
        },
    }

    # 事件（周线切换 & 阶梯）
    d = dict(zip(dates, R))
    sw_hi, sw_lo, ladder_hits, cycles = events_of(dates, R, week_ends)
    ladder = []
    for lvl, amt in LADDER:
        hits = ladder_hits[str(lvl)]
        # 本轮（最后一个周期）是否已触发；上一轮首次触发日
        cur_cycle = cycles[-1]["triggers"][str(lvl)] if cycles else None
        prev_cycle = cycles[-2]["triggers"][str(lvl)] if len(cycles) >= 2 else None
        ladder.append({
            "level": lvl, "amount": amt,
            "last_trigger": hits[-1] if hits else None,
            "prev_trigger": prev_cycle,
            "current_trigger": cur_cycle,
            "triggers": len(hits),
            "need": round((lvl / ratio - 1) * 100, 1),
        })

    # 回测
    bt = run_backtest(dates, C, L, R, week_ends)

    payload = {
        "meta": {
            "data_date": dates[-1],
            "generated_at": datetime.now(CN_TZ).strftime("%Y-%m-%d %H:%M"),
            "source": "红利低波100(930955) 中证指数官网 · 创业板50(399673) 新浪财经日K",
            "params": {
                "lo": LO, "hi": HI, "start": START,
                "principal": PRINCIPAL, "weekly": 1190, "weekly_low": 2380,
                "ladder": [{"level": lv, "amount": am} for lv, am in LADDER],
            },
        },
        "latest": {
            "date": dates[-1],
            "cyb": round(C[last], 2), "cyb_chg": round((C[last] / C[prev] - 1) * 100, 2),
            "dlv": round(L[last], 2), "dlv_chg": round((L[last] / L[prev] - 1) * 100, 2),
            "ratio": round(ratio, 4),
            "ratio_chg": round((R[last] / R[prev] - 1) * 100, 2),
            "zone": zone,
            "pct1500": pct1500,
            "to_lo": round((LO / ratio - 1) * 100, 1),
            "to_hi": round((HI / ratio - 1) * 100, 1),
            "ladder": ladder,
        },
        "stats": stats,
        "events": {"high": sw_hi, "low": sw_lo, "ladder": ladder, "cycles": cycles},
        "series": {
            "dates": dates,
            "cyb": [round(v, 2) for v in C],
            "dlv": [round(v, 2) for v in L],
            "ratio": [round(v, 4) for v in R],
        },
        "backtest": bt,
    }

    # 数据没变则不重写文件（避免历史点位 ±0.01 的修订造成无意义提交）
    old = None
    if os.path.exists(OUT):
        try:
            with open(OUT, "r", encoding="utf-8") as f:
                old = json.load(f)
        except Exception:
            old = None
    unchanged = False
    if old is not None:
        ol = old.get("latest", {})
        nl = payload["latest"]
        if (old.get("meta", {}).get("data_date") == payload["meta"].get("data_date")
                and ol.get("ratio") == nl.get("ratio")
                and ol.get("cyb") == nl.get("cyb")
                and ol.get("dlv") == nl.get("dlv")):
            unchanged = True
            payload["meta"]["generated_at"] = old.get("meta", {}).get("generated_at",
                                                               payload["meta"]["generated_at"])

    if unchanged:
        print("[skip] 数据无实质变化，保留原文件")
    else:
        os.makedirs(DATA_DIR, exist_ok=True)
        with open(OUT, "w", encoding="utf-8") as f:
            json.dump(payload, f, ensure_ascii=False)
    print(f"[done] {dates[-1]} ratio={ratio:.4f} zone={zone} "
          f"pct1500={pct1500} days={n} weeks={len(week_ends)}")
    for s in bt["schemes"]:
        print(f"  {s['name']}: 投入 {s['invested']/1e4:.1f}万 期末 {s['final']/1e4:.1f}万 "
              f"XIRR {s['xirr']}% MDD {s['mdd']}% 切换 {s['switches']}")


if __name__ == "__main__":
    main()

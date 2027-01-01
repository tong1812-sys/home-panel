#!/usr/bin/env python3
"""抓 site/config.json 的財經項目，寫入 site/data/finance.json。只用標準函式庫，不需要金鑰。

type "yahoo"     直接使用該代號的價格。
type "gold_qian" 國際金價（美元／盎司）換算成台幣／錢。1 盎司 = 31.1034768 公克，1 錢 = 3.75 公克。
"""
import functools, json, pathlib, sys, time, urllib.parse, urllib.request
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

SITE = pathlib.Path(__file__).resolve().parent.parent / "site"
OUT = SITE / "data" / "finance.json"
NEXT_DAY_SHIFT = {"GC=F": timedelta(hours=6)}  # 黃金期貨在紐約 18:00 就算隔天


def parse(symbol, res):
    """回傳 (現價, 前一交易日收盤, 報價時間秒)。"""
    m = res["meta"]
    tz, t = ZoneInfo(m["exchangeTimezoneName"]), m["regularMarketTime"]
    day = (datetime.fromtimestamp(t, tz) + NEXT_DAY_SHIFT.get(symbol, timedelta())).date()
    closes = [c for ts, c in zip(res["timestamp"], res["indicators"]["quote"][0]["close"])
              if c is not None and datetime.fromtimestamp(ts, tz).date() < day]
    return float(m["regularMarketPrice"]), float(closes[-1]), t


@functools.lru_cache(maxsize=None)
def yahoo(symbol):
    url = ("https://query1.finance.yahoo.com/v8/finance/chart/"
           + urllib.parse.quote(symbol, safe="") + "?range=10d&interval=1d")
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=20) as r:
        return parse(symbol, json.load(r)["chart"]["result"][0])


def quote(item):
    if item["type"] == "gold_qian":
        (g, g0, t), (fx, fx0, _) = yahoo("GC=F"), yahoo("TWD=X")
        k = 3.75 / 31.1034768
        price, prev = g * fx * k, g0 * fx0 * k
    else:
        price, prev, t = yahoo(item["symbol"])
        price, prev = price * item.get("times", 1), prev * item.get("times", 1)
    return {"id": item["id"], "price": round(price, 6), "prev": round(prev, 6), "time": t * 1000}


def main():
    config = json.loads((SITE / "config.json").read_text("utf-8"))["finance"]
    try:
        before = json.loads(OUT.read_text("utf-8"))
    except (OSError, ValueError):
        before = {"items": [], "updated": 0}
    old = {i["id"]: i for i in before["items"]}
    items, ok = [], 0
    for c in config:
        try:
            items.append(quote(c))
            ok += 1
        except Exception as e:  # 單一來源失敗時保留上次真實報價並標記，不補假數字
            print(f"{c['id']}: {type(e).__name__}: {e}", file=sys.stderr)
            items.append({**old.get(c["id"], {"id": c["id"]}), "failed": True})
    updated = int(time.time() * 1000) if ok else before["updated"]
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({"updated": updated, "items": items}), "utf-8")
    print(f"{ok}/{len(config)} 成功")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())

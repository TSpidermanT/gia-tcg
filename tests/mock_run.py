"""Chạy thử bộ thu thập với dữ liệu giả lập (không cần mạng). Tạo 2 ngày dữ liệu để có % biến động."""
import json
import random
import shutil
import sys
import types
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "collector"))
import collect  # noqa: E402

random.seed(7)
DAY = {"n": 0}

SETS = {
    3: [(24688, "ME05: Pitch Black"), (23651, "SV: Surging Sparks"), (23237, "SV: Scarlet & Violet 151")],
    85: [(24791, "M6: Storm Emeralda"), (24721, "M6a: MEGA Expansion 30th Celebration"), (24711, "M5: Abyss Eye"), (23900, "SV8: Super Electric Breaker")],
}
CARDS = {
    24688: [("Mega Darkrai ex", "116/84", "Special Illustration Rare", 62), ("Mega Zeraora ex", "114/84", "Special Illustration Rare", 48), ("Slowbro", "90/84", "Illustration Rare", 12)],
    23651: [("Pikachu ex", "238/191", "Special Illustration Rare", 265), ("Latias ex", "239/191", "Special Illustration Rare", 70)],
    23237: [("Mew ex", "205/165", "Special Illustration Rare", 39), ("Charizard ex", "199/165", "Special Illustration Rare", 120)],
    24791: [("Mega Rayquaza ex", "120/113", "Mega Ultra Rare", 640), ("Mega Emboar ex", "104/113", "Special Art Rare", 25)],
    24721: [("Pikachu ex", "207/187", "Futuristic Rare", 410), ("Mewtwo ex", "205/187", "Futuristic Rare", 180)],
    24711: [("Mega Darkrai ex", "093/081", "Mega Ultra Rare", 210), ("Umbreon ex", "089/081", "Special Art Rare", 95)],
    23900: [("Pikachu ex", "132/106", "Special Art Rare", 132), ("Iono's Bellibolt ex", "118/106", "Special Art Rare", 18)],
}
BOXES = {24688: (692939, "Pitch Black Booster Box", 175.95), 24791: (709110, "Storm Emeralda Booster Box", 69.89),
         24721: (718620, "MEGA Expansion 30th Celebration Booster Box", 137.72), 24711: (695112, "Abyss Eye Booster Box", 73.2),
         23651: (565606, "Surging Sparks Booster Box", 158.0), 23237: (502000, "Scarlet & Violet 151 Booster Bundle", 52.0),
         23900: (589000, "Super Electric Breaker Booster Box", 88.0)}


def products(gid):
    res = [{"productId": gid * 10 + i, "name": f"{n} - {num}", "cleanName": n, "url": "https://www.tcgplayer.com/product/x",
            "extendedData": [{"name": "Number", "value": num}, {"name": "Rarity", "value": r}]} for i, (n, num, r, _) in enumerate(CARDS[gid])]
    pid, name, _ = BOXES[gid]
    res.append({"productId": pid, "name": name, "cleanName": name, "url": "https://www.tcgplayer.com/product/y", "extendedData": [{"name": "Description", "value": "box"}]})
    return res


def prices(gid):
    rows = []
    for i, (_, _, _, base) in enumerate(CARDS[gid]):
        f = 1 + (random.uniform(-0.15, 0.25) if DAY["n"] else 0)
        rows.append({"productId": gid * 10 + i, "marketPrice": round(base * f, 2), "lowPrice": round(base * f * 0.9, 2), "subTypeName": "Holofoil"})
    pid, _, base = BOXES[gid]
    f = 1 + (random.uniform(-0.1, 0.15) if DAY["n"] else 0)
    rows.append({"productId": pid, "marketPrice": round(base * f, 2), "lowPrice": round(base * f * 0.92, 2), "subTypeName": "Normal"})
    return rows


PC_HTML = """<html><head><title>Pikachu ex #132 Prices | Pokemon Japanese Super Electric Breaker</title></head><body>
<table id="price_data"><tr>
<td id="used_price"><span class="price js-price">$132.40</span></td>
<td id="complete_price"><span class="price js-price">$150.00</span></td>
<td id="new_price"><span class="price js-price">$171.00</span></td>
<td id="graded_price"><span class="price js-price">$205.50</span></td>
<td id="box_only_price"><span class="price js-price">$260.00</span></td>
<td id="manual_only_price"><span class="price js-price">$530.00</span></td></tr></table>
<div class="completed-auctions-used"><table>
<tr><td class="date">2026-12-18</td><td class="title">x</td><td class="numeric"><span class="js-price">$139.00</span></td></tr>
<tr><td class="date">2026-12-17</td><td class="title">x</td><td class="numeric"><span class="js-price">$131.00</span></td></tr>
<tr><td class="date">2026-12-15</td><td class="title">x</td><td class="numeric"><span class="js-price">$128.50</span></td></tr></table></div>
<div class="completed-auctions-manual-only"><table>
<tr><td class="date">2026-12-17</td><td class="numeric"><span class="js-price">$545.00</span></td></tr>
<tr><td class="date">2026-12-12</td><td class="numeric"><span class="js-price">$520.00</span></td></tr>
<tr><td class="date">2026-12-02</td><td class="numeric"><span class="js-price">$510.00</span></td></tr></table></div>
<div class="completed-auctions-graded"><table>
<tr><td class="date">2026-12-16</td><td class="numeric"><span class="js-price">$198.00</span></td></tr></table></div>
<div class="completed-auctions-new"><table>
<tr><td class="date">2026-12-06</td><td class="numeric"><span class="js-price">$168.00</span></td></tr></table></div>
</body></html>"""


def fake_get(self, url, *, as_json=True, params=None, **kw):
    if "er-api" in url:
        return {"rates": {"VND": 26034.17, "JPY": 162.11}, "time_last_update_utc": "Thu, 17 Dec 2026 00:02:32 +0000"}
    if "tcgcsv" in url:
        parts = url.rstrip("/").split("/")
        if parts[-1] == "groups":
            cat = int(parts[-2])
            return {"results": [{"groupId": g, "name": n} for g, n in SETS[cat]]}
        gid = int(parts[-2])
        return {"results": products(gid) if parts[-1] == "products" else prices(gid)}
    if "pricecharting" in url:
        q = (params or {}).get("q", "")
        r = types.SimpleNamespace(url="https://www.pricecharting.com/game/pokemon-japanese-super-electric-breaker/pikachu-ex-132",
                                  text=PC_HTML if "132" in q or "/game/" in url else "<html>no</html>")
        if "132" not in q and "/game/" not in url:
            r.url = "https://www.pricecharting.com/search-products"
        return r
    if "bulbashop" in url:
        if (params or {}).get("page", 1) > 1:
            return []
        def p(name, price, reg, stock=True):
            return {"name": name, "permalink": "https://bulbashop.com/cua-hang/" + collect.norm(name).replace(" ", "-")[:40],
                    "prices": {"price": str(price), "regular_price": str(reg), "currency_code": "VND", "currency_minor_unit": 0},
                    "is_in_stock": stock, "images": [{"src": "https://bulbashop.com/x.webp"}]}
        return [p("30th Celebration (M6a) – Booster Box (20 packs) 2026 – Hộp thẻ bài Pokemon TCG chính hãng (Tiếng Nhật JPN)", 4750000, 6350000),
                p("STORM EMERALDA (m6) – Mega Evolution Booster Box (30 packs) 2026 – Hộp thẻ bài Pokemon TCG chính hãng (Tiếng Nhật JPN)", 3650000, 4800000),
                p("Abyss Eye (m5) – Mega Evolution Booster Box (30 packs) 2026 – Hộp thẻ bài Pokemon TCG chính hãng (Tiếng Nhật JPN)", 3400000, 4850000),
                p("PITCH BLACK – Mega Evolution Booster Box (36 Packs) 2026 – Hộp thẻ bài Pokemon TCG chính hãng (Tiếng Anh ENG)", 7650000, 8150000),
                p("Black Bolt (CSV10.5C) Slim Booster Box (15 packs) 2026 – Hộp thẻ bài Pokemon TCG chính hãng (Tiếng Trung CHN)", 1050000, 1280000)]
    if "nshop" in url:
        raise RuntimeError("HTTP 404")
    if "wafuu" in url:
        if (params or {}).get("page", 1) > 1:
            return {"products": []}
        return {"products": [{"title": "Pokemon Card Game MEGA Expansion Pack Storm Emeralda Booster Box Japanese", "handle": "storm-emeralda-box",
                              "variants": [{"price": "13800", "available": True}], "images": [{"src": "https://cdn.shopify.com/x.jpg"}]}]}
    raise RuntimeError("unexpected " + url)


collect.Http.get = fake_get
collect.time.sleep = lambda s: None
out = ROOT / "tests" / "out"
shutil.rmtree(out, ignore_errors=True)
sys.argv = ["collect", "--prev", str(out / "day0"), "--out", str(out / "day0")]
collect.main()
DAY["n"] = 1
import datetime as dt  # noqa: E402
# giả lập ngày hôm sau: đổi ngày trong lịch sử ngày 0 thành hôm qua
for f in (out / "day0" / "hist").rglob("*.json"):
    d = json.loads(f.read_text())
    d["d"] = [(dt.date.fromisoformat(x) - dt.timedelta(days=1)).isoformat() for x in d["d"]]
    f.write_text(json.dumps(d))
sys.argv = ["collect", "--prev", str(out / "day0"), "--out", str(out / "day1")]
collect.main()
print(json.dumps(json.loads((out / "day1" / "movers.json").read_text())["jp"]["all"], ensure_ascii=False)[:600])
print(json.dumps(json.loads((out / "day1" / "shops.json").read_text())["prices"], ensure_ascii=False)[:900])
print(json.dumps(json.loads((out / "day1" / "psa.json").read_text()), ensure_ascii=False)[:900])

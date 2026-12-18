#!/usr/bin/env python3
"""Bộ thu thập giá Pokémon TCG – chạy mỗi ngày trên GitHub Actions.

Nguồn:
  * TCGCSV (bản sao miễn phí của dữ liệu TCGplayer): giá thị trường thẻ + box, bản Anh (3) và Nhật (85)
  * open.er-api.com: tỷ giá USD/JPY -> VND
  * PriceCharting (trang công khai, đọc chậm, số lượng nhỏ): giá PSA 8/9/10 và các giao dịch gần nhất
  * Shop: WooCommerce (BulbaShop...), Shopify (Wafuu...) theo config/shops.json

Kết quả ghi vào thư mục --out (mặc định site/data) để app đọc.
"""
import argparse
import datetime as dt
import json
import os
import re
import statistics
import sys
import time
import unicodedata
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parent.parent
CONFIG = ROOT / "config"
UA = "GiaTCG/1.1 (personal non-commercial price tracker; +https://github.com/TSpidermanT/gia-tcg)"
LANGS = {"en": 3, "jp": 85}
CATALOG_MIN_USD = 1.0      # chỉ đưa vào app sản phẩm có giá thị trường từ $1
MOVER_MIN_USD = 5.0        # top biến động chỉ xét sản phẩm từ $5 trở lên (lọc rác)
HIST_DAYS = 365            # giữ lịch sử giá 1 năm
HIST_SHARDS = 50
PC_MAX_TARGETS = 220       # số sản phẩm tối đa đọc PriceCharting mỗi ngày
PC_DELAY = 1.6             # giây nghỉ giữa 2 lần đọc PriceCharting

LOG = []


def log(msg):
    line = f"[{dt.datetime.now(dt.timezone.utc).strftime('%H:%M:%S')}] {msg}"
    print(line, flush=True)
    LOG.append(line)


class Http:
    def __init__(self, delay=0.35):
        self.s = requests.Session()
        self.s.headers.update({"User-Agent": UA, "Accept-Language": "en,vi;q=0.8"})
        self.delay = delay

    def get(self, url, *, as_json=True, tries=3, timeout=30, **kw):
        last = None
        for i in range(tries):
            try:
                r = self.s.get(url, timeout=timeout, **kw)
                if r.status_code in (401, 429) and i < tries - 1:
                    # máy chủ báo đang gọi quá nhanh -> nghỉ lâu rồi thử lại
                    last = requests.HTTPError(f"HTTP {r.status_code}")
                    time.sleep(30 * (i + 1))
                    continue
                if r.status_code == 403:
                    raise RuntimeError(f"Không đọc được {url}: 403 Forbidden (trang chặn máy chủ tự động)")
                if r.status_code >= 500:
                    raise requests.HTTPError(f"HTTP {r.status_code}")
                r.raise_for_status()
                time.sleep(self.delay)
                return r.json() if as_json else r
            except Exception as e:  # noqa: BLE001
                last = e
                time.sleep(2 * (i + 1))
        raise RuntimeError(f"Không đọc được {url}: {last}")


# ---------------------------------------------------------------- tiện ích
def norm(text):
    text = unicodedata.normalize("NFKD", text or "").encode("ascii", "ignore").decode()
    text = text.lower().replace("&#8211;", " ").replace("&amp;", " ")
    return re.sub(r"[^a-z0-9]+", " ", text).strip()


def tokens(text):
    return set(norm(text).split())


def load_json(path, default):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except Exception:  # noqa: BLE001
        return default


def write_json(path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))


def set_label(group_name):
    """'M6: Storm Emeralda' -> 'Storm Emeralda'"""
    return re.sub(r"^[A-Za-z0-9.\- ]{1,8}:\s*", "", group_name or "").strip()


# ---------------------------------------------------------------- tỷ giá
def fetch_fx(http):
    d = http.get("https://open.er-api.com/v6/latest/USD")
    vnd, jpy = d["rates"]["VND"], d["rates"]["JPY"]
    return {"USD": round(vnd, 2), "JPY": round(vnd / jpy, 4), "at": d.get("time_last_update_utc")}


# ---------------------------------------------------------------- TCGCSV
def pick_price(rows):
    """Một sản phẩm có thể có nhiều loại (Normal, Holofoil...). Lấy loại có giá thị trường cao nhất."""
    best = None
    for r in rows:
        m = r.get("marketPrice")
        if m is None:
            continue
        if best is None or m > best["marketPrice"]:
            best = r
    return best


def fetch_tcg(http, lang, cat):
    groups = http.get(f"https://tcgcsv.com/tcgplayer/{cat}/groups")["results"]
    log(f"TCGCSV {lang}: {len(groups)} bộ bài")
    items = {}
    for g in groups:
        gid, gname = g["groupId"], g.get("name", "")
        try:
            prods = http.get(f"https://tcgcsv.com/tcgplayer/{cat}/{gid}/products")["results"]
            prices = http.get(f"https://tcgcsv.com/tcgplayer/{cat}/{gid}/prices")["results"]
        except Exception as e:  # noqa: BLE001
            log(f"  bỏ qua bộ {gname}: {e}")
            continue
        by_pid = {}
        for p in prices:
            by_pid.setdefault(p["productId"], []).append(p)
        for p in prods:
            pr = pick_price(by_pid.get(p["productId"], []))
            if not pr:
                continue
            ext = {e.get("name"): e.get("value") for e in (p.get("extendedData") or [])}
            num = ext.get("Number") or ""
            items[p["productId"]] = {
                "id": p["productId"],
                "n": p.get("cleanName") or p.get("name"),
                "s": set_label(gname),
                "num": num,
                "r": ext.get("Rarity") or "",
                "k": "card" if num else "box",
                "m": round(pr["marketPrice"], 2),
                "lo": round(pr["lowPrice"], 2) if pr.get("lowPrice") is not None else None,
                "url": p.get("url") or "",
            }
    log(f"TCGCSV {lang}: {len(items)} sản phẩm có giá")
    return items


# ---------------------------------------------------------------- lịch sử
def shard_of(pid):
    return int(pid) % HIST_SHARDS


def update_history(prev_dir, out_dir, lang, items, today):
    """Lịch sử chia thành nhiều file nhỏ để app chỉ tải phần cần xem."""
    yesterday = {}
    for sh in range(HIST_SHARDS):
        old = load_json(prev_dir / "hist" / lang / f"{sh}.json", {"d": [], "p": {}}) if prev_dir else {"d": [], "p": {}}
        dates = list(old.get("d", []))
        prices = old.get("p", {})
        if dates and dates[-1] == today:  # chạy lại trong cùng ngày: ghi đè cột hôm nay
            dates = dates[:-1]
            prices = {k: v[:-1] for k, v in prices.items()}
        for k, v in prices.items():  # giá gần nhất trước hôm nay
            last = next((x for x in reversed(v) if x is not None), None)
            if last is not None:
                yesterday[int(k)] = last
        dates.append(today)
        new = {}
        mine = {pid: it for pid, it in items.items() if shard_of(pid) == sh and it["m"] >= CATALOG_MIN_USD}
        for pid, it in mine.items():
            arr = list(prices.get(str(pid), [None] * (len(dates) - 1)))
            arr = ([None] * (len(dates) - 1 - len(arr)) + arr)[-(len(dates) - 1):] if len(dates) > 1 else []
            arr.append(it["m"])
            new[str(pid)] = arr
        if len(dates) > HIST_DAYS:
            cut = len(dates) - HIST_DAYS
            dates = dates[cut:]
            new = {k: v[cut:] for k, v in new.items()}
        write_json(out_dir / "hist" / lang / f"{sh}.json", {"d": dates, "p": new})
    return yesterday


def compute_movers(items, yesterday):
    res = {}
    rows = []
    for pid, it in items.items():
        prev = yesterday.get(pid)
        if not prev or prev < MOVER_MIN_USD or it["m"] < MOVER_MIN_USD:
            continue
        rows.append(dict(it, prev=prev, chg=round((it["m"] - prev) / prev * 100, 2)))
    for cat in ("all", "card", "box"):
        pool = [r for r in rows if cat == "all" or r["k"] == cat]
        up = sorted([r for r in pool if r["chg"] > 0], key=lambda r: -r["chg"])[:5]
        down = sorted([r for r in pool if r["chg"] < 0], key=lambda r: r["chg"])[:5]
        res[cat] = {"up": up, "down": down}
    return res


# ---------------------------------------------------------------- PriceCharting
PC_IDS = {"used_price": "raw", "complete_price": "g7", "new_price": "g8", "graded_price": "g9",
          "box_only_price": "g95", "manual_only_price": "psa10"}
PC_SALES = {"used": "raw", "cib": "g7", "new": "g8", "graded": "g9", "box-only": "g95", "manual-only": "psa10"}
MONEY = r"\$\s*([0-9][0-9,]*\.?[0-9]*)"


def money(s):
    return float(s.replace(",", ""))


def parse_pc(html):
    out = {"g": {}, "s": {}}
    for el, key in PC_IDS.items():
        m = re.search(r'id="%s"[\s\S]{0,400}?%s' % (el, MONEY), html)
        if m:
            out["g"][key] = money(m.group(1))
    for cls, key in PC_SALES.items():
        start = html.find(f"completed-auctions-{cls}")
        if start < 0:
            continue
        nxt = html.find("completed-auctions-", start + 25)
        block = html[start: nxt if nxt > 0 else start + 60000]
        sales = []
        for row in re.split(r"<tr", block)[1:]:
            d = re.search(r"(20\d\d-\d\d-\d\d)", row)
            p = re.search(r'js-price[^>]*>\s*' + MONEY, row) or re.search(MONEY, row)
            if d and p:
                sales.append([d.group(1), money(p.group(1))])
        if sales:
            out["s"][key] = sales[:12]
    title = re.search(r"<title>([^<]+)</title>", html)
    out["title"] = title.group(1).strip() if title else ""
    return out


def summarize_sales(sales, today):
    """Giá thị trường = trung vị giao dịch 7 ngày (>=3 giao dịch), nếu không đủ thì 30 ngày."""
    if not sales:
        return None
    t = dt.date.fromisoformat(today)
    def within(days):
        return [p for d, p in sales if (t - dt.date.fromisoformat(d)).days <= days]
    for days in (7, 30):
        w = within(days)
        if len(w) >= 3:
            return {"last": sales[0], "med": round(statistics.median(w), 2), "n": len(w), "win": days}
    w = within(90)
    return {"last": sales[0], "med": round(statistics.median(w), 2) if w else None, "n": len(w), "win": 90}


def pc_query(it, lang):
    name = re.sub(r"\s*-\s*\d+/\d+\s*$", "", it["n"])
    num = (it.get("num") or "").split("/")[0].lstrip("0")
    q = f"{name} {num} {it['s']}" + (" japanese" if lang == "jp" else "")
    return re.sub(r"\s+", " ", q).strip()


def fetch_pc_one(http, it, lang, override_url=None):
    if override_url:
        r = http.get(override_url, as_json=False, timeout=40)
    else:
        r = http.get("https://www.pricecharting.com/search-products",
                     params={"type": "prices", "q": pc_query(it, lang)}, as_json=False, timeout=40)
        if "/game/" not in r.url:
            m = re.search(r'href="(/game/[^"#?]+)"', r.text)
            if not m:
                return None
            r = http.get("https://www.pricecharting.com" + m.group(1), as_json=False, timeout=40)
    data = parse_pc(r.text)
    num = (it.get("num") or "").split("/")[0].lstrip("0")
    if it["k"] == "card" and num and f"#{num}" not in data["title"] and f" {num}" not in data["title"]:
        return None  # trang tìm được không đúng số thẻ -> bỏ, tránh ghép sai
    data["url"] = r.url
    return data


def collect_pc(http, catalogs, movers, tracked_lines, prev_pc, overrides, today):
    targets = []
    seen = set()
    def add(lang, pid):
        key = f"{lang}:{pid}"
        if key not in seen and pid in catalogs[lang]:
            seen.add(key)
            targets.append((lang, pid))
    for line in tracked_lines:  # 1. danh sách anh tự thêm (config/tracked.txt)
        m = re.match(r"\s*(jp|en)\s*[:\s]\s*(\d+)", line)
        if m:
            add(m.group(1), int(m.group(2)))
    for lang in LANGS:          # 2. các sản phẩm đang nằm trong top biến động
        for cat in movers[lang].values():
            for r in cat["up"] + cat["down"]:
                add(lang, r["id"])
    for lang in LANGS:          # 3. thẻ đắt nhất mỗi bản
        top = sorted((it for it in catalogs[lang].values() if it["k"] == "card"), key=lambda x: -x["m"])
        for it in top[:60]:
            add(lang, it["id"])
    targets = targets[:PC_MAX_TARGETS]
    log(f"PriceCharting: {len(targets)} sản phẩm cần đọc")
    pc_http = Http(delay=PC_DELAY)
    out, ok, fail = {}, 0, 0
    for lang, pid in targets:
        key = f"{lang}:{pid}"
        it = catalogs[lang][pid]
        last_err = ""
        try:
            data = fetch_pc_one(pc_http, it, lang, overrides.get(key))
        except Exception as e:  # noqa: BLE001
            data = None
            last_err = str(e)
            if fail < 5:
                log(f"  PriceCharting lỗi {key}: {e}")
        if not data:
            fail += 1
            if key in prev_pc:
                out[key] = dict(prev_pc[key], stale=True)
            if ok == 0 and (fail >= 25 or ("403" in last_err and fail >= 2)):
                log("  PriceCharting đang chặn máy chủ GitHub, dừng sớm và giữ dữ liệu cũ")
                break
            continue
        ok += 1
        entry = {"url": data["url"], "g": data["g"], "at": today, "x": {}}
        for grade, sales in data["s"].items():
            entry["x"][grade] = {"sales": sales[:8], **(summarize_sales(sales, today) or {})}
        out[key] = entry
    for k, v in prev_pc.items():
        out.setdefault(k, dict(v, stale=True))
    log(f"PriceCharting: đọc được {ok}, không đọc được {fail}")
    return out


# ---------------------------------------------------------------- shop
def first_img(images):
    if not images:
        return None
    im = images[0]
    return im.get("src") if isinstance(im, dict) else im


def shop_listings(http, shop):
    t, base = shop.get("type"), shop.get("url", "").rstrip("/")
    if t == "auto":
        for t2 in ("shopify", "woocommerce"):
            try:
                rows = shop_listings(http, dict(shop, type=t2))
                if rows:
                    return rows
            except Exception:  # noqa: BLE001
                pass
        raise RuntimeError("không nhận diện được nền tảng web (không phải Shopify/WooCommerce)")
    rows = []
    if t == "woocommerce":
        for page in range(1, 21):
            data = http.get(f"{base}/wp-json/wc/store/v1/products",
                            params={"per_page": 100, "page": page, "search": shop.get("search", "pokemon")})
            if not data:
                break
            for p in data:
                pr = p.get("prices") or {}
                unit = 10 ** int(pr.get("currency_minor_unit") or 0)
                if not pr.get("price"):
                    continue
                rows.append({"name": re.sub(r"<[^>]+>", "", p.get("name", "")), "price": int(pr["price"]) / unit,
                             "regular": int(pr.get("regular_price") or pr["price"]) / unit,
                             "cur": pr.get("currency_code", shop.get("currency", "VND")),
                             "url": p.get("permalink"), "stock": bool(p.get("is_in_stock")),
                             "img": (p.get("images") or [{}])[0].get("src")})
            if len(data) < 100:
                break
    elif t == "shopify":
        coll = shop.get("collection")
        path = f"/collections/{coll}/products.json" if coll else "/products.json"
        for page in range(1, 41):
            data = http.get(f"{base}{path}", params={"limit": 250, "page": page}).get("products", [])
            if not data:
                break
            for p in data:
                # Shopify/Haravan dùng title/handle; Bizweb (Sapo) dùng name/alias
                title = p.get("title") or p.get("name") or ""
                handle = p.get("handle") or p.get("alias") or ""
                tags = p.get("tags") or []
                if isinstance(tags, str):
                    tags = [tags]
                blob = " ".join([title, p.get("vendor") or "", p.get("product_type") or ""] + list(tags))
                if "pokemon" not in norm(blob):
                    continue
                v = (p.get("variants") or [{}])[0]
                rows.append({"name": title, "price": float(v.get("price") or 0),
                             "regular": float(v.get("compare_at_price") or v.get("price") or 0),
                             "cur": shop.get("currency", "VND"), "url": f"{base}/products/{handle}" if p.get("handle") else f"{base}/{handle}",
                             "stock": bool(v.get("available", True)),
                             "img": first_img(p.get("images"))})
    else:
        return []
    return rows


TYPE_WORDS = [("elite trainer box", "etb"), ("etb", "etb"), ("booster bundle", "bundle"),
              ("booster box", "box"), ("booster display", "box"), ("expansion box", "box"),
              ("enhanced expansion", "box"), ("high class pack", "box"), ("booster pack", "pack"), ("goi le", "pack")]
GENERIC = {"mega", "expansion", "pack", "scarlet", "violet", "sword", "shield", "enhanced", "high", "class",
           "special", "set", "the", "and", "sv", "ex", "evolution", "pokemon", "card", "of", "s", "m", "jp"}


def kind_of(text):
    t = norm(text)
    if "box" in t and ("goi le" in t or "single pack" in t):
        return "pack"
    for w, k in TYPE_WORDS:
        if w in t:
            return k
    return None


def lang_of(text, default=None):
    t = " " + norm(text) + " "
    if any(w in t for w in (" tieng nhat ", " japanese ", " jpn ", " jp ")):
        return "jp"
    if any(w in t for w in (" tieng anh ", " english ", " eng ")):
        return "en"
    if any(w in t for w in (" tieng trung ", " chn ", " chinese ", " korean ", " tieng han ")):
        return "other"
    return default


def build_matcher(catalogs):
    index = {}
    for lang, items in catalogs.items():
        lst = []
        for it in items.values():
            if it["k"] != "box":
                continue
            k = kind_of(it["n"])
            if not k or k == "pack":
                continue
            st = tokens(it["s"]) - GENERIC
            if st:
                lst.append((st, k, it))
        index[lang] = lst
    return index


CASE_DEFAULT_QTY = 10
CASE_WORDS = (" case ", " thung ", " carton ", " nguyen thung ", " nguyen case ")
HALF_WORDS = (" half ", " nua box ", " nua hop ")


def pack_qty(name):
    """Số hộp trong một tin bán. 1 = hộp lẻ, N = case/combo N hộp (case không ghi số = 10), 0 = nửa box, không so."""
    t = " " + norm(name) + " "
    if any(w in t for w in HALF_WORDS):
        return 0
    is_case = any(w in t for w in CASE_WORDS)
    m_unit = re.search(r"\b(\d{1,3})\s*(?:boxes|box|bundles|bundle|hop|etbs|etb|tins|tin)\b", t)
    m_mult = re.search(r"\b(?:x|combo|set)\s*(\d{1,3})\b", t) or re.search(r"\b(\d{1,3})\s*x\b", t)
    if m_mult and int(m_mult.group(1)) > 1:
        return int(m_mult.group(1))
    if is_case:
        # thùng/case không ghi số hộp: mặc định 10 hộp (theo xác nhận của chủ app)
        return int(m_unit.group(1)) if m_unit and int(m_unit.group(1)) > 1 else CASE_DEFAULT_QTY
    return 1


def match(index, listing_name, lang):
    k = kind_of(listing_name)
    if not k or lang not in index:
        return None
    lt = tokens(listing_name)
    best = None
    for st, kk, it in index[lang]:
        if kk == k and st <= lt and (best is None or len(st) > len(best[0])):
            best = (st, it)
    return best[1]["id"] if best else None


def collect_shops(http, shops, catalogs, fx, shop_map, today):
    index = build_matcher(catalogs)
    out, status = {}, {}
    for shop in shops:
        if not shop.get("enabled", True) or shop.get("type") in (None, "manual", "facebook"):
            continue
        try:
            rows = shop_listings(http, shop)
        except Exception as e:  # noqa: BLE001
            status[shop["id"]] = f"lỗi: {e}"
            log(f"Shop {shop['name']}: {e}")
            continue
        matched = 0
        for r in rows:
            lang = lang_of(r["name"], shop.get("lang") or ("jp" if shop.get("group") == "jp" else None))
            pid = None
            key = shop_map.get(r.get("url") or "")
            if key:
                lang, pid = key.split(":")[0], int(key.split(":")[1])
            elif lang in ("jp", "en"):
                pid = match(index, r["name"], lang)
            if not pid:
                continue
            qty = pack_qty(r["name"])
            if qty == 0:
                continue  # nửa box hoặc case không rõ số hộp: bỏ, không so với giá 1 hộp
            rate = fx.get(r["cur"], 1) if r["cur"] != "VND" else 1
            entry = {
                "shop": shop["id"], "group": shop.get("group", "vn"), "name": r["name"],
                "vnd": round(r["price"] * rate / qty / 1000) * 1000, "orig": r["price"], "cur": r["cur"],
                "reg": round(r["regular"] * rate / qty / 1000) * 1000, "url": r["url"], "stock": r["stock"], "at": today}
            if qty > 1:
                entry["qty"] = qty  # vnd là giá quy về 1 hộp; total là giá cả lô
                entry["total"] = round(r["price"] * rate / 1000) * 1000
            out.setdefault(f"{lang}:{pid}", []).append(entry)
            matched += 1
        status[shop["id"]] = f"ok: {len(rows)} sản phẩm, ghép được {matched}"
        log(f"Shop {shop['name']}: {len(rows)} sản phẩm, ghép được {matched}")
    return out, status


# ---------------------------------------------------------------- main
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--prev", default="prev/data", help="dữ liệu của lần chạy trước")
    ap.add_argument("--out", default="site/data")
    ap.add_argument("--skip-pc", action="store_true")
    args = ap.parse_args()
    prev_dir, out_dir = Path(args.prev), Path(args.out)
    if not prev_dir.exists():
        log("Chưa có dữ liệu lần trước (lần chạy đầu tiên): % thay đổi sẽ có từ ngày mai")
        prev_dir = None
    out_dir.mkdir(parents=True, exist_ok=True)
    today = dt.datetime.now(dt.timezone(dt.timedelta(hours=7))).date().isoformat()
    http = Http()
    meta = {"updated": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"), "date": today, "status": {}}

    prev_meta = load_json(prev_dir / "meta.json", {}) if prev_dir else {}
    try:
        fx = fetch_fx(http)
    except Exception as e:  # noqa: BLE001
        fx = prev_meta.get("fx") or {"USD": 26000, "JPY": 165}
        meta["status"]["fx"] = f"lỗi, dùng tỷ giá cũ: {e}"
        log(meta["status"]["fx"])
    meta["fx"] = fx

    catalogs, movers = {}, {}
    for lang, cat in LANGS.items():
        try:
            items = fetch_tcg(http, lang, cat)
            meta["status"][f"tcg_{lang}"] = f"ok: {len(items)} sản phẩm"
        except Exception as e:  # noqa: BLE001
            log(f"TCGCSV {lang} lỗi: {e}")
            meta["status"][f"tcg_{lang}"] = f"lỗi: {e}"
            old = load_json(prev_dir / f"catalog-{lang}.json", []) if prev_dir else []
            items = {r[0]: {"id": r[0], "n": r[1], "s": r[2], "num": r[3], "r": r[4], "k": "card" if r[5] else "box",
                            "m": r[6], "lo": r[7], "url": ""} for r in old}
        catalogs[lang] = items
        yesterday = update_history(prev_dir, out_dir, lang, items, today)
        movers[lang] = compute_movers(items, yesterday)
        rows = [[it["id"], it["n"], it["s"], it["num"], it["r"], 1 if it["k"] == "card" else 0, it["m"], it["lo"]]
                for it in items.values() if it["m"] >= CATALOG_MIN_USD]
        rows.sort(key=lambda r: -r[6])
        write_json(out_dir / f"catalog-{lang}.json", rows)
    write_json(out_dir / "movers.json", movers)

    prev_pc = load_json(prev_dir / "psa.json", {}) if prev_dir else {}
    if args.skip_pc:
        pc = prev_pc
    else:
        tracked = (CONFIG / "tracked.txt").read_text(encoding="utf-8").splitlines() if (CONFIG / "tracked.txt").exists() else []
        pc = collect_pc(http, catalogs, movers, tracked, prev_pc, load_json(CONFIG / "pricecharting_map.json", {}), today)
    meta["status"]["pricecharting"] = f"{sum(1 for v in pc.values() if not v.get('stale'))} mới, {sum(1 for v in pc.values() if v.get('stale'))} cũ"
    write_json(out_dir / "psa.json", pc)

    shops = load_json(CONFIG / "shops.json", [])
    shop_prices, shop_status = collect_shops(http, shops, catalogs, fx, load_json(CONFIG / "shop_map.json", {}), today)
    meta["status"]["shops"] = shop_status
    write_json(out_dir / "shops.json", {"config": shops, "prices": shop_prices})
    write_json(out_dir / "msrp.json", load_json(CONFIG / "msrp.json", {}))
    meta["counts"] = {lang: len(v) for lang, v in catalogs.items()}
    write_json(out_dir / "meta.json", meta)
    (out_dir / "log.txt").write_text("\n".join(LOG), encoding="utf-8")
    log("Xong.")


if __name__ == "__main__":
    sys.exit(main())

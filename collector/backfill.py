"""Nạp lịch sử giá quá khứ từ kho lưu trữ hằng ngày của TCGCSV.

TCGCSV lưu ảnh chụp giá TCGplayer mỗi ngày (từ 08/02/2024) thành file
prices-YYYY-MM-DD.ppmd.7z (~4 MB/ngày). Script tải từng ngày, chỉ lấy
Pokemon EN (3) và Pokemon Japan (85), rồi ghép vào hist/ của app.

Chạy:  python collector/backfill.py --data site/data --days 365
Cần lệnh 7z (máy GitHub Actions có sẵn).
"""
import argparse
import datetime as dt
import json
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import collect as C  # noqa: E402

ARCHIVE = "https://tcgcsv.com/archive/tcgplayer/prices-{d}.ppmd.7z"
FIRST_ARCHIVE = dt.date(2024, 2, 8)


def read_day(http, day, tmp):
    """Trả về {lang: {pid: giá}} của một ngày lưu trữ, hoặc None nếu chưa có."""
    url = ARCHIVE.format(d=day.isoformat())
    try:
        r = http.get(url, as_json=False, timeout=120)
    except Exception as e:  # noqa: BLE001
        C.log(f"  {day}: không tải được ({e})")
        return None
    arc = tmp / "a.7z"
    arc.write_bytes(r.content)
    out_dir = tmp / "x"
    shutil.rmtree(out_dir, ignore_errors=True)
    res = subprocess.run(["7z", "x", "-y", f"-o{out_dir}", str(arc)], capture_output=True, text=True)
    if res.returncode != 0:
        C.log(f"  {day}: giải nén lỗi {res.stderr[-200:]}")
        return None
    roots = [p for p in out_dir.iterdir() if p.is_dir()]
    base = roots[0] if roots else out_dir
    day_prices = {}
    for lang, cat in C.LANGS.items():
        prices = {}
        cat_dir = base / str(cat)
        if not cat_dir.exists():
            continue
        for f in cat_dir.glob("*/prices"):
            try:
                rows = json.loads(f.read_text(encoding="utf-8")).get("results", [])
            except Exception:  # noqa: BLE001
                continue
            by_pid = {}
            for p in rows:
                by_pid.setdefault(p["productId"], []).append(p)
            for pid, lst in by_pid.items():
                best = C.pick_price(lst)
                if best:
                    prices[pid] = round(best["marketPrice"], 2)
        day_prices[lang] = prices
    shutil.rmtree(out_dir, ignore_errors=True)
    arc.unlink(missing_ok=True)
    return day_prices


def merge(data_dir, lang, wanted, past):
    """past: {nhãn ngày: {pid: giá}}. Ngày đã có trong hist được giữ nguyên."""
    for sh in range(C.HIST_SHARDS):
        path = data_dir / "hist" / lang / f"{sh}.json"
        old = C.load_json(path, {"d": [], "p": {}})
        table = {}
        for i, d in enumerate(old.get("d", [])):
            table[d] = {}
            for pid, arr in old.get("p", {}).items():
                if i < len(arr) and arr[i] is not None:
                    table[d][pid] = arr[i]
        for d, prices in past.items():
            if d in table:
                continue
            table[d] = {str(pid): v for pid, v in prices.items() if pid in wanted and C.shard_of(pid) == sh}
        dates = sorted(table)[-C.HIST_DAYS:]
        mine = [str(pid) for pid in wanted if C.shard_of(pid) == sh]
        p = {}
        for pid in mine:
            arr = [table[d].get(pid) for d in dates]
            if any(v is not None for v in arr):
                p[pid] = arr
        C.write_json(path, {"d": dates, "p": p})


def recompute_movers(data_dir, catalogs):
    movers = {}
    for lang, items in catalogs.items():
        yesterday = {}
        for sh in range(C.HIST_SHARDS):
            h = C.load_json(data_dir / "hist" / lang / f"{sh}.json", {"d": [], "p": {}})
            for pid, arr in h["p"].items():
                prev = next((v for v in reversed(arr[:-1]) if v is not None), None)
                if prev is not None:
                    yesterday[int(pid)] = prev
        movers[lang] = C.compute_movers(items, yesterday)
    C.write_json(data_dir / "movers.json", movers)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", default="site/data")
    ap.add_argument("--days", type=int, default=365)
    args = ap.parse_args()
    data_dir = Path(args.data)
    days = max(1, min(args.days, C.HIST_DAYS))

    catalogs = {}
    for lang in C.LANGS:
        rows = C.load_json(data_dir / f"catalog-{lang}.json", [])
        catalogs[lang] = {r[0]: {"id": r[0], "n": r[1], "s": r[2], "num": r[3], "r": r[4],
                                 "k": "card" if r[5] else "box", "m": r[6], "lo": r[7],
                                 "url": f"https://www.tcgplayer.com/product/{r[0]}"} for r in rows}
        C.log(f"{lang}: {len(rows)} sản phẩm trong danh mục")
    if not any(catalogs.values()):
        C.log("Chưa có danh mục. Hãy chạy 'Thu thap gia moi ngay' ít nhất một lần trước.")
        return 1

    # Nhãn ngày trong app = ngày chạy (giờ VN). Lần chạy 7:23 sáng ngày D dùng giá TCGCSV cập nhật
    # tối ngày D-1 (giờ UTC), tức file lưu trữ ngày D-1.
    today = dt.datetime.now(dt.timezone(dt.timedelta(hours=7))).date()
    http = C.Http(delay=0.5)
    past = {lang: {} for lang in C.LANGS}
    with tempfile.TemporaryDirectory() as t:
        tmp = Path(t)
        for back in range(days, 0, -1):
            label = today - dt.timedelta(days=back)
            arc_day = label - dt.timedelta(days=1)
            if arc_day < FIRST_ARCHIVE:
                continue
            got = read_day(http, arc_day, tmp)
            if not got:
                continue
            for lang in C.LANGS:
                if got.get(lang):
                    past[lang][label.isoformat()] = got[lang]
            if back % 30 == 0:
                C.log(f"  đã đọc tới {label}")
            time.sleep(0.3)
    for lang, items in catalogs.items():
        C.log(f"{lang}: ghép {len(past[lang])} ngày lịch sử")
        merge(data_dir, lang, set(items), past[lang])
    recompute_movers(data_dir, catalogs)
    (data_dir / "log-backfill.txt").write_text("\n".join(C.LOG), encoding="utf-8")
    C.log("Xong nạp lịch sử.")
    return 0


if __name__ == "__main__":
    sys.exit(main())

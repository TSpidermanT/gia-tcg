"""Mở app trong trình duyệt giả lập điện thoại, đi qua các màn, chụp ảnh và ghi lỗi JavaScript."""
import asyncio
import json
import sys
from playwright.async_api import async_playwright

BASE = "http://localhost:8765/"
OUT = sys.argv[1] if len(sys.argv) > 1 else "/tmp/shots"

SEED = {
    "tcg.lists": [{"id": "l1", "name": "Box đang giữ", "items": [{"lang": "jp", "id": 709110}, {"lang": "jp", "id": 718620}]},
                  {"id": "l2", "name": "Thẻ muốn mua", "items": [{"lang": "jp", "id": 239000}]}],
    "tcg.manual": [{"id": "m1", "lang": "jp", "pid": 709110, "shop": "mysticcrew", "price": 2050000, "url": "https://facebook.com/x/posts/1",
                    "type": "event", "end": "2026-12-31", "at": 0}],
}


async def main():
    import os, time
    os.makedirs(OUT, exist_ok=True)
    SEED["tcg.manual"][0]["at"] = int(time.time() * 1000)
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
        await ctx.route("**/*", lambda r: r.abort() if not r.request.url.startswith(BASE) else r.continue_())
        page = await ctx.new_page()
        errs = []
        page.on("pageerror", lambda e: errs.append(str(e)))
        page.on("console", lambda m: errs.append("console: " + m.text) if m.type == "error" and "ERR_FAILED" not in m.text else None)
        await page.goto(BASE)
        await page.evaluate("s => { for (const [k,v] of Object.entries(s)) localStorage.setItem(k, JSON.stringify(v)); }", SEED)
        await page.reload()
        shots = [("01-movers", "#/"), ("02-card", "#/item/jp/239000"), ("03-box", "#/item/jp/709110"), ("04-lists", "#/lists"),
                 ("05-deals", "#/deals"), ("06-share", "#/share"), ("07-settings", "#/settings"), ("08-shop", "#/shop/mysticcrew"),
                 ("09-search", "#/search"), ("10-viewer", "#/img/jp/239000"), ("11-en", "#/item/en/692939")]
        for name, h in shots:
            await page.goto(BASE + h)
            await page.wait_for_timeout(700)
            await page.screenshot(path=f"{OUT}/{name}.png")
        # thao tác: đổi hạng PSA 10, bộ lọc box, tìm kiếm, gõ sản phẩm ở màn chia sẻ
        await page.goto(BASE + "#/item/jp/239000"); await page.wait_for_timeout(500)
        await page.click("text=PSA 10"); await page.wait_for_timeout(300)
        await page.screenshot(path=f"{OUT}/12-card-psa10.png")
        await page.goto(BASE + "#/"); await page.wait_for_timeout(500)
        await page.click("text=Box"); await page.wait_for_timeout(300)
        await page.click("text=▼ Giảm mạnh nhất"); await page.wait_for_timeout(300)
        await page.screenshot(path=f"{OUT}/13-movers-box-down.png")
        await page.goto(BASE + "#/share"); await page.wait_for_timeout(600)
        await page.fill("#f-q", "storm box"); await page.wait_for_timeout(500)
        await page.screenshot(path=f"{OUT}/14-share-suggest.png")
        await page.click("#sugg button >> nth=0"); await page.wait_for_timeout(300)
        await page.fill("#f-price", "2.100.000"); await page.click("text=Lưu giá"); await page.wait_for_timeout(600)
        await page.screenshot(path=f"{OUT}/15-after-save.png")
        await page.goto(BASE + "#/item/jp/709110"); await page.wait_for_timeout(500)
        await page.click("[data-act=addlist]"); await page.wait_for_timeout(300)
        await page.screenshot(path=f"{OUT}/16-addlist.png")
        await page.goto(BASE + "#/shop/mysticcrew"); await page.wait_for_timeout(400)
        await page.click("text=Xóa cửa hàng này"); await page.wait_for_timeout(300)
        await page.screenshot(path=f"{OUT}/17-confirm.png")
        print(json.dumps(errs, ensure_ascii=False, indent=1))
        await b.close()

asyncio.run(main())

"""Run with Python Playwright and Chromium installed."""
from pathlib import Path
from shutil import which
from playwright.sync_api import sync_playwright

guides = Path(__file__).resolve().parents[1] / "public/help/ar"
with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=which("chromium"))
    page = browser.new_page()
    for guide in sorted(guides.glob("*.html")):
        for width in (360, 1280):
            page.goto("about:blank")
            page.set_viewport_size({"width": width, "height": 800})
            page.emulate_media(color_scheme="dark" if width == 360 else "light")
            page.set_content(guide.read_text(encoding="utf-8"))
            assert page.evaluate("document.documentElement.classList.contains('dark')") == (width == 360)
            page.locator("#theme").click()
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
            for step in range(page.locator("nav button").count()):
                assert page.evaluate("""async n => {
                    show(n);
                    await document.querySelector("img").decode();
                    const a = tip.getBoundingClientRect(), b = spot.getBoundingClientRect();
                    const c = document.querySelector("article").getBoundingClientRect();
                    if (document.querySelector("#mock") && n >= 3) {
                        const selector = {3:"#mock>div strong",4:"#mock section div",5:"#issue",6:"#issue",7:"#mock>span"}[n];
                        const rect = document.querySelector(selector).getBoundingClientRect();
                        if (["top","bottom","left","right"].some(key => Math.abs(rect[key]-b[key]) > 1)) return false;
                    }
                    return a.top >= c.top && a.bottom <= c.bottom &&
                        document.elementFromPoint(b.x+b.width/2,b.y+b.height/2) === spot;
                }""", step), (guide, width, step)
            if guide.stem == "SalesActivity":
                page.evaluate("show(3)")
                for target in (4,5,6,7,8,9,10,14,0):
                    page.locator("#spot").click()
                    assert page.evaluate("i") == target
            if guide.stem in ("SalesActivity", "Quotation"):
                start, end = (4, 11) if guide.stem == "SalesActivity" else (3, 6)
                page.evaluate("n=>show(n)", start)
                page.locator("#choice").click()
                assert page.evaluate("i") == end
                page.locator("#prev").click()
                assert page.evaluate("i") == start
            print(guide.stem, width, "OK")
    browser.close()

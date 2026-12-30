from pathlib import Path
from shutil import which
from playwright.sync_api import sync_playwright
guide=(Path(__file__).resolve().parents[1]/'public/help/practice.html')
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=which('chromium'))
    page=browser.new_page()
    for lang,width in [('ar',360),('en',1280)]:
        page.set_viewport_size(dict(width=width,height=800))
        page.goto("about:blank")
        page.set_content(guide.read_text().replace('<script src="practice.js"></script>', ''))
        page.add_script_tag(content=guide.with_suffix(".js").read_text())
        if lang=="en": page.locator("#lang").click()
        assert page.locator('html').get_attribute('lang')==lang
        page.locator('#theme').click()
        assert page.locator('option').count()==13
        page.evaluate('''() => {
            for (const option of [...document.querySelectorAll("option")]){
                const select=document.querySelector("select")
                select.value=option.value;select.onchange({target:select})
                for(let i=0;i<3;i++){
                    const next=document.querySelector("#next")
                    document.querySelector('[data-answer="1"]').click()
                    if(!next.disabled)throw Error("wrong answer")
                    document.querySelector('[data-answer="0"]').click()
                    if(next.disabled || document.documentElement.scrollWidth>innerWidth)throw Error(option.value)
                    next.click()
                }
            }
        }''')
        print(lang,width,'13 topics OK')
    browser.close()

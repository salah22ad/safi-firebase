from pathlib import Path
from shutil import which
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1] / 'public/help'
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=which('chromium'))
    for locale, source, target in [('ar-YE','en','ar'),('en-US','ar','en'),('fr-FR','ar',None)]:
        page = browser.new_page(locale=locale,viewport={'width':360,'height':800})
        def local(route):
            path = route.request.url.split('?')[0].split('/help/')[1]
            route.fulfill(path=root/path)
        page.route('https://safi-hpp.web.app/help/**',local)
        for guide in [*sorted((root/source).glob('*.html')), root/'practice.html']:
            page.goto('https://safi-hpp.web.app/help/'+guide.relative_to(root).as_posix()+'?topic=Returns&lang='+source)
            bar = page.locator('#language-suggestion')
            assert bar.is_visible(),guide
            assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
            if target:
                bar.locator('a').click()
                assert page.locator('html').get_attribute('lang')==target,guide
                assert 'topic=Returns' in page.url
                assert not bar.count()
            else:
                assert 'français' in bar.inner_text()
                bar.locator('button').click()
                assert not bar.count()
        page.close()
    browser.close()
print('PASS language suggestion, topic retention and dismissal')

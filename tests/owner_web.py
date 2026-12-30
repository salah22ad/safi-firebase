"""Render the hosted portal locally with mock SDK responses, no credentials."""
from pathlib import Path
from shutil import which
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

base=Path(__file__).resolve().parents[1]/"public/owner"
scripts={
 "app":'export const initializeApp=()=>({});',
 "auth":'''export const getAuth=()=>({currentUser:{}}),browserSessionPersistence={},setPersistence=async()=>{};
 export function onAuthStateChanged(a,cb){a.cb=cb;cb(a.currentUser)}
 export function signOut(a){a.currentUser=null;a.cb(null);return Promise.resolve()}''',
 "functions":'''export const getFunctions=()=>({});
 export const httpsCallable=()=>async({days})=>{
 const totals={sales:-15.5,profit:17,cost:0,expenses:3,inventory:0};
 return {data:{totals,now:Date.now(),start:Date.now()-86400000*(days-1),currency:"YER",
 name:"<img src=x> متجر",daily:Array(days).fill(totals),staff:[],branches:[],shifts:[],
 active:2,reviews:0,devices:1,period:1}};
 };'''
}
def serve(route):
    url=urlparse(route.request.url)
    if url.hostname=="www.gstatic.com":
        return route.fulfill(content_type="text/javascript",headers={"Access-Control-Allow-Origin":"*"},
            body=scripts[Path(url.path).stem.split("-")[-1]])
    if url.path.endswith("init.json"):return route.fulfill(json={})
    name=Path(url.path).name if not url.path.endswith("/") else "index.html"
    if name not in ("index.html","owner.css","owner.js","view.js"):return route.abort()
    route.fulfill(path=base/name)
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=which("chromium"))
    for lang,width,theme in [("ar",360,"dark"),("en",1366,"light")]:
        page=browser.new_page(viewport={"width":width,"height":780},color_scheme=theme)
        page.route("**/*",serve)
        page.goto("https://local.test/owner/?lang="+lang)
        page.wait_for_selector("#results",timeout=5000)
        assert page.locator("#trend meter").count()==7
        assert not page.locator("img").count()
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        assert page.evaluate("document.documentElement.dir")==("rtl" if lang=="ar" else "ltr")
        page.locator("[data-days='30']").click()
        assert page.locator("#trend meter").count()==30
        page.locator("#logout").click()
        assert page.locator("#login").is_visible() and not page.locator("#shop").text_content()
        page.close()
    browser.close()
print("PASS owner web RTL/LTR, dark/light, period switching, untrusted names and sign-out")

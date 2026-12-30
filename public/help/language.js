// Prefer a real localized guide. Native browser translation stays under user control.
(() => {
  const root = document.documentElement;
  const source = root.lang;
  const target = (navigator.language || '').split('-')[0].toLowerCase();
  if (!target || target === source) return;
  const bar = document.createElement('div');
  bar.id = 'language-suggestion';
  bar.setAttribute('role', 'region');
  bar.style.cssText = 'display:flex;align-items:center;justify-content:center;gap:10px;background:#064e42;color:white;padding:8px 12px;font:15px/1.5 system-ui;overflow-wrap:anywhere';
  const local = ['en','ar'].includes(target);
  const arabic = local ? target === 'ar' : source === 'ar';
  bar.lang = arabic ? 'ar' : 'en';
  bar.dir = arabic ? 'rtl' : 'ltr';
  const suggestion = document.createElement(local ? 'a' : 'span');
  if (local) {
    const url = new URL(location.href);
    if (url.pathname.endsWith('/practice.html')) url.searchParams.set('lang',target);
    else url.pathname = url.pathname.replace(/\/(ar|en)\//, '/' + target + '/');
    suggestion.href = url.href;
    suggestion.style.color = 'white';
    suggestion.textContent = arabic ? 'عرض الدليل بالعربية' : 'View this guide in English';
  } else {
    let name = target;
    try { name = new Intl.DisplayNames([target],{type:'language'}).of(target); } catch {}
    suggestion.textContent = arabic ? 'لترجمة النصوص إلى '+name+'، اختر «ترجمة» من قائمة المتصفح.' :
      'For '+name+', choose Translate in your browser menu.';
  }
  const close = document.createElement('button');
  close.type = 'button';
  close.textContent = '×';
  close.setAttribute('aria-label',arabic ? 'إغلاق' : 'Dismiss');
  close.style.cssText = 'color:white;background:transparent;font-size:22px;min-width:40px;padding:0';
  close.onclick = () => bar.remove();
  document.getElementById('lang')?.addEventListener('click', () => bar.remove());
  bar.append(suggestion,close);
  document.body.prepend(bar);
})();

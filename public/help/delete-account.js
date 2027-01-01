'use strict';
const $ = id => document.getElementById(id);
function saved(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}
function save(key,value) {
  try { localStorage.setItem(key,value); } catch {}
}
const lang = (new URLSearchParams(location.search).get('lang') || saved("safi_lang") || navigator.language).startsWith('ar') ? 'ar' : 'en';
const t = (ar,en) => lang === 'ar' ? ar : en;
document.documentElement.lang = lang;
document.documentElement.dir = t('rtl','ltr');
if (lang === 'en') document.querySelectorAll('[data-en]').forEach(el => el.textContent = el.dataset.en);
document.querySelectorAll('footer a').forEach(a => a.search = '?lang='+lang);
document.title=t('حذف الحساب والمنشأة','Delete Account & Company')+' | Safi Pro';
$('currentLangLabel').textContent=t('العربية','English');
save('safi_lang',lang);
for (const link of document.querySelectorAll('.lang-option')) link.hash=location.hash;
$('langBtn').onclick=()=> $('langMenu').classList.toggle('show');
document.addEventListener('click',e=>{
  if (!$('langBtn').contains(e.target)) $('langMenu').classList.remove('show');
});
function theme(dark) {
  document.documentElement.dataset.theme=dark?'dark':'light';
  $('themeBtn').firstElementChild.className=dark?'fas fa-sun':'fas fa-moon';
  $('themeBtn').ariaLabel=t('تبديل المظهر','Switch theme');
}
theme(saved('safi_theme') ? saved('safi_theme')==='dark' : matchMedia('(prefers-color-scheme:dark)').matches);
$('themeBtn').onclick=()=>{
  theme(document.documentElement.dataset.theme!=='dark');
  save('safi_theme',document.documentElement.dataset.theme);
};
function emailMode(show) {
  $('providersBox').hidden=show;
  $('emailLoginForm').hidden=!show;
  $('msg').textContent='';
  if (!show) $('emailLoginForm').reset();
  $(show?'email':'emailLoginBtn').focus();
}
$('emailLoginBtn').onclick=()=>emailMode(true);
$('backProvidersBtn').onclick=()=>emailMode(false);
let auth,call,rows=[],busy=false;
const selected = () => rows[$('business').selectedIndex];
function render() {
  const row = selected();
  $('name').value = $('verify').value = '';
  $('immediate').hidden = !row?.canCancel;
  $('business').hidden = !row;
  $('request').hidden = !row || !!row.requestId;
  $('cancel').hidden = !row?.canCancel;
  $('state').textContent = !row ? t('لم نجد منشأة بملكية نشطة. تواصل مع الدعم.','No active ownership found. Contact support.') :
    !row.requestId ? '' : row.canCancel ?
    t('طلب مسجّل. آخر موعد للإلغاء ','Requested. Cancel before ') + new Date(row.due).toLocaleString(lang) :
    t('انتهت مهلة الإلغاء. تواصل مع الدعم للاستفسار.','Cancellation closed. Contact support for details.');
}
async function refresh(id=decodeURIComponent(location.hash.slice(1))) {
  rows = (await call({action:'list'})).data;
  $('business').replaceChildren(...rows.map(r=>new Option(r.name+' · '+r.id,r.id)));
  if (rows.some(r=>r.id===id)) $('business').value=id;
  render();
  $('login').hidden=true;
  $('panel').hidden=false;
}
async function run(task) {
  if (busy) return;
  busy=true;
  const disable = value => document.querySelectorAll('input,button,select').forEach(el=>el.disabled=value);
  disable(true);
  $('msg').textContent=t('يرجى الانتظار…','Please wait…');
  try {
    $('msg').textContent=await task() || '';
  } catch(e) {
    $('msg').textContent=e.code==='functions/invalid-argument' ? t('تحقق من اسم المنشأة.','Check the business name.') :
      t('تعذر إتمام العملية. سجّل الدخول مجددًا للتحقق من الحالة أو راسل الدعم.','Unable to complete. Sign in again to check status or contact support.');
    if (auth?.currentUser && $('panel').hidden) await auth.signOut();
  } finally {
    $('pass').value='';
    busy=false;
    disable(false);
  }
}
$('business').onchange=render;
$('exit').onclick=()=>location.reload();
$('google').onclick=()=>run(async()=>{
  await auth.signInWithPopup(new firebase.auth.GoogleAuthProvider());
  await refresh();
});
$('emailLoginForm').onsubmit=e=>{
  e.preventDefault();
  run(async()=>{
    await auth.signInWithEmailAndPassword($('email').value.trim(),$('pass').value);
    await refresh();
  });
};
$('request').onsubmit=e=>{
  e.preventDefault();
  const row=selected();
  if (!row || row.requestId || !confirm(t('إرسال طلب حذف الحساب والمنشأة؟','Request account and business deletion?'))) return;
  run(async()=>{
    await call({action:'request',automatic:true,companyId:row.id,confirmation:$('name').value,confirm:true});
    await refresh(row.id);
  });
};
$('cancel').onclick=()=>run(async()=>{
  const row=selected();
  await call({action:'cancel',companyId:row.id,requestId:row.requestId});
  await refresh(row.id);
  return t('تم إلغاء الطلب.','Request cancelled.');
});
$('immediate').onsubmit=e=>{
  e.preventDefault();
  const row=selected();
  if (!row?.canCancel || $('verify').value!==row.name) {
    $('msg').textContent=t('اكتب اسم المنشأة بالضبط.','Enter the exact business name.');
    return;
  }
  if (!confirm(t('حذف نهائي دون انتظار أو إمكانية التراجع؟ ','Permanently delete now? This cannot be undone. ')+row.name)) return;
  run(async()=>{
    const result=await call({action:'now',permanent:true,confirm:true,confirmation:row.name,
      companyId:row.id,requestId:row.requestId});
    $('panel').hidden=true;
    await auth.signOut();
    return result.data.deleted ? t('اكتمل حذف المنشأة.','Business deleted.') :
      t('جارٍ التحقق من حالة الحذف. راجع الدعم.','Check deletion status with support.');
  });
};
run(async()=>{
  const config=await (await fetch('/__/firebase/init.json')).json();
  if(config.projectId!=='safi-hpp') throw Error();
  const app=firebase.initializeApp(config,'deletion');
  auth=app.auth();
  await auth.setPersistence(firebase.auth.Auth.Persistence.NONE);
  call=app.functions('us-central1').httpsCallable('requestCompanyDeletion',{timeout:540000});
  $('login').hidden=false;
});

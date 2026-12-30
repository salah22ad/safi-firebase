const lang=new URLSearchParams(location.search).get("lang")||navigator.language;
export const ar=lang.startsWith("ar");
const words={
 brand:["صافي برو","Safi Pro"],owner:["لوحة المالك","Owner dashboard"],logout:["خروج","Sign out"],
 hint:["ادخل بحساب مالك المنشأة لمتابعة البيانات المتزامنة.","Use the company owner account to view synced records."],
 email:["البريد الإلكتروني","Email"],password:["كلمة المرور","Password"],login:["دخول","Sign in"],
 google:["دخول عبر Google","Continue with Google"],today:["اليوم","Today"],week:["٧ أيام","7 days"],month:["٣٠ يومًا","30 days"],
 refresh:["تحديث","Refresh"],trend:["صافي المبيعات اليومي","Daily net sales"],pending:["طلبات معلّقة","Pending requests"],
 staff:["صافي المبيعات حسب مسجّل القيد","Net sales by journal author"],branches:["صافي المبيعات حسب الفرع المسجّل","Net sales by recorded branch"],
 shifts:["الورديات والتسليمات","Shifts and handovers"],details:["تفاصيل الفترة","Period details"],
 sales:["صافي المبيعات","Net sales"],profit:["صافي الربح","Net profit"],expenses:["مصروفات دون تكلفة المبيعات","Expenses excluding cost of sales"],
 cost:["تكلفة المبيعات","Cost of sales"],inventory:["صافي حركة المخزون الدفترية","Net inventory movement"],active:["المستخدمون النشطون","Active users"],
 devices:["إزالة الأجهزة","Device removal"],period:["الفترات المالية","Accounting periods"],reviews:["مراجعة محاسبية","Ledger reviews"],
 OPEN:["مفتوحة","Open"],PENDING_HANDOVER:["بانتظار التسليم","Awaiting handover"],
 empty:["لا توجد سجلات","No records"],loading:["جارٍ التحميل…","Loading…"],sync:["آخر تحديث للمزامنة","Last sync update"],
 note:["حسب القيود المتزامنة بالعملة الأساسية وتوقيت عدن. الطلبات والورديات الحالية مستقلة عن الفترة. راجع الطلبات من التطبيق.","Based on synced journals in base currency and Aden time. Requests and open shifts reflect current status. Review requests in the app."],
 error:["تعذر الاتصال بالخدمة. أعد المحاولة.","Service unavailable. Please retry."],denied:["يلزم حساب المالك النشط للمنشأة.","An active owner account is required."],
 authError:["تعذر تسجيل الدخول. تحقق من الحساب والاتصال.","Sign-in failed. Check your account and connection."],
 limit:["السجلات كثيرة. اختر فترة أقصر.","Too many records. Select a shorter period."],
 incomplete:["توجد قيود غير مكتملة. راجع سلامة الحسابات.","Incomplete journals. Check the ledger in the app."]
};
export const translate=key=>words[key][ar?0:1];
const $=id=>document.getElementById(id);
const format=new Intl.NumberFormat(ar?"ar-YE":"en",{maximumFractionDigits:2});
const date=(time,full=false)=>new Intl.DateTimeFormat(ar?"ar-YE":"en-GB",
 {timeZone:"Asia/Aden",day:"2-digit",month:"2-digit",...(full?{year:"numeric",hour:"2-digit",minute:"2-digit"}:{})}).format(time);
function node(tag,text){
 const el=document.createElement(tag);el.textContent=text;return el;
}
function row(label,value,max){
 const el=node("div","");el.className="row";el.append(node("span",label));
 if(max){
   const meter=node("meter","");meter.max=max;meter.value=Math.abs(value);
   meter.setAttribute("aria-label",label);el.append(meter);
 }
 const amount=node("bdi",typeof value==="number"?format.format(value):value);
 if(value<0)amount.className="negative";
 el.append(amount);return el;
}
export function render(d){
 const t=translate;
 $("shop").textContent=d.name;
 $("sync").textContent=[date(d.start),date(d.now,true),d.currency,t("sync"),d.synced?date(d.synced,true):"—"].join(" · ");
 $("metrics").replaceChildren(...["sales","profit","expenses","cost"].map(key=>{
   const el=node("article","");el.append(node("small",t(key)),node("bdi",format.format(d.totals[key])));
   el.lastChild.style.display="block";el.lastChild.style.fontWeight="bold";return el;
 }));
 const peak=Math.max(1,...d.daily.map(x=>Math.abs(x.sales)));
 $("trend").replaceChildren(...d.daily.map((x,i)=>row(date(d.start+i*86400000),x.sales,peak)));
 $("pending").replaceChildren(...["reviews","devices","period"].map(k=>row(t(k),d[k])));
 $("details").replaceChildren(row(t("inventory"),d.totals.inventory),row(t("active"),d.active));
 for(const key of ["staff","branches","shifts"]){
   $(key).replaceChildren(...d[key].map(x=>key==="shifts"?row(x.number+" · "+x.name,t(x.status)):row(x.name,x.sales)));
   if(!d[key].length)$(key).textContent=t("empty");
 }
}

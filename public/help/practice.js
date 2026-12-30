// Each line pairs a safe practice action with a plausible mistake.
const lessons={
Partners:["العملاء والموردون|Customers and suppliers","ابحث بالاسم والهاتف قبل الإضافة|Search by name and phone first","كرّر الطرف لتغيير رصيده|Duplicate the partner to change its balance","اختر مشتركًا لمن يبيع ويشتري|Choose Both for a buyer and supplier","أنشئ حسابين لنفس الطرف|Create two accounts for the same partner","راجع اتجاه الدين في كشف الحساب|Verify who owes whom in the statement","أدخل الرصيد الحالي مجددًا كافتتاحي|Re-enter the current balance as opening"],
Returns:["المرتجع المرتبط والحر|Linked and free returns","اربط المرتجع بالفاتورة إن وجدت|Link the original invoice when available","استخدم الإرجاع الحر دائمًا|Always choose a free return","للبيع السابق للنظام راجع الطرف والصنف والتكلفة قبل الإرجاع الحر|For a pre-system sale verify partner, item and cost before a free return","أنشئ بيعًا وهميًا|Create a fictitious sale","طابق الكمية والمخزن وطريقة الرد قبل الاعتماد|Check quantity, warehouse and refund method","أعد كامل الكمية لمرتجع جزئي|Refund the full quantity for a partial return"],
Accounts:["دليل الحسابات|Chart of accounts","وسّع المجموعة المناسبة|Expand the correct group","اختر أول مجموعة|Use the first group","تحقق من طبيعة الحساب ورمزه|Verify account nature and code","كرّر رمزًا قائمًا|Reuse an existing code","رحّل إلى حساب فرعي نشط|Post to an active leaf account","رحّل إلى الحساب التجميعي|Post to the group account"],
Voucher:["السندات التفصيلية|Detailed vouchers","اختر قبضًا عند دخول المال|Choose receipt for incoming funds","اختر صرفًا عند دخول المال|Choose payment for incoming funds","طابق الطرف والصندوق والعملة|Verify partner, box and currency","تجاهل عملة الصندوق|Ignore box currency","راجع البيان والمبلغ ثم تحقق من الكشف|Review memo and amount, then check the statement","كرّر الترحيل عند تأخر الشبكة|Post again on network delay"],
Users:["المستخدمون والصلاحيات|Users and permissions","ابحث عن المستخدم قبل الإضافة|Find the user before adding","شارك حساب المدير|Share the manager login","امنح صلاحيات الوظيفة فقط|Grant only role permissions","امنح كل الصلاحيات افتراضيًا|Grant all rights by default","راجع سقف الخصم وحالة الحساب|Review discount cap and status","تجاوز سقف الخصم دون مراجعة|Bypass the cap without review"],
Shifts:["الورديات والتسليمات|Shifts and handovers","راجع رصيد بداية الوردية لكل عملة|Check opening cash in each currency","اجمع العملات دون تحويل|Add currencies without conversion","عدّ النقد الفعلي وقارنه بالمتوقع|Count cash and compare to expected","انسخ المتوقع دون عدّ|Copy the expected cash without counting","وثّق الفرق وراجع استلام الخزينة|Record variance and verify handover","حمّل العجز قبل التحقق|Charge shortages without review"],
Stock:["جرد الأصناف|Stock count","اختر المخزن والمجموعة|Choose warehouse and group","اخلط مخزنين في عدّ واحد|Mix two warehouses in one count","طابق الوحدات قبل مقارنة الكمية|Match units before comparing quantities","اعتبر الكرتون حبة|Treat a carton as one piece","راجع الفروق ثم شارك كشف PDF|Review differences and share the PDF","اعتبر التصدير ترحيلًا للفروق|Assume export posts the differences"],
Reports:["التقارير المالية|Financial reports","اختر الفترة والعملة|Choose period and currency","قارن فترتين مختلفتين دون تنبيه|Compare mismatched periods silently","افتح الحساب أو المستند المتاح|Inspect the source account or document","اعتبر إجمالي البيع ربحًا|Treat total sales as profit","راجع الفلاتر قبل التصدير|Check filters before export","اعتبر السطور المفلترة كامل الفترة|Assume filtered rows cover the whole period"],
Print:["إعدادات الطباعة|Print settings","حدّد الطابعة ونوع الاتصال|Select printer and connection","أرسل إلى أي جهاز قريب|Send to any nearby device","طابق عرض الورق مع الطابعة|Match paper width to the printer","اختر A4 لإيصال حراري|Choose A4 for a thermal receipt","راجع المعاينة قبل طباعة نسخة|Preview before printing one copy","أعد ترحيل الفاتورة للطباعة|Post the invoice again to print"],
Setup:["تهيئة المنشأة|Company setup","راجع الاسم والعملة الأساسية|Check name and base currency","اختر عملة عشوائية|Choose a random currency","حدّد النشاط ووضع العرض|Select business activity and display mode","أضف بيانات تجريبية إلى العمل الفعلي|Mix sample data with live records","عاين القالب وتحقق من التكرار قبل الاستيراد|Preview the template and check duplicates","استورد الملف نفسه مرتين|Import the same file twice"],
Payroll:["مسير الرواتب|Payroll","اختر الشهر والموظف|Select month and employee","استخدم شهرًا مغلقًا|Use a closed month","اربط السلف بالقيود وراجع صافي الأجر|Link advances and verify net pay","اخصم السلفة مرتين|Deduct an advance twice","اعتمد الاستحقاق ثم راجع الصرف المستقل|Approve accrual then review separate payment","اعتبر الاستحقاق دفعًا نقديًا|Treat accrual as cash payment"],
Assets:["الأصول والإهلاك|Assets and depreciation","تحقق أن الأصل القائم مسجل محاسبيًا|Verify the existing asset was booked","كرّر قيد الشراء|Duplicate the purchase","راجع التكلفة والمتبقي والعمر بالأشهر|Check cost, residual value and life in months","أدخل العمر بالسنوات في خانة الأشهر|Enter years in a months field","راجع حسابي الإهلاك والقسط قبل الاعتماد|Review both accounts and monthly depreciation","اعتمد القسط قبل مراجعة الحسابات|Approve before checking accounts"],
Centers:["مراكز التكلفة|Cost centers","اختر المرجع وتحقق من المبلغ|Select reference and check amount","وزّع مرجعًا عشوائيًا|Choose an arbitrary entry","اجعل مجموع النسب 100٪|Make percentages total 100%","وزّع 120٪|Allocate 120%","وثّق سبب التعديل وطابق الإجمالي|Record the reason and reconcile totals","غيّر القيد الأصلي لفرض التوزيع|Alter the journal to force an allocation"]
};
const $=id=>document.getElementById(id),params=new URLSearchParams(location.search);
let en=params.get('lang')==='en',key=params.get('topic'),step=0;
if(!Object.hasOwn(lessons,key))key='Partners';
const t=s=>s.split('|')[+en],root=document.documentElement;
document.body.classList.toggle('dark',matchMedia('(prefers-color-scheme: dark)').matches);
function render(){
 const data=lessons[key]; root.dir=en?'ltr':'rtl'; root.lang=en?'en':'ar';
 $('lang').textContent=en?'العربية':'English';$('theme').textContent=t('المظهر|Theme');
 document.title=document.querySelector('h1').textContent=t(data[0]);
 $('mode').textContent=t('تمرين إرشادي • لا تُحفظ أي بيانات|Practice session • No data is saved');
 $('note').textContent=t('اختر الإجراء الصحيح في كل خطوة. يمكنك إعادة المحاولة.|Choose the correct action in each step. You can retry.');
 $('topics').replaceChildren(...Object.entries(lessons).map(([k,v])=>new Option(t(v[0]),k,false,k===key)));
 document.querySelector('label').textContent=t('جرّب موضوعًا آخر|Try another topic');
 $('prev').disabled=!step;$('prev').textContent=t('السابق|Back');
 $('next').disabled=true;$('next').textContent=step===2?t('من البداية|Restart'):t('التالي|Next');
 $('feedback').textContent='';$('actions').replaceChildren();
 $('prompt').textContent=t('الخطوة |Step ')+(step+1)+' / 3';
 const progress=document.querySelector('progress');progress.value=step;
 const order=Math.random()<.5?[0,1]:[1,0];
 for(const n of order){
  const b=document.createElement('button');b.textContent=t(data[1+step*2+n]);b.dataset.answer=n;
  b.onclick=()=>{if(n){$('feedback').textContent=t('راجع الاختيار وحاول مرة أخرى|Review and try again');return}
    for(const item of $('actions').children)item.disabled=true;
    progress.value=step+1;$('next').disabled=false;
    $('feedback').textContent=step===2?t('أحسنت، أكملت التدريب|Well done, practice complete'):t('صحيح، تابع للخطوة التالية|Correct, continue to the next step');
  };$('actions').append(b);
 }
}
$('theme').onclick=()=>document.body.classList.toggle('dark');
$('lang').onclick=()=>{en=!en;render()};
$('prev').onclick=()=>{step--;render()};
$('next').onclick=()=>{step=(step+1)%3;render()};
$('topics').onchange=e=>{key=e.target.value;step=0;render()};
render();

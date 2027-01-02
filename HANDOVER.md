# سجل تسليم Firebase لمشروع صافي برو

## 2026-12-26 — من إنشاء المستودع حتى 2c30022

[فهرس الكوميتات الثمانية والملفات](HANDOVER_HISTORY_2026-12-26.md) · [سجل التطبيق](https://github.com/salah22ad/smart-accountant/blob/main/PROJECT_HANDOVER_LOG_PHASE_2.md)

- **التهيئة والوظائف** أضيفت إعدادات Firebase وقواعد Firestore وفهارسه ونسخة مرجعية من التطبيق. تشمل الوظائف إغلاق السنة وعكس القيد وربط رمز الموظف وتسجيل الدخول. أضيفت لاحقًا دالة `saveEmployee` للتحقق من صلاحية المدير وحفظ العضوية وفهارس البريد والهاتف ورمز الموظف في معاملة واحدة.
- **تهيئة الشركة** في `1aa9da2` و`70aaf65` عولج تعارض شرط العضوية المسبقة مع إنشاء الشركة ومالكها بنفس الدفعة. تستخدم القواعد `getAfter` للتهيئة، وتقيد تعديل العضو لنفسه وتسمح بمزامنة جهات الاتصال وبيانات الموظفين بحسب الصلاحية. مرجع النشر هو `firestore.rules` في جذر هذا المستودع حسب `firebase.json`.
- **الدخول** يرسل التطبيق مفتاح البحث وكلمة المرور عبر HTTPS. تتحقق `passwordLogin.js` من العضوية والهوية وحالة الحساب وحد الأجهزة وتصدر رمز Firebase قبل تثبيت تسجيل الجهاز. رُفض الدخول برمز الموظف وحده دون تحقق. لا تسجل كلمات المرور أو البصمات أو الرموز في التشخيص. ما زالت بصمة كلمة المرور محفوظة في وثيقة العضو والفهرس. يلزم التخطيط لنقلها إلى تخزين خاص بالخادم مع مراجعة صلاحيات القراءة والتوافق مع الدخول المحلي.
- **التشخيص** يفرّق `139623d` بين رفض التوقيع وتعطيل الخدمة وسائر أخطاء التوقيع. يفحص `scripts/check-login.sh` سجل آخر ساعة دون تغيير افتراضيًا. دُمج تاريخ الفرعين في `e123b76` و`2c30022`.
- **التشغيل الفعلي** بعد نشر التحديث ظهر `FUNCTION/SIGNBLOB_DENIED`. أنشأ المالك الدور المخصص `SafiEmployeeLoginSigner` بصلاحية `iam.serviceAccounts.signBlob` وربطه بحساب تشغيل الدالة على الحساب نفسه في `safi-hpp`. أكد بعدها نجاح الدخول والمزامنة. هذا الإعداد في IAM خارج Git ويجب مراجعته عند تغيير حساب التشغيل.
- **التحقق السابق** نجحت اختبارات التهيئة والعزل في `tests/onboarding.mjs` واختبار الحفظ والدخول بالبريد والهاتف والحد والتعطيل وفشل التوقيع في `functions/test/login.test.js`، بما فيه تبادل الرمز على محاكي Auth. لم تُختبر جميع الوظائف المنشورة.
- **تسليم التوثيق** أضيف هذا السجل والفهرس و`AGENTS.md` لتوثيق كل تغيير لاحق هنا وربطه بسجل التطبيق. اقتصرت هذه الدفعة على التوثيق وفحص مطابقة الفهرس لسجل Git، ولا تتطلب نشرًا أو ترحيلًا.

### 2026-12-26 — 03 Restrict cashier drawer reads and reference writes

تقييد قراءة صندوق الكاشير بمعرّفه وتعيينه ومنع الكتابة للصناديق والعملات دون الإدارة. يتطلب نشر القواعد بعد تحديث التطبيق والعضويات وفق المرحلة 03.

الملفات: firestore.rules. فحص الفروق النصية ناجح. تُجمع نتائج اختبارات التكامل في المرحلة 13.

### 2026-12-26 — 12 Scope shift snapshots and handover transitions

إضافة قواعد مجموعة shifts مع تقييد صاحب الحركة والمشرف وانتقال الاعتماد. يتطلب نشر القواعد بالتزامن مع المرحلة 12 للتطبيق. اجتاز محاكي القواعد اختبار التهيئة السابق.

الملفات: firestore.rules. فحص الفروق النصية ناجح. تُجمع نتائج اختبارات التكامل في المرحلة 13.

### 2026-12-26 — 13 Verify drawer isolation and handover claims in emulators

تطبيق عزل الصندوق على مندوبي المبيعات والمشتريات عند تفعيل الوردية كما في التطبيق. نجحت اختبارات onboarding.mjs على محاكي Firestore لعزل الصناديق والعملات والوردية ورفض حجز ثان وإعادة فتح التسليم، واختبار login.test.js على محاكيي Auth وFirestore. لم ينفذ نشر إنتاجي. يلزم تحديث عضويات الموظفين وتطبيق Android ونشر firestore.rules من هنا. لم تتغير الدوال.

الملفات: firestore.rules onboarding.mjs. فحص الفروق النصية ناجح. تُجمع نتائج اختبارات التكامل في المرحلة 13.

### 2026-12-26 — 16 Reproduce employee code collisions across three roles

أكد محاكيا Firestore وAuth أن تكرار EMP يرفض الحفظ قبل إنشاء فهرس الدخول ويؤدي إلى INVALID، وأن الأكواد المنفصلة تمكن الكاشير وأمين المخزن والمحاسب من الدخول بالبريد والهاتف في شركة واحدة. اختبار فقط بالتزامن مع تحديث Android 16 ولا يتطلب نشر الدوال.

الملفات: login.test.js. فحص الفروق النصية ناجح.

### 2026-12-26 — 26 Index employee shift history and journal queries

لتحديث Android 26 بعد 4804a96 أضفنا فهرسين لاستعادة ورديات وقيود صاحب الحساب حسب تاريخ تحديث الخادم بدلاً من اقتصار الاستعادة على الإدارة. لا تغيير للقيود أو القواعد أو الدوال. تحقق JSON وتفرد الفهرسين محلياً. يلزم نشر firestore:indexes وانتظار الجاهزية، لم يتم نشرهما أو اختبار الإنتاج.

الملفات: firestore.indexes.json. فحص الفروق النصية ناجح.

### 2026-12-27 — 38 Remove redundant employee index hashes and isolate guest documents

اعتماد فهرس للدلالة فقط، وإزالة نسخة التجزئة من البريد والهاتف عند حفظ العضو مع الإبقاء على مصادقة العضو الحالية. ربط مستند الضيف بهوية Firebase. اختبارات Firestore وAuth المحلية ناجحة. يتطلب نشر saveEmployee والقواعد وتحديث Android 38، السجلات القديمة تحتاج إعادة حفظ. لا تغيير محاسبي.

الملفات: firestore.rules employeeAuth.js login.test.js onboarding.mjs. فحص الفروق النصية ناجح.

### 2026-12-27 — 42 Return linked employee ledger ID without payroll data

إرجاع مرجع الحساب من سجل الموظف المرتبط ضمن معاملة الدخول. نجحت اختبارات Firestore والمصادقة المحلية بما فيها غياب الراتب. يلزم نشر resolveEmployeeLogin.

الملفات: passwordLogin.js login.test.js. فحص الفروق النصية ناجح.

### 2026-12-27 — 43 Publish ledger link and signal membership changes

تحديث مرجع الحساب من سجل الموارد عند الربط والدخول، وتنبيه الأجهزة عند تغييره دون نقل الراتب. نجحت محاكاة الدخول والصلاحيات. نشر الدالتين مطلوب.

الملفات: employeeAuth.js passwordLogin.js login.test.js. فحص الفروق النصية ناجح.

### 63 — الإشعارات والتعاميم
صندوق منفصل لكل عضو تحت notifications/{uid}/items. إنشاء الخادم فقط، المستلم يقرأ ويؤشر القراءة. تعاميم المالك والمدير بحد ثلاثة للشركة بتوقيت عدن، دفع معرّفات فقط. الوظائف في companyNotifications.js والسياسة واختبارها بجانب تعديل قواعد Firestore وemployeeAuth وindex. تم فحص صياغة JS ومنطق السياسة فقط. يلزم اختبار المحاكي قبل نشر functions وfirestore:rules. لا تغيير للقيود.

### 65 — ترجمة رسائل المطور العامة
ملف functions/src/developerTranslation.js واختباره functions/test/developerTranslation.test.js. العربية و٣٦ لغة مطابقة لقنوات الميكروتيك. تمرير cloud اختياري وقد يفوتر، وallowGtx اختياري غير مضمون. لا تمرر بيانات الشركة. لم تربط الدالة بصفحة الإدارة أو بمعالج إرسال حي. فحص ثلاث حالات بمحاكاة JavaScript فقط.

### 70 — 2026-12-28 — Diagnose Eventarc identity and retry only Firestore triggers
أخفق نشر المشغلات التسعة برفض صلاحية وكيل Eventarc بعد إنشاء هويته. أضفت scripts/eventarc.sh لإعادة المحاولة فقط أو فحص الدور وإصلاح الربط المباشر المفقود صراحة. يرتبط بمرحلة 63 وإشعارات التطبيق 392d920. لا تغيير للقيود أو البيانات أو مسارات المزامنة. نجحت محاكاة الفحص والإصلاح المتكرر ومطابقة قائمة المشغلات واختبارات السياسة والترجمة الأربعة. اختبار تسجيل الدخول يحتاج محاكي Firestore غير متاح. لم يتوفر دخول للمشروع الحي ولم يُنفذ نشر أو تعديل IAM. ابدأ بـ --retry ثم تحقق من الدور عند تكرر الخطأ.

### 74 — 2026-12-28 — Deliver announcements atomically and verify inbox membership
يرتبط بتعديل أندرويد Adapt merchant reports and review ledger and inbox delivery. كان الإرسال يحفظ الطلب ويترك التوزيع لمشغّل سبق أن تعثر نشره. في functions/src/companyNotifications.js أصبحت كتابة الصناديق والحصة في معاملة واحدة مع إرسال FCM مباشر وإعادة محاولة عبر المشغّل. دالة companyInbox تستمد المستلم من المصادقة وتتحقق من العضوية وتعرض أحدث مئة عند تعذر المستمع. لا تغييرات للقيود أو مزامنتها أو ترحيل. أضيف functions/test/announcement.test.js وtests/inbox.mjs وضُبط توقيع الاختبار المبكر في functions/test/login.test.js للمحاكي. نجحت اختبارات Node الستة واختبارات القواعد والتهيئة على محاكي Firestore مع محاكاة FCM وتوقيع الدخول. لم يتم النشر أو اختبار الأجهزة. يلزم نشر الدوال والقواعد والتحقق من Eventarc على المشروع الفعلي.

### 75 — 2026-12-28 — Guard monthly posting periods and record approval decisions
مرتبط بتعديل أندرويد Harden returns and add debt aging and monthly review. لم يكن هناك قفل شهري. أضيفت managePeriod في functions/index.js وsrc/periods.js مع طلب مسبب لمدة يوم ومراجعة وإقفال تراكمي بتوقيت عدن. يستطيع المالك اعتماد طلبه. لا ينشئ قيود إقفال أرباح. تحتفظ periods/review بالتفاصيل والتاريخ للمخوّلين وتعرض periods/current الحد للأعضاء. تحمي firestore.rules تواريخ الفواتير والسندات والمخزون والقيود ويحمي journalReversal.js الأصل والعكس. لم تتغير البيانات السابقة. يلزم مزامنة كل الأجهزة قبل الإقفال لتجنب رفض الكتابات المتأخرة. لا يتحقق الخادم من طوابير الأجهزة غير المتصلة.
نجحت اختبارات الدوال السبعة على المحاكي وtests/periods.mjs وinbox.mjs وonboarding.mjs بما فيها حدود التاريخ والرفض وانتهاء الطلب. لم يُختبر الإنتاج. انشر القواعد والدالتين managePeriod وreverseJournalEntry وحدث الأجهزة قبل الاستخدام. لا ترحيل يدوي.

### 76 — 2026-12-29 — Replace employee device during verified login
مرتبط بأندرويد Fix employee device handoff and compact layouts. كان التطبيق يطلب حذف جهاز قبل المصادقة. يتحقق passwordLogin.js من كلمة المرور والعضوية والجهاز المختار ويستبدله ضمن معاملة الدخول عند بلوغ الحد. لا تغيير مالي أو ترحيل. نجح login.test.js على محاكي Firestore بما فيه رفض كلمة المرور الخاطئة والجهاز القديم. لم يختبر على هاتفين. انشر resolveEmployeeLogin قبل تحديث التطبيق. لا يلغي ذلك رموز المصادقة السابقة فورًا.

### 81 — 2026-12-29 — Record staff and device changes in server transactions
لم يحتفظ الدخول بسجل مستقل. يكتب passwordLogin وemployeeAuth أحداث الدخول والاستبدال وحفظ الموظف في staff_history للشركة ضمن المعاملة مع فروق حقول محددة فقط. تمنع firestore.rules كتابة العملاء وتقصر القراءة على الإدارة النشطة المخولة. لا أثر مالي ولا ترحيل للتاريخ السابق. نجحت الاختبارات السبعة واختبار tests/staff.mjs للعزل على المحاكي. لم يختبر الإنتاج. يلزم نشر firestore:rules وfunctions:saveEmployee وfunctions:resolveEmployeeLogin. مرتبط بتعديل أندرويد Browse staff history by employee, device and operation.

### 85 — 2026-12-29 — Post monthly payroll and settlement atomically
لم تكن هناك دورة رواتب. أضيفت postPayroll في functions/src/payroll.js وindex.js للمالك والمدير النشطين. يسجل استحقاقاً واحداً لكل موظف وشهر من 5201 إلى حساب الموظف، وصرفاً مستقلاً إلى صندوق أساسي، مع إشعار المزامنة ومنع العكس المباشر في journalReversal.js والكتابة المباشرة في firestore.rules. تفترض التسويات أن السلف والعجز سبق قيدها ولا تتحقق من مستنداتها. لا ترحيل تاريخي. نجحت اختبارات المحاكي الثمانية بما فيها التزامن والإقفال واختبارا staff وperiods للقواعد. لم ينشر في الإنتاج. انشر القواعد وpostPayroll وreverseJournalEntry مع أندرويد Review payroll accruals and pay employees from base currency boxes.

### 87 — 2026-12-29 — Require a shared manager decision for device removal
استبدل passwordLogin الاستبدال الذاتي بطلب بعد تحقق كلمة المرور. تنشئ deviceRequests إشعاراً داخلياً للمالك والمدير والمخول بإدارة المستخدمين عدا صاحب الطلب، وتحذف جميع النسخ في معاملة القرار الأول وتوثق النتيجة. قيدت القواعد تحرير جهاز الموظف عند الخروج بجهاز الرمز. لا أثر محاسبي. نجح login.test.js بالتزامن وstaff.mjs للعزل. لم يختبر الإنتاج. انشر resolveEmployeeLogin وdecideDeviceRequest والقواعد مع أندرويد Request employee device removal through the company inbox. يلزم دخول جديد للرموز القديمة لتحمل معرّف الجهاز.

### 91 — 2026-12-29 — Validate employee deductions against posted journal sources
كانت السلفة والعجز مبالغ يدوية دون ربط. يتحقق payrollSources مع payroll من نوع القيد والحساب والتاريخ والعكس والتوازن ويحتفظ بالمستخدم من كل قيد في payroll_sources داخل معاملة الاستحقاق. تُستبعد القيود السابقة على آخر تسوية يدوية لنفس النوع والموظف احترازاً. يمنع journalReversal والقواعد العكس المباشر لمصادر مستخدمة. لا تغيير لقيدي المصروف والدفع ولا إعادة كتابة للمسيرات القديمة. نجح payroll.test.js للتجزئة والتكرار والحساب المخالف والعكس واختبارا staff وperiods على المحاكي. لم يختبر الإنتاج. يلزم نشر postPayroll وreverseJournalEntry والقواعد مع أندرويد Select posted advances and shortages for payroll. يلزم تحديث العميل لإدخال خصومات مرتبطة.

### 92 — 2026-12-29 — Verify payroll claims and derive reversal lines from originals
كان journalReversal ينسخ رأس العكس دون سطور من العميل. أصبح يعكس سطور الأصل المتوازن بمعرفات مستقلة ويتحقق من العكس السابق حتى إن وصل بالمزامنة، ويوفر checkOnly للتحقق من التسوية دون كتابة. لا تصحيح تلقائياً للسجلات القديمة. نجح اختبارا payroll.test.js وperiods.test.js على المحاكي بما فيه العكس المنفصل والتسوية الجزئية وتجاهل المبلغ المرسل. لم يُختبر الإنتاج. انشر reverseJournalEntry قبل تطبيق Check payroll sources before local reversal and shortage transfer. الفحص المسبق لا يحجز المصدر بين الجهاز والخادم.

### 93 — 2026-12-29 — Block shift transfers after payroll settlement
لم يكن الفحص المسبق لأندرويد f4570df يحمي من تحويل متأخر عند المزامنة. يكتب payrollSources قفل الوردية ونوع العجز ضمن معاملة الاستحقاق حتى للتسوية الجزئية وتمنع firestore.rules رفع التحويل اللاحق. لا يغير القفل أرصدة أو قيوداً. نجحت اختبارات القواعد الأربعة ومنها staff واختبارات الدوال الثمانية ومنها payroll على المحاكي. لم يختبر الإنتاج أو جهازان فعليان. انشر القواعد وpostPayroll ثم استخدم functions/scripts/shiftLocks.js لكل شركة مع معرف المشروع والشركة و--check ثم --apply للتسويات المرتبطة القديمة. يعرض التعارضات دون إصلاح مالي. قد يبقى تحويل محلي رفضته السحابة بانتظار مراجعة.

### 98 — 2026-12-29 — Isolate quotation snapshots and enforce one customer decision
أضيفت quotations في firestore.rules مع tests/staff.mjs لحفظ نسخة لكل مسودة بيع مرتبطة بالمنشأة ومنشئها. لا ترحيل مالي. يرفض الخادم تبديل العرض أو القرار والقبول بعد انتهاء الصلاحية. نجح اختبار القواعد على المحاكي. لم يُنشر. انشر القواعد قبل أندرويد Issue and review sales quotations before posting.

### 103 — 2026-12-29 — Version and audit company cost allocations
أضيفت دالة costCenters في index وsrc/costCenters لتوزيع قيد أو فاتورة وتكلفتها حسب نسب مجموعها 100٪، مع رقم نسخة وسجل قبل وبعد ومنع التعديل على الفترة المقفلة. تحفظ تحت الشركة دون تعديل الأستاذ أو أرصدة المزامنة. نجح costCenters.test على المحاكي للعزل والتعارض والنسب والإقفال والتاريخ. لم يُختبر الإنتاج. انشر functions:costCenters قبل أندرويد Reconcile cost centers with ledger profit.

### 104 — 2026-12-29 — Expose paged allocation history to authorized reviewers
أضيف إلى costCenters اسم المنفذ والسبب الاختياري وسجل قبل وبعد بصفحات من 30 تعديلاً. لا يغير القيود ولا يكشف السجل لغير المدير أو المحاسب المخوّل. نجح costCenters.test للمراجعة والعزل والتنقل على المحاكي. لم يختبر الإنتاج. حدّث functions:costCenters قبل أندرويد Inspect cost allocation changes and record reasons.

### 105 — 2026-12-29 — Guard monthly fixed asset depreciation in a single transaction
لم يكن للأصول سجل إهلاك. أضفنا في functions/src/fixedAssets.js وfunctions/index.js دالة manageAssets لتسجيل أصل قائم دون تكرار الشراء ومراجعة أقساط القسط الثابت ضمن الشركة. يُعتمد الشهر المكتمل بتوقيت +3 فقط ويُحدّث المجمع والقيد وإشارة المزامنة ذريًا. تحمي firestore.rules وjournalReversal.js القيد من الإنشاء والعكس المباشرين. تحقق محاكي functions/test/fixedAssets.test.js من الصلاحيات والعزل والتقريب والإقفال وتنافس اعتمادين والعكس. أضيف اختبار القواعد إلى tests/staff.mjs. لم ننشر أو نختبر الإنتاج. انشر manageAssets وreverseJournalEntry والقواعد قبل أندرويد Review and approve monthly depreciation from financial reports. للتجربة فقط حتى إضافة التصحيح والبيع والاستبعاد.

### 108 — 2026-12-29 — Prototype hosted quotation walkthrough and inventory help screens
لم يوجد دليل مستضاف لعرض السعر. أضيف نموذج عربي مستقل بأربع خطوات في public/help/ar/Quotation.html ودراسة GUIDE108 لجرد الأنشطة والتقارير وربطها لاحقًا بمفتاح الشاشة دون بيانات المستخدم. نجح اختبار التنقل والإعادة عبر Node. لم يُختبر متصفح الهاتف ولم يُنشر Hosting. لا تغيير محاسبي أو مزامنة. راجع public قبل النشر. يرتبط بكوميت أندرويد Separate quotation workspace and print issued offers.

### 109 — 2026-12-29 — Add hosted sales, dashboard and quick expense walkthroughs
كان دليل عرض السعر منفردًا. أضفنا في public/help/ar صفحات SalesActivity.html وMainActivity.html وQuickExpense.html للمبيعات وتخصيص البطاقات وتقرير الفترة والمصروف السريع. تستخدم المحاكاة بيانات افتراضية دون أي كتابة محاسبية أو مزامنة أو إرسال معلومات المنشأة. اختُبر تحميل الأدلة الأربعة في Chromium بعرض 320 و1280 وتغيير الفترة وترتيب البطاقات وفتح التقرير ورفض المبلغ الفارغ وخصم ٣٬٠٠٠ تجريبيًا. لم يُختبر الربط على هاتف أو النشر الحي. انشر Hosting لمشروع safi-hpp قبل توزيع كوميت أندرويد Connect screen help, localize seeded accounts and reorder navigation. لا ترحيل.

### 110 — 2026-12-30 — Build interactive guides from recorded Safi screens
حلّت لقطات المقاطع السبعة وقالب Safi-Sales.html من كوميت أندرويد 77f1bb1 محل البطاقات الرمزية. في public/help/ar أصبحت MainActivity وQuickExpense وQuickVoucher وPurchasesActivity وAddProductActivity تعتمد على لقطات فعلية. يفتح + في SalesActivity مسار الصندوق المحلي أو التحويل للدولار والفكة. يحاكي Quotation حقول الإصدار والمشاركة والطباعة فوق لقطات الأصناف المشتركة لعدم وجود تسجيل خاص. يبدل الدليل المظهر حسب النظام أو يدويًا بتعديل ألوان العرض. الملفات مستقلة ولا تنفذ أي معاملة أو مزامنة. اختبارات tests/hosted_guides.py تتحقق من الصور والمواضع والتفرعات والمظهر في Chromium بعرض 360 و1280. لم يُختبر جهاز فعلي أو النشر الحي. راجع بيانات العرض في اللقطات قبل نشر Hosting فقط إلى safi-hpp ثم وزع أندرويد Link recorded tutorials and explain multi-currency payment steps. لا ترحيل.

### 111 — 2026-12-30 — Align walkthrough hotspots with recorded controls
كانت بعض المؤشرات تغطي الصف المجاور. راجعنا 66 خطوة في صفحات public/help/ar السبع وصححنا مواضعها ولقطة مفتاح الوحدات. تقاس عناصر عرض السعر المركبة مباشرة عند تغيير العرض. نجح tests/hosted_guides.py الموسع بعرض 360 و1280 في Chromium بما فيه قياس حدود عناصر العرض والتنقل. لم ننشر أو نختبر هاتفًا فعليًا. يلزم نشر Hosting فقط. لا أثر محاسبي أو على البيانات والمزامنة. مرتبط بتعديل أندرويد Prevent repeated quotation opens during server checks.

### 113 — 2026-12-30 — Route document reviews to independent company approvers
أضفنا ledgerReview في functions/src/ledgerReviews.js وfunctions/index.js. يطابق الخادم مستندًا سحابيًا بالرقم والمبلغ، ويشترط عدم وجود القيد المرتبط عند إحالة فاتورة بلا قيد. إحالة واحدة معلقة لكل مستند، تخص مسؤولًا آخر، تبطل بتغيير النسخة أو بعد 24 ساعة. يغلق القرار جميع نسخ الجرس ويسجل النتيجة في ledger_decisions وstaff_history. لا تفويض تعديل مالي ولا تغيير للأرصدة. نجح اختبار functions/test/ledgerReviews.test.js على محاكي Firestore للعزل والتزامن وانتهاء الطلب وتغيّر المستند ووجود القيد. لم ينشر أو يختبر على الإنتاج. انشر functions:ledgerReview قبل أندرويد Add approval center and refer ledger findings for review. لا ترحيل.

### 114 — 2026-12-30 — Allow authorized managers to remove a specific device binding
كانت الإزالة مرتبطة بطلب مسبق. أضفنا revokeEmployeeDevice في functions/index.js وfunctions/src/deviceRequests.js للتحقق من المسؤول والعضو ونسخة الاقتران وآخر نشاط وإغلاق الطلب وإشعاراته وتوثيق الإزالة ذريًا دون مساس ببقية الأجهزة أو القيود. نجح اختبار functions/test/deviceRevoke.test.js بمحاكي Firestore. لا إبطال لرمز الدخول، يتطلب اكتشاف الإزالة اتصال الجهاز. لم ينشر أو يختبر على هاتف. انشر functions:revokeEmployeeDevice قبل أندرويد Add synchronization and employee device reports. لا ترحيل.

### 122 — 2026-12-30 — Check outstanding depreciation before locking a month
كان الإقفال يمنع لاحقًا إهلاك أصل مستحق. يفحص functions/src/periods.js الأصول عند الطلب والاعتماد داخل المعاملة ويعيد الأصل والشهر، ويقصر اعتماد الفتح على المالك ويستبعد العضو المحذوف. لا تعديل للأرصدة أو ترحيل بيانات. نجح اختبار periods.test.js وfixedAssets.test.js بمحاكي Firestore بما فيه تسجيل أصل بين الطلب والقرار. لم ينشر أو يختبر إنتاجيًا. انشر functions:managePeriod مع أندرويد Review period history and outstanding depreciation.

### 128 — 2026-12-30 — Host bilingual product and partner import templates
كانت القوالب محلية بالعربية. أضيفت أربعة ملفات XLSX فارغة في public/templates للأصناف والأطراف بالعربية والإنجليزية لخطوة الجولة والإعدادات في أندرويد «Connect bilingual imports and guarded openings for existing partners». لا قيود أو بيانات أو تغييرات مزامنة. نجح فحص أرشيف الملفات. يلزم نشر Hosting وحده وفحص الروابط بعد النشر. يتخطى الكوميت الدفع التلقائي الشامل لتجنب نشر الدوال.

### 129 — 2026-12-30 — Check the temporary partner opening window against server time
بعد نشر قوالب 1008dd3 عبر Hosting وحده وفحص تطابق الروابط الأربعة، أضيفت partnerOpeningWindow في index.js وsrc/openingWindow.js للتحقق من العضوية ووقت إنشاء مستند المنشأة الأصلي قبل يناير ووقت الخادم خلال يناير 2027 بتوقيت عدن. لا تعديل بيانات أو أرصدة. نجحت حدود الوقت ورفض الزائر واختلاف المنشأة في test/openingWindow.test.js. يلزم نشر الدالة وحدها لأندرويد «Connect bilingual imports and guarded openings for existing partners». لم تختبر جلسة حقيقية.

### 129.1 — 2026-12-30 — Allow qualifying companies to start immediately
وفق توضيح المالك عُدلت openingWindow.js بعد 4aebc8c لإتاحة الإجراء فورًا للمنشآت الموجودة قبل 1 يناير 2027 وانتهائه أول فبراير بتوقيت عدن. نجحت اختبارات الدالة بما فيها ديسمبر. لا أثر مباشر على الأرصدة أو المزامنة. يلزم إعادة نشر partnerOpeningWindow والتحقق بجلسة حقيقية مع أندرويد المرحلة 129.

### 131 — 2026-12-30 — Add English walkthroughs and bilingual practice for thirteen topics
كانت صفحات اللقطات السبع عربية فقط. أضيفت public/help/en مع تعليمات إنجليزية فوق اللقطات العربية الأصلية، وpractice.html وpractice.js لتمارين اختيار تفاعلية في 13 موضوعًا دون بيانات حقيقية أو تخزين. ربط أندرويد بعنوان Link bilingual help and practice topics. نجحت اختبارات Chromium عبر english_guides.py وpractice.py، دون هاتف فعلي أو محاكاة مصورة للموضوعات الجديدة. يتطلب نشر Hosting وحده دون دوال أو ترحيل.

### 134 — 2026-12-30 — Suggest guide language from browser preferences
كانت الأدلة تعرض لغة الرابط فقط. أضيف language.js إلى صفحات help الأربع عشرة والتدريب لاقتراح العربية أو الإنجليزية حسب لغة المتصفح أو إرشاد المستخدم إلى ترجمة المتصفح للغات الأخرى. اللقطات صور ثابتة لا تترجم تلقائيًا. نجح tests/language.py في Chromium بثلاث لغات مع حفظ الموضوع وإغلاق الاقتراح. لم يختبر هاتف حقيقي. لا تغيير حسابات أو بيانات أو مزامنة ولا يلزم ترحيل. يلزم نشر Hosting وحده. تطبيق المرحلة المقابلة بعنوان Localize amount words and track purchase expiry separately.

### 143 — 2026-12-31 — Verify stock review evidence and invalidate stale decisions
كانت إحالة فرق المخزون تفشل عند وجود قيد للفاتورة. يفصل ledgerReviews.js طلبات المخزون عن القيد الناقص ويعيد جمع الحركات وأثر 1104 عند الطلب والقرار ويحفظ بصمة نسخ المصادر. لا تعديل محاسبي ولا تغيير للمزامنة. نجح ledgerReviews.test.js في المحاكي بما فيه تغيير التكلفة وتزامن قرارين. لم يُختبر الإنتاج. يلزم نشر functions:ledgerReview قبل تطبيق المرحلة 143 بعنوان Route stock discrepancies separately from missing journals. المرحلة السابقة 1e813bf.

### 144 — 2026-12-31 — Serve a bilingual read-only owner dashboard
كانت صفحات Hosting للتعليم فقط. أضيف public/owner وownerOverview في functions/index.js وsrc لعرض ملخص الأستاذ والفروع والمستخدمين والورديات والطلبات بالعملة الأساسية من لقطة قراءة محدودة. يتحقق الخادم من المنشأة النشطة والملكية والعضوية ومُنِع تغيير ownerUid بتحديثات العميل في firestore.rules. لا ترحيل أو تعديل للإجماليات أو المزامنة. نجحت 15 حالة دوال بالمحاكي وأربع مجموعات قواعد وowner_web.py في Chromium بمصادقة محاكاة. لم يختبر دخول إنتاجي. يلزم نشر القواعد ثم functions:ownerOverview وhosting والتحقق من تفعيل موفري الدخول وحساب الويب. يرتبط بتطبيق Open the owner dashboard from company settings. المرحلة السابقة dcb262d.

### 144ب — 2026-12-31 — Retire the standalone owner portal before deployment
بناءً على استبعاد لوحة المالك أزيلت public/owner ودالة ownerOverview وتصديرها واختباراتها قبل نشرها. بقيت حماية ownerUid واختبارها. واجهة HTML المستقبلية للموظفين تتطلب صلاحيات مستقلة. لا أثر محاسبي أو تعديل للبيانات أو المزامنة. فُحص غياب التصدير ولم تُنشر اللوحة من هذه الجلسة. يقابله Remove the standalone owner settings link. المرحلة السابقة e7abd76.

### 145 — 2026-12-31 — Restrict commission plans to payroll managers
أضيفت commission_plans إلى firestore.rules لربط خطة الموظف بالبائع والتحقق من الأساس والشهر والنسبة والمحرر. نجح tests/staff.mjs على المحاكي بما فيه رفض معدل غير صالح وربط موظف آخر. لا ترحيل محاسبي أو تغيير للمزامنة. انشر القواعد قبل تطبيق Connect saved seller commissions to payroll review. لم يختبر الإنتاج. السابقة 85ca224.

### 146 — 2026-12-31 — Certify matching bank statements against cloud journals
لم يكن اعتماد المطابقة متاحًا. أضيفت confirmBankStatement في functions/index.js وsrc/bank.js للتحقق من صلاحية المسؤول والحساب والتاريخ والمبلغ ورقم القيد، وحفظ بصمة اعتماد واحدة في bank_confirmations للحساب والفترة دون كتابة قيد. نجح test/bank.test.js في المحاكي بما فيه التكرار والعزل وتغيير البيانات. لم تختبر كشوف حقيقية. تنشر الدالة قبل تطبيق Compare Excel statements and confirm unambiguous bank matches. السابقة 79ac2a6.

### 147 — 2026-12-31 — Protect tenant selling price lists and contracts
لم يكن هناك مخزن للأسعار الخاصة. أضيفت في firestore.rules مجموعة selling_prices لكل منشأة مع التحقق من المؤلف والوقت والقيمة وحصر الكتابة بالمالك والإدارة والقراءة لهم ولموظف البيع المفعل. نجح tests/staff.mjs على المحاكي بما فيه منع الكاشير من الكتابة وعزل المنشآت. لا تعديل للقيود أو ترحيل للبيانات القديمة. لم تختبر بيئة الإنتاج. انشر firestore:rules قبل تطبيق Apply customer contracts and configurable selling price lists. السابقة ceb031e.

### 148 — 2026-12-31 — Provide bilingual price list workbooks and verify atomic batches
لم تتوفر قوالب للقوائم. أضيف prices-ar.xlsx وprices-en.xlsx في public/templates. تحقق قارئ التطبيق من نسختين معبأتين مع حفظ أصفار الباركود. نجح tests/staff.mjs في المحاكي لحفظ 50 سعرًا ورفض دفعة بآخر صف غير صالح دون تغيير الأول. لا ترحيل أو تغيير للقيود أو المزامنة. يتطلب نشر Hosting وقواعد 7bd3989 مع تطبيق Import reviewed base unit price lists from Excel. لم يختبر التحميل من الإنتاج. السابقة 7bd3989.

### 149 — 2026-12-31 — Supply bilingual account opening workbooks
أضيف قالبا accounts-ar وaccounts-en إلى public/templates لرمز الأب والحساب والاسم والمدين والدائن. طابقنا ملفي التطبيق اللذين قرأهما اختبار AccountWorkbookTest. لا تعديل لقاعدة البيانات أو المزامنة أو القيود. انشر Hosting لإتاحة الروابط. التطبيق Import leaf accounts with reviewed opening balances يتضمن القالبين أيضًا. لم يختبر الإنتاج. السابقة 2e660b5.

### 150 — 2026-12-31 — Extend bilingual product templates with opening inventory
أضيف المخزن والكمية الافتتاحية في public/templates/products بالعربية والإنجليزية. تطابقت النسخ مع ملفات التطبيق المقروءة في اختبار الاستيراد. لا ترحيل أو تعديل لقواعد المزامنة. التطبيق Import opening inventory alongside new products يسجل الحركة والقيد عند التأكيد. وزع التطبيق أولًا ثم انشر Hosting. لم يختبر التنزيل من الإنتاج. السابقة 7a50504.

### 151 — 2026-12-31 — Preserve period boundaries across daily and monthly approvals
كان الإقفال شهريًا. أضيف إلى periods.js إقفال يومي واستعادة الحد السابق مع فحص إهلاك آخر الشهر. نجح اختبار periods.test.js بالمحاكي قبل دمج تحديث الأصول، ولم يختبر الإنتاج. لا قيود جديدة. انشر managePeriod مع تطبيق Review daily and monthly period locks. السابقة cc81b80.

### 152 — 2026-12-31 — Validate fixed asset posting account roles
كان نوع الحساب وحده يسمح بمجمع مدين. تتحقق fixedAssets.js من الطبيعة والتمييز بين الأصل والمجمع والصندوق والبنك، وتربط سطر المورد بطرفه وتمنع التعديل بعد افتتاح. لا تغيير للقيود الحالية. اختبر fixedAssets.test.js على المحاكي مولد ١ بحسابين مخصصين وإعادة القراءة والتعديل والقيد ومنع التغيير بعد الترحيل. نجح اختبار الفترات. لم يختبر الإنتاج. راجع الحسابات القديمة الخالية من الطبيعة قبل نشر manageAssets مع Bind validated category and depreciation accounts. السابقة f36bf18.

### 153 — 2026-12-31 — Publish responsive bilingual application help
بعد 73d16fb نُقل دليل Android من d0292ef إلى public/help/index.html. أزيل السيناريو وروابط المستودعات والأسماء التقنية الظاهرة، واستبدل الجدول ببطاقات الأدوار واختيرت لغة الأدلة الفرعية حسب الصفحة. تحقق Chromium محلياً من 55 شاشة و7 بطاقات بعروض 320 و375 و1150. لا تغيير للدوال أو البيانات أو القيود. النشر المطلوب Hosting فقط ويتصل بتعديل Android لربط دليل التطبيق. لم تُختبر أجهزة فعلية.

### 154 — 2026-12-31 — Verify asset writeoff and prevent duplicate disposal
بعد ed60aac وبالتنسيق مع مرحلة Android 173 بعد 6b70086، وسّعنا functions/test/fixedAssets.test.js ليتحقق بعد إهلاك مولد ١ من خسارة الاستبعاد وتوازن القيد ورفض التكرار والإهلاك اللاحق. نجح الاختبار على محاكي Firestore. لا تغيير تشغيلي أو ترحيل أو نشر لهذا الاختبار ولم يُختبر بيع فعلي.
استدراك توثيقي للكوميت cc81b80 بعنوان feat(assets): edit linked accounts before first post. أضاف functions/src/fixedAssets.js خيار إثبات الاقتناء نقدًا أو عبر البنك أو المورد، والأرصدة القديمة دون حركة نقد، مع تقييد تغيير الحسابات قبل الترحيل. يتطلب تفعيل ذلك نشر manageAssets ومراجعة طبيعة الحسابات القديمة. لا يثبت هذا الاختبار نشر الدالة أو صحة جميع طرق الدفع في الإنتاج.

### 155 — 2027-01-01 — Bind ledger inbox expiry and verify competing decisions
بعد 4c8bea7 ومع Android c9fce83 أضاف functions/src/ledgerReviews.js مهلة المراجعة القائمة إلى إشعاراتها الجديدة، وطابق المبلغ والرقم صراحة مع نسخة المصدر عند القرار وتجديد الطلب. نجح اختبارا ledgerReviews وdeviceRevoke على محاكي Firestore بما فيهما رفض التغيير والحسم مرة واحدة. لا تغيير قيود أو ترحيل أو مزامنة محلية. يلزم نشر ledgerReview وتحديث التطبيق. لم يُختبر الإنتاج.

### 156 — 2027-01-01 — Coordinate recurring expense reviews across installations
بعد 6c0d24f ومع Android e75ba64 أضفنا expenseSchedule في functions/index.js وsrc/expenseSchedules.js وتحققنا عبر test/expenseSchedule.test.js على محاكي Firestore من عزل المستخدم ومرساة نهاية الشهر وتنافس جهازين. ينشئ الخادم استحقاقًا للمراجعة ولا يرحّل أي قيد، ويغيّر الدورة عند قراءة الجدول بعد مزامنة سند مطابق. لا ترحيل للجداول المحلية. يلزم نشر الدالة وربط التطبيق، ولم تُختبر الأجهزة الحقيقية.

### 157 — 2027-01-01 — Move warehouse stock in a single transaction
بعد 795900d وبالتنسيق مع Android 180 بعد a83d774 أضيفت transferStock في functions/index.js وsrc/warehouseTransfer.js. يتحقق الخادم من العضوية وصلاحية المخزون والفترة والمخزنين ضمن الفرع ومطابقة الرصيد بالحركات. يحفظ رقم الطلب وحركتين متقابلتين لكل دفعة ويحدّث أرصدة الصنف وإشارة المزامنة معًا دون قيد أرباح أو تعديل متوسط التكلفة. نجح test/transferStock.test.js على المحاكي بما يشمل التنافس والإعادة والعزل والتوازن. لا ترحيل. يتطلب نشر transferStock وتحديث التطبيق واختبار جهازين قبل التعميم، ولم تُختبر أحجام حركات الإنتاج الكبيرة.

### 158 — 2027-01-01 — Review and settle shared warehouse counts
بعد 476d5c2 ونشر transferStock في 53059151453، ربطًا بتطبيق d32018b، أضيفت teamCount في functions/index.js وsrc/teamCount.js. جلسة واحدة لكل مخزن حتى 100 فرق و24 ساعة. تُراجع نسخة المنتج والرصيد والتكلفة قبل اعتماد المالك أو المدير. تُؤرشف الجلسة وتُسجّل الحركات وفروق 1104 و5102 الصافية وإشارات المزامنة ذريًا. لا قيد إذا كان صافي الفرق صفرًا. نجح test/teamCount.test.js على المحاكي بما فيهما التنافس وتغيّر التكلفة والفترة المقفلة. يتطلب نشر teamCount وتحديث التطبيق، ولم تُختبر حسابات منشأة إنتاج أو هاتفان.

### 159 — 2027-01-01 — Validate and post expired warehouse writeoffs
بعد 564d58f ومع Android بعد 5a70097، أضاف expiredInventory.js مراجعة الرصيد المنتهي حسب المخزن والتشغيلة للمالك والمدير، وتسجيل إتلاف مسبب بعد مطابقة التكلفة والرصيد والمهلة المحاسبية. يخفض المخزون ويتحمل 5102 مصروف الإتلاف مقابل 1104 مع سجل مستقل وإشارة مزامنة. يمنع warehouseTransfer.js نقل الرصيد غير المرقم عند انتهاء تاريخ الصنف. نجحت اختبارات expiredInventory وteamCount وtransferStock بالمحاكي بما فيها الإعادة وتعديل التكلفة والإقفال. يلزم نشر الدالتين وتحديث التطبيق، ولم يحدث إتلاف فعلي.

### 160 — 2027-01-01 — Exercise simultaneous device request reviewers
بعد 3d650c2 وبالارتباط مع Android ‏9b9226a، كان اختبار deviceRevoke.test.js يغطي الإزالة المباشرة فقط. أضيف إرسال مكرر وموافقة مالك ومدير معًا والتحقق من حذف الإشعارين وتسجيل إزالة واحدة. نجحت الاختبارات الستة بالمحاكي للأجهزة والجرد والفترات والمراكز وإحالات الأستاذ. لا تغيير للبيانات أو القيود أو المزامنة ولا نشر مطلوب. لم يُختبر هاتفان فعليان.

## 2027-01-01 | 161 | ربط طلب حذف الحساب ومراجعته
كان نموذج الحذف بإعدادات وهمية ودون دالة. أضفنا functions/src/companyDeletion.js وربطها في index.js واختبار test/companyDeletion.test.js وصفحات public/help للحذف والشروط والخصوصية والدليل. المالك مسجل حديثًا، الطلب لمرة واحدة والإلغاء خلال 30 يومًا. المعالجة النهائية يدوية وفق ACCOUNT_DELETION.md. لا مساس بالدفاتر أو المزامنة ولا ترحيل. مجموعة طلبات خادمية مستقلة. نجح فحص JS واختبار المحاكي للتزامن والملكية والإلغاء والمهلة. لم نختبر حسابًا حقيقيًا أو حذف بيانات. يلزم نشر الاستضافة وrequestCompanyDeletion وتخصيص مسؤول للمتابعة. يقابله إعدادات Android في smart-accountant مرحلة 191 بعد ea5f20c.

## 2027-01-01 | 162 | جدولة الحذف والإلغاء والتنفيذ الفوري
بعد 07b7940 طلب المالك استبدال المراجعة اليدوية بحذف تلقائي للطلبات الجديدة بموافقة صريحة بعد 30 يومًا أو فور التأكيد. حدّثنا functions/index.js وsrc/companyDeletion.js واختباره وصفحات public/help وACCOUNT_DELETION.md. إلغاء مرتبط بمعرف الطلب، قفل وإعادة محاولة، حذف بيانات المنشأة السحابية بما فيها الدفاتر والعضويات والفهارس مع حماية هوية المالك المشتركة. لا ترحيل ولا حذف محلي. نجح اختبار محاكي Firestore مع بديل Auth للحذف الفوري والمؤجل والمتفرعات والحساب المشترك، وفحص JS. لم تُحذف بيانات حقيقية ولم يختبر المجدول في الإنتاج. يلزم نشر الاستضافة والدالتين وتفعيل Cloud Scheduler. يقابله smart-accountant مرحلة 192 بعد 1653eda.

## 2027-01-01 | 163 | استعادة تصميم حذف الحساب وخيارات الدخول
كانت الحقول تظهر مباشرة. في public/help/delete-account.html وdelete-account.js استعدنا تصميم 8f485cf مع زري جوجل والبريد وإظهار الحقول عند الاختيار ومسحها عند الرجوع. لا تغيير للدوال أو البيانات أو المحاسبة والمزامنة ولا ترحيل. نجح فحص JS ومحاكاة اللغتين والرجوع وتبديل المظهر والحذف والإلغاء ببيانات وهمية بعرض 360. لم نستخدم اعتمادًا حقيقيًا. يلزم نشر الاستضافة فقط. متوافق مع smart-accountant 7978cc9.

## 2027-01-01 | 164 | إشارات تحديث الأصول وتوزيع المراكز
كانت نسخ التقارير على الأجهزة الأخرى تنتظر التحديث اليدوي. تكتب functions/src/costCenters.js وfixedAssets.js إشارة منفصلة لكل تقرير في منارة المنشأة داخل معاملة التعديل نفسها. دون تغيير مبالغ القيود أو ترحيل. نجح اختبارا المحاكي المقابلان في functions/test بما يشمل ثبات الإشارة عند الرفض وتغيرها عند النجاح. لم يختبر جهازان حقيقيان. نشر costCenters وmanageAssets فقط. يقابل smart-accountant المرحلة 193 بعد 7978cc9.

## 2027-01-01 | 165 | تدقيق اعتماد أرصدة نهاية السنة ومنع تكراره
كانت closeFiscalYear تقبل أرصدة العميل وتفشل الإعادة عند فقد التأكيد. تتحقق functions/src/fiscalYear.js داخل المعاملة من العضوية والحد السنوي بتوقيت عدن والقفل وعدم وجود طلب نشط ومن الحسابات والقيود والمبالغ. يُسترجع التأكيد للفاعل والبيانات نفسها. يمنع periods.js إعادة فتح فترة تكسر اعتماد سنة نهائيًا. لا ترحيل للبيانات السابقة ولا إنشاء قيد أرباح. لا تستبدل الإقفالات القديمة. نجحت اختبارات المحاكي fiscalYear.test.js وperiods والأصول والمراكز مع سباق اعتماد ورفض الاختلاف. لا اختبار إنتاج أو ضغط لأحجام كبيرة. يلزم نشر managePeriod وcloseFiscalYear مع smart-accountant مرحلة 196 بعد 5af9b44.

## 2027-01-02 | 166 | حدود الفترات بحسب منطقة المالك
كانت السنة واليوم والشهر تبدأ بتوقيت ثابت. تحفظ periods.js منطقة جهاز المالك الفعلي عند أول تهيئة فقط، وتحتفظ بأقصى قفل سابق. تستخدم fiscalYear.js وbusinessZone.js انتقال اليوم المحلي وتثبت حد السنة مع الاعتماد. تبقى السجلات القديمة دون تعديل ويظل سلوك العميل الشهري القديم إلى أن يهيئ المالك المنطقة. لا اعتماد سنوي دون تطابق المنطقة. نجح اختبار businessZone ومحاكي periods وfiscalYear لأربع مناطق، انتقال الصيف، منع تغيير المنطقة من مدير، واستمرار قفل سابق. لا اختبار هاتف أو إقفال إنتاجي. نشر managePeriod وcloseFiscalYear مع smart-accountant مرحلة 198 بعد 93cc5fb.

## 2027-01-02 | 167 | تفويض تجاوز سقف المبيعات
لم توجد موافقة مرتبطة بمسودة البيع. أضفنا saleApproval في functions/index.js وsrc/saleApproval.js لطلب موافقة المالك عبر صندوق المراجعات، والتحقق من الموظف والصلاحية وتغير الرصيد والبصمة، واستهلاكها مرة واحدة خلال 24 ساعة. تحفظ sale_approvals القرار وsale_approval_history الطلبات المستبدلة. لا تعديل قيود أو ترحيل بيانات. نجح test/saleApproval.test.js بمحاكي Firestore للتزامن والصلاحية والتغيير. لم يُختبر جهاز أو ترحيل إنتاجي. يلزم نشر saleApproval وتحديث smart-accountant مرحلة 200 بعد 0688aec. التفويض يخص التطبيق المحدّث ولا يمنع كتابة العميل القديم.

## 2027-01-02 | 167 متابعة | توسيع اختبارات اعتماد البيع
تأكد نشر saleApproval في 68b7e2c بالتشغيل 53211595018، وربطها بالتطبيق e4085eb. كان فحص test/saleApproval.test.js يقتصر على التزامن والتفويض والتغيير، أضفنا عزل المنشأة والرفض وانتهاء المهلة وحد الائتمان دون خصم وتبديل البصمة قبل الاستخدام. نجح اختباره مع ledgerReviews في محاكي Firestore. اختبارات فقط دون نشر جديد أو تغيير محاسبي أو ترحيل بيانات أو مزامنة. لم تُختبر هواتف حقيقية.

## 2027-01-02 | 168 | تسوية التوزيع اليدوي عند الاتصال
كان كل جهاز يثبت التوزيع بمعزل عن الآخر. تضيف functions/index.js وsrc/settleVoucher.js تحققًا ذريًا بسجل إصدار لكل طرف في settlement_versions، ومراعاة للتوزيعات اليدوية والمرتجعات المرتبطة وقفل الفترة قبل إنشاء السند. لا تغيير قيود أو ترحيل. لا يشمل عملاء قدامى أو مبالغ غير موزعة. نجح test/settleVoucher.test.js بمحاكي Firestore لمحاولتين متزامنتين وإعادة الطلب والصلاحية والقفل والرصيد. يلزم نشر settleVoucher وربط smart-accountant مرحلة 201 بعد e4085eb. لم تختبر هواتف فعلية.

## 2027-01-02 | 169 | تسوية نتيجة السنة ومستحقات الشركاء
كان الاعتماد يثبت الأرصدة فقط. تضيف functions/index.js وfunctions/src/annualSettlement.js دالة settleFiscalYear للمالك بعد تثبيت ديسمبر وقبل إقفال فترة لاحقة. تقارن اليومية باللقطة وتصفّر الحسابات المؤقتة وترحّل النتيجة وتوزع المبلغ المختار بعد الخسائر في معاملة واحدة مع رفع منارتي المزامنة، بلا صرف أو تعديل اللقطات أو ترحيل قاعدة البيانات. الحسابات 3103 و2198 وفروعها محجوزة عند الاستخدام. نجح اختبارا fiscalYear وannualSettlement بمحاكي Firestore، بما فيهما إعادة الطلب والتقريب والخسائر. لم يُختبر جهاز فعلي. يلزم نشر settleFiscalYear وربط smart-accountant مرحلة 204 «اعتماد النتيجة السنوية وتوزيع الأرباح» بعد 03732b0.

## 2027-01-02 | 170 | مطابقة مستويات دليل الحسابات
كان احتساب المستوى من الأب المباشر يجعل فرع نتائج السنوات في المستوى الثاني لأن حقوق الملكية تتجاوز مستوى. في functions/src/annualSettlement.js أصبح التجميع في الثالث والترحيل في الرابع وفق smart-accountant مرحلة 204 «اعتماد النتيجة السنوية وتوزيع الأرباح». لا تغيير للمبالغ أو المزامنة ولا ترحيل. نجح test/annualSettlement.test.js الموسع على محاكي Firestore لسنتين متتاليتين مع خسارة السنة الثانية ورفض توزيعها والتحقق من المالك والمستوى. لا اختبار أجهزة. يلزم إعادة نشر settleFiscalYear.

## 2027-01-02 | 171 | سجل التسلسل وإسناد موارد الفروع
كان التحويل يكتفي بمعرف المخزن ولم يوجد ربط للوحدة. تضيف functions/src/branches.js وindex.js واجهة branchDesk للتحقق من العضوية وإسناد الموظفين والصناديق والمخازن بإصدار وسجل، ومقارنة الفروع، وحجز الأرقام وربطها بحركات فواتير مرحّلة وضمانها. يعدّل src/warehouseTransfer.js الرصيد والرقم في المعاملة نفسها ويحفظ فرعي الحركة ويقصر التحويل عبر الفروع على المالك عند التهيئة. لا قيود مالية جديدة ولا ترحيل إجباري. الموارد القديمة في الرئيسي افتراضيًا. تغيّر المنارة يحدّث نطاق الجهاز. اختبارات محاكي Firestore في branches.test.js وtransferStock.test.js للحجز والتنافس والمرتجع والضمان وعزل السجل وتوازن المخزن. لا عزل شامل لمجموعات Firestore القديمة ولا اختبار هاتفين. يتطلب نشر branchDesk وtransferStock وتحديث الأجهزة قبل التفعيل التجريبي. يقابله smart-accountant مرحلة 205 «ربط أرقام البيع والضمان وإدارة الفروع» بعد 8687370.

## 2027-01-02 | 172 | إتمام ضمان البيع وتقييد قراءة الفروع
كان الحجز يحتاج ربطًا يدويًا. تكمل functions/src/branches.js الآن الحجز مع الضمان والعميل من contacts بعد تطابق سطر البيع والحركة، وتعيد حالة معلقة عند تأخر الوصول. تُرسل خرائط الموارد للمالك. تقيّد firestore.rules قراءة المخازن والصناديق والفواتير والمرتجعات والسندات والقيود وحركات المخزون ونطاق الكتابة بعد تهيئة الفروع فقط. لا ترحيل أو تعديل محاسبي. غير المصنّف يبقى للمالك، ولا تشمل القواعد عزل كل بيانات المنتجات أو حذف نسخ سابقة على الأجهزة. نجحت اختبارات functions/test/branches.test.js وtransferStock واختبارات tests/branches.mjs والفترات والموظفين والوارد في محاكي Firestore. يلزم تحديث الأجهزة ونشر branchDesk وقواعد Firestore. لم تختبر أجهزة فعلية. يقابله smart-accountant «ربط أرقام البيع والضمان وإدارة الفروع» بعد 8687370.

## 2027-01-02 | 173 | نشر قواعد الفروع منفصلة
كان مسار .github/workflows/deploy-functions.yml يقتصر على الاستضافة والدوال. أضفنا خيار rules اليدوي لنشر firestore:rules وحدها دون تغيير النشر التلقائي. مرتبط بقواعد f21e24a ومرحلة Android 205. لا ترحيل أو تغيير حسابات أو مزامنة. نجحت فحوص قواعد المحاكي في 172 وفحص الفروق، ويبقى التحقق من نتيجة تشغيل النشر. لا اختبار هواتف.

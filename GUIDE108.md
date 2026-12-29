# دراسة الدليل التفاعلي لصافي برو

## النموذج المنفذ
ملف مستقل في public/help/ar/Quotation.html يشرح عرض السعر بأربع خطوات. يعمل دون مكتبات أو بيانات حسابات ويدعم تقليل الحركة. لم ينشر ولم يُربط بعد بزر المساعدة. لا تدخل صفحاته في بناء APK.

## مسار الربط المقترح
- يمرر BasicActivity مفتاح الشاشة إلى ScreenHelpHelper ثم ScreenHelpBottomSheet. يبقى الشرح النصي المحلي عند فقد الاتصال. يفتح زر الدليل في Chrome Custom Tabs على نطاق الاستضافة المعتمد بعد النشر والتحقق.
- اعتمد قائمة سماح للصفحات المنشورة حسب اللغة ومفتاح الشاشة. مثال https://safi-hpp.web.app/help/ar/Quotation.html . لا ترسل عنوان الشاشة المخصص أو معرف الشركة أو بيانات الموظف أو الفواتير. استخدم بيانات توضيحية فقط.
- يميز Quotation وضع العرض عن SalesActivity. تحتاج التقارير المشتركة إلى مفتاح نوع التقرير، والشيتات إلى مفاتيح مستقلة. لا تعرض رابط صفحة غير مكتملة.
- الأولوية للإعداد والبيع والشراء والمرتجعات والتحصيل ثم الجرد والتقارير والموظفين. لكل صفحة هدف ومثال وتفاعل ومراجعة للنتيجة وملاحظة عن الصلاحيات. اختبر العربية والإنجليزية والهواتف والتابليت وتكبير النص وقارئ الشاشة والاتصال البطيء.
- قبل الإطلاق اختبر نسخة معاينة من Hosting وافحص بقية public لأن نشر hosting يشمل الموقع كاملًا. انشر فهرس الصفحات المتاحة بعد التحقق منها.

## جرد أولي من ملف AndroidManifest
هذه نقاط دخول مرشحة للمراجعة. بعض الأنشطة تقنية ولا تحتاج شرحًا مستقلًا.

- AccountStatementActivity
- AccountsActivity
- ActivationActivity
- AddPartnerActivity
- AddProductActivity
- AllMovementsActivity
- BarcodePrintActivity
- EmployeesActivity
- ExecutiveFinancialReportActivity
- ExecutiveStatementActivity
- FinancialReportsActivity
- InvoiceSettingsActivity
- JournalEntriesActivity
- LoginActivity
- MainActivity
- OperationalDetailActivity
- PartnersListActivity
- PrintSettingsActivity
- ProductListActivity
- PurchasesActivity
- ReportsActivity
- SalesActivity
- SettingsActivity
- ShopProfileActivity
- StockCardActivity
- UsersActivity
- VoucherActivity
- WelcomeActivity

## أنواع التقارير المشتركة

- ASSETS
- CENTERS
- COMMISSION
- COUNT_SHEET
- FORECAST
- IDLE_STOCK
- INSTALLMENTS
- METRICS
- PAYROLL
- PROFIT_CHANGE
- QUOTES
- REORDER
- STAFF
- STAFF_HISTORY
- TOP

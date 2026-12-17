# دليل النشر المجاني الدائم وحماية قاعدة البيانات / Free Forever Production & Google Play Guide

## 1. استضافة مجانية 100% بدون بطاقة بنكية وبدون مسح قاعدة البيانات (Turso + Vercel)

تم تجهيز التطبيق للعمل مع **Turso** (قاعدة بيانات SQLite سحابية مجانية حتى 5 GB وبدون بطاقة بنكية) و**Vercel** (استضافة مجانية لا تنام أبداً وبدون بطاقة بنكية). كما تُحفظ الصور المرفوعة داخل قاعدة البيانات نفسها، لذلك **أي تعديل أو تحديث في الكود على GitHub لا يمس المنتجات أو الحسابات أو الصور نهائياً**.

### الخطوة 1: إنشاء قاعدة البيانات المجانية على Turso (`turso.tech`)
1. ادخل على **turso.tech** وسجّل بحساب **GitHub** (لا يطلب بطاقة بنكية).
2. أنشئ قاعدة بيانات جديدة (مثلاً باسم `qafilah-store`).
3. انسخ رابط القاعدة (**Database URL** — يبدأ بـ `libsql://...`) واضغط **Create Token** (بصلاحية Read & Write) وانسخ **Auth Token**.

### الخطوة 2: ربط المشروع على Vercel (`vercel.com`)
1. ادخل على **vercel.com** وسجّل بحساب **GitHub** (لا يطلب بطاقة بنكية).
2. اضغط **Add New -> Project** واختر مستودع المشروع من GitHub.
3. قبل الضغط على Deploy، افتح **Environment Variables** وأضف:
   - `TURSO_DATABASE_URL` = *(رابط قاعدة Turso الذي نسخته)*
   - `TURSO_AUTH_TOKEN` = *(التوكن الذي نسخته من Turso)*
   - `SESSION_SECRET` = *(نص طويل عشوائي من 32 حرفاً فأكثر لحماية الجلسات)*
4. اضغط **Deploy**.
5. بعد انتهاء البناء ستحصل على رابط موقعك الدائم (مثل `https://your-store.vercel.app`)، ورابط سياسة الخصوصية العام المطلوب لـ Google Play هو:
   - `https://your-store.vercel.app/privacy`

> **ملاحظة:** يمكنك أيضاً استخدام الخادم نفسه على **Railway** أو **Render** باستخدام نفس المتغيرين (`TURSO_DATABASE_URL` و `TURSO_AUTH_TOKEN`)، أو بربط قرص دائم (`DATA_DIR=/var/data`).

---

## 2. تغليف التطبيق لأندرويد وإنتاج ملف `.aab` (Capacitor + Android Studio)

على جهاز الكمبيوتر الخاص بك (بعد تثبيت Node.js 22+ و Android Studio):

1. اضبط رابط خادمك الدائم في ملف `.env` أو عند البناء:
   - `VITE_API_BASE_URL=https://your-store.vercel.app`
2. ثبّت أدوات Capacitor للأندرويد:
   ```bash
   npm install @capacitor/core @capacitor/cli @capacitor/android
   ```
3. ابنِ واجهة التطبيق وأنشئ مشروع أندرويد:
   ```bash
   npm run build
   npx cap add android
   npx cap sync android
   npx cap open android
   ```
4. داخل **Android Studio**:
   - راجع `appId` في `capacitor.config.json` (يمكنك تغييره من `com.qafilah.store` إلى معرّف متجرك قبل `cap add android`).
   - أضف أيقونة المتجر عبر `New -> Image Asset`.
   - اختر **Build -> Generate Signed Bundle / APK -> Android App Bundle**، وأنشئ مفتاح توقيع (**Keystore**) واحفظه في مكان آمن جداً، ثم أنشئ حزمة **release** بصيغة `.aab`.

---

## 3. النشر في Google Play Console

1. أنشئ حساب مطور في **Google Play Console** ($25 لمرة واحدة).
2. أدخل رابط سياسة الخصوصية العام (`https://your-store.vercel.app/privacy`).
3. أجب عن استبيان أمان البيانات (البيانات المجموعة: البريد الإلكتروني، الاسم، رقم الهاتف، العنوان لتنفيذ الطلبات — مع توفر ميزة حذف الحساب مباشرة من داخل التطبيق عبر **حسابي ← حذف الحساب**).
4. ارفع ملف `.aab` وأكمل الاختبار المغلق/الإنتاج وأرسل التطبيق للمراجعة.

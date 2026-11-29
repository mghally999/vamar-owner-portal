/**
 * Privacy policy served at /privacy (App Store and Play Store require a public URL). Arabic first;
 * the English text is at /privacy#en, where the app sends an owner reading it in English.
 */
export function privacyPage(): string {
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>سياسة الخصوصية | Vamar Owner Portal</title>
<style>
  body{margin:0;background:#f5f4ef;color:#162842;font-family:'IBM Plex Sans Arabic','Segoe UI',system-ui,sans-serif;line-height:1.7}
  main{max-width:720px;margin:0 auto;padding:48px 16px}
  h1{font-size:24px;font-weight:600;margin:0 0 8px}
  h2{font-size:17px;font-weight:600;margin:32px 0 8px}
  p,li{font-size:15px}
  .en{direction:ltr;text-align:left;border-top:1px solid #dcd7cc;margin-top:48px;padding-top:32px}
  .muted{color:rgba(22,40,66,.7)}
</style>
</head>
<body>
<main>
  <h1>سياسة الخصوصية</h1>
  <p class="muted">بوابة ملاك فامار للعقارات. آخر تحديث: أكتوبر 2026.</p>
  <h2>ما البيانات التي نجمعها</h2>
  <p>رقم هاتفك (لتسجيل الدخول)، واسمك، وبيانات عقاراتك وعقود الإيجار والشيكات التي تديرها فامار لصالحك، ومعرّف جهازك ورمز الإشعارات لإرسال التنبيهات.</p>
  <h2>كيف نستخدمها</h2>
  <p>لعرض شيكاتك ووحداتك ومنازعاتك داخل التطبيق، وإرسال تنبيهات بمواعيد الشيكات وانتهاء العقود. لا نبيع بياناتك ولا نشاركها مع أي طرف ثالث لأغراض تسويقية.</p>
  <h2>التخزين والأمان</h2>
  <p>تُحفظ البيانات في قواعد بيانات مشفّرة. يُحمى الدخول برمز يُرسل إلى هاتفك وبقفل بصمة أو وجه داخل التطبيق. يمكنك مراجعة أجهزتك المسجّلة وإخراجها من الإعدادات.</p>
  <h2>حذف الحساب</h2>
  <p>يمكنك طلب حذف حسابك من الإعدادات داخل التطبيق. يُعطَّل الحساب فوراً وتُلغى جلسات الدخول، ثم يحذف فريق فامار بياناتك الشخصية خلال 30 يوماً، باستثناء ما يُلزمنا القانون بحفظه.</p>
  <h2>التواصل</h2>
  <p>فامار للعقارات، دبي، الإمارات العربية المتحدة. البريد: vamar.uae@gmail.com</p>

  <section class="en" id="en" lang="en">
    <h1>Privacy Policy</h1>
    <p class="muted">Vamar Owner Portal. Last updated October 2026.</p>
    <h2>What we collect</h2>
    <p>Your phone number (to sign in), your name, the property, lease and cheque records Vamar manages on your behalf, and your device identifier and push token for alerts.</p>
    <h2>How we use it</h2>
    <p>To show your cheques, units and disputes in the app and to send reminders about cheque dates and contract expiry. We do not sell your data or share it with third parties for marketing.</p>
    <h2>Storage and security</h2>
    <p>Data is stored in encrypted databases. Access is protected by a one-time code sent to your phone and by biometric lock in the app. You can review and sign out your devices in Settings.</p>
    <h2>Account deletion</h2>
    <p>You can request deletion from Settings. Your account is disabled immediately and all sessions are revoked; Vamar staff then delete your personal data within 30 days, except what the law requires us to keep.</p>
    <h2>Contact</h2>
    <p>Vamar Real Estate, Dubai, United Arab Emirates. Email: vamar.uae@gmail.com</p>
  </section>
</main>
</body>
</html>`;
}

# BAM Board — أندرويد تابلت

نسخة التابلت من **BAM Board** (سبورة بيضاء للمدرسين). نسخة الويندوز في
[`ahmedmelaik/whitboard`](https://github.com/ahmedmelaik/whitboard) فرع `whiteboard-app`.

مبنية بـ **Capacitor**: نفس واجهة الويندوز (HTML/JS/Canvas) جوه WebView، وطبقة أندرويد صغيرة بدل Electron.

## الفولدرات

| | |
|---|---|
| `web/` | واجهة الويندوز **زي ما هي** (منسوخة من `src/`). ما تعدّلش فيها هنا — اتعدّل في ريبو الويندوز وبعدين `npm run update-web` |
| `android-web/` | طبقة الأندرويد في الواجهة: `android-native.js` (بيعمل `window.native` زي `preload.js`)، `android-late.js` (زرار الرجوع، الحفظ عند الخروج، الكتابة السريعة)، `android.css` |
| `android/` | مشروع أندرويد. الشغل كله في `app/src/main/java/com/ahmedmelaik/bamboard/BamNativePlugin.java` (تخزين، مزامنة، حفظ وفتح ملفات) |
| `tools/build-web.mjs` | بيجمع `web/` + `android-web/` في `www/` |
| `docs/sync.md` | صيغة المزامنة مع الويندوز وخطة الـ auto sync |

## البناء

الـ APK بيتبني على GitHub Actions مع كل push (Artifact اسمه `BAM-Board-Android`).
على `main` بيتنشر Release باسم النسخة اللي في `package.json` لو مش موجود. **مفيش تحديث تلقائي جوه البرنامج.**

عشان تنزّل نسخة: غيّر `version` في `package.json` (`versionCode` بيتحسب منها).

محلياً (محتاج Android SDK و Node 24):

```bash
npm ci
npm run sync          # build-web + cap sync
cd android && ./gradlew assembleDebug
```

### التوقيع

لازم نفس المفتاح كل مرة، وإلا التابلت مش هيرضى يركّب التحديث فوق القديم. المفتاح في GitHub Secrets:
`BAM_KEYSTORE_B64`، `BAM_KEYSTORE_PASSWORD`، `BAM_KEY_ALIAS`، `BAM_KEY_PASSWORD`.
من غيرهم الـ CI بيطلّع نسخة تجربة (`-test.apk`) بمفتاح debug.

## قواعد مهمة

- **سرعة القلم أهم حاجة.** ممنوع `pointerrawupdate` و `navigator.ink`.
- صيغة `.board` و `.bambackup` وملفات المزامنة لازم تفضل متوافقة 100% مع الويندوز.
- الحفظ التلقائي كل 5 دقايق + لما البرنامج يستخبى.

© 2026 BAM Board — MIT

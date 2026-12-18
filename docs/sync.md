# المزامنة بين التابلت والويندوز

## الطريقة الأساسية: حساب BAM Board (الدخول بجوجل من أندرويد 1.2.0)

- نفس كود الويندوز 1.8.0 بالظبط: `web/cloud.js` + `web/cloud-config.js` (Supabase). زرار الحساب فوق ← دخول بنفس الإيميل على الويندوز والتابلت، والسبورات بتتزامن لوحدها.
- الأحدث يكسب بـ `rev = mtime || updated`. السبورة النازلة من الحساب بتيجي بـ `meta._keep = true`، و`storeSave` في `BamNativePlugin.java` بيسيب `mtime` بتاعها زي ما هو (غير كده الأجهزة تفضل ترفع نفس السبورة لبعض).
- بتزامن: كل دقيقة، بعد الحفظ بـ 4 ثواني، ولما البرنامج يرجع للشاشة (`bam-resume` في `android-late.js`).
- حذف الحساب من جوه البرنامج (مطلوب لجوجل بلاي).
- **الدخول بجوجل:** `native.oauth(url)` في `BamNativePlugin.oauth` بيفتح صفحة Supabase في Custom Tab (جوجل بيرفض WebView)، وSupabase بيرجّع على `com.ahmedmelaik.bamboard://auth-callback?code=...` (intent-filter في AndroidManifest). لو المستخدم قفل الصفحة من غير ما يدخل، بيرجع `{ error }`.
- **لازم** `com.ahmedmelaik.bamboard://auth-callback` يكون في Supabase ← Authentication ← URL Configuration ← Redirect URLs، وإلا Supabase هيرجّع على الـ Site URL بدل البرنامج.

## الطريقة القديمة: فولدر مشترك

## الصيغة (ثابتة ومشتركة مع الويندوز)

فولدر اسمه `BAM Board/` جواه لكل سبورة:

| الملف | المحتوى |
|---|---|
| `<id>.board` | السبورة كاملة (نفس ملف `.board`) |
| `<id>.meta.json` | الميتا: `id, name, created, updated, pages, thumb, folder, pinned, mtime` |
| `deleted.json` | `{ "<id>": <وقت الحذف> }` — علامات للمحذوف (tombstones) |

- **الـ id ثابت** للسبورة على كل الأجهزة (`newId()` في app.js) — عمره ما يتغيّر.
- **`mtime`** بيتحط وقت كل حفظ (في `storeSave` / `storeMeta`)؛ لو مش موجود بنستخدم `updated`.
- **الأحدث يكسب** على مستوى السبورة كلها (مفيش دمج خطوط).
- الحذف: الملفين بيتشالوا من الفولدر و`deleted.json` بيتحدّث. الجهاز التاني بيحذف نسخته لو وقت الحذف ≥ آخر تعديل عنده.
- أي حقل جديد لازم يكون **اختياري**، والنسخ القديمة تتجاهله.

نفس الخوارزمية بالظبط في `main.js` (الويندوز) و `BamNativePlugin.java` (`syncNow`).

## إمتى بتحصل المزامنة

- بعد كل حفظ: السبورة بتترفع للفولدر على طول (`pushOne`).
- كل دقيقة، ولما البرنامج يرجع للشاشة (`bam-resume`)، ولما تدوس "زامن دلوقتي".

## الأندرويد النهارده (1.0)

بتختار فولدر بالـ Storage Access Framework. BAM Board بيعمل جواه `BAM Board/` ويكتب فيه.
تطبيق Google Drive على أندرويد **مش بيدّي فولدر متزامن** زي Drive for desktop، فعشان التابلت والويندوز يشوفوا نفس الملفات محتاجين واحد من دول:

1. تطبيق مزامنة فولدرات (Autosync for Google Drive / FolderSync / OneSync) يربط فولدر على التابلت بفولدر `My Drive/BAM Board` اللي الويندوز بيكتب فيه.
2. **(الخطة الجاية — auto sync حقيقي)** BAM Board نفسه يكلّم Google Drive API ويقرا ويكتب نفس الفولدر `BAM Board` في My Drive. الويندوز يفضل زي ما هو (بيكتب في فولدر Drive اللي على الجهاز)، والتابلت يكلّم Drive مباشرة. نفس الملفات ونفس الخوارزمية، بس الـ "فولدر" يبقى Drive بدل SAF.

عشان كده المزامنة في `BamNativePlugin` مكتوبة حوالين عمليات بسيطة (list / read / write / delete لملفات في فولدر واحد)، فإضافة Drive بعدين = backend تاني لنفس العمليات من غير ما الصيغة أو الواجهة تتغيّر.

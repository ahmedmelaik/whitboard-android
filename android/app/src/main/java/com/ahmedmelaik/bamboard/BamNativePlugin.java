package com.ahmedmelaik.bamboard;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.database.Cursor;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.provider.OpenableColumns;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import androidx.browser.customtabs.CustomTabsIntent;
import androidx.documentfile.provider.DocumentFile;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Iterator;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * BAM Board — الطبقة الأصلية للأندرويد (نفس شغل main.js في الويندوز).
 *
 * - مخزن السبورات: files/boards/&lt;id&gt;.board + index.json (نفس شكل الويندوز بالظبط).
 * - المزامنة: فولدر بيختاره المستخدم (Storage Access Framework) وجواه "BAM Board/"
 *   فيه &lt;id&gt;.board + &lt;id&gt;.meta.json + deleted.json — نفس ملفات الويندوز، والأحدث يكسب.
 *   الشكل ده هو اللي هيتبني عليه الـ auto sync مع الويندوز بعدين.
 * - حفظ وفتح ملفات (PDF، صور، .board، .bambackup) وفتح ملف جاي من تطبيق تاني.
 *
 * كل الدوال بتشتغل على thread الـ plugins بتاع Capacitor (thread واحد)، فالكتابة مترتبة ومفيش تداخل.
 */
@CapacitorPlugin(name = "BamNative")
public class BamNativePlugin extends Plugin {

    private static final String SYNC_SUB = "BAM Board";
    private static final String OCTET = "application/octet-stream";

    private File boardsDir;
    private SharedPreferences prefs;
    private Intent pendingIntent;

    @Override
    public void load() {
        boardsDir = new File(getContext().getFilesDir(), "boards");
        prefs = getContext().getSharedPreferences("bam", Context.MODE_PRIVATE);
        Intent i = getActivity().getIntent();
        if (isOpenIntent(i)) pendingIntent = i;
    }

    /* =========================================================
       دورة حياة الأندرويد → أحداث للواجهة
       ========================================================= */

    @Override
    protected void handleOnNewIntent(Intent intent) {
        if (isAuthIntent(intent)) {
            finishOAuth(intent.getData());
            return;
        }
        if (isOpenIntent(intent)) {
            pendingIntent = intent;
            bridge.triggerDocumentJSEvent("bam-open");
        }
    }

    @Override
    protected void handleOnPause() {
        if (oauthCall != null) oauthLeft = true;
        bridge.triggerDocumentJSEvent("bam-pause");
    }

    @Override
    protected void handleOnResume() {
        bridge.triggerDocumentJSEvent("bam-resume");
        // رجع للبرنامج من صفحة جوجل من غير رابط الرجوع (قفل الصفحة أو داس رجوع) = الدخول اتلغى.
        // رابط الرجوع بيوصل في onNewIntent قبل onResume، فبنستنى شوية عشان ما نسبقهوش.
        if (oauthCall != null && oauthLeft) {
            final PluginCall c = oauthCall;
            new Handler(Looper.getMainLooper()).postDelayed(() -> {
                if (oauthCall == c) {
                    oauthCall = null;
                    JSObject r = new JSObject();
                    r.put("error", "الدخول اتلغى");
                    c.resolve(r);
                }
            }, 1200);
        }
    }

    /* =========================================================
       الدخول بجوجل (Supabase OAuth + PKCE)
       الصفحة بتتفتح في Custom Tab (جوجل بيرفض الدخول جوه WebView)،
       وبعد الدخول Supabase بيرجّع على com.ahmedmelaik.bamboard://auth-callback?code=...
       ========================================================= */

    static final String AUTH_SCHEME = "com.ahmedmelaik.bamboard";
    static final String AUTH_HOST = "auth-callback";
    private PluginCall oauthCall;
    private boolean oauthLeft;

    @PluginMethod
    public void oauth(PluginCall call) {
        String url = call.getString("url", "");
        if (!url.startsWith("https://")) {
            call.reject("bad url");
            return;
        }
        if (oauthCall != null) {
            JSObject r = new JSObject();
            r.put("error", "الدخول اتلغى");
            oauthCall.resolve(r);
        }
        oauthCall = call;
        oauthLeft = false;
        call.setKeepAlive(true);
        getActivity().runOnUiThread(() -> {
            Uri uri = Uri.parse(url);
            try {
                new CustomTabsIntent.Builder().setShowTitle(true).build().launchUrl(getActivity(), uri);
            } catch (Exception e) {
                try {
                    getActivity().startActivity(new Intent(Intent.ACTION_VIEW, uri));
                } catch (Exception e2) {
                    oauthCall = null;
                    call.setKeepAlive(false);
                    call.reject("مفيش متصفح على الجهاز يفتح صفحة الدخول");
                }
            }
        });
    }

    private void finishOAuth(Uri data) {
        PluginCall c = oauthCall;
        oauthCall = null;
        if (c == null) return; // البرنامج اتقفل وهو مستني، فالـ PKCE verifier راح: المستخدم يدوس دخول تاني
        JSObject r = new JSObject();
        String code = data.getQueryParameter("code");
        if (code != null && !code.isEmpty()) r.put("code", code);
        else {
            String err = data.getQueryParameter("error_description");
            if (err == null) err = data.getQueryParameter("error");
            r.put("error", err != null ? err : "الدخول اتلغى");
        }
        c.setKeepAlive(false);
        c.resolve(r);
    }

    private static boolean isAuthIntent(Intent i) {
        if (i == null || !Intent.ACTION_VIEW.equals(i.getAction()) || i.getData() == null) return false;
        Uri d = i.getData();
        return AUTH_SCHEME.equals(d.getScheme()) && AUTH_HOST.equals(d.getHost());
    }

    private static boolean isOpenIntent(Intent i) {
        if (i == null || i.getAction() == null) return false;
        if (isAuthIntent(i)) return false;
        if (Intent.ACTION_VIEW.equals(i.getAction())) return i.getData() != null;
        if (Intent.ACTION_SEND.equals(i.getAction())) return i.getParcelableExtra(Intent.EXTRA_STREAM) != null;
        return false;
    }

    /* =========================================================
       مخزن السبورات
       ========================================================= */

    private static String safeId(String id) {
        return String.valueOf(id).replaceAll("[^a-zA-Z0-9_-]", "");
    }

    private File boardFile(String id) {
        return new File(boardsDir, safeId(id) + ".board");
    }

    private File indexFile() {
        return new File(boardsDir, "index.json");
    }

    private void ensureDir() {
        if (!boardsDir.exists()) boardsDir.mkdirs();
    }

    // كتابة آمنة: ملف مؤقت وبعدين rename، عشان لو التابلت قفل فجأة الملف ما يبوظش
    private static void writeAtomic(File f, String text) throws IOException {
        File tmp = new File(f.getPath() + ".tmp");
        try (FileOutputStream out = new FileOutputStream(tmp)) {
            out.write(text.getBytes(StandardCharsets.UTF_8));
            out.getFD().sync();
        }
        if (!tmp.renameTo(f)) {
            f.delete();
            if (!tmp.renameTo(f)) throw new IOException("rename failed: " + f);
        }
    }

    private static String readAll(InputStream in) throws IOException {
        return new String(readBytes(in), StandardCharsets.UTF_8);
    }

    private static byte[] readBytes(InputStream in) throws IOException {
        try (InputStream is = in) {
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            byte[] buf = new byte[65536];
            int n;
            while ((n = is.read(buf)) > 0) bos.write(buf, 0, n);
            return bos.toByteArray();
        }
    }

    private static String readFile(File f) throws IOException {
        return readAll(new FileInputStream(f));
    }

    private JSONArray readIndex() {
        ensureDir();
        try {
            return new JSONArray(readFile(indexFile()));
        } catch (Exception e) {
            // نعيد بناء الفهرس من الملفات
            JSONArray idx = new JSONArray();
            File[] files = boardsDir.listFiles();
            if (files != null) {
                for (File f : files) {
                    if (!f.getName().endsWith(".board")) continue;
                    try {
                        JSONObject d = new JSONObject(readFile(f));
                        JSONObject m = new JSONObject();
                        m.put("id", d.optString("id", f.getName().replaceAll("\\.board$", "")));
                        m.put("name", d.optString("name", ""));
                        m.put("created", d.optLong("created", 0));
                        m.put("updated", d.optLong("updated", 0));
                        JSONArray pages = d.optJSONArray("pages");
                        m.put("pages", pages == null ? 0 : pages.length());
                        idx.put(m);
                    } catch (Exception ignored) {
                        // ملف بايظ
                    }
                }
            }
            writeIndexQuiet(idx);
            return idx;
        }
    }

    private void writeIndex(JSONArray idx) throws IOException {
        ensureDir();
        writeAtomic(indexFile(), idx.toString());
    }

    private void writeIndexQuiet(JSONArray idx) {
        try {
            writeIndex(idx);
        } catch (IOException ignored) {}
    }

    private static int indexOf(JSONArray idx, String id) {
        for (int i = 0; i < idx.length(); i++) {
            JSONObject m = idx.optJSONObject(i);
            if (m != null && id.equals(m.optString("id"))) return i;
        }
        return -1;
    }

    private static JSONArray without(JSONArray idx, String id) {
        JSONArray out = new JSONArray();
        for (int i = 0; i < idx.length(); i++) {
            JSONObject m = idx.optJSONObject(i);
            if (m != null && !id.equals(m.optString("id"))) out.put(m);
        }
        return out;
    }

    @PluginMethod
    public void storeList(PluginCall call) {
        JSObject r = new JSObject();
        r.put("list", readIndex());
        call.resolve(r);
    }

    @PluginMethod
    public void storeLoad(PluginCall call) {
        JSObject r = new JSObject();
        try {
            r.put("text", readFile(boardFile(call.getString("id", ""))));
        } catch (IOException e) {
            r.put("text", JSONObject.NULL);
        }
        call.resolve(r);
    }

    @PluginMethod
    public void storeSave(PluginCall call) {
        try {
            JSONObject meta = new JSONObject(call.getObject("meta", new JSObject()).toString());
            String text = call.getString("text", "");
            String id = meta.optString("id");
            if (id.isEmpty()) {
                call.reject("no id");
                return;
            }
            // _keep: السبورة نازلة من حساب BAM Board ومعاها وقت تعديلها الأصلي، فنسيبه زي ما هو
            // (لو غيّرناه الأجهزة هتفضل ترفع نفس السبورة لبعض). غير كده mtime = دلوقتي.
            boolean keep = meta.optBoolean("_keep", false) && meta.optLong("mtime", 0) > 0;
            meta.remove("_keep");
            if (!keep) meta.put("mtime", System.currentTimeMillis());
            ensureDir();
            writeAtomic(boardFile(id), text);
            JSONArray idx = without(readIndex(), id);
            idx.put(meta);
            writeIndex(idx);
            pushOne(meta, text);
            call.resolve(ok());
        } catch (Exception e) {
            call.reject("save failed: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void storeMeta(PluginCall call) {
        try {
            JSONObject meta = new JSONObject(call.getObject("meta", new JSObject()).toString());
            String id = meta.optString("id");
            JSONArray idx = readIndex();
            int i = indexOf(idx, id);
            if (i >= 0) {
                JSONObject cur = idx.getJSONObject(i);
                Iterator<String> keys = meta.keys();
                while (keys.hasNext()) {
                    String k = keys.next();
                    cur.put(k, meta.get(k));
                }
                cur.put("mtime", System.currentTimeMillis());
                writeIndex(idx);
                try {
                    pushOne(cur, readFile(boardFile(id)));
                } catch (IOException ignored) {}
            }
            call.resolve(ok());
        } catch (Exception e) {
            call.reject("meta failed: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void storeRemove(PluginCall call) {
        String id = call.getString("id", "");
        boardFile(id).delete();
        writeIndexQuiet(without(readIndex(), id));
        removeRemote(id);
        call.resolve(ok());
    }

    /* =========================================================
       المزامنة مع فولدر (نفس شكل الويندوز)
       ========================================================= */

    private DocumentFile syncRoot() {
        String sub = prefs.getString("syncRoot", null);
        if (sub != null) {
            DocumentFile d = DocumentFile.fromTreeUri(getContext(), Uri.parse(sub));
            if (d != null && d.exists() && d.canWrite()) return d;
        }
        String tree = prefs.getString("syncUri", null);
        if (tree == null) return null;
        DocumentFile t = DocumentFile.fromTreeUri(getContext(), Uri.parse(tree));
        if (t == null || !t.exists() || !t.canWrite()) return null;
        DocumentFile root = SYNC_SUB.equals(t.getName()) ? t : t.findFile(SYNC_SUB);
        if (root == null) root = t.createDirectory(SYNC_SUB);
        if (root == null) return null;
        prefs.edit().putString("syncRoot", root.getUri().toString()).apply();
        return root;
    }

    private static Map<String, DocumentFile> children(DocumentFile dir) {
        Map<String, DocumentFile> map = new HashMap<>();
        for (DocumentFile f : dir.listFiles()) {
            if (f.getName() != null) map.put(f.getName(), f);
        }
        return map;
    }

    private void writeDoc(DocumentFile dir, Map<String, DocumentFile> kids, String name, byte[] data) throws IOException {
        DocumentFile f = kids != null ? kids.get(name) : dir.findFile(name);
        if (f == null) {
            f = dir.createFile(OCTET, name);
            if (f == null) throw new IOException("create failed: " + name);
            if (kids != null) kids.put(name, f);
        }
        try (OutputStream out = getContext().getContentResolver().openOutputStream(f.getUri(), "wt")) {
            if (out == null) throw new IOException("open failed: " + name);
            out.write(data);
        }
    }

    private String readDoc(DocumentFile f) throws IOException {
        InputStream in = getContext().getContentResolver().openInputStream(f.getUri());
        if (in == null) throw new IOException("open failed");
        return readAll(in);
    }

    private JSONObject readTomb(Map<String, DocumentFile> kids) {
        DocumentFile f = kids.get("deleted.json");
        if (f == null) return new JSONObject();
        try {
            return new JSONObject(readDoc(f));
        } catch (Exception e) {
            return new JSONObject();
        }
    }

    private void pushOne(JSONObject meta, String text) {
        DocumentFile root = syncRoot();
        if (root == null) return;
        pushOne(root, null, meta, text);
    }

    private void pushOne(DocumentFile root, Map<String, DocumentFile> kids, JSONObject meta, String text) {
        String id = safeId(meta.optString("id"));
        try {
            writeDoc(root, kids, id + ".board", text.getBytes(StandardCharsets.UTF_8));
            writeDoc(root, kids, id + ".meta.json", meta.toString().getBytes(StandardCharsets.UTF_8));
        } catch (Exception e) {
            android.util.Log.e("BamNative", "sync push", e);
        }
    }

    private void removeRemote(String id) {
        DocumentFile root = syncRoot();
        if (root == null) return;
        Map<String, DocumentFile> kids = children(root);
        for (String ext : new String[] { ".board", ".meta.json" }) {
            DocumentFile f = kids.get(safeId(id) + ext);
            if (f != null) f.delete();
        }
        try {
            JSONObject tomb = readTomb(kids);
            tomb.put(id, System.currentTimeMillis());
            writeDoc(root, kids, "deleted.json", tomb.toString().getBytes(StandardCharsets.UTF_8));
        } catch (Exception ignored) {}
    }

    private static long rev(JSONObject m) {
        if (m == null) return 0;
        long t = m.optLong("mtime", 0);
        return t != 0 ? t : m.optLong("updated", 0);
    }

    private JSObject syncNow() {
        JSObject res = new JSObject();
        DocumentFile root = syncRoot();
        if (root == null) {
            res.put("ok", false);
            return res;
        }
        JSONArray pulled = new JSONArray(), deleted = new JSONArray();
        int pushed = 0;
        long at = System.currentTimeMillis();
        Map<String, DocumentFile> kids = children(root);
        JSONObject tomb = readTomb(kids);
        JSONArray idx = readIndex();

        Map<String, JSONObject> remote = new HashMap<>();
        for (Map.Entry<String, DocumentFile> e : kids.entrySet()) {
            if (!e.getKey().endsWith(".meta.json")) continue;
            try {
                JSONObject m = new JSONObject(readDoc(e.getValue()));
                String id = m.optString("id");
                if (!id.isEmpty() && kids.containsKey(safeId(id) + ".board")) remote.put(id, m);
            } catch (Exception ignored) {}
        }

        // اتحذفت من جهاز تاني
        for (int i = idx.length() - 1; i >= 0; i--) {
            JSONObject m = idx.optJSONObject(i);
            if (m == null) continue;
            String id = m.optString("id");
            if (tomb.has(id) && tomb.optLong(id, 0) >= rev(m) && !remote.containsKey(id)) {
                boardFile(id).delete();
                idx = without(idx, id);
                deleted.put(id);
            }
        }

        // نجيب الأحدث من الفولدر
        for (Map.Entry<String, JSONObject> e : remote.entrySet()) {
            String id = e.getKey();
            int i = indexOf(idx, id);
            if (i >= 0 && rev(idx.optJSONObject(i)) >= rev(e.getValue())) continue;
            try {
                String text = readDoc(kids.get(safeId(id) + ".board"));
                new JSONObject(text); // نتأكد إن الملف كامل (ممكن يكون لسه بيتنزل)
                writeAtomic(boardFile(id), text);
                idx = without(idx, id);
                idx.put(e.getValue());
                pulled.put(id);
            } catch (Exception ignored) {
                // ملف لسه بيتنزل
            }
        }

        // نرفع اللي عندنا أحدث
        for (int i = 0; i < idx.length(); i++) {
            JSONObject m = idx.optJSONObject(i);
            if (m == null) continue;
            if (rev(remote.get(m.optString("id"))) >= rev(m)) continue;
            try {
                pushOne(root, kids, m, readFile(boardFile(m.optString("id"))));
                pushed++;
            } catch (IOException ignored) {}
        }

        writeIndexQuiet(idx);
        prefs.edit().putLong("lastSync", at).apply();
        res.put("ok", true);
        res.put("pulled", pulled);
        res.put("pushed", pushed);
        res.put("deleted", deleted);
        res.put("at", at);
        return res;
    }

    @PluginMethod
    public void syncGet(PluginCall call) {
        JSObject r = new JSObject();
        String name = prefs.getString("syncName", null);
        r.put("dir", name == null ? JSONObject.NULL : name);
        long last = prefs.getLong("lastSync", 0);
        r.put("lastSync", last == 0 ? JSONObject.NULL : last);
        r.put("candidates", new JSArray());
        call.resolve(r);
    }

    @PluginMethod
    public void syncSet(PluginCall call) {
        String dir = call.getString("dir", null);
        if (dir == null || dir.isEmpty() || "null".equals(dir)) {
            releaseSyncPermission();
            prefs.edit().remove("syncUri").remove("syncRoot").remove("syncName").apply();
            JSObject r = ok();
            r.put("dir", JSONObject.NULL);
            r.put("result", JSONObject.NULL);
            call.resolve(r);
            return;
        }
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(
            Intent.FLAG_GRANT_READ_URI_PERMISSION |
                Intent.FLAG_GRANT_WRITE_URI_PERMISSION |
                Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION |
                Intent.FLAG_GRANT_PREFIX_URI_PERMISSION
        );
        startActivityForResult(call, intent, "syncPicked");
    }

    @ActivityCallback
    private void syncPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Uri uri = result.getResultCode() == Activity.RESULT_OK && result.getData() != null ? result.getData().getData() : null;
        if (uri == null) {
            call.resolve(notOk());
            return;
        }
        bridge.execute(() -> {
            try {
                ContentResolver cr = getContext().getContentResolver();
                cr.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
                releaseSyncPermission();
                DocumentFile t = DocumentFile.fromTreeUri(getContext(), uri);
                String name = t != null && t.getName() != null ? t.getName() : "فولدر المزامنة";
                if (!SYNC_SUB.equals(name)) name = name + "/" + SYNC_SUB;
                prefs.edit().putString("syncUri", uri.toString()).remove("syncRoot").putString("syncName", name).apply();
                if (syncRoot() == null) {
                    prefs.edit().remove("syncUri").remove("syncRoot").remove("syncName").apply();
                    call.reject("مش قادر أكتب في الفولدر ده");
                    return;
                }
                JSObject r = ok();
                r.put("dir", name);
                r.put("result", syncNow());
                call.resolve(r);
            } catch (Exception e) {
                call.reject("sync folder failed: " + e.getMessage(), e);
            }
        });
    }

    private void releaseSyncPermission() {
        String old = prefs.getString("syncUri", null);
        if (old == null) return;
        try {
            getContext()
                .getContentResolver()
                .releasePersistableUriPermission(Uri.parse(old), Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        } catch (Exception ignored) {}
    }

    @PluginMethod
    public void syncNow(PluginCall call) {
        call.resolve(syncNow());
    }

    /* =========================================================
       حفظ ملفات (PDF / صور / فيديو / .board / باك أب)
       ========================================================= */

    @PluginMethod
    public void saveFile(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType(call.getString("mime", OCTET));
        intent.putExtra(Intent.EXTRA_TITLE, call.getString("name", "BAM Board"));
        startActivityForResult(call, intent, "saveFilePicked");
    }

    @ActivityCallback
    private void saveFilePicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Uri uri = result.getResultCode() == Activity.RESULT_OK && result.getData() != null ? result.getData().getData() : null;
        if (uri == null) {
            call.resolve(notOk());
            return;
        }
        bridge.execute(() -> {
            try (OutputStream out = getContext().getContentResolver().openOutputStream(uri, "wt")) {
                if (out == null) throw new IOException("open failed");
                out.write(Base64.decode(call.getString("data", ""), Base64.DEFAULT));
                JSObject r = ok();
                String name = displayName(uri);
                r.put("path", name != null ? name : call.getString("name", ""));
                call.resolve(r);
            } catch (Exception e) {
                call.reject("save failed: " + e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void saveFiles(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        startActivityForResult(call, intent, "saveFilesPicked");
    }

    @ActivityCallback
    private void saveFilesPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Uri uri = result.getResultCode() == Activity.RESULT_OK && result.getData() != null ? result.getData().getData() : null;
        if (uri == null) {
            call.resolve(notOk());
            return;
        }
        bridge.execute(() -> {
            try {
                DocumentFile dir = DocumentFile.fromTreeUri(getContext(), uri);
                if (dir == null) throw new IOException("bad folder");
                Map<String, DocumentFile> kids = children(dir);
                JSONArray files = call.getArray("files", new JSArray());
                for (int i = 0; i < files.length(); i++) {
                    JSONObject f = files.getJSONObject(i);
                    writeDoc(dir, kids, f.getString("name"), Base64.decode(f.optString("data", ""), Base64.DEFAULT));
                }
                JSObject r = ok();
                r.put("path", dir.getName() != null ? dir.getName() : "");
                call.resolve(r);
            } catch (Exception e) {
                call.reject("save failed: " + e.getMessage(), e);
            }
        });
    }

    // سكرين شوت → الجاليري (Pictures/BAM Board). أندرويد 10+ من غير أي صلاحيات؛ الأقدم بيرجع ok:false والواجهة تسأل فين تحفظ
    @PluginMethod
    public void saveImage(PluginCall call) {
        if (android.os.Build.VERSION.SDK_INT < 29) {
            call.resolve(notOk());
            return;
        }
        try {
            android.content.ContentValues v = new android.content.ContentValues();
            v.put(android.provider.MediaStore.Images.Media.DISPLAY_NAME, call.getString("name", "BAM Board.png"));
            v.put(android.provider.MediaStore.Images.Media.MIME_TYPE, "image/png");
            v.put(android.provider.MediaStore.Images.Media.RELATIVE_PATH, android.os.Environment.DIRECTORY_PICTURES + "/BAM Board");
            v.put(android.provider.MediaStore.Images.Media.IS_PENDING, 1);
            ContentResolver cr = getContext().getContentResolver();
            Uri uri = cr.insert(android.provider.MediaStore.Images.Media.getContentUri(android.provider.MediaStore.VOLUME_EXTERNAL_PRIMARY), v);
            if (uri == null) throw new IOException("insert failed");
            try (OutputStream out = cr.openOutputStream(uri)) {
                if (out == null) throw new IOException("open failed");
                out.write(Base64.decode(call.getString("data", ""), Base64.DEFAULT));
            }
            v.clear();
            v.put(android.provider.MediaStore.Images.Media.IS_PENDING, 0);
            cr.update(uri, v, null, null);
            call.resolve(ok());
        } catch (Exception e) {
            call.reject("image save failed: " + e.getMessage(), e);
        }
    }

    /* =========================================================
       فتح ملفات
       ========================================================= */

    @PluginMethod
    public void openFile(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        String[] mimes;
        try {
            mimes = call.getArray("mimes", new JSArray()).<String>toList().toArray(new String[0]);
        } catch (Exception e) {
            mimes = new String[0];
        }
        if (mimes.length == 1) {
            intent.setType(mimes[0]);
        } else {
            intent.setType("*/*");
            if (mimes.length > 1) intent.putExtra(Intent.EXTRA_MIME_TYPES, mimes);
        }
        startActivityForResult(call, intent, "openFilePicked");
    }

    @ActivityCallback
    private void openFilePicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Uri uri = result.getResultCode() == Activity.RESULT_OK && result.getData() != null ? result.getData().getData() : null;
        if (uri == null) {
            call.resolve(notOk());
            return;
        }
        bridge.execute(() -> {
            try {
                call.resolve(readUri(uri));
            } catch (Exception e) {
                call.reject("open failed: " + e.getMessage(), e);
            }
        });
    }

    // ملف اتفتح من تطبيق تاني (الملفات، واتساب، درايف...)
    @PluginMethod
    public void pendingOpen(PluginCall call) {
        Intent i = pendingIntent;
        pendingIntent = null;
        if (i == null) {
            call.resolve(notOk());
            return;
        }
        Uri uri = i.getData();
        if (Intent.ACTION_SEND.equals(i.getAction())) {
            android.os.Parcelable p = i.getParcelableExtra(Intent.EXTRA_STREAM);
            uri = p instanceof Uri ? (Uri) p : null;
        }
        try {
            call.resolve(uri == null ? notOk() : readUri(uri));
        } catch (Exception e) {
            call.resolve(notOk());
        }
    }

    private JSObject readUri(Uri uri) throws IOException {
        ContentResolver cr = getContext().getContentResolver();
        String fileName = displayName(uri);
        if (fileName == null) fileName = uri.getLastPathSegment() != null ? uri.getLastPathSegment() : "ملف";
        String mime = cr.getType(uri);
        InputStream in = cr.openInputStream(uri);
        if (in == null) throw new IOException("open failed");
        byte[] bytes = readBytes(in);
        JSObject r = ok();
        r.put("fileName", fileName);
        r.put("name", fileName.replaceAll("\\.[^.]+$", ""));
        boolean pdf = fileName.toLowerCase().endsWith(".pdf") || "application/pdf".equals(mime) ||
            (bytes.length > 4 && bytes[0] == '%' && bytes[1] == 'P' && bytes[2] == 'D' && bytes[3] == 'F');
        if (pdf) r.put("pdf", Base64.encodeToString(bytes, Base64.NO_WRAP));
        else r.put("text", new String(bytes, StandardCharsets.UTF_8));
        return r;
    }

    private String displayName(Uri uri) {
        try (Cursor c = getContext().getContentResolver().query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (c != null && c.moveToFirst()) return c.getString(0);
        } catch (Exception ignored) {}
        return null;
    }

    /* =========================================================
       حاجات صغيرة
       ========================================================= */

    @PluginMethod
    public void openUrl(PluginCall call) {
        String url = call.getString("url", "");
        if (url.matches("(?i)^https?://.*")) {
            try {
                getActivity().startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
            } catch (Exception ignored) {}
        }
        call.resolve(ok());
    }

    @PluginMethod
    public void version(PluginCall call) {
        JSObject r = new JSObject();
        try {
            PackageInfo pi = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
            r.put("version", pi.versionName);
        } catch (Exception e) {
            r.put("version", "");
        }
        call.resolve(r);
    }

    // زرار الرجوع لما مفيش حاجة مفتوحة: البرنامج يروح للخلفية (من غير ما يتقفل)
    @PluginMethod
    public void exit(PluginCall call) {
        getActivity().runOnUiThread(() -> getActivity().moveTaskToBack(true));
        call.resolve(ok());
    }

    private static JSObject ok() {
        JSObject r = new JSObject();
        r.put("ok", true);
        return r;
    }

    private static JSObject notOk() {
        JSObject r = new JSObject();
        r.put("ok", false);
        return r;
    }
}

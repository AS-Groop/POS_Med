package uz.posmed.kassa;

import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteCursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteProgram;
import android.database.sqlite.SQLiteStatement;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.system.Os;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.KeyStore;
import java.security.SecureRandom;
import java.util.Iterator;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.Callable;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Kassa yadrosi (src/android/core.ts) uchun telefon imkoniyatlari: baza, fayl, kalit, tarmoq. JavaScript'da `KassaNative` nomi bilan
 * ko'rinadi va FAQAT yadro sahifasiga ulanadi. Bu yerda biznes-mantiq yo'q.
 */
final class KassaCore {
    interface Host extends KassaPrinter.Permissions {
        void httpReady(int id);

        void printReady(int id);

        void reply(int id, int status, String json);
    }

    private static final String KEY_ALIAS = "posmed-device";
    private static final Pattern FILE_NAME = Pattern.compile("[A-Za-z0-9._-]{1,60}");
    private static final Pattern PRIVATE_HOST = Pattern.compile(
            "localhost|127(\\.\\d{1,3}){3}|10(\\.\\d{1,3}){3}|192\\.168(\\.\\d{1,3}){2}|172\\.(1[6-9]|2\\d|3[01])(\\.\\d{1,3}){2}|169\\.254(\\.\\d{1,3}){2}");
    private static final int MAX_RESPONSE = 64 * 1024 * 1024;

    private final Host host;
    private final File dir;
    /** Baza bilan faqat shu oqim ishlaydi: Android tranzaksiyani oqimga bog'laydi. */
    private final ExecutorService dbThread = Executors.newSingleThreadExecutor();
    private final ExecutorService network = Executors.newFixedThreadPool(4);
    private final Map<Integer, String> responses = new ConcurrentHashMap<>();
    /** Chop etish navbat bilan: ikki chek bitta printerga aralashib ketmasin. */
    private final ExecutorService printing = Executors.newSingleThreadExecutor();
    private final Map<Integer, String> printed = new ConcurrentHashMap<>();
    private final KassaPrinter printer;
    private SQLiteDatabase db;

    KassaCore(Context context, Host host) {
        this.host = host;
        this.printer = new KassaPrinter(context, host);
        this.dir = new File(context.getFilesDir(), "kassa");
        if (!dir.isDirectory() && !dir.mkdirs()) throw new IllegalStateException("Kassa papkasini yaratib bo'lmadi");
    }

    /* ------------------------------------------------------------ baza */

    private SQLiteDatabase open() {
        if (db == null) {
            SQLiteDatabase.OpenParams params = new SQLiteDatabase.OpenParams.Builder()
                    .setOpenFlags(SQLiteDatabase.OPEN_READWRITE | SQLiteDatabase.CREATE_IF_NECESSARY)
                    .setJournalMode("WAL").setSynchronousMode("FULL")
                    // Standart ishlovchi buzilgan bazani O'CHIRIB yuboradi: kassada mumkin emas - fayl joyida qoladi, xato ko'rsatiladi.
                    .setErrorHandler(broken -> {
                        throw new IllegalStateException("Kassa bazasi buzilgan");
                    })
                    .build();
            db = SQLiteDatabase.openDatabase(new File(dir, "pos.sqlite"), params);
        }
        return db;
    }

    @JavascriptInterface
    public String db(String op, String sql, String paramsJson) throws JSONException {
        try {
            Object ok = dbThread.submit((Callable<Object>) () -> execute(op, sql, new JSONArray(paramsJson))).get();
            return new JSONObject().put("ok", ok).toString();
        } catch (Exception e) {
            Throwable cause = e.getCause() != null ? e.getCause() : e;
            return new JSONObject().put("error", String.valueOf(cause.getMessage())).toString();
        }
    }

    private Object execute(String op, String sql, JSONArray params) throws JSONException {
        SQLiteDatabase database = open();
        switch (op) {
            case "all":
                return rows(database, sql, params);
            case "run":
                try (SQLiteStatement st = database.compileStatement(sql)) {
                    bind(st, params);
                    return st.executeUpdateDelete();
                }
            case "exec": {
                String head = sql.toLowerCase(Locale.ROOT);
                if (head.startsWith("begin")) {
                    database.beginTransactionNonExclusive(); // BEGIN IMMEDIATE
                } else if (head.startsWith("commit")) {
                    database.setTransactionSuccessful();
                    database.endTransaction();
                } else if (head.startsWith("rollback")) {
                    if (database.inTransaction()) database.endTransaction();
                } else if (head.startsWith("pragma")) {
                    rows(database, sql, params);
                } else {
                    database.execSQL(sql);
                }
                return 0;
            }
            default:
                throw new IllegalArgumentException("Noma'lum amal: " + op);
        }
    }

    /** `rawQuery` parametrlarni matn qilib yuboradi; turlar (son/matn) saqlanishi uchun ular o'zimiz bog'lanadi. */
    private static JSONArray rows(SQLiteDatabase database, String sql, JSONArray params) throws JSONException {
        JSONArray out = new JSONArray();
        try (Cursor c = database.rawQueryWithFactory((d, driver, table, query) -> {
            bind(query, params);
            return new SQLiteCursor(driver, table, query);
        }, sql, null, null)) {
            String[] names = c.getColumnNames();
            while (c.moveToNext()) {
                JSONObject row = new JSONObject();
                for (int i = 0; i < names.length; i++) {
                    switch (c.getType(i)) {
                        case Cursor.FIELD_TYPE_NULL:
                            row.put(names[i], JSONObject.NULL);
                            break;
                        case Cursor.FIELD_TYPE_INTEGER:
                            row.put(names[i], c.getLong(i));
                            break;
                        case Cursor.FIELD_TYPE_FLOAT:
                            row.put(names[i], c.getDouble(i));
                            break;
                        case Cursor.FIELD_TYPE_STRING:
                            row.put(names[i], c.getString(i));
                            break;
                        default:
                            throw new IllegalStateException("Ikkilik ustun qo'llanmaydi: " + names[i]);
                    }
                }
                out.put(row);
            }
        }
        return out;
    }

    private static void bind(SQLiteProgram st, JSONArray params) {
        for (int i = 0; i < params.length(); i++) {
            Object v = params.opt(i);
            if (v == null || v == JSONObject.NULL) st.bindNull(i + 1);
            else if (v instanceof Integer || v instanceof Long) st.bindLong(i + 1, ((Number) v).longValue());
            else if (v instanceof String) st.bindString(i + 1, (String) v);
            else throw new IllegalArgumentException("SQL parametri turi noto'g'ri");
        }
    }

    /* ------------------------------------------------------------ fayl va kalit */

    private File file(String name) {
        if (!FILE_NAME.matcher(name).matches()) throw new IllegalArgumentException("Fayl nomi noto'g'ri");
        return new File(dir, name);
    }

    @JavascriptInterface
    public boolean fileExists(String name) {
        return file(name).exists();
    }

    @JavascriptInterface
    public String fileRead(String name) throws IOException {
        File f = file(name);
        return f.exists() ? new String(Files.readAllBytes(f.toPath()), StandardCharsets.UTF_8) : null;
    }

    @JavascriptInterface
    public void fileWrite(String name, String text) throws Exception {
        File target = file(name);
        File tmp = new File(dir, name + ".tmp");
        try (FileOutputStream out = new FileOutputStream(tmp)) {
            out.write(text.getBytes(StandardCharsets.UTF_8));
            out.getFD().sync();
        }
        Os.rename(tmp.getPath(), target.getPath()); // atomar almashtiradi
    }

    /**
     * Qurilma kaliti (jurnal imzosi, token shifri). Tasodifiy 32 bayt; diskda Android Keystore'dagi, telefondan chiqarib bo'lmaydigan
     * AES kalit bilan shifrlangan. Ochilmasa yangisi YARATILMAYDI: aks holda mavjud baza jimgina yaroqsiz bo'lardi.
     */
    @JavascriptInterface
    public synchronized String deviceKey() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        String saved = fileRead("device.key.sealed");
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        if (saved != null) {
            byte[] raw = Base64.decode(saved, Base64.NO_WRAP);
            cipher.init(Cipher.DECRYPT_MODE, (SecretKey) store.getKey(KEY_ALIAS, null), new GCMParameterSpec(128, raw, 0, 12));
            return new String(cipher.doFinal(raw, 12, raw.length - 12), StandardCharsets.UTF_8);
        }
        if (!store.containsAlias(KEY_ALIAS)) {
            KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
            generator.init(new KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .setKeySize(256)
                    .build());
            generator.generateKey();
        }
        byte[] key = new byte[32];
        new SecureRandom().nextBytes(key);
        StringBuilder hex = new StringBuilder();
        for (byte b : key) hex.append(String.format(Locale.ROOT, "%02x", b));
        cipher.init(Cipher.ENCRYPT_MODE, (SecretKey) store.getKey(KEY_ALIAS, null));
        byte[] body = cipher.doFinal(hex.toString().getBytes(StandardCharsets.UTF_8));
        byte[] sealed = new byte[12 + body.length];
        System.arraycopy(cipher.getIV(), 0, sealed, 0, 12);
        System.arraycopy(body, 0, sealed, 12, body.length);
        fileWrite("device.key.sealed", Base64.encodeToString(sealed, Base64.NO_WRAP));
        return hex.toString();
    }

    /* ------------------------------------------------------------ tarmoq */

    @JavascriptInterface
    public void http(int id, String method, String url, String headersJson, String body) {
        network.execute(() -> {
            String result;
            try {
                result = request(method, new URL(url), new JSONObject(headersJson), body).toString();
            } catch (Exception e) {
                result = "{\"error\":" + JSONObject.quote(String.valueOf(e.getMessage())) + "}";
            }
            responses.put(id, result);
            host.httpReady(id);
        });
    }

    private static JSONObject request(String method, URL url, JSONObject headers, String body) throws Exception {
        boolean secure = "https".equals(url.getProtocol());
        if (!secure && !("http".equals(url.getProtocol()) && PRIVATE_HOST.matcher(url.getHost()).matches())) {
            throw new IOException("Manzil https bo'lishi kerak");
        }
        HttpURLConnection c = (HttpURLConnection) url.openConnection();
        try {
            c.setRequestMethod(method);
            c.setConnectTimeout(10_000);
            c.setReadTimeout(30_000);
            c.setInstanceFollowRedirects(false); // kassa tokeni boshqa manzilga ketmasin
            c.setUseCaches(false);
            for (Iterator<String> it = headers.keys(); it.hasNext(); ) {
                String name = it.next();
                c.setRequestProperty(name, headers.getString(name));
            }
            if (body != null) {
                byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
                c.setDoOutput(true);
                c.setFixedLengthStreamingMode(bytes.length);
                c.getOutputStream().write(bytes);
            }
            int status = c.getResponseCode();
            try (InputStream in = status >= 400 ? c.getErrorStream() : c.getInputStream()) {
                return new JSONObject().put("status", status).put("body", in == null ? "" : read(in));
            }
        } finally {
            c.disconnect();
        }
    }

    private static String read(InputStream in) throws IOException {
        ByteArrayOutputStream buffer = new ByteArrayOutputStream();
        byte[] chunk = new byte[32 * 1024];
        for (int n; (n = in.read(chunk)) > 0; ) {
            buffer.write(chunk, 0, n);
            if (buffer.size() > MAX_RESPONSE) throw new IOException("Javob juda katta");
        }
        return new String(buffer.toByteArray(), StandardCharsets.UTF_8);
    }

    @JavascriptInterface
    public String httpTake(int id) {
        return responses.remove(id);
    }

    @JavascriptInterface
    public void reply(int id, int status, String json) {
        host.reply(id, status, json);
    }

    /* ------------------------------------------------------------ chek printeri */

    @JavascriptInterface
    public String printers() {
        try {
            return printer.list();
        } catch (Exception e) {
            return "{\"devices\":[],\"note\":" + JSONObject.quote("Printerlar ro'yxatini olib bo'lmadi: " + e.getMessage()) + "}";
        }
    }

    @JavascriptInterface
    public void printStart(int id, String printerId, String chunksJson, int pauseMs) {
        printing.execute(() -> {
            String error = printer.send(printerId, chunksJson, pauseMs);
            printed.put(id, error == null ? "" : error);
            host.printReady(id);
        });
    }

    @JavascriptInterface
    public String printTake(int id) {
        String error = printed.remove(id);
        return error == null ? "Chop etish natijasi yo'qoldi" : error;
    }

    @JavascriptInterface
    public String renderText(String text, int widthDots, int cols) {
        try {
            return KassaPrinter.render(text, widthDots, cols);
        } catch (RuntimeException | OutOfMemoryError e) {
            return ""; // rasm chizilmasa yadro lotin matnga qaytadi - chek baribir chiqadi
        }
    }

    /** Tugallanmagan tranzaksiya qolgan bo'lsa (yadro sahifasi yiqilgan) bekor qilinadi va baza yopiladi. */
    void close() {
        network.shutdownNow();
        printing.shutdownNow();
        dbThread.execute(() -> {
            if (db == null) return;
            while (db.inTransaction()) db.endTransaction();
            db.close();
            db = null;
        });
        dbThread.shutdown();
        try {
            dbThread.awaitTermination(5, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }
}

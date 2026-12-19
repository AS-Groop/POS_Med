package uz.posmed.kassa;

import android.Manifest;
import android.app.Activity;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.json.JSONObject;

/**
 * Ikki sahifa: kassir interfeysi (ko'rinadi) va kassa yadrosi (ostida, ko'rinmaydi). Ular bir-biriga faqat shu klass orqali murojaat
 * qiladi: interfeys bazani, kalitni va tarmoqni ko'rmaydi - kompyuterdagi "interfeys - lokal API" ajratilishi bilan bir xil.
 * Sahifalar faqat ilova ichidagi fayllardan beriladi; tashqi manzil ochilmaydi.
 */
public final class MainActivity extends Activity implements KassaCore.Host {
    private static final String UI = "https://kassa.invalid";
    private static final String CORE = "https://yadro.invalid";
    private static final String CSP = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; "
            + "img-src 'self' data: blob:; media-src 'self' blob: mediastream:; connect-src 'self'; frame-src 'none'; "
            + "frame-ancestors 'none'; base-uri 'self'; form-action 'self'";
    private static final int CAMERA = 1;
    private static final int BLUETOOTH = 2;

    private WebView ui;
    private WebView coreView;
    private KassaCore core;
    private boolean coreReady;
    private final List<String> queued = new ArrayList<>();
    private PermissionRequest cameraRequest;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0); // faqat SINOV yig'masi
        core = new KassaCore(this, this);
        coreView = page(CORE);
        coreView.addJavascriptInterface(core, "KassaNative");
        ui = page(UI);
        ui.addJavascriptInterface(new UiBridge(), "KassaUi");
        ui.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(PermissionRequest request) {
                String[] wanted = request.getResources();
                boolean cameraOnly = wanted.length == 1 && PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(wanted[0]);
                if (!cameraOnly || !UI.equals(origin(request.getOrigin()))) {
                    request.deny();
                } else if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                    request.grant(wanted);
                } else {
                    cameraRequest = request;
                    requestPermissions(new String[] {Manifest.permission.CAMERA}, CAMERA);
                }
            }
        });
        FrameLayout root = new FrameLayout(this);
        root.addView(coreView);
        root.addView(ui);
        setContentView(root);
        coreView.loadUrl(CORE + "/core.html");
        ui.loadUrl(UI + "/index.html");
    }

    private static String origin(Uri uri) {
        return uri.getScheme() + "://" + uri.getAuthority();
    }

    private WebView page(String origin) {
        WebView view = new WebView(this);
        view.setBackgroundColor(Color.rgb(0x12, 0x30, 0x2F));
        WebSettings s = view.getSettings();
        s.setJavaScriptEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setTextZoom(Math.min(115, s.getTextZoom())); // juda katta tizim shrifti chek va savat qatorlarini buzadi
        view.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest request) {
                return asset(origin, request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest request) {
                return true; // boshqa sahifaga o'tilmaydi
            }

            @Override
            public void onPageFinished(WebView v, String url) {
                if (v != coreView || coreReady) return;
                coreReady = true;
                for (String js : queued) coreView.evaluateJavascript(js, null);
                queued.clear();
            }

            @Override
            public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail detail) {
                if (!isFinishing() && !isDestroyed()) recreate();
                return true;
            }
        });
        return view;
    }

    private WebResourceResponse asset(String origin, Uri url) {
        String path = url.getPath() == null ? "" : url.getPath();
        if (origin.equals(origin(url)) && !path.contains("..")) {
            try {
                WebResourceResponse r = new WebResourceResponse(mime(path), "utf-8", getAssets().open("app" + path));
                r.setResponseHeaders(Map.of("Content-Security-Policy", CSP, "X-Content-Type-Options", "nosniff", "Cache-Control", "no-store"));
                return r;
            } catch (IOException notFound) {
                // quyida 404
            }
        }
        return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", Map.of(), new ByteArrayInputStream(new byte[0]));
    }

    private static String mime(String path) {
        if (path.endsWith(".html")) return "text/html";
        if (path.endsWith(".js")) return "text/javascript";
        if (path.endsWith(".css")) return "text/css";
        if (path.endsWith(".wasm")) return "application/wasm";
        return "application/octet-stream";
    }

    /** Interfeys sahifasi ko'radigan yagona imkoniyat: yadroga so'rov yuborish. */
    private final class UiBridge {
        @JavascriptInterface
        public void call(int id, String method, String url, String body) {
            toCore("__kassaApi(" + id + "," + JSONObject.quote(method) + "," + JSONObject.quote(url) + ","
                    + (body == null ? "null" : JSONObject.quote(body)) + ")");
        }
    }

    private void toCore(String js) {
        runOnUiThread(() -> {
            if (isDestroyed()) return;
            if (coreReady) coreView.evaluateJavascript(js, null);
            else queued.add(js);
        });
    }

    @Override
    public void httpReady(int id) {
        toCore("__kassaHttp(" + id + ")");
    }

    @Override
    public void printReady(int id) {
        toCore("__kassaPrint(" + id + ")");
    }

    /** Android 12+: juftlangan Bluetooth printerlarni ko'rish va ularga ulanish uchun. Natija kutilmaydi - kassir ro'yxatni yangilaydi. */
    @Override
    public void requestBluetooth() {
        runOnUiThread(() -> {
            if (!isDestroyed() && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) requestPermissions(new String[] {Manifest.permission.BLUETOOTH_CONNECT}, BLUETOOTH);
        });
    }

    @Override
    public void reply(int id, int status, String json) {
        runOnUiThread(() -> {
            if (!isDestroyed()) ui.evaluateJavascript("__kassaReply(" + id + "," + status + "," + JSONObject.quote(json) + ")", null);
        });
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        if (code != CAMERA || cameraRequest == null) return;
        if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) cameraRequest.grant(cameraRequest.getResources());
        else cameraRequest.deny();
        cameraRequest = null;
    }

    @Override
    public void onBackPressed() {
        ui.evaluateJavascript("window.__kassaBack ? __kassaBack() : false", handled -> {
            if (!"true".equals(handled)) moveTaskToBack(true);
        });
    }

    @Override
    protected void onResume() {
        super.onResume();
        toCore("__kassaResume()"); // telefon uyquda bo'lgan bo'lsa - darhol sinxron
    }

    @Override
    protected void onDestroy() {
        super.onDestroy();
        ui.destroy();
        coreView.destroy();
        core.close();
    }
}

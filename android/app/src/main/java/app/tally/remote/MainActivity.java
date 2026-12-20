package app.tally.remote;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Context;
import android.content.pm.ApplicationInfo;
import android.content.res.AssetManager;
import android.graphics.Color;
import android.net.Uri;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.IOException;
import java.io.InputStream;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetSocketAddress;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Iterator;
import java.util.Map;

/**
 * Tally Remote for Android: finds Tally Studio on the Wi-Fi and opens its controller.
 * The studio picker is packed into the app and served as http://localhost/ (answered inside the app, never
 * from the network). This activity listens for the studio's Wi-Fi announcements (UDP 8089) so the picker can
 * list studios. The controller itself is loaded live from the studio (http://<pc>:8088/remote/), so it always
 * matches the studio's version.
 */
public class MainActivity extends Activity {
    private static final String HOST = "localhost";
    private static final String START = "http://" + HOST + "/index.html";
    private static final int DISCOVERY_PORT = 8089;

    private WebView web;
    private WifiManager.MulticastLock multicastLock;
    private volatile boolean listening;
    private Thread listener;
    private final Map<String, JSONObject> studios = new HashMap<>();
    private boolean fullscreen;

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        Window w = getWindow();
        w.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        w.setStatusBarColor(Color.parseColor("#191B1E"));
        w.setNavigationBarColor(Color.parseColor("#111214"));

        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) WebView.setWebContentsDebuggingEnabled(true);
        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#111214"));
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        web.addJavascriptInterface(new Bridge(), "TallyNative");
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
                if (!HOST.equals(req.getUrl().getHost())) return null;
                String path = req.getUrl().getPath();
                if (path == null || path.equals("/") || path.isEmpty()) path = "/index.html";
                return asset(path);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                // the picker and studios on the local network open here; any other link is ignored
                Uri u = req.getUrl();
                return !(HOST.equals(u.getHost()) || ("http".equals(u.getScheme()) || "https".equals(u.getScheme())) && isLocal(u.getHost()));
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest req, WebResourceError err) {
                // the studio could not be reached: back to the picker, saying which one
                if (req.isForMainFrame() && !HOST.equals(req.getUrl().getHost())) backToPicker("error=" + Uri.encode(req.getUrl().getHost()));
            }
        });
        setContentView(web);
        if (state != null) web.restoreState(state);
        else web.loadUrl(START);
    }

    private boolean onPicker() {
        String u = web.getUrl();
        return u == null || Uri.parse(u).getHost() == null || HOST.equals(Uri.parse(u).getHost());
    }

    private void backToPicker(String hash) {
        web.loadUrl(START + "#" + hash);
    }

    /** Private, link-local and loopback addresses, and .local names: where a studio on the Wi-Fi can be. */
    static boolean isLocal(String host) {
        if (host == null) return false;
        String h = host.toLowerCase(java.util.Locale.ROOT);
        if (h.startsWith("[")) h = h.substring(1, h.length() - 1);
        if (h.endsWith(".local") || h.equals("localhost")) return true;
        String[] p = h.split("\\.");
        if (p.length == 4) {
            try {
                int a = Integer.parseInt(p[0]), b = Integer.parseInt(p[1]);
                return a == 10 || a == 127 || (a == 192 && b == 168) || (a == 172 && b >= 16 && b <= 31) || (a == 169 && b == 254) || (a == 100 && b >= 64 && b <= 127);
            } catch (NumberFormatException e) { return false; }
        }
        return h.startsWith("fe80:") || h.startsWith("fc") || h.startsWith("fd") || h.equals("::1");
    }

    private WebResourceResponse asset(String path) {
        String file = "www" + path;
        if (file.contains("..")) return notFound();
        try {
            AssetManager am = getAssets();
            InputStream in = am.open(file);
            WebResourceResponse r = new WebResourceResponse(mime(file), mime(file).startsWith("text") || file.endsWith(".js") ? "utf-8" : null, in);
            Map<String, String> h = new HashMap<>();
            h.put("Cache-Control", "no-cache");
            r.setResponseHeaders(h);
            return r;
        } catch (IOException e) {
            return notFound();
        }
    }

    private static WebResourceResponse notFound() {
        WebResourceResponse r = new WebResourceResponse("text/plain", "utf-8", new java.io.ByteArrayInputStream(new byte[0]));
        r.setStatusCodeAndReasonPhrase(404, "Not Found");
        return r;
    }

    private static String mime(String f) {
        if (f.endsWith(".html")) return "text/html";
        if (f.endsWith(".js")) return "text/javascript";
        if (f.endsWith(".css")) return "text/css";
        if (f.endsWith(".json")) return "application/json";
        if (f.endsWith(".svg")) return "image/svg+xml";
        if (f.endsWith(".png")) return "image/png";
        return "application/octet-stream";
    }

    /* ---------------- studio discovery ---------------- */
    private void startListening() {
        if (listening) return;
        listening = true;
        WifiManager wifi = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
        if (wifi != null) {
            multicastLock = wifi.createMulticastLock("tally-discovery");
            multicastLock.setReferenceCounted(false);
            multicastLock.acquire();
        }
        listener = new Thread(() -> {
            DatagramSocket sock = null;
            try {
                sock = new DatagramSocket(null);
                sock.setReuseAddress(true);
                sock.setBroadcast(true);
                sock.setSoTimeout(1000);
                sock.bind(new InetSocketAddress(DISCOVERY_PORT));
                byte[] buf = new byte[4096];
                while (listening) {
                    DatagramPacket p = new DatagramPacket(buf, buf.length);
                    try { sock.receive(p); } catch (SocketTimeoutException t) { continue; }
                    String from = p.getAddress().getHostAddress();
                    try {
                        JSONObject d = new JSONObject(new String(p.getData(), 0, p.getLength(), StandardCharsets.UTF_8));
                        if (!"tally-studio".equals(d.optString("app"))) continue;
                        int port = d.optInt("port", 8088);
                        String id = d.optString("id", from + ":" + port);
                        JSONObject s = new JSONObject();
                        s.put("id", id);
                        s.put("host", from);
                        s.put("port", port);
                        s.put("name", d.optString("name", from));
                        s.put("pin", d.optBoolean("pin", false));
                        s.put("studio", d.optBoolean("studio", false));
                        s.put("seen", System.currentTimeMillis());
                        synchronized (studios) { studios.put(id, s); }
                    } catch (Exception ignored) { }
                }
            } catch (IOException ignored) {
            } finally {
                if (sock != null) sock.close();
            }
        }, "tally-discovery");
        listener.setDaemon(true);
        listener.start();
    }

    private void stopListening() {
        listening = false;
        if (multicastLock != null && multicastLock.isHeld()) multicastLock.release();
    }

    /** What the page can call, as window.TallyNative */
    private class Bridge {
        @JavascriptInterface
        public String studios() {
            JSONArray out = new JSONArray();
            long now = System.currentTimeMillis();
            synchronized (studios) {
                Iterator<Map.Entry<String, JSONObject>> it = studios.entrySet().iterator();
                while (it.hasNext()) {
                    JSONObject s = it.next().getValue();
                    if (now - s.optLong("seen") > 8000) { it.remove(); continue; }
                    try {
                        JSONObject c = new JSONObject(s.toString());
                        c.remove("seen");
                        out.put(c);
                    } catch (Exception ignored) { }
                }
            }
            return out.toString();
        }

        @JavascriptInterface
        public void fullscreen(boolean on) { runOnUiThread(() -> setFullscreen(on)); }

        @JavascriptInterface
        public boolean isFullscreen() { return fullscreen; }

        @JavascriptInterface
        public String version() {
            try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; } catch (Exception e) { return ""; }
        }
    }

    private void setFullscreen(boolean on) {
        fullscreen = on;
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController c = getWindow().getInsetsController();
            if (c == null) return;
            if (on) {
                c.hide(WindowInsets.Type.systemBars());
                c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            } else c.show(WindowInsets.Type.systemBars());
        } else {
            getWindow().getDecorView().setSystemUiVisibility(on
                    ? View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                    | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                    : 0);
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        startListening();
        web.onResume();
        if (fullscreen) setFullscreen(true);
    }

    @Override
    protected void onPause() {
        stopListening();
        web.onPause();
        super.onPause();
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    public void onBackPressed() {
        // Back closes an open dialog or the full-screen tally light first, then leaves the controller for the picker, then the app.
        web.evaluateJavascript("(function(){var d=document.querySelector('dialog[open]');if(d){d.close();return 1}"
                + "var t=document.getElementById('tallyFull');if(t&&!t.classList.contains('hidden')){var b=t.querySelector('button');if(b){b.click();return 1}}return 0})()", r -> {
            if ("1".equals(r)) return;
            if (!onPicker()) backToPicker("stay");
            else MainActivity.super.onBackPressed();
        });
    }

    @Override
    protected void onDestroy() {
        stopListening();
        if (web != null) web.destroy();
        super.onDestroy();
    }
}

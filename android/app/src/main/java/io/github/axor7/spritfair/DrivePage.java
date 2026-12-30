package io.github.axor7.spritfair;

import android.annotation.SuppressLint;
import android.content.Context;
import android.location.Location;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import androidx.webkit.WebViewAssetLoader;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Die Seite app/fahrt.html ohne Bildschirm: Sie rechnet mit demselben Code wie die App aus, wer wann was erfährt, und verschickt es.
 * Eine WebView, die nie in einem Fenster hing, gilt als sichtbar, damit sie im Hintergrund arbeiten kann (BrowserViewRenderer in
 * Chromium). Android hält sie deshalb nicht an. Sie hat dieselbe Adresse wie die App und kennt so Anmeldung und Gruppe.
 */
final class DrivePage {

    interface Host {
        /** state: { view, notice: { ride, next, sharing }, pace } aus js/drive.js */
        void onShow(JSONObject state);
        void onEnd(String reason);
    }

    private final Handler main = new Handler(Looper.getMainLooper());
    private final Host host;
    private WebView web;

    @SuppressLint("SetJavaScriptEnabled") // nur eigene Dateien aus der App
    DrivePage(Context context, String date, Host host) {
        this.host = host;
        WebViewAssetLoader.AssetsPathHandler assets = new WebViewAssetLoader.AssetsPathHandler(context);
        WebViewAssetLoader files = new WebViewAssetLoader.Builder().setDomain("localhost").addPathHandler("/", (path) -> assets.handle("public/" + path)).build();
        web = new WebView(context);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.addJavascriptInterface(new Bridge(), "SpritfairDrive");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return files.shouldInterceptRequest(request.getUrl());
            }

            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                host.onEnd("system");
                return true;
            }
        });
        web.loadUrl("https://localhost/fahrt.html?tag=" + date);
    }

    void location(Location l) {
        long at = System.currentTimeMillis() - (SystemClock.elapsedRealtimeNanos() - l.getElapsedRealtimeNanos()) / 1_000_000; // nach der Uhr des Handys, nicht der Satelliten
        try {
            JSONObject p = new JSONObject().put("lat", l.getLatitude()).put("lng", l.getLongitude()).put("accuracy", l.hasAccuracy() ? l.getAccuracy() : 0).put("at", at);
            if (l.hasSpeed()) p.put("speed", l.getSpeed());
            run("step", p);
        } catch (JSONException e) {
            // kein gültiger Ort, der nächste kommt gleich
        }
    }

    /** Beenden: Die Seite sagt den Mitfahrern noch Bescheid und meldet sich dann mit onEnd. */
    void stop() throws JSONException {
        run("stop", new JSONObject().put("stop", true));
    }

    /** Lädt die Seite noch, holt sie das Letzte nach (window.queued in js/fahrt.js). */
    private void run(String what, JSONObject with) {
        if (web != null) web.evaluateJavascript("window.drive ? drive." + what + "(" + with + ") : window.queued?.stop || (window.queued = " + with + ")", null);
    }

    void destroy() {
        if (web != null) web.destroy();
        web = null;
    }

    private final class Bridge {

        @JavascriptInterface
        public void show(String json) {
            main.post(() -> {
                try {
                    if (web != null) host.onShow(new JSONObject(json));
                } catch (JSONException e) {
                    host.onEnd("system");
                }
            });
        }

        @JavascriptInterface
        public void end(String reason) {
            main.post(() -> host.onEnd(reason));
        }
    }
}

package com.gamecraftai.whodrewthat;
import android.app.Activity; import android.Manifest; import android.content.Intent; import android.content.pm.PackageManager;
import android.graphics.Color; import android.net.Uri; import android.os.Build; import android.os.Bundle; import android.view.View; import android.view.WindowManager;
import android.app.Notification; import android.app.NotificationChannel; import android.app.NotificationManager; import android.app.PendingIntent; import android.content.Context;
import android.webkit.*; import java.util.ArrayList; import java.util.HashMap; import java.util.Map;
public class Main extends Activity {
  static final String URL = "https://who-drew-that.onrender.com/";
  WebView w; PermissionRequest pending; ValueCallback<Uri[]> fc;
  static final String OFFLINE = "<html><body style='background:#0b0714;color:#f1ebff;font-family:sans-serif;text-align:center;padding-top:30vh'><h2>Who Drew That?</h2><p>No connection or the server is waking up.<br>Retrying...</p><script>setTimeout(function(){location.href='"+URL+"'},4000)</script></body></html>";
  @Override protected void onCreate(Bundle b) {
    super.onCreate(b);
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    w = new WebView(this); w.setBackgroundColor(Color.parseColor("#0b0714")); setContentView(w);
    w.addJavascriptInterface(new Object(){ @JavascriptInterface public void notify(String title, String text){
      try { NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26) nm.createNotificationChannel(new NotificationChannel("rooms", "Public rooms", NotificationManager.IMPORTANCE_HIGH));
        PendingIntent pi = PendingIntent.getActivity(Main.this, 0, new Intent(Main.this, Main.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(Main.this, "rooms") : new Notification.Builder(Main.this);
        b.setSmallIcon(android.R.drawable.ic_dialog_info).setContentTitle(title).setContentText(text).setAutoCancel(true).setContentIntent(pi);
        nm.notify((int)(System.currentTimeMillis() % 100000), b.build()); } catch (Exception e) {} } }, "Android");
    if (Build.VERSION.SDK_INT >= 33) requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 7);
    WebSettings s = w.getSettings(); s.setJavaScriptEnabled(true); s.setDomStorageEnabled(true); s.setMediaPlaybackRequiresUserGesture(false);
    s.setCacheMode(WebSettings.LOAD_DEFAULT); s.setUserAgentString(s.getUserAgentString()+" WhoDrewThatApp/1.0");
    final Map<String,String> MIME = new HashMap<String,String>(){{ put("webp","image/webp"); put("png","image/png"); put("ogg","audio/ogg"); put("mp3","audio/mpeg"); put("ttf","font/ttf"); put("woff2","font/woff2"); put("json","application/json"); put("js","text/javascript"); put("html","text/html"); }};
    w.setWebViewClient(new WebViewClient() {
      @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
        try { Uri u = r.getUrl(); String p = u.getPath(); if (p != null && u.getHost() != null && u.getHost().endsWith("onrender.com")) {
          String rel = null;
          if (p.startsWith("/assets/") || p.startsWith("/geo/")) rel = p.substring(1);
          else if (!isOnline()) { if (p.equals("/") || p.equals("/index.html")) rel = "index.html"; else if (p.equals("/engine.js") || p.equals("/words.js") || p.equals("/offline.js")) rel = p.substring(1); }
          if (rel != null) { String ext = rel.contains(".") ? rel.substring(rel.lastIndexOf('.')+1) : "";
            try { return new WebResourceResponse(MIME.containsKey(ext) ? MIME.get(ext) : "application/octet-stream", null, getAssets().open(rel)); } catch (Exception e2) {} }
        } } catch (Exception e) {} return super.shouldInterceptRequest(v, r); }
      boolean isOnline() { try { android.net.ConnectivityManager cm = (android.net.ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
        android.net.NetworkInfo ni = cm.getActiveNetworkInfo(); return ni != null && ni.isConnected(); } catch (Exception e) { return true; } }
      @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
        Uri u = r.getUrl(); if (u.getHost()!=null && u.getHost().endsWith("onrender.com")) return false;
        try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception e) {} return true; }
      @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
        if (r.isForMainFrame()) v.loadDataWithBaseURL(URL, OFFLINE, "text/html", "utf-8", null); }
    });
    w.setWebChromeClient(new WebChromeClient() {
      @Override public void onPermissionRequest(final PermissionRequest req) {
        runOnUiThread(new Runnable(){ public void run(){
          if (Build.VERSION.SDK_INT >= 23 && checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            pending = req; requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, 7);
          } else req.grant(req.getResources()); }});
      }
      @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
        if (fc != null) fc.onReceiveValue(null);
        fc = cb;
        try { startActivityForResult(p.createIntent(), 8); } catch (Exception e) { fc = null; return false; }
        return true; }
      @Override public boolean onCreateWindow(WebView v, boolean d, boolean g, android.os.Message m) {
        WebView t = new WebView(Main.this); t.setWebViewClient(new WebViewClient(){ public boolean shouldOverrideUrlLoading(WebView x, WebResourceRequest r){
          try { startActivity(new Intent(Intent.ACTION_VIEW, r.getUrl())); } catch (Exception e) {} return true; }});
        ((WebView.WebViewTransport) m.obj).setWebView(t); m.sendToTarget(); return true; }
    });
    s.setSupportMultipleWindows(true); s.setJavaScriptCanOpenWindowsAutomatically(true);
    w.loadUrl(URL);
  }
  @Override public void onRequestPermissionsResult(int c, String[] p, int[] r) {
    if (c == 7 && pending != null) { if (r.length>0 && r[0]==PackageManager.PERMISSION_GRANTED) pending.grant(pending.getResources()); else pending.deny(); pending = null; } }
  @Override protected void onActivityResult(int c, int r, Intent d) {
    if (c == 8) { if (fc != null) { Uri[] u = null; try { u = WebChromeClient.FileChooserParams.parseResult(r, d); } catch (Exception e) {} fc.onReceiveValue(u); fc = null; } return; }
    super.onActivityResult(c, r, d); }
  @Override public void onWindowFocusChanged(boolean f) { super.onWindowFocusChanged(f);
    if (f) getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY|View.SYSTEM_UI_FLAG_FULLSCREEN|View.SYSTEM_UI_FLAG_HIDE_NAVIGATION|View.SYSTEM_UI_FLAG_LAYOUT_STABLE); }
  @Override public void onBackPressed() { if (w.canGoBack()) w.goBack(); else super.onBackPressed(); }
}

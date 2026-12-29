package app.playtogether;

import android.app.Activity;
import android.app.UiModeManager;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.res.Configuration;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.view.InputDevice;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.TextView;
import java.io.ByteArrayOutputStream;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.InputStream;

/**
 * The game as an app for televisions, phones and tablets: the built page (dist/, packed into the app)
 * in a full-screen web view, with the Wi-Fi server inside (LanServer). On a television phones scan the
 * code it shows and are the controllers; nothing else has to run.
 */
public final class MainActivity extends Activity {
  /** The game is written for this Chrome and later (vite.config.ts: es2022). */
  private static final int OLDEST_WEBVIEW = 94;
  private FrameLayout root;
  private WebView web;
  private LanServer server;
  private boolean tv;

  @Override protected void onCreate(Bundle saved) {
    super.onCreate(saved);
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    UiModeManager ui = (UiModeManager) getSystemService(UI_MODE_SERVICE);
    tv = ui != null && ui.getCurrentModeType() == Configuration.UI_MODE_TYPE_TELEVISION || getPackageManager().hasSystemFeature("android.software.leanback")
      // Many boxes for televisions say they are a phone. What gives them away is that nobody can touch their screen.
      || getResources().getConfiguration().touchscreen == Configuration.TOUCHSCREEN_NOTOUCH;
    root = new FrameLayout(this);
    root.setBackgroundColor(0xff0b0c0f);
    setContentView(root);
    int version = webViewVersion();
    if (version > 0 && version < OLDEST_WEBVIEW) { say("This device's web component is too old for the game (version " + version + ", it needs " + OLDEST_WEBVIEW + ").\n\nUpdate \"Android System WebView\" in the Play Store, then open the game again."); return; }
    // The usual number first, so that the address stays the same from one evening to the next.
    for (int port = 8080; port < 8090 && server == null; port++) try { server = new LanServer(port, this::asset, tv); } catch (IOException e) { /* taken */ }
    if (server == null) { say("Could not start the game: another app is using its connection. Restart the device and try again."); return; }
    start();
  }

  private byte[] asset(String path) throws IOException {
    try (InputStream in = getAssets().open("game/" + path)) {
      ByteArrayOutputStream out = new ByteArrayOutputStream(Math.max(8192, in.available()));
      byte[] b = new byte[65536];
      for (int n; (n = in.read(b)) > 0; ) out.write(b, 0, n);
      return out.toByteArray();
    } catch (FileNotFoundException e) { return null; }
  }

  private int webViewVersion() {
    if (Build.VERSION.SDK_INT < 26) return 0;
    PackageInfo p = WebView.getCurrentWebViewPackage();
    try { return p == null || p.versionName == null ? 0 : Integer.parseInt(p.versionName.split("\\.")[0]); } catch (NumberFormatException e) { return 0; }
  }

  private void start() {
    final String home = "http://localhost:" + server.port() + "/";
    web = new WebView(this);
    web.setBackgroundColor(0xff0b0c0f);
    web.setLayerType(View.LAYER_TYPE_HARDWARE, null);
    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setMediaPlaybackRequiresUserGesture(false);
    // Only our own page is ever shown, and it needs nothing from the device's files.
    s.setAllowFileAccess(false);
    s.setAllowContentAccess(false);
    s.setUseWideViewPort(true);
    s.setTextZoom(100);
    web.setWebChromeClient(new WebChromeClient());
    web.setWebViewClient(new WebViewClient() {
      @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
        Uri u = r.getUrl();
        if (u.toString().startsWith(home)) return false;
        // Links out (WhatsApp, credits) open in their own app.
        if (r.hasGesture() && ("https".equals(u.getScheme()) || "http".equals(u.getScheme()))) try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (RuntimeException e) { /* nothing can open it */ }
        return true;
      }
      @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
        // Out of memory: start the page again instead of closing the app.
        root.removeView(v); v.destroy();
        if (v == web) { web = null; start(); }
        return true;
      }
    });
    root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    web.requestFocus();
    web.loadUrl(tv ? home + "?tv=1" : home);
  }

  private void say(String text) {
    TextView t = new TextView(this);
    t.setText(text); t.setTextSize(22); t.setTextColor(0xfff5f6f8); t.setGravity(Gravity.CENTER); t.setPadding(80, 80, 80, 80);
    root.addView(t, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
  }

  /** The buttons of a television's remote, as gamepad buttons (platform/pads/virtual.ts). */
  private static int button(int key) {
    switch (key) {
      case KeyEvent.KEYCODE_DPAD_CENTER: case KeyEvent.KEYCODE_ENTER: case KeyEvent.KEYCODE_NUMPAD_ENTER: return 0;
      case KeyEvent.KEYCODE_BACK: return 1;
      case KeyEvent.KEYCODE_MENU: case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE: return 9;
      case KeyEvent.KEYCODE_DPAD_UP: return 12;
      case KeyEvent.KEYCODE_DPAD_DOWN: return 13;
      case KeyEvent.KEYCODE_DPAD_LEFT: return 14;
      case KeyEvent.KEYCODE_DPAD_RIGHT: return 15;
      default: return -1;
    }
  }
  @Override public boolean dispatchKeyEvent(KeyEvent e) {
    int b = button(e.getKeyCode()), action = e.getAction();
    boolean pad = (e.getSource() & InputDevice.SOURCE_GAMEPAD) == InputDevice.SOURCE_GAMEPAD;
    // A real gamepad reaches the page by itself; on a phone the keys mean what they always do.
    if (web == null || !tv || pad || b < 0 || action == KeyEvent.ACTION_MULTIPLE) return super.dispatchKeyEvent(e);
    web.evaluateJavascript("window.__remote&&window.__remote(" + b + "," + (action == KeyEvent.ACTION_DOWN) + ")", null);
    return true;
  }
  /** Phones: back leaves the app but keeps the game as it is. */
  @Override public void onBackPressed() { moveTaskToBack(true); }

  @Override public void onWindowFocusChanged(boolean on) {
    super.onWindowFocusChanged(on);
    if (on) getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
      | View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
  }
  @Override protected void onPause() { super.onPause(); if (web != null) web.onPause(); }
  @Override protected void onResume() { super.onResume(); if (web != null) web.onResume(); }
  @Override protected void onDestroy() {
    if (web != null) { root.removeView(web); web.destroy(); web = null; }
    if (server != null) server.close();
    super.onDestroy();
  }
}

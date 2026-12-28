package ec.mitienda.app;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

/** Abre la app web a pantalla completa y le presta la cámara, WhatsApp, la impresora y los archivos del teléfono. */
public class Principal extends Activity {
    private static final String SITIO = "https://italoguerrero15-dev.github.io/mi-tienda/";
    private static final int CAMARA = 1, ELEGIR = 2, GUARDAR = 3;

    private WebView web;
    private PermissionRequest pedido;
    private ValueCallback<Uri[]> alElegir;
    private byte[] porGuardar;

    private static boolean esNuestro(Uri u) {
        return u != null && "https".equals(u.getScheme()) && "italoguerrero15-dev.github.io".equals(u.getHost());
    }

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        web = new WebView(this);
        web.setBackgroundColor(0xff17308f);
        web.setFitsSystemWindows(true);
        setContentView(web);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true);
        s.setTextZoom(100);
        web.addJavascriptInterface(new Puente(), "Android");
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, String url) {
                Uri u = Uri.parse(url);
                if (esNuestro(u)) return false;
                abrirAfuera(new Intent(Intent.ACTION_VIEW, u));
                return true;
            }

            @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (!r.isForMainFrame()) return;
                String h = "<meta name=viewport content='width=device-width'><body style='font:18px sans-serif;background:#17308f;color:#fff;display:grid;place-content:center;height:90vh;text-align:center;padding:24px'>"
                    + "<h2>Conéctate a internet</h2><p>Solo hace falta la primera vez que abres la app. Después funciona sin internet.</p>"
                    + "<p><a style='display:inline-block;background:#ffd400;color:#10142b;padding:16px 28px;border-radius:8px;font-weight:bold;text-decoration:none' href='" + SITIO + "'>Probar otra vez</a></p>";
                v.loadDataWithBaseURL(null, h, "text/html", "utf-8", null);
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onPermissionRequest(final PermissionRequest r) {
                runOnUiThread(new Runnable() { @Override public void run() {
                    boolean video = false;
                    for (String x : r.getResources()) video |= PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(x);
                    if (!video || !esNuestro(r.getOrigin())) { r.deny(); return; }
                    pedido = r;
                    if (android.os.Build.VERSION.SDK_INT < 23 || checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) responderCamara(true);
                    else requestPermissions(new String[] { Manifest.permission.CAMERA }, CAMARA);
                } });
            }

            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (alElegir != null) alElegir.onReceiveValue(null);
                alElegir = cb;
                Intent i = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
                try { startActivityForResult(i, ELEGIR); }
                catch (ActivityNotFoundException e) { alElegir = null; return false; }
                return true;
            }
        });
        web.loadUrl(SITIO);
    }

    private void responderCamara(boolean si) {
        if (pedido == null) return;
        if (si) pedido.grant(new String[] { PermissionRequest.RESOURCE_VIDEO_CAPTURE }); else pedido.deny();
        pedido = null;
    }

    @Override public void onRequestPermissionsResult(int c, String[] p, int[] r) {
        if (c == CAMARA) responderCamara(r.length > 0 && r[0] == PackageManager.PERMISSION_GRANTED);
    }

    @Override protected void onActivityResult(int c, int r, Intent d) {
        Uri u = r == RESULT_OK && d != null ? d.getData() : null;
        if (c == ELEGIR && alElegir != null) {
            alElegir.onReceiveValue(u == null ? null : new Uri[] { u });
            alElegir = null;
        } else if (c == GUARDAR && porGuardar != null) {
            boolean ok = false;
            if (u != null) {
                try {
                    OutputStream o = getContentResolver().openOutputStream(u);
                    try { o.write(porGuardar); } finally { o.close(); }
                    ok = true;
                    avisar("Archivo guardado");
                } catch (Exception e) { avisar("No se pudo guardar el archivo"); }
            }
            porGuardar = null;
            web.evaluateJavascript("window.guardado&&guardado(" + ok + ")", null);
        }
    }

    private void avisar(String t) { Toast.makeText(this, t, Toast.LENGTH_LONG).show(); }

    private void abrirAfuera(Intent i) {
        try { startActivity(i); } catch (ActivityNotFoundException e) { avisar("No hay una app para abrir esto"); }
    }

    @Override public void onBackPressed() {
        // La app web cierra la ventana abierta o vuelve a Vender; si no hay nada que cerrar, se minimiza
        web.evaluateJavascript("!!(window.atras&&atras())", new ValueCallback<String>() {
            @Override public void onReceiveValue(String v) { if (!"true".equals(v)) moveTaskToBack(true); }
        });
    }

    @Override protected void onResume() { super.onResume(); web.onResume(); }
    @Override protected void onPause() { web.onPause(); super.onPause(); }
    @Override protected void onDestroy() { web.destroy(); super.onDestroy(); }

    private class Puente {
        @JavascriptInterface public void compartir(final String nombre, final String tipo, final String base64) {
            runOnUiThread(new Runnable() { @Override public void run() {
                try {
                    File dir = new File(getCacheDir(), "compartir");
                    dir.mkdirs();
                    File f = new File(dir, nombre.replaceAll("[^A-Za-z0-9._-]", "_"));
                    FileOutputStream o = new FileOutputStream(f);
                    try { o.write(Base64.decode(base64, Base64.DEFAULT)); } finally { o.close(); }
                    Uri u = Uri.parse("content://ec.mitienda.app.archivos/" + f.getName());
                    Intent i = new Intent(Intent.ACTION_SEND).setType(tipo).putExtra(Intent.EXTRA_STREAM, u).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    i.setClipData(ClipData.newRawUri(nombre, u));
                    abrirAfuera(Intent.createChooser(i, "Enviar recibo"));
                } catch (Exception e) { avisar("No se pudo preparar el recibo"); }
            } });
        }

        @JavascriptInterface public void guardar(final String nombre, final String tipo, final String base64) {
            runOnUiThread(new Runnable() { @Override public void run() {
                porGuardar = Base64.decode(base64, Base64.DEFAULT);
                Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(tipo).putExtra(Intent.EXTRA_TITLE, nombre);
                try { startActivityForResult(i, GUARDAR); }
                catch (ActivityNotFoundException e) { porGuardar = null; avisar("Este teléfono no deja guardar archivos"); }
            } });
        }

        @JavascriptInterface public void imprimir(final String nombre, final int altoMm) {
            runOnUiThread(new Runnable() { @Override public void run() {
                PrintAttributes a = new PrintAttributes.Builder()
                    .setMediaSize(new PrintAttributes.MediaSize("recibo80", "Recibo 80 mm", 3150, Math.max(3151, Math.round(altoMm / 25.4f * 1000))))
                    .setMinMargins(PrintAttributes.Margins.NO_MARGINS).build();
                ((PrintManager) getSystemService(PRINT_SERVICE)).print(nombre, web.createPrintDocumentAdapter(nombre), a);
            } });
        }
    }
}

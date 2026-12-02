package br.com.controlegastos;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.BroadcastReceiver;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.pdf.PdfRenderer;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.ParcelFileDescriptor;
import android.provider.Settings;
import android.service.notification.NotificationListenerService;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.BufferedReader;
import java.io.File;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;

import org.json.JSONObject;

import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;

public class MainActivity extends Activity {

    /** Atalho "Lançar gasto" (ícone do app pressionado e botão na barra de notificações). */
    static final String ACTION_ADD = "br.com.controlegastos.ADD";
    /** Pedido vindo de fora (comprovante compartilhado ou atalho), esperando a tela pegar. */
    private volatile String pendingIntentJson = null;

    private static final int REQ_FILE = 42;
    private static final int REQ_NOTIFY = 43;
    /** O app está na tela? (o aviso "Gasto salvo" só aparece com o app fechado) */
    static volatile boolean visible = false;
    /** Site de onde o app é baixado (só lemos version.json e abrimos o APK novo no navegador). */
    private static final String SITE = "https://jvfernandessilva06-hash.github.io/controle-gastos/";
    private WebView web;
    private ValueCallback<Uri[]> fileCallback;

    private final BroadcastReceiver newNotification = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            callJs("window.onNativeEvent && window.onNativeEvent('new')");
        }
    };

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        int bg = Color.parseColor("#171513");
        getWindow().setStatusBarColor(bg);
        getWindow().setNavigationBarColor(Color.parseColor("#171513"));
        getWindow().getDecorView().setBackgroundColor(bg);

        web = new WebView(this);
        web.setBackgroundColor(bg);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(true);
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                if (url.startsWith("file:///android_asset/")) return false;
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
                } catch (Exception ignored) { }
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                Intent i = new Intent(Intent.ACTION_GET_CONTENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType("*/*");
                try {
                    startActivityForResult(Intent.createChooser(i, "Escolher backup"), REQ_FILE);
                } catch (Exception e) {
                    fileCallback = null;
                    return false;
                }
                return true;
            }
        });
        web.addJavascriptInterface(new Bridge(), "Android");
        setContentView(web);
        web.loadUrl("file:///android_asset/www/index.html");

        IntentFilter f = new IntentFilter(GastosNotificationListener.ACTION_NEW);
        if (Build.VERSION.SDK_INT >= 33) {
            registerReceiver(newNotification, f, Context.RECEIVER_NOT_EXPORTED);
        } else {
            registerReceiver(newNotification, f);
        }

        // Android 13+: permissão para o aviso "Gasto salvo"
        if (Build.VERSION.SDK_INT >= 33
                && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQ_NOTIFY);
        }

        if (savedInstanceState == null) handleIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIntent(intent);
    }

    /** Comprovante compartilhado (imagem, PDF ou texto) ou atalho "Lançar gasto". */
    @SuppressWarnings("deprecation")
    private void handleIntent(Intent in) {
        if (in == null) return;
        String action = in.getAction();
        if (ACTION_ADD.equals(action)) {
            deliver("{\"kind\":\"add\"}");
            return;
        }
        if (!Intent.ACTION_SEND.equals(action)) return;
        String from = referrerPkg();
        String text = in.getStringExtra(Intent.EXTRA_TEXT);
        Uri uri = in.getParcelableExtra(Intent.EXTRA_STREAM);
        String type = in.getType() == null ? "" : in.getType();
        if (uri != null && (type.startsWith("image/") || type.equals("application/pdf"))) {
            readReceipt(uri, type, from, text);
        } else {
            deliver(receiptJson(text, from));
        }
    }

    /** App que compartilhou (para saber o banco), quando o Android informa. */
    private String referrerPkg() {
        try {
            Uri ref = getReferrer();
            if (ref != null && "android-app".equals(ref.getScheme())) return ref.getHost();
        } catch (Exception ignored) { }
        return "";
    }

    /** Lê o texto da imagem/PDF no próprio celular (nada é enviado para a internet). */
    private void readReceipt(Uri uri, String type, String from, String extraText) {
        callJs("window.onReceiptReading && window.onReceiptReading()");
        new Thread(() -> {
            // PDF: manda também o arquivo para a tela, que tenta ler como fatura de cartão antes do comprovante
            final String pdf = type.equals("application/pdf") ? readBase64(uri) : null;
            try {
                InputImage img = type.equals("application/pdf")
                        ? InputImage.fromBitmap(renderPdf(uri), 0)
                        : InputImage.fromFilePath(MainActivity.this, uri);
                TextRecognizer rec = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS);
                rec.process(img)
                        .addOnSuccessListener(result -> {
                            deliver(receiptJson(join(extraText, result.getText()), from, pdf));
                            closeQuietly(rec);
                        })
                        .addOnFailureListener(e -> {
                            deliver(receiptJson(extraText, from, pdf));
                            closeQuietly(rec);
                        });
            } catch (Throwable e) {
                deliver(receiptJson(extraText, from, pdf));
            }
        }).start();
    }

    /** Bytes do arquivo em base64 (até 15 MB); null se não der para ler. */
    private String readBase64(Uri uri) {
        try (java.io.InputStream in = getContentResolver().openInputStream(uri)) {
            if (in == null) return null;
            java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
            byte[] buf = new byte[65536];
            int n;
            while ((n = in.read(buf)) > 0) {
                out.write(buf, 0, n);
                if (out.size() > 15 * 1024 * 1024) return null;
            }
            return android.util.Base64.encodeToString(out.toByteArray(), android.util.Base64.NO_WRAP);
        } catch (Exception e) {
            return null;
        }
    }

    /** Primeira página do PDF como imagem (fundo branco) para ler o texto. */
    private Bitmap renderPdf(Uri uri) throws Exception {
        ParcelFileDescriptor pfd = getContentResolver().openFileDescriptor(uri, "r");
        if (pfd == null) throw new Exception("pdf");
        PdfRenderer renderer = new PdfRenderer(pfd);
        try {
            PdfRenderer.Page page = renderer.openPage(0);
            float scale = Math.min(2.5f, 1800f / Math.max(1, page.getWidth()));
            int w = Math.max(1, (int) (page.getWidth() * scale)), h = Math.max(1, (int) (page.getHeight() * scale));
            Bitmap bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
            bmp.eraseColor(Color.WHITE);
            page.render(bmp, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);
            page.close();
            return bmp;
        } finally {
            renderer.close();
            pfd.close();
        }
    }

    private static void closeQuietly(TextRecognizer r) {
        try {
            r.close();
        } catch (Exception ignored) { }
    }

    private static String join(String a, String b) {
        if (a == null || a.isEmpty()) return b == null ? "" : b;
        if (b == null || b.isEmpty()) return a;
        return a + "\n" + b;
    }

    private static String receiptJson(String text, String from) {
        return receiptJson(text, from, null);
    }

    private static String receiptJson(String text, String from, String pdf) {
        try {
            JSONObject o = new JSONObject();
            o.put("kind", "receipt");
            o.put("text", text == null ? "" : text);
            o.put("pkg", from == null ? "" : from);
            if (pdf != null) o.put("pdf", pdf);
            return o.toString();
        } catch (Exception e) {
            return "{\"kind\":\"receipt\",\"text\":\"\",\"pkg\":\"\"}";
        }
    }

    /** Guarda o pedido e avisa a tela (se ela ainda estiver carregando, ela pega ao abrir). */
    private void deliver(String json) {
        pendingIntentJson = json;
        callJs("window.onAppIntent && window.onAppIntent()");
    }

    @Override
    protected void onResume() {
        super.onResume();
        visible = true;
        if (isListenerEnabled()) {
            try {
                NotificationListenerService.requestRebind(
                        new ComponentName(this, GastosNotificationListener.class));
            } catch (Exception ignored) { }
            // Se mesmo assim o serviço não ligar (comum logo depois de atualizar o app), força o Android a religar
            if (web != null) web.postDelayed(this::ensureListenerConnected, 4000);
        }
        callJs("window.onNativeEvent && window.onNativeEvent('resume')");
    }

    @Override
    protected void onPause() {
        visible = false;
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        try {
            unregisterReceiver(newNotification);
        } catch (Exception ignored) { }
        super.onDestroy();
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == REQ_FILE && fileCallback != null) {
            Uri[] result = null;
            if (resultCode == RESULT_OK && data != null && data.getData() != null) {
                result = new Uri[]{data.getData()};
            }
            fileCallback.onReceiveValue(result);
            fileCallback = null;
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        web.evaluateJavascript("(window.handleBack && window.handleBack()) ? 'yes' : 'no'", value -> {
            if (value == null || !value.contains("yes")) super.onBackPressed();
        });
    }

    private void callJs(String js) {
        runOnUiThread(() -> {
            if (web != null) web.evaluateJavascript(js, null);
        });
    }

    /**
     * Com a permissão ligada mas o serviço desconectado, o Android não entrega nenhuma notificação.
     * Desligar e religar o componente faz o sistema conectar o serviço de novo; ao conectar,
     * ele lê as notificações de banco que ainda estão na barra, então nada se perde.
     */
    private void ensureListenerConnected() {
        if (isFinishing() || GastosNotificationListener.connected || !isListenerEnabled()) return;
        try {
            ComponentName cn = new ComponentName(this, GastosNotificationListener.class);
            PackageManager pm = getPackageManager();
            pm.setComponentEnabledSetting(cn, PackageManager.COMPONENT_ENABLED_STATE_DISABLED, PackageManager.DONT_KILL_APP);
            pm.setComponentEnabledSetting(cn, PackageManager.COMPONENT_ENABLED_STATE_ENABLED, PackageManager.DONT_KILL_APP);
            NotificationListenerService.requestRebind(cn);
        } catch (Exception ignored) { }
    }

    private boolean isListenerEnabled() {
        String flat = Settings.Secure.getString(getContentResolver(), "enabled_notification_listeners");
        if (flat == null) return false;
        ComponentName me = new ComponentName(this, GastosNotificationListener.class);
        for (String part : flat.split(":")) {
            ComponentName cn = ComponentName.unflattenFromString(part);
            if (me.equals(cn)) return true;
        }
        return false;
    }

    /** Funções expostas para a interface (window.Android). */
    private class Bridge {
        @JavascriptInterface
        public String loadData() {
            return Store.read(MainActivity.this, "data.json");
        }

        @JavascriptInterface
        public boolean saveData(String json) {
            return Store.write(MainActivity.this, "data.json", json);
        }

        @JavascriptInterface
        public String takeIntent() {
            String s = pendingIntentJson;
            pendingIntentJson = null;
            return s == null ? "" : s;
        }

        @JavascriptInterface
        public String takePending() {
            return Store.takePending(MainActivity.this);
        }

        @JavascriptInterface
        public boolean isListenerEnabled() {
            return MainActivity.this.isListenerEnabled();
        }

        @JavascriptInterface
        public void openListenerSettings() {
            runOnUiThread(() -> {
                try {
                    startActivity(new Intent("android.settings.ACTION_NOTIFICATION_LISTENER_SETTINGS"));
                } catch (Exception e) {
                    openAppSettings();
                }
            });
        }

        @JavascriptInterface
        public void openAppSettings() {
            runOnUiThread(() -> {
                try {
                    Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                            Uri.parse("package:" + getPackageName()));
                    startActivity(i);
                } catch (Exception ignored) { }
            });
        }

        @JavascriptInterface
        public void openBatterySettings() {
            runOnUiThread(() -> {
                try {
                    startActivity(new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS));
                } catch (Exception e) {
                    openAppSettings();
                }
            });
        }

        /** Procura a versão mais nova no site, em segundo plano, e devolve para window.onUpdateInfo(json). */
        @JavascriptInterface
        public void checkUpdate() {
            new Thread(() -> {
                String body = "";
                HttpURLConnection c = null;
                try {
                    c = (HttpURLConnection) new URL(SITE + "version.json?t=" + System.currentTimeMillis()).openConnection();
                    c.setConnectTimeout(8000);
                    c.setReadTimeout(8000);
                    c.setUseCaches(false);
                    if (c.getResponseCode() == 200) {
                        StringBuilder sb = new StringBuilder();
                        try (BufferedReader r = new BufferedReader(new InputStreamReader(c.getInputStream(), StandardCharsets.UTF_8))) {
                            String line;
                            while ((line = r.readLine()) != null && sb.length() < 4096) sb.append(line);
                        }
                        body = sb.toString();
                    }
                } catch (Exception ignored) {
                } finally {
                    if (c != null) c.disconnect();
                }
                callJs("window.onUpdateInfo && window.onUpdateInfo(" + org.json.JSONObject.quote(body) + ")");
            }).start();
        }

        /** Abre o APK novo no navegador para baixar e instalar por cima. */
        @JavascriptInterface
        public void openDownload(String file) {
            if (file == null || !file.matches("[A-Za-z0-9._-]+\\.apk")) return;
            runOnUiThread(() -> {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(SITE + file)));
                } catch (Exception ignored) { }
            });
        }

        @JavascriptInterface
        public String appVersion() {
            try {
                return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
            } catch (Exception e) {
                return "?";
            }
        }

        @JavascriptInterface
        public boolean shareFile(String fileName, String content, String mime) {
            try {
                String safe = fileName.replaceAll("[^A-Za-z0-9._-]", "_");
                File out = new File(ExportProvider.dir(MainActivity.this), safe);
                try (FileOutputStream fos = new FileOutputStream(out)) {
                    // BOM para o Excel abrir acentos corretamente no CSV
                    if (safe.endsWith(".csv")) fos.write(new byte[]{(byte) 0xEF, (byte) 0xBB, (byte) 0xBF});
                    fos.write(content.getBytes(StandardCharsets.UTF_8));
                }
                Intent send = new Intent(Intent.ACTION_SEND);
                send.setType(mime);
                send.putExtra(Intent.EXTRA_STREAM, ExportProvider.uriFor(safe));
                send.putExtra(Intent.EXTRA_SUBJECT, safe);
                send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                runOnUiThread(() -> startActivity(Intent.createChooser(send, "Exportar")));
                return true;
            } catch (Exception e) {
                return false;
            }
        }
    }
}

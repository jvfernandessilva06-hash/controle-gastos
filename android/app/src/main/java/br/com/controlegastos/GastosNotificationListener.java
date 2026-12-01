package br.com.controlegastos;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ComponentName;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * Escuta as notificações do celular e guarda as que parecem conter valores em reais (R$).
 * A interpretação (gasto/receita, valor, estabelecimento) é feita pelo código do app (parser.js):
 * na interface, quando ela abre, e numa página invisível (bg.html) para avisar "Gasto salvo" na hora.
 */
public class GastosNotificationListener extends NotificationListenerService {

    public static final String ACTION_NEW = "br.com.controlegastos.NEW_NOTIFICATION";
    private static final Pattern MONEY = Pattern.compile("R\\s?\\$\\s?-?\\d");
    private static final long DEDUP_WINDOW_MS = 10 * 60 * 1000L;
    private static final long NOTIFY_MAX_AGE_MS = 2 * 60 * 1000L;
    private static final String CHANNEL = "gastos_salvos";

    // Evita registrar a mesma notificação várias vezes (apps costumam re-publicá-las)
    private final Map<String, Long> recent = new LinkedHashMap<String, Long>() {
        @Override
        protected boolean removeEldestEntry(Map.Entry<String, Long> eldest) {
            return size() > 200;
        }
    };

    /** Se o Android está mesmo entregando as notificações (depois de atualizar o app ele às vezes para sem avisar). */
    static volatile boolean connected;

    private final Handler main = new Handler(Looper.getMainLooper());
    private WebView bg;
    private boolean bgReady;
    private final List<JSONObject> bgQueue = new ArrayList<>();

    /** Ao ligar o serviço, aproveita as notificações de banco que ainda estão na barra (sem avisar de novo). */
    @Override
    public void onListenerConnected() {
        super.onListenerConnected();
        connected = true;
        try {
            StatusBarNotification[] active = getActiveNotifications();
            if (active == null) return;
            for (StatusBarNotification sbn : active) {
                try {
                    handle(sbn, false);
                } catch (Exception ignored) { }
            }
        } catch (Exception ignored) { }
    }

    /** O sistema soltou o serviço: pede para ligar de novo em vez de ficar sem registrar nada. */
    @Override
    public void onListenerDisconnected() {
        connected = false;
        super.onListenerDisconnected();
        try {
            requestRebind(new ComponentName(this, GastosNotificationListener.class));
        } catch (Exception ignored) { }
    }

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        try {
            handle(sbn, true);
        } catch (Exception ignored) {
            // Nunca derrubar o serviço por causa de uma notificação estranha
        }
    }

    @Override
    public void onDestroy() {
        connected = false;
        main.post(() -> {
            if (bg != null) {
                bg.destroy();
                bg = null;
                bgReady = false;
            }
        });
        super.onDestroy();
    }

    private void handle(StatusBarNotification sbn, boolean isNew) throws JSONException {
        if (sbn == null) return;
        String pkg = sbn.getPackageName();
        if (pkg == null || pkg.equals(getPackageName())) return;

        Notification n = sbn.getNotification();
        if (n == null) return;
        if ((n.flags & Notification.FLAG_GROUP_SUMMARY) != 0) return;
        if ((n.flags & Notification.FLAG_ONGOING_EVENT) != 0) return;

        Bundle extras = n.extras;
        if (extras == null) return;
        String title = str(extras.getCharSequence(Notification.EXTRA_TITLE));
        String text = str(extras.getCharSequence(Notification.EXTRA_TEXT));
        String big = str(extras.getCharSequence(Notification.EXTRA_BIG_TEXT));
        if (big.length() > text.length()) text = big;

        String all = title + " " + text;
        if (!MONEY.matcher(all).find()) return;

        String key = pkg + "|" + all.trim();
        long now = System.currentTimeMillis();
        synchronized (recent) {
            Long last = recent.get(key);
            if (last != null && now - last < DEDUP_WINDOW_MS) return;
            recent.put(key, now);
        }

        long posted = sbn.getPostTime() > 0 ? sbn.getPostTime() : now;
        JSONObject item = new JSONObject();
        item.put("id", pkg + "-" + sbn.getPostTime() + "-" + Math.abs(all.hashCode()));
        item.put("pkg", pkg);
        item.put("app", appLabel(pkg));
        item.put("title", title);
        item.put("text", text);
        item.put("time", posted);
        Store.addPending(this, item);

        // Avisa a interface, se estiver aberta
        Intent i = new Intent(ACTION_NEW);
        i.setPackage(getPackageName());
        sendBroadcast(i);

        if (isNew && now - posted < NOTIFY_MAX_AGE_MS) notifySaved(item);
    }

    /* ================= Aviso "Gasto salvo" ================= */

    private boolean canNotify() {
        if (MainActivity.visible) return false; // com o app aberto, a própria tela já mostra o aviso
        if (Build.VERSION.SDK_INT >= 33
                && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            return false;
        }
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        return nm != null && nm.areNotificationsEnabled();
    }

    private void notifySaved(final JSONObject item) {
        if (!canNotify()) return;
        main.post(() -> {
            try {
                ensureBg();
                if (bgReady) runBg(item);
                else bgQueue.add(item);
            } catch (Throwable ignored) { }
        });
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void ensureBg() {
        if (bg != null) return;
        bg = new WebView(getApplicationContext());
        bg.getSettings().setJavaScriptEnabled(true);
        bg.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                bgReady = true;
                for (JSONObject q : bgQueue) runBg(q);
                bgQueue.clear();
            }
        });
        bg.loadUrl("file:///android_asset/www/bg.html");
    }

    private void runBg(final JSONObject item) {
        if (bg == null) return;
        String data = Store.read(this, "data.json");
        if (data == null || data.isEmpty()) data = "{}";
        String js = "window.bgParse ? window.bgParse(" + JSONObject.quote(item.toString()) + "," + JSONObject.quote(data) + ") : null";
        bg.evaluateJavascript(js, value -> {
            try {
                if (value == null || value.equals("null") || !value.startsWith("{")) return;
                JSONObject r = new JSONObject(value);
                if (!r.optBoolean("notify")) return;
                post(r.optString("title"), r.optString("text"), item.optString("id").hashCode());
            } catch (Exception ignored) { }
        });
    }

    private void post(String title, String text, int id) {
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (nm == null) return;
        if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CHANNEL) == null) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, "Gastos salvos", NotificationManager.IMPORTANCE_DEFAULT);
            ch.setDescription("Avisa quando um gasto da notificação do banco é anotado");
            nm.createNotificationChannel(ch);
        }
        Intent open = new Intent(this, MainActivity.class);
        open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pi = PendingIntent.getActivity(this, 0, open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder b = Build.VERSION.SDK_INT >= 26
                ? new Notification.Builder(this, CHANNEL)
                : new Notification.Builder(this);
        b.setSmallIcon(R.drawable.ic_stat_saved)
                .setContentTitle(title)
                .setContentText(text)
                .setStyle(new Notification.BigTextStyle().bigText(text))
                .setColor(0xFFF2A93B)
                .setContentIntent(pi)
                .setAutoCancel(true)
                .setShowWhen(true);
        nm.notify(id, b.build());
    }

    private String appLabel(String pkg) {
        try {
            PackageManager pm = getPackageManager();
            ApplicationInfo ai = pm.getApplicationInfo(pkg, 0);
            return String.valueOf(pm.getApplicationLabel(ai));
        } catch (Exception e) {
            return pkg;
        }
    }

    private static String str(CharSequence cs) {
        return cs == null ? "" : cs.toString();
    }
}

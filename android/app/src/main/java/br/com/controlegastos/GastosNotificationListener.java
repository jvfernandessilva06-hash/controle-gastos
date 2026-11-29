package br.com.controlegastos;

import android.app.Notification;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * Escuta as notificações do celular e guarda as que parecem conter valores em reais (R$).
 * A interpretação (gasto/receita, valor, estabelecimento) é feita na interface do app.
 */
public class GastosNotificationListener extends NotificationListenerService {

    public static final String ACTION_NEW = "br.com.controlegastos.NEW_NOTIFICATION";
    private static final Pattern MONEY = Pattern.compile("R\\s?\\$\\s?-?\\d");
    private static final long DEDUP_WINDOW_MS = 10 * 60 * 1000L;

    // Evita registrar a mesma notificação várias vezes (apps costumam re-publicá-las)
    private final Map<String, Long> recent = new LinkedHashMap<String, Long>() {
        @Override
        protected boolean removeEldestEntry(Map.Entry<String, Long> eldest) {
            return size() > 200;
        }
    };

    /** Ao ligar o serviço, aproveita as notificações de banco que ainda estão na barra. */
    @Override
    public void onListenerConnected() {
        super.onListenerConnected();
        try {
            StatusBarNotification[] active = getActiveNotifications();
            if (active == null) return;
            for (StatusBarNotification sbn : active) {
                try {
                    handle(sbn);
                } catch (Exception ignored) { }
            }
        } catch (Exception ignored) { }
    }

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        try {
            handle(sbn);
        } catch (Exception ignored) {
            // Nunca derrubar o serviço por causa de uma notificação estranha
        }
    }

    private void handle(StatusBarNotification sbn) throws JSONException {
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

        JSONObject item = new JSONObject();
        item.put("id", pkg + "-" + sbn.getPostTime() + "-" + Math.abs(all.hashCode()));
        item.put("pkg", pkg);
        item.put("app", appLabel(pkg));
        item.put("title", title);
        item.put("text", text);
        item.put("time", sbn.getPostTime() > 0 ? sbn.getPostTime() : now);
        Store.addPending(this, item);

        // Avisa a interface, se estiver aberta
        Intent i = new Intent(ACTION_NEW);
        i.setPackage(getPackageName());
        sendBroadcast(i);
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

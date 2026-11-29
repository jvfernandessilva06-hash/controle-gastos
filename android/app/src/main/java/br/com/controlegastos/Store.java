package br.com.controlegastos;

import android.content.Context;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/**
 * Armazenamento local simples em arquivos dentro do app.
 * - data.json: estado do app (gastos, configurações), controlado pela interface (JS).
 * - pending.json: notificações capturadas que ainda não foram processadas pela interface.
 */
public final class Store {
    private static final Object LOCK = new Object();
    private static final int MAX_PENDING = 1000;

    private Store() {}

    private static File file(Context ctx, String name) {
        return new File(ctx.getFilesDir(), name);
    }

    static String read(Context ctx, String name) {
        synchronized (LOCK) {
            File f = file(ctx, name);
            if (!f.exists()) return null;
            try (InputStream in = new FileInputStream(f)) {
                byte[] buf = new byte[(int) f.length()];
                int off = 0;
                while (off < buf.length) {
                    int r = in.read(buf, off, buf.length - off);
                    if (r < 0) break;
                    off += r;
                }
                return new String(buf, 0, off, StandardCharsets.UTF_8);
            } catch (IOException e) {
                return null;
            }
        }
    }

    static boolean write(Context ctx, String name, String content) {
        synchronized (LOCK) {
            File tmp = file(ctx, name + ".tmp");
            try (OutputStream out = new FileOutputStream(tmp)) {
                out.write(content.getBytes(StandardCharsets.UTF_8));
                out.flush();
            } catch (IOException e) {
                return false;
            }
            File target = file(ctx, name);
            if (target.exists() && !target.delete()) return false;
            return tmp.renameTo(target);
        }
    }

    /** Adiciona uma notificação capturada à fila. */
    static void addPending(Context ctx, JSONObject item) {
        synchronized (LOCK) {
            JSONArray arr = readArray(ctx, "pending.json");
            arr.put(item);
            if (arr.length() > MAX_PENDING) {
                JSONArray trimmed = new JSONArray();
                for (int i = arr.length() - MAX_PENDING; i < arr.length(); i++) {
                    trimmed.put(arr.opt(i));
                }
                arr = trimmed;
            }
            write(ctx, "pending.json", arr.toString());
        }
    }

    /** Retorna e limpa a fila de notificações capturadas. */
    static String takePending(Context ctx) {
        synchronized (LOCK) {
            JSONArray arr = readArray(ctx, "pending.json");
            write(ctx, "pending.json", "[]");
            return arr.toString();
        }
    }

    private static JSONArray readArray(Context ctx, String name) {
        String s = read(ctx, name);
        if (s == null || s.isEmpty()) return new JSONArray();
        try {
            return new JSONArray(s);
        } catch (JSONException e) {
            return new JSONArray();
        }
    }
}

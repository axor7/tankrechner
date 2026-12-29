package io.github.axor7.spritfair;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.Plugin;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;

/** „Daten sichern“: Speicherort im Dateidialog von Android wählen und Text dort ablegen (braucht keine Berechtigung). */
@CapacitorPlugin(name = "SaveFile")
public class SaveFilePlugin extends Plugin {

    // Der Text wartet in einer Datei auf den Speicherort. Bliebe er im Aufruf, würde Capacitor ihn beim Wechsel zum
    // Dateidialog in den gesicherten Zustand schreiben, und Android beendet die App, wenn der zu groß ist (etwa 1 MB).
    private File pending() {
        return new File(getContext().getCacheDir(), "sichern.tmp");
    }

    @PluginMethod
    public void save(PluginCall call) {
        try {
            Files.write(pending().toPath(), call.getString("text", "").getBytes(StandardCharsets.UTF_8));
        } catch (IOException e) {
            call.reject("Die Datei konnte nicht gespeichert werden.", e);
            return;
        }
        call.getData().remove("text");
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType(call.getString("type"))
            .putExtra(Intent.EXTRA_TITLE, call.getString("name"));
        startActivityForResult(call, intent, "saved");
    }

    @ActivityCallback
    private void saved(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Uri uri = result.getData() == null ? null : result.getData().getData();
        if (result.getResultCode() != Activity.RESULT_OK || uri == null) {
            pending().delete();
            call.resolve(); // abgebrochen
            return;
        }
        try (OutputStream out = getContext().getContentResolver().openOutputStream(uri, "wt")) {
            Files.copy(pending().toPath(), out);
            call.resolve();
        } catch (IOException | RuntimeException e) {
            call.reject("Die Datei konnte nicht gespeichert werden.", e);
        } finally {
            pending().delete();
        }
    }
}

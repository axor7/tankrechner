package io.github.axor7.spritfair;

import androidx.annotation.NonNull;
import androidx.core.content.ContextCompat;
import androidx.credentials.ClearCredentialStateRequest;
import androidx.credentials.Credential;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.ClearCredentialException;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialException;
import androidx.credentials.exceptions.GetCredentialProviderConfigurationException;
import androidx.credentials.exceptions.GetCredentialUnsupportedException;
import androidx.credentials.exceptions.NoCredentialException;
import com.getcapacitor.JSObject;
import com.getcapacitor.Logger;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;

/**
 * „Weiter mit Google“ (js/signin.js): Android zeigt die Google-Konten des Handys, ohne Umweg über den Browser. Zurück kommt
 * derselbe unterschriebene Ausweis wie auf der Webseite, ausgestellt für die Kennung der Webseite.
 * Google gibt ihn nur heraus, wenn Paketname und Signatur der App in der Google Cloud Console stehen (README).
 * - signIn({ clientId, nonce }): { token }, ohne token, wenn die Person abgebrochen hat
 * - forget(): beim Abmelden, damit Google beim nächsten Mal wieder nach dem Konto fragt
 */
@CapacitorPlugin(name = "Google")
public class GooglePlugin extends Plugin {

    @PluginMethod
    public void signIn(PluginCall call) {
        GetSignInWithGoogleOption option = new GetSignInWithGoogleOption.Builder(call.getString("clientId", "")).setNonce(call.getString("nonce", "")).build();
        CredentialManager.create(getContext()).getCredentialAsync(
            getActivity(), // die Auswahl erscheint über der App
            new GetCredentialRequest.Builder().addCredentialOption(option).build(),
            null,
            ContextCompat.getMainExecutor(getContext()),
            new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                @Override
                public void onResult(GetCredentialResponse response) {
                    Credential credential = response.getCredential();
                    call.resolve(new JSObject().put("token", GoogleIdTokenCredential.createFrom(credential.getData()).getIdToken()));
                }

                @Override
                public void onError(@NonNull GetCredentialException e) {
                    Logger.error("Google", e.getType() + ": " + e.getMessage(), e);
                    if (cancelled(e)) call.resolve(new JSObject());
                    else call.reject(reason(e), e);
                }
            }
        );
    }

    @PluginMethod
    public void forget(PluginCall call) {
        CredentialManager.create(getContext()).clearCredentialStateAsync(
            new ClearCredentialStateRequest(),
            null,
            ContextCompat.getMainExecutor(getContext()),
            new CredentialManagerCallback<Void, ClearCredentialException>() {
                @Override
                public void onResult(Void done) {
                    call.resolve();
                }

                @Override
                public void onError(@NonNull ClearCredentialException e) {
                    call.reject(String.valueOf(e.getMessage()), e);
                }
            }
        );
    }

    /** Google meldet auch manche Fehler als Abbruch, zum Beispiel „[16] Account reauth failed“, wenn die App dort nicht eingetragen ist. */
    private static boolean cancelled(GetCredentialException e) {
        return e instanceof GetCredentialCancellationException && !String.valueOf(e.getMessage()).contains("[16]");
    }

    private static String reason(GetCredentialException e) {
        // Kommt auch, wenn die Google-Dienste veraltet sind oder nicht innerhalb von 3 Sekunden antworten
        if (e instanceof NoCredentialException) return "Google hat auf diesem Handy kein Konto gefunden. Versuche es noch einmal oder nimm E-Mail und Passwort.";
        if (e instanceof GetCredentialProviderConfigurationException || e instanceof GetCredentialUnsupportedException) return "Auf diesem Handy fehlen die Google-Dienste, oder sie sind zu alt. Nimm bitte E-Mail und Passwort.";
        return "Die Anmeldung mit Google hat nicht geklappt. Bitte versuche es noch einmal.";
    }
}

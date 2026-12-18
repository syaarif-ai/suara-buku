package com.kataba.app;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.OpenableColumns;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;

/**
 * Kataba's own bridge to Android:
 *  - files the user picks once and the app keeps writing to (permission kept across restarts);
 *  - continuous dictation that restarts the recognizer natively, so pauses lose as few words as possible.
 */
@CapacitorPlugin(name = "Kataba", permissions = { @Permission(alias = "microphone", strings = { Manifest.permission.RECORD_AUDIO }) })
public class KatabaPlugin extends Plugin {

    private static final int RW = Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION;

    // ---------- files ----------

    @PluginMethod
    public void pickFile(PluginCall call) {
        boolean create = "create".equals(call.getString("mode", "create"));
        Intent i = new Intent(create ? Intent.ACTION_CREATE_DOCUMENT : Intent.ACTION_OPEN_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.setType(call.getString("mime", "*/*"));
        if (create) i.putExtra(Intent.EXTRA_TITLE, call.getString("name", "buku.json"));
        i.addFlags(RW | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        startActivityForResult(call, i, "picked");
    }

    @ActivityCallback
    private void picked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null || data.getData() == null) {
            call.resolve(new JSObject().put("cancelled", true));
            return;
        }
        Uri uri = data.getData();
        try {
            // keeps read + write after the app (or the phone) restarts: no more permission prompts
            getContext().getContentResolver().takePersistableUriPermission(uri, RW);
        } catch (SecurityException e) {
            call.reject("Tidak bisa menyimpan izin untuk file ini: " + e.getMessage());
            return;
        }
        call.resolve(new JSObject().put("uri", uri.toString()).put("name", displayName(uri)));
    }

    private String displayName(Uri uri) {
        try (Cursor c = getContext().getContentResolver().query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (c != null && c.moveToFirst()) return c.getString(0);
        } catch (Exception ignored) {}
        String s = uri.getLastPathSegment();
        return s == null ? "buku" : s.substring(s.lastIndexOf('/') + 1);
    }

    @PluginMethod
    public void hasAccess(PluginCall call) {
        String uri = call.getString("uri", "");
        boolean ok = false;
        for (android.content.UriPermission p : getContext().getContentResolver().getPersistedUriPermissions()) {
            if (p.getUri().toString().equals(uri) && p.isWritePermission()) ok = true;
        }
        call.resolve(new JSObject().put("access", ok));
    }

    @PluginMethod
    public void readText(PluginCall call) {
        try (InputStream in = getContext().getContentResolver().openInputStream(Uri.parse(call.getString("uri")))) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[65536];
            for (int n; (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
            call.resolve(new JSObject().put("text", new String(out.toByteArray(), StandardCharsets.UTF_8)));
        } catch (Exception e) {
            call.reject(e.getMessage());
        }
    }

    @PluginMethod
    public void writeFile(PluginCall call) {
        byte[] bytes = Base64.decode(call.getString("data", ""), Base64.DEFAULT);
        // "wt" truncates: a shorter book must not leave old bytes at the end of the file
        try (OutputStream out = getContext().getContentResolver().openOutputStream(Uri.parse(call.getString("uri")), "wt")) {
            out.write(bytes);
            call.resolve();
        } catch (Exception e) {
            call.reject(e.getMessage());
        }
    }

    // ---------- dictation ----------

    private final Handler main = new Handler(Looper.getMainLooper());
    private SpeechRecognizer recognizer;
    private boolean wanted;
    private String language = "id-ID";

    @PluginMethod
    public void startDictation(PluginCall call) {
        language = call.getString("language", "id-ID");
        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            requestPermissionForAlias("microphone", call, "micPermission");
            return;
        }
        begin(call);
    }

    @PermissionCallback
    private void micPermission(PluginCall call) {
        if (getPermissionState("microphone") == PermissionState.GRANTED) begin(call);
        else call.reject("not-allowed");
    }

    private void begin(PluginCall call) {
        if (!SpeechRecognizer.isRecognitionAvailable(getContext())) {
            call.reject("unsupported");
            return;
        }
        main.post(() -> {
            wanted = true;
            listen();
            call.resolve();
        });
    }

    @PluginMethod
    public void stopDictation(PluginCall call) {
        main.post(() -> {
            wanted = false;
            // stopListening still delivers what was said so far through onResults, which then finishes
            if (recognizer != null) recognizer.stopListening();
            else finish();
            // a recognizer that never answers must not leave the app stuck in "listening"
            main.postDelayed(() -> { if (!wanted && recognizer != null) finish(); }, 4000);
        });
        call.resolve();
    }

    private void listen() {
        if (recognizer == null) {
            recognizer = SpeechRecognizer.createSpeechRecognizer(getContext());
            recognizer.setRecognitionListener(listener);
        }
        Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE, language);
        i.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
        i.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
        i.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, getContext().getPackageName());
        // ask for longer pauses before a sentence ends; some recognizers ignore these
        i.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 3000L);
        i.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 3000L);
        recognizer.startListening(i);
        emitState(true);
    }

    /** Throw the recognizer away and start a new one shortly (after busy / client errors). */
    private void relisten() {
        destroyRecognizer();
        main.postDelayed(() -> { if (wanted) listen(); }, 300);
    }

    private void finish() {
        wanted = false;
        destroyRecognizer();
        emitState(false);
    }

    private void destroyRecognizer() {
        if (recognizer == null) return;
        try {
            recognizer.cancel();
            recognizer.destroy();
        } catch (Exception ignored) {}
        recognizer = null;
    }

    private void emitState(boolean listening) {
        notifyListeners("speechState", new JSObject().put("listening", listening));
    }

    private void emitError(String code) {
        notifyListeners("speechError", new JSObject().put("code", code));
    }

    private static String first(Bundle b) {
        ArrayList<String> m = b == null ? null : b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
        return m == null || m.isEmpty() || m.get(0) == null ? "" : m.get(0);
    }

    private final RecognitionListener listener = new RecognitionListener() {
        @Override public void onReadyForSpeech(Bundle params) {}
        @Override public void onBeginningOfSpeech() {}
        @Override public void onRmsChanged(float rmsdB) {}
        @Override public void onBufferReceived(byte[] buffer) {}
        @Override public void onEndOfSpeech() {}
        @Override public void onEvent(int eventType, Bundle params) {}

        @Override
        public void onPartialResults(Bundle partial) {
            notifyListeners("speechPartial", new JSObject().put("text", first(partial)));
        }

        @Override
        public void onResults(Bundle results) {
            String text = first(results).trim();
            if (!text.isEmpty()) notifyListeners("speechFinal", new JSObject().put("text", text));
            if (wanted) listen(); // restart right here, no round trip through the web page
            else finish();
        }

        @Override
        public void onError(int error) {
            if (!wanted) {
                finish();
                return;
            }
            switch (error) {
                case SpeechRecognizer.ERROR_NO_MATCH:
                case SpeechRecognizer.ERROR_SPEECH_TIMEOUT:
                    listen(); // only silence: keep listening
                    break;
                case SpeechRecognizer.ERROR_RECOGNIZER_BUSY:
                case SpeechRecognizer.ERROR_CLIENT:
                    relisten();
                    break;
                case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS:
                    emitError("not-allowed");
                    finish();
                    break;
                case SpeechRecognizer.ERROR_NETWORK:
                case SpeechRecognizer.ERROR_NETWORK_TIMEOUT:
                case SpeechRecognizer.ERROR_SERVER:
                    emitError("network");
                    finish();
                    break;
                case SpeechRecognizer.ERROR_AUDIO:
                    emitError("audio-capture");
                    finish();
                    break;
                default:
                    emitError("Speech error " + error);
                    finish();
            }
        }
    };

    @Override
    protected void handleOnDestroy() {
        wanted = false;
        destroyRecognizer();
    }
}

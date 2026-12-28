package com.portable.soundstage;

import android.app.Activity;
import android.os.Bundle;
import android.content.Intent;
import android.net.Uri;
import android.database.Cursor;
import android.provider.OpenableColumns;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.view.Window;
import android.view.WindowManager;
import android.util.Base64;
import org.json.JSONObject;
import org.json.JSONArray;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import java.util.List;

public final class MainActivity extends Activity {
    private static final int FILE_REQUEST = 1001;
    private WebView webView;
    private String pendingRequest;
    private String pendingBinaryRequest;
    private String pendingArchiveRequest;
    private final Map<String, File> binaryFiles = new HashMap<>();

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);

        webView = new WebView(this);
        webView.setBackgroundColor(0xFFF7F9FC);
        webView.getSettings().setJavaScriptEnabled(true);
        webView.getSettings().setDomStorageEnabled(true);
        webView.getSettings().setTextZoom(100);
        webView.getSettings().setSupportZoom(false);
        webView.getSettings().setBuiltInZoomControls(false);
        webView.getSettings().setAllowFileAccess(true);
        webView.getSettings().setAllowContentAccess(true);
        webView.getSettings().setAllowFileAccessFromFileURLs(true);
        webView.getSettings().setAllowUniversalAccessFromFileURLs(true);
        webView.getSettings().setMediaPlaybackRequiresUserGesture(false);
        webView.setWebViewClient(new WebViewClient());
        webView.addJavascriptInterface(this, "AndroidSoundstage");
        setContentView(webView);
        webView.loadUrl("file:///android_asset/ui/index.html");
    }

    @JavascriptInterface
    public void pickAudio(String requestId) {
        pendingRequest = requestId;
        openDocumentPicker(new String[]{"audio/*", "video/*"});
    }

    @JavascriptInterface
    public void pickHrtf(String requestId) {
        pendingBinaryRequest = requestId;
        openDocumentPicker(new String[]{"application/octet-stream", "application/*"});
    }

    @JavascriptInterface
    public String readBinary(String token) {
        File file = binaryFiles.get(token);
        if (file == null && token != null && token.startsWith("binary:")) {
            file = new File(token.substring("binary:".length()));
        }
        if (file == null) return null;
        try {
            FileInputStream input = new FileInputStream(file);
            byte[] bytes = new byte[(int) file.length()];
            int offset = 0;
            while (offset < bytes.length) {
                int count = input.read(bytes, offset, bytes.length - offset);
                if (count < 0) break;
                offset += count;
            }
            input.close();
            return Base64.encodeToString(bytes, Base64.NO_WRAP);
        } catch (Exception error) {
            return null;
        }
    }

    @JavascriptInterface
    public void pickArchive(String requestId) {
        pendingArchiveRequest = requestId;
        openDocumentPicker(new String[]{"application/zip", "application/octet-stream"});
    }

    private void openDocumentPicker(String[] mimeTypes) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("*/*");
        intent.putExtra(Intent.EXTRA_MIME_TYPES, mimeTypes);
        startActivityForResult(intent, FILE_REQUEST);
    }

    @JavascriptInterface
    public String globalEffectStatus() {
        return GlobalAudioEffects.status().toString();
    }

    @JavascriptInterface
    public String toggleGlobalEffects(boolean enabled) {
        if (enabled) {
            Intent service = new Intent(this, AudioEffectService.class);
            if (android.os.Build.VERSION.SDK_INT >= 26) startForegroundService(service);
            else startService(service);
            JSONObject result = GlobalAudioEffects.enable(null);
            if (!result.optBoolean("connected", false)) stopService(service);
            return result.toString();
        }
        String result = GlobalAudioEffects.disable().toString();
        stopService(new Intent(this, AudioEffectService.class));
        return result;
    }

    @JavascriptInterface
    public String applyGlobalEffects(String payload) {
        try {
            return GlobalAudioEffects.apply(new JSONObject(payload)).toString();
        } catch (Exception error) {
            return GlobalAudioEffects.status().toString();
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != FILE_REQUEST) return;
        if (pendingBinaryRequest != null) {
            handleBinaryResult(resultCode, data);
            return;
        }
        if (pendingArchiveRequest != null) {
            handleArchiveResult(resultCode, data);
            return;
        }
        if (pendingRequest == null) return;
        final String requestId = pendingRequest;
        pendingRequest = null;
        String url = null;
        String name = null;
        if (resultCode == RESULT_OK && data != null && data.getData() != null) {
            Uri source = data.getData();
            name = source.getLastPathSegment();
            try {
                File target = copySelectedFile(source, name, "tracks");
                name = target.getName();
                url = Uri.fromFile(target).toString();
            } catch (Exception ignored) {
                url = null;
            }
        }
        String js = "window.__mobilePickResult(" + quote(requestId) + "," + quote(url) + "," + quote(name) + ")";
        if (webView != null) webView.post(() -> webView.evaluateJavascript(js, null));
    }

    private void handleBinaryResult(int resultCode, Intent data) {
        String requestId = pendingBinaryRequest;
        pendingBinaryRequest = null;
        String token = null;
        String name = null;
        if (resultCode == RESULT_OK && data != null && data.getData() != null) {
            try {
                Uri source = data.getData();
                name = displayName(source);
                File file = copySelectedFile(source, name, "hrtf");
                token = "binary:" + file.getAbsolutePath();
                binaryFiles.put(token, file);
                name = file.getName();
            } catch (Exception ignored) {
                token = null;
            }
        }
        String js = "window.__mobileBinaryResult(" + quote(requestId) + "," + quote(token) + "," + quote(name) + ")";
        if (webView != null) webView.post(() -> webView.evaluateJavascript(js, null));
    }

    private void handleArchiveResult(int resultCode, Intent data) {
        String requestId = pendingArchiveRequest;
        pendingArchiveRequest = null;
        JSONArray files = new JSONArray();
        String error = null;
        if (resultCode == RESULT_OK && data != null && data.getData() != null) {
            try {
                File archive = copySelectedFile(data.getData(), displayName(data.getData()), "archives");
                File output = new File(getCacheDir(), "comparison");
                List<File> extracted = ArchiveExtractor.extract(archive, output);
                for (File target : extracted) {
                    JSONObject item = new JSONObject();
                    item.put("name", target.getName());
                    item.put("url", Uri.fromFile(target).toString());
                    files.put(item);
                }
                if (files.length() == 0) throw new IllegalArgumentException("压缩包内没有支持的音频文件。");
            } catch (Exception exception) {
                error = exception.getMessage();
            }
        }
        String js = "window.__mobileArchiveResult(" + quote(requestId) + "," + files.toString() + "," + quote(error) + ")";
        if (webView != null) webView.post(() -> webView.evaluateJavascript(js, null));
    }

    private String displayName(Uri source) {
        String name = source.getLastPathSegment();
        Cursor cursor = getContentResolver().query(source, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null);
        if (cursor != null) {
            int index = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
            if (index >= 0 && cursor.moveToFirst()) name = cursor.getString(index);
            cursor.close();
        }
        return name == null ? "file.bin" : name;
    }

    private File copySelectedFile(Uri source, String originalName, String directoryName) throws Exception {
        File directory = new File("hrtf".equals(directoryName) ? getFilesDir() : getCacheDir(), directoryName);
        if (!directory.exists()) directory.mkdirs();
        String safeName = (originalName == null || originalName.isEmpty()) ? "file.bin" : originalName.replaceAll("[^A-Za-z0-9._-]", "_");
        File target = new File(directory, UUID.randomUUID() + "-" + safeName);
        InputStream input = getContentResolver().openInputStream(source);
        FileOutputStream output = new FileOutputStream(target);
        byte[] buffer = new byte[8192];
        int count;
        while (input != null && (count = input.read(buffer)) >= 0) output.write(buffer, 0, count);
        if (input != null) input.close();
        output.close();
        return target;
    }

    private static String quote(String value) {
        if (value == null) return "null";
        return "\"" + value.replace("\\", "\\\\").replace("\"", "\\\"").replace("\r", "\\r").replace("\n", "\\n") + "\"";
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) webView.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onDestroy() {
        if (webView != null) webView.destroy();
        super.onDestroy();
    }
}

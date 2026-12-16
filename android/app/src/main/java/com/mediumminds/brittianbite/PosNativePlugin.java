package com.mediumminds.brittianbite;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import androidx.core.content.FileProvider;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;

/**
 * Called from client/src/lib/native.ts with window.Capacitor.nativePromise('PosNative', ...).
 * print:     shows Android's print dialog for an HTML page (receipts, bills, kitchen tickets, reports).
 * shareFile: saves a text file (CSV) in the app cache and opens Android's share sheet.
 */
@CapacitorPlugin(name = "PosNative")
public class PosNativePlugin extends Plugin {

    /** Kept until the next print so the page is not garbage-collected while Android prints it. */
    private WebView printView;

    @PluginMethod
    public void print(PluginCall call) {
        final String html = call.getString("html", "");
        final String title = call.getString("title", "Print");
        final String paper = call.getString("paper", "");
        getActivity().runOnUiThread(() -> {
            final WebView view = new WebView(getActivity());
            view.getSettings().setJavaScriptEnabled(false);
            final boolean[] started = { false };
            view.setWebViewClient(new WebViewClient() {
                @Override
                public void onPageFinished(WebView v, String url) {
                    if (started[0]) return;
                    started[0] = true;
                    try {
                        PrintManager pm = (PrintManager) getActivity().getSystemService(Context.PRINT_SERVICE);
                        PrintAttributes.Builder attrs = new PrintAttributes.Builder();
                        if ("80".equals(paper) || "58".equals(paper)) {
                            // Roll paper: width in thousandths of an inch (80mm = 3150, 58mm = 2283), long page.
                            int width = "80".equals(paper) ? 3150 : 2283;
                            attrs.setMediaSize(new PrintAttributes.MediaSize("pos_" + paper, "Receipt " + paper + " mm", width, 11690));
                            attrs.setMinMargins(PrintAttributes.Margins.NO_MARGINS);
                        } else {
                            attrs.setMediaSize(PrintAttributes.MediaSize.ISO_A4);
                        }
                        pm.print(title, v.createPrintDocumentAdapter(title), attrs.build());
                        call.resolve();
                    } catch (Exception e) {
                        call.reject("Could not open the print dialog: " + e.getMessage());
                    }
                }
            });
            printView = view;
            view.loadDataWithBaseURL("https://localhost/", html, "text/html", "UTF-8", null);
        });
    }

    @PluginMethod
    public void shareFile(PluginCall call) {
        String name = call.getString("name", "export.csv").replaceAll("[^A-Za-z0-9._-]", "_");
        String text = call.getString("text", "");
        String mime = call.getString("mime", "text/csv");
        try {
            File dir = new File(getContext().getCacheDir(), "exports");
            if (!dir.exists() && !dir.mkdirs()) throw new Exception("cannot create folder");
            File file = new File(dir, name);
            try (FileOutputStream out = new FileOutputStream(file)) {
                out.write(text.getBytes(StandardCharsets.UTF_8));
            }
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
            Intent send = new Intent(Intent.ACTION_SEND);
            send.setType(mime);
            send.putExtra(Intent.EXTRA_STREAM, uri);
            send.putExtra(Intent.EXTRA_SUBJECT, name);
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            Intent chooser = Intent.createChooser(send, name);
            chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getActivity().startActivity(chooser);
            call.resolve();
        } catch (Exception e) {
            call.reject("Could not share the file: " + e.getMessage());
        }
    }
}

package dev.agyweb.app

import android.annotation.SuppressLint
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.util.Log
import android.view.View
import android.view.ViewGroup
import android.webkit.ConsoleMessage
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.webkit.WebViewAssetLoader
import org.json.JSONObject
import java.io.ByteArrayInputStream
import kotlin.math.max

/**
 * Hosts the agy-web UI. The UI is bundled in the APK (assets/www, built from ../public) and served
 * from a virtual HTTPS origin; it talks to any agy-web server (Termux on this phone, a PC, a cloud
 * server) with a bearer token. Device features are exposed to JavaScript through [AgyBridge].
 */
class MainActivity : ComponentActivity() {

    companion object {
        const val ORIGIN_HOST = "appassets.androidplatform.net"
        const val START_URL = "https://$ORIGIN_HOST/index.html"
        const val EXTRA_NOTIFY_KEY = "agyweb.notifyKey"
        private const val TAG = "agy-web"
    }

    lateinit var webView: WebView
        private set
    private lateinit var root: FrameLayout
    private lateinit var bridge: AgyBridge
    private var pageReady = false
    private val pendingJs = ArrayDeque<String>()

    // <input type="file"> (attachments)
    private var fileCallback: ValueCallback<Array<Uri>>? = null
    private val fileChooser = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { res ->
        fileCallback?.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(res.resultCode, res.data))
        fileCallback = null
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WindowCompat.setDecorFitsSystemWindows(window, false)

        root = FrameLayout(this).apply { setBackgroundColor(Color.parseColor("#07080B")) }
        webView = WebView(this)
        root.addView(webView, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        setContentView(root)

        // Edge-to-edge: pad for status/navigation bars, cutouts and the keyboard.
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
            v.setPadding(bars.left, bars.top, bars.right, max(bars.bottom, ime.bottom))
            WindowInsetsCompat.CONSUMED
        }

        val assetLoader = WebViewAssetLoader.Builder()
            .setDomain(ORIGIN_HOST)
            .addPathHandler("/", WwwHandler())
            .build()

        bridge = AgyBridge(this)
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
        webView.apply {
            setBackgroundColor(Color.parseColor("#07080B"))
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.databaseEnabled = true
            settings.mediaPlaybackRequiresUserGesture = false
            // the UI (https) talks to http:// servers on the phone / LAN
            settings.mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            settings.setSupportMultipleWindows(false)
            settings.textZoom = 100
            settings.userAgentString = settings.userAgentString + " AgyWebApp/" + BuildConfig.VERSION_NAME
            addJavascriptInterface(bridge, "AgyNative")
            overScrollMode = View.OVER_SCROLL_NEVER

            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                    assetLoader.shouldInterceptRequest(request.url)

                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                    val url = request.url
                    if (url.host == ORIGIN_HOST) return false
                    // everything else (docs links, raw files, …) opens outside the app
                    bridge.openExternal(url.toString())
                    return true
                }

                override fun onPageFinished(view: WebView, url: String) {
                    pageReady = true
                    while (pendingJs.isNotEmpty()) view.evaluateJavascript(pendingJs.removeFirst(), null)
                }
            }
            webChromeClient = object : WebChromeClient() {
                override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                    fileCallback?.onReceiveValue(null)
                    fileCallback = callback
                    return try {
                        val intent = params.createIntent().apply { putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.mode == FileChooserParams.MODE_OPEN_MULTIPLE) }
                        fileChooser.launch(intent); true
                    } catch (e: Exception) { fileCallback = null; false }
                }

                override fun onConsoleMessage(msg: ConsoleMessage): Boolean {
                    if (BuildConfig.DEBUG) Log.d(TAG, "${msg.messageLevel()} ${msg.message()} (${msg.sourceId()}:${msg.lineNumber()})")
                    return true
                }
            }
        }

        // Android back → the web UI closes dialogs / panels / navigates; otherwise keep running in background.
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                webView.evaluateJavascript("(window.__agyBack ? window.__agyBack() : false)") { r ->
                    if (r != "true") moveTaskToBack(true)
                }
            }
        })

        if (savedInstanceState != null) webView.restoreState(savedInstanceState)
        else webView.loadUrl(START_URL)
        handleIntent(intent)
    }

    override fun onResume() {
        super.onResume()
        webView.onResume()
        webView.resumeTimers()
        if (pageReady) runJs("window.__agyResume && window.__agyResume()")
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleIntent(intent)
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        webView.saveState(outState)
    }

    override fun onDestroy() {
        root.removeView(webView)
        webView.destroy()
        super.onDestroy()
    }

    /** Run JavaScript now, or as soon as the page has loaded. */
    fun runJs(js: String) = runOnUiThread {
        if (pageReady) webView.evaluateJavascript(js, null) else pendingJs.addLast(js)
    }

    private fun handleIntent(intent: Intent?) {
        intent ?: return
        val data = intent.data
        when {
            // agyweb://connect?url=http://127.0.0.1:4097&key=PASSWORD  (printed by `agy-web app`)
            intent.action == Intent.ACTION_VIEW && data?.scheme == "agyweb" && data.host == "connect" -> {
                val url = data.getQueryParameter("url") ?: "http://127.0.0.1:4097"
                val key = data.getQueryParameter("key") ?: ""
                runJs("window.__agyConnect && window.__agyConnect(${JSONObject.quote(url)}, ${JSONObject.quote(key)})")
                intent.data = null
            }
            intent.action == Intent.ACTION_SEND && intent.type?.startsWith("text/") == true -> {
                val text = listOfNotNull(intent.getStringExtra(Intent.EXTRA_SUBJECT), intent.getStringExtra(Intent.EXTRA_TEXT)).joinToString("\n")
                if (text.isNotBlank()) runJs("window.__agyShare && window.__agyShare(${JSONObject.quote(text)})")
                intent.action = null
            }
        }
        intent.getStringExtra(EXTRA_NOTIFY_KEY)?.let { key ->
            runJs("window.__agyNotificationClick && window.__agyNotificationClick(${JSONObject.quote(key)})")
            intent.removeExtra(EXTRA_NOTIFY_KEY)
        }
    }

    /** Status / navigation bar colours follow the web theme (called from themes.js). */
    fun setBars(color: Int, dark: Boolean) = runOnUiThread {
        root.setBackgroundColor(color)
        @Suppress("DEPRECATION")
        window.statusBarColor = color
        @Suppress("DEPRECATION")
        window.navigationBarColor = color
        WindowInsetsControllerCompat(window, window.decorView).apply {
            isAppearanceLightStatusBars = !dark
            isAppearanceLightNavigationBars = !dark
        }
    }

    /** Serves assets/www for every path of the virtual origin (index.html for "/"). */
    private inner class WwwHandler : WebViewAssetLoader.PathHandler {
        override fun handle(path: String): WebResourceResponse {
            val clean = path.substringBefore('?').trimStart('/').ifEmpty { "index.html" }
            if (clean.contains("..")) return notFound()
            return try {
                val stream = assets.open("www/$clean")
                WebResourceResponse(mimeOf(clean), if (isText(clean)) "utf-8" else null, stream).apply {
                    responseHeaders = mapOf("Cache-Control" to "no-cache")
                }
            } catch (e: Exception) {
                notFound()
            }
        }

        private fun notFound() = WebResourceResponse("text/plain", "utf-8", 404, "Not Found", emptyMap(), ByteArrayInputStream(ByteArray(0)))
        private fun isText(p: String) = p.substringAfterLast('.') in setOf("html", "js", "mjs", "css", "json", "webmanifest", "svg", "txt")
        private fun mimeOf(p: String) = when (p.substringAfterLast('.').lowercase()) {
            "html" -> "text/html"
            "js", "mjs" -> "text/javascript"
            "css" -> "text/css"
            "json" -> "application/json"
            "webmanifest" -> "application/manifest+json"
            "svg" -> "image/svg+xml"
            "png" -> "image/png"
            "ico" -> "image/x-icon"
            "woff2" -> "font/woff2"
            else -> "application/octet-stream"
        }
    }
}

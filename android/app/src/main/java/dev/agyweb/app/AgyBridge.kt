package dev.agyweb.app

import android.Manifest
import android.app.Activity
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import org.json.JSONObject

/**
 * `window.AgyNative` — device features for the web UI (see public/js/native.js).
 * JavaScript-interface methods run on a background thread; UI work is posted to the main thread.
 */
class AgyBridge(private val activity: MainActivity) {

    private companion object {
        const val CHANNEL = "agents"
        const val TERMUX = "com.termux"
        const val TERMUX_PERMISSION = "com.termux.permission.RUN_COMMAND"
    }

    private var notifyId = 100
    private var pendingSave: Pair<String, String>? = null   // text, mime
    private var startTermuxWhenGranted = false

    private val notifyPermission = activity.registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        activity.runJs("window.__agyPermResult && window.__agyPermResult($granted)")
    }
    private val termuxPermission = activity.registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted && startTermuxWhenGranted) runTermux()
        startTermuxWhenGranted = false
    }
    private val saveDocument = activity.registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { res ->
        val (text, _) = pendingSave ?: return@registerForActivityResult
        pendingSave = null
        val uri = res.data?.data
        if (res.resultCode != Activity.RESULT_OK || uri == null) return@registerForActivityResult
        try {
            activity.contentResolver.openOutputStream(uri)?.use { it.write(text.toByteArray()) }
            Toast.makeText(activity, R.string.saved, Toast.LENGTH_SHORT).show()
        } catch (e: Exception) {
            Toast.makeText(activity, R.string.save_failed, Toast.LENGTH_LONG).show()
        }
    }

    init { createChannel() }

    // ---------- feedback ----------
    @JavascriptInterface
    fun haptic(kind: String) {
        val vib = if (Build.VERSION.SDK_INT >= 31) (activity.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as VibratorManager).defaultVibrator
        else @Suppress("DEPRECATION") (activity.getSystemService(Context.VIBRATOR_SERVICE) as Vibrator)
        if (!vib.hasVibrator()) return
        val pattern = when (kind) {
            "permission" -> longArrayOf(0, 50, 70, 50, 70, 50)
            "error" -> longArrayOf(0, 180)
            "done" -> longArrayOf(0, 30, 60, 30)
            else -> longArrayOf(0, 20)
        }
        if (Build.VERSION.SDK_INT >= 26) vib.vibrate(VibrationEffect.createWaveform(pattern, -1))
        else @Suppress("DEPRECATION") vib.vibrate(pattern, -1)
    }

    @JavascriptInterface
    fun keepAwake(on: Boolean) = activity.runOnUiThread {
        if (on) activity.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        else activity.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }

    @JavascriptInterface
    fun setBars(color: String, dark: Boolean) {
        try { activity.setBars(Color.parseColor(color.trim()), dark) } catch (_: Exception) {}
    }

    // ---------- notifications ----------
    private fun createChannel() {
        if (Build.VERSION.SDK_INT < 26) return
        val ch = NotificationChannel(CHANNEL, activity.getString(R.string.channel_agents), NotificationManager.IMPORTANCE_HIGH).apply {
            description = activity.getString(R.string.channel_agents_desc)
            enableVibration(true)
        }
        activity.getSystemService(NotificationManager::class.java).createNotificationChannel(ch)
    }

    @JavascriptInterface
    fun hasNotifyPermission(): Boolean =
        Build.VERSION.SDK_INT < 33 || ContextCompat.checkSelfPermission(activity, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

    @JavascriptInterface
    fun requestNotifyPermission() = activity.runOnUiThread {
        if (hasNotifyPermission()) activity.runJs("window.__agyPermResult && window.__agyPermResult(true)")
        else notifyPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
    }

    @JavascriptInterface
    fun notify(title: String, body: String, key: String): Boolean {
        if (!hasNotifyPermission()) return false
        val open = Intent(activity, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            putExtra(MainActivity.EXTRA_NOTIFY_KEY, key)
        }
        val id = notifyId++
        val pi = PendingIntent.getActivity(activity, id, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val n = NotificationCompat.Builder(activity, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_agy)
            .setColor(Color.parseColor("#7C8CFF"))
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(pi)
            .build()
        return try { NotificationManagerCompat.from(activity).notify(key.hashCode(), n); true } catch (_: SecurityException) { false }
    }

    // ---------- system ----------
    @JavascriptInterface
    fun openExternal(url: String) = activity.runOnUiThread {
        try { activity.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } catch (_: Exception) {}
    }

    @JavascriptInterface
    fun copy(text: String) {
        activity.runOnUiThread {
            val cm = activity.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
            cm.setPrimaryClip(ClipData.newPlainText("agy web", text))
        }
    }

    @JavascriptInterface
    fun saveFile(name: String, text: String, mime: String) = activity.runOnUiThread {
        pendingSave = text to mime
        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = mime.ifBlank { "text/plain" }
            putExtra(Intent.EXTRA_TITLE, name)
        }
        try { saveDocument.launch(intent) } catch (_: Exception) { pendingSave = null }
    }

    @JavascriptInterface
    fun info(): String = JSONObject()
        .put("version", BuildConfig.VERSION_NAME)
        .put("versionCode", BuildConfig.VERSION_CODE)
        .put("termux", termuxInstalled())
        .put("termuxPermission", ContextCompat.checkSelfPermission(activity, TERMUX_PERMISSION) == PackageManager.PERMISSION_GRANTED)
        .toString()

    // ---------- Termux: start `agy-web` on this phone ----------
    private fun termuxInstalled() = try { activity.packageManager.getPackageInfo(TERMUX, 0); true } catch (_: Exception) { false }

    /** "ok" when started (or will start once the permission is granted), else a reason. */
    @JavascriptInterface
    fun startTermuxServer(): String {
        if (!termuxInstalled()) return "termux-not-installed"
        if (ContextCompat.checkSelfPermission(activity, TERMUX_PERMISSION) != PackageManager.PERMISSION_GRANTED) {
            startTermuxWhenGranted = true
            activity.runOnUiThread { termuxPermission.launch(TERMUX_PERMISSION) }
            return "ok"
        }
        return runTermux()
    }

    private fun runTermux(): String = try {
        // Requires `allow-external-apps = true` in ~/.termux/termux.properties
        val intent = Intent("com.termux.RUN_COMMAND").apply {
            setClassName(TERMUX, "com.termux.app.RunCommandService")
            putExtra("com.termux.RUN_COMMAND_PATH", "/data/data/com.termux/files/usr/bin/bash")
            putExtra("com.termux.RUN_COMMAND_ARGUMENTS", arrayOf("-lc", "bash \"$(command -v agy-web)\" start"))
            putExtra("com.termux.RUN_COMMAND_WORKDIR", "/data/data/com.termux/files/home")
            putExtra("com.termux.RUN_COMMAND_BACKGROUND", true)
        }
        activity.startService(intent)
        "ok"
    } catch (e: Exception) {
        e.javaClass.simpleName + ": " + (e.message ?: "")
    }
}

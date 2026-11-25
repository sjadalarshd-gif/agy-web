# Methods called from JavaScript must keep their names.
-keepclassmembers class dev.agyweb.app.AgyBridge {
    @android.webkit.JavascriptInterface <methods>;
}
-keepattributes JavascriptInterface

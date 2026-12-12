# Keep JSch Ed25519 / key algorithms and Apache Commons Net factories
-keep class com.jcraft.jsch.** { *; }
-dontwarn com.jcraft.jsch.**
-keep class org.apache.commons.net.** { *; }
-dontwarn org.apache.commons.net.**
-keepclassmembers class ir.rezanemati.neoftp.MainActivity$AndroidBridge {
    @android.webkit.JavascriptInterface <methods>;
}

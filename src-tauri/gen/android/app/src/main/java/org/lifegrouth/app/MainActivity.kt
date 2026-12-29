package org.lifegrouth.app

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge
import androidx.annotation.Keep
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import java.io.File
import java.util.Locale

class MainActivity : TauriActivity() {
  @Volatile private var insetsDp: String = "0,0,0,0"

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    // 三键导航时系统默认会给导航栏加一层对比底色（浅色应用下是一条灰白色横条），
    // 关掉后由应用自身的底部区域透出，边到边更自然
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      window.isNavigationBarContrastEnforced = false
    }
  }

  /**
   * Android 15+（targetSdk 35+）强制边到边显示，网页会延伸到状态栏和系统导航栏下方。
   * 这里把系统栏 / 刘海 / 输入法占用的高度（换算成 CSS px）通过 JS 桥和回调传给前端，
   * 前端据此设置 --sat / --sab / --sal / --sar，避免标题栏、底部导航与系统栏重叠。
   */
  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    webView.addJavascriptInterface(InsetsBridge(), "LifeGrouthInsets")
    ViewCompat.setOnApplyWindowInsetsListener(webView) { v, insets ->
      val density = v.resources.displayMetrics.density
      val bars = insets.getInsets(
        WindowInsetsCompat.Type.systemBars() or
          WindowInsetsCompat.Type.displayCutout() or
          WindowInsetsCompat.Type.ime()
      )
      val t = bars.top / density
      val b = bars.bottom / density
      val l = bars.left / density
      val r = bars.right / density
      insetsDp = String.format(Locale.US, "%.2f,%.2f,%.2f,%.2f", t, b, l, r)
      webView.post {
        webView.evaluateJavascript(
          "window.__lifegrouthSetInsets && window.__lifegrouthSetInsets($t,$b,$l,$r)",
          null
        )
      }
      insets
    }
    ViewCompat.requestApplyInsets(webView)
  }

  @Keep
  inner class InsetsBridge {
    @Keep
    @JavascriptInterface
    fun get(): String = insetsDp

    /** dark = 应用是否为深色主题；深色主题时系统栏图标用浅色，浅色主题用深色 */
    @Keep
    @JavascriptInterface
    fun setDarkIcons(dark: Boolean) {
      runOnUiThread {
        WindowCompat.getInsetsController(window, window.decorView).apply {
          isAppearanceLightStatusBars = !dark
          isAppearanceLightNavigationBars = !dark
        }
      }
    }

    /** 调起系统安装器安装已下载的 APK（文件位于应用缓存目录，由 FileProvider 共享） */
    @Keep
    @JavascriptInterface
    fun installApk(path: String): Boolean {
      return try {
        val file = File(path)
        if (!file.exists()) return false
        val uri: Uri = FileProvider.getUriForFile(
          this@MainActivity,
          "${this@MainActivity.packageName}.fileprovider",
          file
        )
        val intent = Intent(Intent.ACTION_VIEW).apply {
          setDataAndType(uri, "application/vnd.android.package-archive")
          addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        runOnUiThread { startActivity(intent) }
        true
      } catch (e: Exception) {
        false
      }
    }
  }
}

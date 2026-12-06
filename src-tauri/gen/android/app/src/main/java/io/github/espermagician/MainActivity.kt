package io.github.espermagician

import android.Manifest
import android.content.ClipData
import android.content.ClipboardManager
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.MediaStore
import android.provider.Settings
import android.util.Log
import android.view.View
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.Inet4Address

/**
 * The app's Android side. Besides what Tauri does, it:
 *  - sends the app's traffic over Wi-Fi even when that Wi-Fi has no internet (the screen's
 *    ESPER-XXXXXX hotspot), by binding the process to the Wi-Fi network. Rust's sockets follow
 *    that too, so requests to 192.168.4.1 don't go out over mobile data;
 *  - holds a Wi-Fi MulticastLock while the app is in front, so mDNS (Bonjour) answers reach it;
 *  - gives the page `window.EsperAndroid` for Wi-Fi settings, saving and sharing logs, the
 *    clipboard, and the smoke test's plan (src/native/android.ts and src/native/autotest.ts).
 */
class MainActivity : TauriActivity() {
  private companion object {
    /** Manifest.permission.ACCESS_LOCAL_NETWORK, new in Android 17 (API 37). */
    const val LOCAL_NETWORK = "android.permission.ACCESS_LOCAL_NETWORK"
  }

  private var webView: WebView? = null
  private var multicastLock: WifiManager.MulticastLock? = null
  private var multicastWanted = false
  private var bindWanted = true
  private var wifiNetwork: Network? = null
  private var boundNetwork: Network? = null
  private val recent = ArrayDeque<String>()

  private val connectivity by lazy { getSystemService(ConnectivityManager::class.java) }

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    // Keep the page clear of the status bar, the navigation bar and the keyboard.
    val content = window.decorView.findViewById<View>(android.R.id.content)
    ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
      val bars = insets.getInsets(
        WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime(),
      )
      view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
      WindowInsetsCompat.CONSUMED
    }
    watchWifi()
    askForLocalNetwork()
  }

  /** Android 17's local network permission: "granted", "not granted", or not needed before it. */
  private fun localNetworkState(): String =
    if (Build.VERSION.SDK_INT < 37) "not needed before Android 17"
    else if (ContextCompat.checkSelfPermission(this, LOCAL_NETWORK) == PackageManager.PERMISSION_GRANTED) "granted"
    else "not granted"

  /**
   * On Android 17 and newer, an app that targets it can't reach the local network (the screen, its
   * hotspot) without ACCESS_LOCAL_NETWORK: connections there just time out. Talking to the screen
   * is what the app is for, so it asks when it starts.
   */
  private fun askForLocalNetwork() {
    if (localNetworkState() != "not granted") return
    requestPermissions(arrayOf(LOCAL_NETWORK)) { granted ->
      if (granted == true) {
        event("wifi", "local network permission: granted")
      } else {
        event("wifi", "local network permission: not granted, so Android blocks every request to your screen. Allow it in Settings → Apps → Kybernetics → Permissions → Nearby devices.", "warn")
      }
    }
  }

  override fun onWebViewCreate(webView: WebView) {
    this.webView = webView
    webView.addJavascriptInterface(Bridge(), "EsperAndroid")
  }

  override fun onResume() {
    super.onResume()
    if (multicastWanted && multicastLock?.isHeld == false) multicastLock?.acquire()
  }

  override fun onPause() {
    super.onPause()
    // Multicast costs battery; only hold the lock while the app is in front.
    if (multicastLock?.isHeld == true) multicastLock?.release()
  }

  /** Tells the page (and logcat) about a network change. */
  private fun event(type: String, text: String, level: String = "info") {
    Log.i("EsperAndroid", text)
    synchronized(recent) {
      recent.addLast(text)
      while (recent.size > 20) recent.removeFirst()
    }
    val detail = JSONObject().put("type", type).put("text", text).put("level", level)
    webView?.post {
      webView?.evaluateJavascript("window.dispatchEvent(new CustomEvent('esper-android', { detail: $detail }))", null)
    }
  }

  private fun watchWifi() {
    val request = NetworkRequest.Builder().addTransportType(NetworkCapabilities.TRANSPORT_WIFI).build()
    connectivity.registerNetworkCallback(request, object : ConnectivityManager.NetworkCallback() {
      override fun onAvailable(network: Network) {
        wifiNetwork = network
        val validated = connectivity.getNetworkCapabilities(network)?.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED) == true
        event("wifi", "Wi-Fi is up (${if (validated) "with internet" else "no internet checked yet, like the screen's hotspot"})")
        if (bindWanted) bind(network)
      }

      override fun onLost(network: Network) {
        if (wifiNetwork == network) wifiNetwork = null
        if (boundNetwork == network) {
          connectivity.bindProcessToNetwork(null)
          boundNetwork = null
          event("wifi", "Wi-Fi went away; requests use whatever network the phone has", "warn")
        }
      }
    })
  }

  private fun bind(network: Network): Boolean {
    val ok = connectivity.bindProcessToNetwork(network)
    if (ok) boundNetwork = network
    event(
      "wifi",
      if (ok) "requests go over Wi-Fi (network $network), even if it has no internet" else "couldn't send requests over Wi-Fi",
      if (ok) "info" else "warn",
    )
    return ok
  }

  private fun wifiAddress(): String? {
    val network = wifiNetwork ?: return null
    return connectivity.getLinkProperties(network)?.linkAddresses
      ?.map { it.address }
      ?.firstOrNull { it is Inet4Address }
      ?.hostAddress
  }

  private fun ok(detail: String? = null) = JSONObject().put("ok", true).apply { if (detail != null) put("detail", detail) }

  private fun failed(error: Throwable) = JSONObject().put("ok", false).put("detail", error.message ?: error.toString()).toString()

  /** What the page can call as `window.EsperAndroid.…`. Every method answers with JSON. */
  inner class Bridge {
    @JavascriptInterface
    fun status(): String = try {
      val network = wifiNetwork
      val caps = network?.let { connectivity.getNetworkCapabilities(it) }
      @Suppress("DEPRECATION")
      val ssid = (applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager).connectionInfo?.ssid
      val nearby = if (Build.VERSION.SDK_INT >= 33) {
        if (ContextCompat.checkSelfPermission(this@MainActivity, Manifest.permission.NEARBY_WIFI_DEVICES) == PackageManager.PERMISSION_GRANTED) "granted" else "not granted"
      } else "not needed before Android 13"
      ok()
        .put("sdk", Build.VERSION.SDK_INT)
        .put("wifi", network != null)
        .put("validated", caps?.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED) == true)
        .put("bound", boundNetwork != null)
        .put("network", network?.toString() ?: "")
        .put("ssid", ssid ?: "")
        .put("ip", wifiAddress() ?: "")
        .put("multicast", multicastLock?.isHeld == true)
        .put("nearbyWifi", nearby)
        .put("localNetwork", localNetworkState())
        .put("recent", JSONArray(synchronized(recent) { recent.toList() }))
        .toString()
    } catch (error: Throwable) {
      failed(error)
    }

    @JavascriptInterface
    fun multicastLock(on: Boolean): String = try {
      multicastWanted = on
      val wifi = applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
      val lock = multicastLock ?: wifi.createMulticastLock("esper-mdns").apply { setReferenceCounted(false) }.also { multicastLock = it }
      if (on && !lock.isHeld) lock.acquire()
      if (!on && lock.isHeld) lock.release()
      ok(if (lock.isHeld) "held" else "released").toString()
    } catch (error: Throwable) {
      failed(error)
    }

    @JavascriptInterface
    fun bindToWifi(on: Boolean): String = try {
      bindWanted = on
      val network = wifiNetwork
      when {
        !on -> {
          connectivity.bindProcessToNetwork(null)
          boundNetwork = null
          ok("not bound").toString()
        }
        network == null -> JSONObject().put("ok", false).put("detail", "this phone isn't on Wi-Fi").toString()
        boundNetwork == network -> ok("already bound to $network").toString()
        else -> if (bind(network)) ok("bound to $network").toString() else JSONObject().put("ok", false).put("detail", "Android refused").toString()
      }
    } catch (error: Throwable) {
      failed(error)
    }

    @JavascriptInterface
    fun openWifiSettings(): String = try {
      runOnUiThread { startActivity(Intent(Settings.ACTION_WIFI_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
      ok().toString()
    } catch (error: Throwable) {
      failed(error)
    }

    @JavascriptInterface
    fun requestNearbyWifi(): String = try {
      if (Build.VERSION.SDK_INT < 33) {
        ok("not needed before Android 13").toString()
      } else if (ContextCompat.checkSelfPermission(this@MainActivity, Manifest.permission.NEARBY_WIFI_DEVICES) == PackageManager.PERMISSION_GRANTED) {
        ok("already granted").toString()
      } else {
        runOnUiThread {
          requestPermissions(arrayOf(Manifest.permission.NEARBY_WIFI_DEVICES)) { granted ->
            event("wifi", "Nearby Wi-Fi devices permission: ${if (granted == true) "granted" else "not granted"}")
          }
        }
        ok("asked").toString()
      }
    } catch (error: Throwable) {
      failed(error)
    }

    @JavascriptInterface
    fun saveToDownloads(name: String, text: String): String = try {
      val safe = name.replace(Regex("[^A-Za-z0-9._-]"), "-")
      if (Build.VERSION.SDK_INT >= 29) {
        val values = ContentValues().apply {
          put(MediaStore.Downloads.DISPLAY_NAME, safe)
          put(MediaStore.Downloads.MIME_TYPE, "text/plain")
          put(MediaStore.Downloads.RELATIVE_PATH, "${Environment.DIRECTORY_DOWNLOADS}/Kybernetics")
        }
        val uri = contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
          ?: throw IllegalStateException("Android didn't give a place to save it")
        contentResolver.openOutputStream(uri).use { out -> out!!.write(text.toByteArray()) }
        ok().put("path", "Download/Kybernetics/$safe").toString()
      } else {
        val dir = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS) ?: filesDir
        val file = File(dir, safe)
        file.writeText(text)
        ok().put("path", file.absolutePath).toString()
      }
    } catch (error: Throwable) {
      failed(error)
    }

    @JavascriptInterface
    fun copyText(text: String): String = try {
      runOnUiThread {
        getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText("Kybernetics", text))
      }
      ok().toString()
    } catch (error: Throwable) {
      failed(error)
    }

    @JavascriptInterface
    fun shareText(title: String, text: String): String = try {
      val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_SUBJECT, title).putExtra(Intent.EXTRA_TEXT, text)
      runOnUiThread { startActivity(Intent.createChooser(send, title)) }
      ok().toString()
    } catch (error: Throwable) {
      failed(error)
    }

    /** The smoke test's plan, from `adb shell am start … --es autotest '{…}'`. */
    @JavascriptInterface
    fun autotest(): String = ok().put("plan", intent?.getStringExtra("autotest") ?: "").toString()
  }
}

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
import android.net.wifi.ScanResult
import android.net.wifi.WifiManager
import android.net.wifi.WifiNetworkSpecifier
import android.location.LocationManager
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
 *  - finds the screen's ESPER-XXXXXX hotspot in the phone's own Wi-Fi scan, and joins it from the
 *    app (Android 10 and newer: the system asks "connect to ESPER-…?"), so set-up doesn't need a
 *    trip to Wi-Fi settings. Leaving it puts the phone back on its usual Wi-Fi by itself;
 *  - gives the page `window.EsperAndroid` for all of that, Wi-Fi settings, saving and sharing
 *    logs, and the clipboard (src/native/android.ts);
 *  - gives it `window.EsperUsb` too, a screen plugged in over USB (UsbSerial.kt), which
 *    src/native/webSerial.ts turns into the website's `navigator.serial`.
 */
class MainActivity : TauriActivity() {
  private companion object {
    /** Manifest.permission.ACCESS_LOCAL_NETWORK, new in Android 17 (API 37). */
    const val LOCAL_NETWORK = "android.permission.ACCESS_LOCAL_NETWORK"
    /** A screen's setup hotspot is "ESPER-" and the end of its MAC address (firmware network.c). */
    const val HOTSPOT_PREFIX = "ESPER-"
    /** How long Android has to find and join the hotspot after the person says yes. */
    const val HOTSPOT_JOIN_MS = 60_000
  }

  private var webView: WebView? = null
  private var multicastLock: WifiManager.MulticastLock? = null
  private var multicastWanted = false
  private var bindWanted = true
  private var wifiNetwork: Network? = null
  private var boundNetwork: Network? = null
  /** The screen's hotspot while the app has it joined; requests go there until it's let go. */
  private var hotspotNetwork: Network? = null
  private var hotspotCallback: ConnectivityManager.NetworkCallback? = null
  private var hotspotSsid: String? = null
  private val recent = ArrayDeque<String>()

  private val connectivity by lazy { getSystemService(ConnectivityManager::class.java) }

  /** USB serial; its events go to the page as `esper-usb` window events, built when they go. */
  private val usbSerial by lazy {
    UsbSerial(this) { detail ->
      val view = webView
      view?.post {
        val built = detail() ?: return@post
        view.evaluateJavascript("window.dispatchEvent(new CustomEvent('esper-usb', { detail: $built }))", null)
      }
    }
  }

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
    usbSerial.start()
  }

  override fun onDestroy() {
    usbSerial.stop()
    super.onDestroy()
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
    webView.addJavascriptInterface(usbSerial.Bridge(), "EsperUsb")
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

  /** Tells the page (and logcat) about a network change. `state` is for the page's own code. */
  private fun event(type: String, text: String, level: String = "info", state: String? = null) {
    Log.i("EsperAndroid", text)
    synchronized(recent) {
      recent.addLast(text)
      while (recent.size > 20) recent.removeFirst()
    }
    val detail = JSONObject().put("type", type).put("text", text).put("level", level)
    if (state != null) detail.put("state", state)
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
        // While the app has the screen's hotspot, requests stay on it.
        if (bindWanted && hotspotNetwork == null) bind(network)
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

  /** Wi-Fi scan results need "Nearby Wi-Fi devices" from Android 13, location before that. */
  private fun scanPermissions(): Array<String> =
    if (Build.VERSION.SDK_INT >= 33) arrayOf(Manifest.permission.NEARBY_WIFI_DEVICES)
    else arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)

  private fun canScan(): Boolean =
    ContextCompat.checkSelfPermission(this, scanPermissions()[0]) == PackageManager.PERMISSION_GRANTED

  /** Before Android 13, scan results also come back empty with the phone's location switched off. */
  private fun locationOff(): Boolean =
    Build.VERSION.SDK_INT in 28..32 && !getSystemService(LocationManager::class.java).isLocationEnabled

  private fun ssidOf(result: ScanResult): String =
    if (Build.VERSION.SDK_INT >= 33) result.wifiSsid?.toString()?.removeSurrounding("\"") ?: ""
    else @Suppress("DEPRECATION") (result.SSID ?: "")

  /** Lets go of the screen's hotspot; Android goes back to the phone's usual Wi-Fi by itself. */
  private fun releaseHotspot() {
    val callback = hotspotCallback ?: return
    val network = hotspotNetwork
    hotspotCallback = null
    hotspotNetwork = null
    hotspotSsid = null
    runCatching { connectivity.unregisterNetworkCallback(callback) }
    if (network != null && boundNetwork == network) {
      connectivity.bindProcessToNetwork(null)
      boundNetwork = null
      wifiNetwork?.let { if (bindWanted) bind(it) }
    }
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
        .put("hotspot", hotspotSsid ?: "")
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
        on && hotspotNetwork != null -> ok("on the screen's hotspot ${hotspotSsid ?: ""}").toString()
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

    /**
     * The screens' setup hotspots (ESPER-…) in the phone's Wi-Fi scan, strongest first. Asks for
     * the permission scans need the first time. Android allows a fresh scan only every so often,
     * so call this again every few seconds; each call also asks for a new scan.
     */
    @JavascriptInterface
    fun findHotspots(): String = try {
      val wifi = applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
      when {
        !wifi.isWifiEnabled -> JSONObject().put("ok", false).put("problem", "wifi-off")
          .put("detail", "Wi-Fi is off on this phone").toString()
        !canScan() -> {
          runOnUiThread {
            requestPermissions(scanPermissions()) { granted ->
              event(
                "hotspot",
                "Wi-Fi scan permission (to find the screen's hotspot): ${if (granted == true) "granted" else "not granted"}",
                if (granted == true) "info" else "warn",
                if (granted == true) "scan-allowed" else "scan-refused",
              )
            }
          }
          JSONObject().put("ok", false).put("problem", "permission")
            .put("detail", if (Build.VERSION.SDK_INT >= 33) "needs Nearby devices" else "needs location").toString()
        }
        locationOff() -> JSONObject().put("ok", false).put("problem", "location-off")
          .put("detail", "this Android version only lists Wi-Fi networks with location on").toString()
        else -> {
          @Suppress("DEPRECATION")
          val asked = wifi.startScan()
          val results = wifi.scanResults
          val found = JSONArray()
          results.filter { ssidOf(it).startsWith(HOTSPOT_PREFIX) }
            .sortedByDescending { it.level }
            .distinctBy { ssidOf(it) }
            .forEach { found.put(JSONObject().put("ssid", ssidOf(it)).put("rssi", it.level).put("mhz", it.frequency)) }
          ok().put("hotspots", found).put("networks", results.size).put("scanAsked", asked).toString()
        }
      }
    } catch (error: Throwable) {
      failed(error)
    }

    /**
     * Joins a screen's own Wi-Fi from the app, with its password (on the screen and the card in the
     * box; player 1.24.0 and newer). Android 10 and newer ask the person first ("connect to
     * ESPER-…?"); the answer comes as an "hotspot" event with state "joined" or "failed". Older
     * Android can't: join it in Wi-Fi settings instead.
     */
    @JavascriptInterface
    fun joinHotspot(ssid: String, password: String): String = try {
      if (Build.VERSION.SDK_INT < 29) {
        JSONObject().put("ok", false).put("problem", "old-android")
          .put("detail", "Android ${Build.VERSION.RELEASE} can't join it from the app: use Wi-Fi settings").toString()
      } else if (!ssid.startsWith(HOTSPOT_PREFIX)) {
        JSONObject().put("ok", false).put("problem", "not-a-screen").put("detail", "$ssid isn't a screen's hotspot").toString()
      } else {
        releaseHotspot()
        val request = NetworkRequest.Builder()
          .addTransportType(NetworkCapabilities.TRANSPORT_WIFI)
          .removeCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
          .setNetworkSpecifier(
            WifiNetworkSpecifier.Builder().setSsid(ssid).apply { if (password.isNotEmpty()) setWpa2Passphrase(password) }.build(),
          )
          .build()
        val callback = object : ConnectivityManager.NetworkCallback() {
          override fun onAvailable(network: Network) {
            if (hotspotCallback !== this) return
            hotspotNetwork = network
            val ok = connectivity.bindProcessToNetwork(network)
            if (ok) boundNetwork = network
            event(
              "hotspot",
              if (ok) "joined $ssid: requests go to the screen's hotspot" else "joined $ssid, but Android wouldn't send requests over it",
              if (ok) "info" else "warn",
              if (ok) "joined" else "failed",
            )
          }

          override fun onUnavailable() {
            if (hotspotCallback !== this) return
            hotspotCallback = null
            hotspotSsid = null
            event("hotspot", "couldn't join $ssid: it wasn't found, or the request was turned down", "warn", "failed")
          }

          override fun onLost(network: Network) {
            if (hotspotNetwork != network) return
            hotspotNetwork = null
            if (boundNetwork == network) {
              connectivity.bindProcessToNetwork(null)
              boundNetwork = null
              wifiNetwork?.let { if (bindWanted) bind(it) }
            }
            event("hotspot", "$ssid went away", "info", "lost")
          }
        }
        hotspotCallback = callback
        hotspotSsid = ssid
        connectivity.requestNetwork(request, callback, HOTSPOT_JOIN_MS)
        event("hotspot", "asking Android to join $ssid", "info", "asking")
        ok("asked").toString()
      }
    } catch (error: Throwable) {
      hotspotCallback = null
      hotspotSsid = null
      failed(error)
    }

    /** Lets go of the screen's hotspot (after set-up); the phone goes back to its usual Wi-Fi. */
    @JavascriptInterface
    fun leaveHotspot(): String = try {
      val had = hotspotSsid
      releaseHotspot()
      if (had != null) event("hotspot", "let go of $had: back to this phone's usual Wi-Fi", "info", "left")
      ok(if (had != null) "left $had" else "wasn't on a hotspot").toString()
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
  }
}

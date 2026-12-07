package io.github.espermagician

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.hardware.usb.UsbDevice
import android.hardware.usb.UsbManager
import android.os.Build
import android.util.Base64
import android.util.Log
import android.webkit.JavascriptInterface
import androidx.appcompat.app.AlertDialog
import androidx.core.content.ContextCompat
import com.hoho.android.usbserial.driver.UsbSerialDriver
import com.hoho.android.usbserial.driver.UsbSerialPort
import com.hoho.android.usbserial.driver.UsbSerialProber
import com.hoho.android.usbserial.util.SerialInputOutputManager
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

/**
 * USB serial for the page, so the website's USB sends (Web Serial with esptool-js) work on
 * Android: src/native/webSerial.ts turns this into `navigator.serial`. A screen plugged into the
 * phone (with a USB OTG adapter where the phone needs one) shows up through Android's USB host
 * and usb-serial-for-android's drivers: the DevKits' CP2102 and CH340, FTDI, and the C3's own
 * USB (CDC-ACM).
 *
 * Whatever touches the wire (writing, the DTR and RTS lines, the speed) runs in order on the
 * port's own thread and answers with a "done" event, so the page is never held up. What the
 * screen sends comes as "data" events, and an unplugged screen as "lost". All of them are
 * `esper-usb` window events; `emit` builds each one on the UI thread, when it goes.
 */
class UsbSerial(private val activity: MainActivity, private val emit: (() -> JSONObject?) -> Unit) {
  private companion object {
    const val TAG = "EsperUsb"
    /** A write that hasn't gone after this long has stuck (the screen stopped reading). */
    const val WRITE_TIMEOUT_MS = 10_000
    /** Holds what arrives while the page is busy; a flash's answers are far smaller. */
    const val MAX_WAITING = 1 shl 20
  }

  // Lazy: the activity has no context yet while it's being made.
  private val usb: UsbManager by lazy { activity.getSystemService(UsbManager::class.java) }
  private val permissionAction by lazy { "${activity.packageName}.USB_PERMISSION" }
  private val lock = Any()
  private val ports = HashMap<String, OpenPort>()
  /** Which of the page's requests each permission question answers, by device. */
  private val asking = HashMap<String, Int>()

  private val receiver = object : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
      val device = deviceIn(intent) ?: return
      when (intent.action) {
        permissionAction -> {
          val request = synchronized(lock) { asking.remove(device.deviceName) } ?: return
          if (intent.getBooleanExtra(UsbManager.EXTRA_PERMISSION_GRANTED, false) || usb.hasPermission(device)) {
            Log.i(TAG, "allowed: ${nameOf(device)}")
            emit { JSONObject().put("type", "chosen").put("request", request).put("port", describe(device)) }
          } else {
            Log.i(TAG, "not allowed: ${nameOf(device)}")
            emit { JSONObject().put("type", "cancelled").put("request", request).put("reason", "not allowed") }
          }
        }
        UsbManager.ACTION_USB_DEVICE_DETACHED -> lose(device.deviceName, "The device has been lost.")
      }
    }
  }

  fun start() {
    val filter = IntentFilter(permissionAction).apply { addAction(UsbManager.ACTION_USB_DEVICE_DETACHED) }
    // The permission answer comes back through this app's own PendingIntent, and detaching is a
    // system broadcast, so nothing from other apps needs to reach it.
    ContextCompat.registerReceiver(activity, receiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED)
  }

  fun stop() {
    runCatching { activity.unregisterReceiver(receiver) }
    synchronized(lock) { ports.keys.toList() }.forEach { id -> synchronized(lock) { ports.remove(id) }?.shut() }
  }

  @Suppress("DEPRECATION")
  private fun deviceIn(intent: Intent): UsbDevice? =
    if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(UsbManager.EXTRA_DEVICE, UsbDevice::class.java)
    else intent.getParcelableExtra(UsbManager.EXTRA_DEVICE)

  private fun drivers(): List<UsbSerialDriver> = UsbSerialProber.getDefaultProber().findAllDrivers(usb)

  private fun nameOf(device: UsbDevice): String {
    val name = listOfNotNull(device.manufacturerName, device.productName).joinToString(" ").trim()
    val ids = "%04x:%04x".format(device.vendorId, device.productId)
    return if (name.isEmpty()) "USB device $ids" else "$name ($ids)"
  }

  private fun describe(device: UsbDevice) = JSONObject()
    .put("id", device.deviceName)
    .put("vendorId", device.vendorId)
    .put("productId", device.productId)
    .put("name", nameOf(device))
    .put("granted", usb.hasPermission(device))

  private fun ok() = JSONObject().put("ok", true)

  private fun failed(error: Throwable) = failed(error.message ?: error.toString())

  private fun failed(detail: String) = JSONObject().put("ok", false).put("detail", detail).toString()

  /** One open port: its reading threads (the library's), and a thread of its own for the wire. */
  private inner class OpenPort(val id: String, val port: UsbSerialPort) : SerialInputOutputManager.Listener {
    val io = SerialInputOutputManager(port, this)
    val wire: ExecutorService = Executors.newSingleThreadExecutor()
    var dtr = runCatching { port.dtr }.getOrDefault(false)
    var rts = runCatching { port.rts }.getOrDefault(false)
    @Volatile var closed = false
    private val waiting = ByteArrayOutputStream()
    private var queued = false

    override fun onNewData(data: ByteArray) {
      val first = synchronized(waiting) {
        if (waiting.size() + data.size <= MAX_WAITING) waiting.write(data)
        (!queued).also { queued = true }
      }
      // What arrives before the page takes it goes along in the same event.
      if (first) emit { take() }
    }

    private fun take(): JSONObject? {
      val bytes = synchronized(waiting) {
        queued = false
        waiting.toByteArray().also { waiting.reset() }
      }
      if (bytes.isEmpty() || closed) return null
      return JSONObject().put("type", "data").put("id", id).put("data", Base64.encodeToString(bytes, Base64.NO_WRAP))
    }

    override fun onRunError(e: Exception) {
      if (!closed) lose(id, "The device has been lost. (${e.message ?: e})")
    }

    fun shut() {
      closed = true
      io.stop()
      wire.shutdownNow()
      // Closing the port ends the blocking read, and closes Android's connection to the device.
      runCatching { port.close() }
    }
  }

  private fun lose(id: String, reason: String) {
    val port = synchronized(lock) { ports.remove(id) } ?: return
    Log.i(TAG, "lost $id: $reason")
    port.shut()
    emit { JSONObject().put("type", "lost").put("id", id).put("reason", reason) }
  }

  private fun ask(device: UsbDevice, request: Int) {
    if (usb.hasPermission(device)) {
      emit { JSONObject().put("type", "chosen").put("request", request).put("port", describe(device)) }
      return
    }
    synchronized(lock) { asking[device.deviceName] = request }
    // Android fills in the device and the answer, so the intent has to stay mutable; it names
    // this app, so only this app gets it.
    val intent = Intent(permissionAction).setPackage(activity.packageName)
    val flags = if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0
    usb.requestPermission(device, PendingIntent.getBroadcast(activity, request, intent, flags))
  }

  /** Runs `work` on the port's wire thread and answers with a "done" event for `call`. */
  private fun onWire(id: String, call: Int, work: (OpenPort) -> Unit): String = try {
    val port = synchronized(lock) { ports[id] } ?: throw IOException("The port is closed.")
    port.wire.execute {
      val error = try {
        work(port)
        null
      } catch (error: Throwable) {
        error.message ?: error.toString()
      }
      emit { JSONObject().put("type", "done").put("id", id).put("call", call).apply { if (error != null) put("error", error) } }
    }
    ok().toString()
  } catch (error: Throwable) {
    failed(error)
  }

  /** What the page can call as `window.EsperUsb.…`. Every method answers with JSON. */
  inner class Bridge {
    /** Whether this phone can be a USB host at all. */
    @JavascriptInterface
    fun supported(): String =
      ok().put("usb", activity.packageManager.hasSystemFeature(PackageManager.FEATURE_USB_HOST)).toString()

    /** The serial devices plugged in: { devices: [{ id, vendorId, productId, name, granted }] }. */
    @JavascriptInterface
    fun list(): String = try {
      ok().put("devices", JSONArray(drivers().map { describe(it.device) })).toString()
    } catch (error: Throwable) {
      failed(error)
    }

    /**
     * Chrome's port list, for request number `request`: the devices plugged in from these
     * vendors (a JSON array; empty for any), a list to pick from when there are several, then
     * Android's own "allow access?" question. The outcome comes as a "chosen" or "cancelled"
     * event; `found` is 0, with no event, when there is nothing to pick.
     */
    @JavascriptInterface
    fun request(request: Int, vendorIds: String): String = try {
      val wanted = JSONArray(vendorIds).let { list -> (0 until list.length()).map { list.getInt(it) } }
      val found = drivers().map { it.device }.filter { wanted.isEmpty() || it.vendorId in wanted }
      if (found.isNotEmpty()) {
        activity.runOnUiThread {
          if (found.size == 1) ask(found[0], request)
          else {
            AlertDialog.Builder(activity)
              .setTitle("Which one is your screen?")
              .setItems(found.map { nameOf(it) }.toTypedArray()) { _, which -> ask(found[which], request) }
              .setNegativeButton(android.R.string.cancel) { dialog, _ -> dialog.cancel() }
              .setOnCancelListener { emit { JSONObject().put("type", "cancelled").put("request", request) } }
              .show()
          }
        }
      }
      ok().put("found", found.size).toString()
    } catch (error: Throwable) {
      failed(error)
    }

    /** Opens the device at this speed, 8 data bits, no parity, 1 stop bit, and starts reading it. */
    @JavascriptInterface
    fun open(id: String, baudRate: Int): String = try {
      if (synchronized(lock) { ports.containsKey(id) }) throw IOException("The port is already open.")
      val driver = drivers().firstOrNull { it.device.deviceName == id } ?: throw IOException("The device has been lost.")
      if (!usb.hasPermission(driver.device)) throw SecurityException("This app isn't allowed to use that USB device.")
      val connection = usb.openDevice(driver.device) ?: throw IOException("Android couldn't open that USB device.")
      val port = driver.ports.first()
      try {
        port.open(connection)
        port.setParameters(baudRate, UsbSerialPort.DATABITS_8, UsbSerialPort.STOPBITS_1, UsbSerialPort.PARITY_NONE)
      } catch (error: Throwable) {
        runCatching { port.close() }
        runCatching { connection.close() }
        throw error
      }
      val opened = OpenPort(id, port)
      synchronized(lock) { ports[id] = opened }
      opened.io.start()
      Log.i(TAG, "open: ${nameOf(driver.device)} at $baudRate baud")
      ok().toString()
    } catch (error: Throwable) {
      failed(error)
    }

    /** Writes base64 `data`; "done" says when it has gone. */
    @JavascriptInterface
    fun write(id: String, call: Int, data: String): String = onWire(id, call) { port ->
      port.port.write(Base64.decode(data, Base64.DEFAULT), WRITE_TIMEOUT_MS)
    }

    /**
     * Sets the lines given in `signals` ({ dtr, rts, brk }, each optional) and leaves the rest. On
     * the DevKits, RTS on with DTR off holds the chip in reset (their auto-reset circuit), so when
     * both change they go in the order that doesn't pass through that on the way, unless that is
     * where they are going.
     */
    @JavascriptInterface
    fun signals(id: String, call: Int, signals: String): String = onWire(id, call) { port ->
      val wanted = JSONObject(signals)
      val dtr = if (wanted.has("dtr")) wanted.getBoolean("dtr") else port.dtr
      val rts = if (wanted.has("rts")) wanted.getBoolean("rts") else port.rts
      val setDtr = { if (wanted.has("dtr")) port.port.setDTR(dtr); port.dtr = dtr }
      val setRts = { if (wanted.has("rts")) port.port.setRTS(rts); port.rts = rts }
      if (!port.dtr && rts) {
        setDtr()
        setRts()
      } else {
        setRts()
        setDtr()
      }
      if (wanted.has("brk")) port.port.setBreak(wanted.getBoolean("brk"))
    }

    /** Changes the speed without closing the port (esptool-js's setBaudRate). */
    @JavascriptInterface
    fun baud(id: String, call: Int, baudRate: Int): String = onWire(id, call) { port ->
      port.port.setParameters(baudRate, UsbSerialPort.DATABITS_8, UsbSerialPort.STOPBITS_1, UsbSerialPort.PARITY_NONE)
    }

    @JavascriptInterface
    fun close(id: String): String = try {
      synchronized(lock) { ports.remove(id) }?.shut()
      ok().toString()
    } catch (error: Throwable) {
      failed(error)
    }
  }
}

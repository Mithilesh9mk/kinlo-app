package expo.modules.kinlosms

import android.Manifest
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Reads debit-looking bank and UPI messages from the inbox, on the phone.
 *
 * Privacy rules this file keeps:
 *  - It never writes, logs or sends message text anywhere. The result goes to
 *    JavaScript in memory and is parsed there.
 *  - It only returns a message when the sender looks like a bank header (TRAI
 *    style, e.g. "HD-HDFCBK"), the text has a debit word, and the text has an
 *    amount. Chats and personal messages (non-bank senders) never leave here.
 *    Bank OTPs that pass this filter are rejected in lib/sms/parse.ts and are
 *    held only in memory for that moment.
 *  - It does nothing unless the user already granted READ_SMS.
 */
class KinloSmsModule : Module() {
  private val context get() = appContext.reactContext ?: throw IllegalStateException("No context")

  private val senderRe = Regex("^[A-Z]{2}-[A-Z0-9]{3,9}(?:-[A-Z])?$")
  private val debitRe = Regex(
    "\\b(debited|debit|spent|paid|payment of|withdrawn|purchase|sent|dr\\.)\\b",
    RegexOption.IGNORE_CASE,
  )
  private val amountRe = Regex("(?:rs\\.?|inr|₹)\\s*:?\\s*[0-9]", RegexOption.IGNORE_CASE)
  private val bareAmountRe = Regex("\\b[0-9][0-9,]*\\.[0-9]{2}\\b")

  override fun definition() = ModuleDefinition {
    Name("KinloSms")

    // True only in a build whose manifest declares READ_SMS (the preview-sms build).
    Function("isCaptureBuild") {
      try {
        val info = if (Build.VERSION.SDK_INT >= 33) {
          context.packageManager.getPackageInfo(
            context.packageName,
            PackageManager.PackageInfoFlags.of(PackageManager.GET_PERMISSIONS.toLong()),
          )
        } else {
          @Suppress("DEPRECATION")
          context.packageManager.getPackageInfo(context.packageName, PackageManager.GET_PERMISSIONS)
        }
        info.requestedPermissions?.contains(Manifest.permission.READ_SMS) == true
      } catch (e: Exception) {
        false
      }
    }

    // Debit-looking messages received after sinceMs, newest first, at most `limit`.
    Function("readPaymentMessages") { sinceMs: Double, limit: Int ->
      val out = ArrayList<Map<String, Any>>()
      if (context.checkSelfPermission(Manifest.permission.READ_SMS) != PackageManager.PERMISSION_GRANTED) {
        return@Function out
      }
      val cap = limit.coerceIn(1, 1000)
      val cursor = context.contentResolver.query(
        Uri.parse("content://sms/inbox"),
        arrayOf("address", "body", "date"),
        "date > ?",
        arrayOf(sinceMs.toLong().toString()),
        "date DESC",
      ) ?: return@Function out
      cursor.use { c ->
        val iAddr = c.getColumnIndex("address")
        val iBody = c.getColumnIndex("body")
        val iDate = c.getColumnIndex("date")
        var scanned = 0
        while (c.moveToNext() && out.size < cap && scanned < 5000) {
          scanned++
          val sender = c.getString(iAddr) ?: continue
          if (!senderRe.matches(sender.trim().uppercase())) continue
          val body = c.getString(iBody) ?: continue
          if (!debitRe.containsMatchIn(body)) continue
          if (!amountRe.containsMatchIn(body) && !bareAmountRe.containsMatchIn(body)) continue
          out.add(mapOf("sender" to sender.trim(), "body" to body, "receivedAt" to c.getLong(iDate).toDouble()))
        }
      }
      out
    }

    // Android 13+: take READ_SMS back when the app is closed, so it is only held while Kinlo is open.
    Function("revokePermissionOnClose") {
      if (Build.VERSION.SDK_INT < 33) return@Function false
      try {
        context.revokeSelfPermissionsOnKill(listOf(Manifest.permission.READ_SMS))
        true
      } catch (e: Exception) {
        // Not granted or not allowed: nothing to do.
        false
      }
    }
  }
}

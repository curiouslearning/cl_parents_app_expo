package expo.modules.installedapp

import android.os.Build
import com.android.installreferrer.api.InstallReferrerClient
import com.android.installreferrer.api.InstallReferrerStateListener
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.concurrent.atomic.AtomicBoolean
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

class InstalledAppModule : Module() {

  override fun definition() = ModuleDefinition {
    Name("InstalledApp")

    Function("getInstallerPackageName") {
      val context = appContext.reactContext ?: return@Function null
      val pm = context.packageManager ?: return@Function null
      val pkg = context.packageName ?: return@Function null
      return@Function try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
          pm.getInstallSourceInfo(pkg).installingPackageName
        } else {
          @Suppress("DEPRECATION")
          pm.getInstallerPackageName(pkg)
        }
      } catch (e: Throwable) {
        null
      }
    }

    // One-shot read of the Play Install Referrer. Resolves to a map with the
    // raw referrer string + click/install timestamps, or null when the
    // referrer is unavailable (non-Play install, service missing, old Play).
    // Never rejects — attribution must not be able to break first launch.
    AsyncFunction("getInstallReferrer") { promise: Promise ->
      val context = appContext.reactContext
      if (context == null) {
        promise.resolve(null)
        return@AsyncFunction
      }
      try {
        val client = InstallReferrerClient.newBuilder(context).build()
        val settled = AtomicBoolean(false)
        client.startConnection(object : InstallReferrerStateListener {
          override fun onInstallReferrerSetupFinished(responseCode: Int) {
            if (!settled.compareAndSet(false, true)) return
            try {
              if (responseCode == InstallReferrerClient.InstallReferrerResponse.OK) {
                val details = client.installReferrer
                promise.resolve(
                  mapOf(
                    "installReferrer" to details.installReferrer,
                    "referrerClickTimestampSeconds" to details.referrerClickTimestampSeconds.toDouble(),
                    "installBeginTimestampSeconds" to details.installBeginTimestampSeconds.toDouble(),
                  )
                )
              } else {
                promise.resolve(null)
              }
            } catch (e: Throwable) {
              promise.resolve(null)
            } finally {
              try { client.endConnection() } catch (e: Throwable) {}
            }
          }

          override fun onInstallReferrerServiceDisconnected() {
            // A dropped connection before setup finished means no referrer.
            if (settled.compareAndSet(false, true)) {
              promise.resolve(null)
            }
          }
        })
      } catch (e: Throwable) {
        promise.resolve(null)
      }
    }

    // Decrypt a Meta (Facebook/Instagram) install-referrer payload.
    // Meta encrypts campaign details with AES-256-GCM: `data` is the
    // hex-encoded ciphertext (GCM auth tag appended), `nonce` the hex IV,
    // `key` the app's hex Install Referrer Decryption Key from the Meta
    // dashboard. Returns the decrypted UTF-8 JSON string, or null on any
    // failure (wrong key, malformed hex, tag mismatch).
    Function("decryptMetaReferrer") { dataHex: String, nonceHex: String, keyHex: String ->
      return@Function try {
        val cipherBytes = hexToBytes(dataHex)
        val nonceBytes = hexToBytes(nonceHex)
        val keyBytes = hexToBytes(keyHex)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(
          Cipher.DECRYPT_MODE,
          SecretKeySpec(keyBytes, "AES"),
          GCMParameterSpec(128, nonceBytes),
        )
        String(cipher.doFinal(cipherBytes), Charsets.UTF_8)
      } catch (e: Throwable) {
        null
      }
    }
  }

  private fun hexToBytes(hex: String): ByteArray {
    val clean = hex.trim()
    require(clean.length % 2 == 0) { "odd-length hex" }
    return ByteArray(clean.length / 2) { i ->
      clean.substring(i * 2, i * 2 + 2).toInt(16).toByte()
    }
  }
}

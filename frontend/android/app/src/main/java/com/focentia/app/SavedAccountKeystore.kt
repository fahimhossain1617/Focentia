package com.focentia.app

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import org.json.JSONObject
import java.nio.charset.StandardCharsets
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Encrypts per-account saved session credentials (refresh token + optional E2EE recovery key + savedAt)
 * at rest using an Android Keystore AES-256-GCM key. Never stores plain-text passwords or writes to localStorage.
 */
object SavedAccountKeystore {
    private const val ANDROID_KEYSTORE = "AndroidKeyStore"
    private const val KEY_ALIAS = "focentia_saved_account_keystore_v1"
    private const val PREFS_NAME = "focentia_saved_accounts_enc"
    private const val TRANSFORMATION = "AES/GCM/NoPadding"
    private const val GCM_TAG_BITS = 128
    private const val THIRTY_DAYS_MS = 30L * 24L * 60L * 60L * 1000L

    private fun getOrCreateKey(): SecretKey {
        val keyStore = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
        val existing = keyStore.getKey(KEY_ALIAS, null) as? SecretKey
        if (existing != null) return existing

        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE)
        val spec = KeyGenParameterSpec.Builder(
            KEY_ALIAS,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build()
        generator.init(spec)
        return generator.generateKey()
    }

    private fun encrypt(plaintext: String): String {
        val key = getOrCreateKey()
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, key)
        val iv = cipher.iv
        val encrypted = cipher.doFinal(plaintext.toByteArray(StandardCharsets.UTF_8))
        val combined = ByteArray(1 + iv.size + encrypted.size)
        combined[0] = iv.size.toByte()
        System.arraycopy(iv, 0, combined, 1, iv.size)
        System.arraycopy(encrypted, 0, combined, 1 + iv.size, encrypted.size)
        return Base64.encodeToString(combined, Base64.NO_WRAP)
    }

    private fun decrypt(ciphertext: String): String? {
        if (ciphertext.isBlank()) return null
        return try {
            val combined = Base64.decode(ciphertext, Base64.NO_WRAP)
            if (combined.size < 2) return null
            val ivLen = combined[0].toInt() and 0xFF
            if (ivLen <= 0 || combined.size <= 1 + ivLen) return null
            val iv = combined.copyOfRange(1, 1 + ivLen)
            val payload = combined.copyOfRange(1 + ivLen, combined.size)
            val key = getOrCreateKey()
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(GCM_TAG_BITS, iv))
            String(cipher.doFinal(payload), StandardCharsets.UTF_8)
        } catch (_: Throwable) {
            null
        }
    }

    fun saveCredential(
        context: Context,
        accountId: String,
        refreshToken: String,
        savedAtMs: Long,
        e2eeKey: String?
    ): Boolean {
        val cleanId = accountId.trim()
        if (cleanId.isEmpty() || refreshToken.isBlank()) return false
        return try {
            val payload = JSONObject().apply {
                put("accountId", cleanId)
                put("refreshToken", refreshToken)
                put("savedAt", savedAtMs)
                if (!e2eeKey.isNullOrBlank()) {
                    put("e2eeKey", e2eeKey)
                }
            }
            val encrypted = encrypt(payload.toString())
            context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit()
                .putString("acct_$cleanId", encrypted)
                .apply()
            true
        } catch (_: Throwable) {
            false
        }
    }

    fun getCredential(context: Context, accountId: String): JSONObject? {
        val cleanId = accountId.trim()
        if (cleanId.isEmpty()) return null
        return try {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val encrypted = prefs.getString("acct_$cleanId", null) ?: return null
            val decrypted = decrypt(encrypted) ?: return null
            val json = JSONObject(decrypted)
            // Strict per-account owner binding check
            if (json.optString("accountId") != cleanId) {
                prefs.edit().remove("acct_$cleanId").apply()
                return null
            }
            val savedAt = json.optLong("savedAt", 0L)
            val nowWall = System.currentTimeMillis()
            // Reject if expired (> 30 days) OR if device clock was rolled backwards by > 60s
            if (savedAt <= 0L || nowWall < (savedAt - 60_000L) || (nowWall - savedAt) > THIRTY_DAYS_MS) {
                prefs.edit().remove("acct_$cleanId").apply()
                return JSONObject().put("expired", true)
            }
            json
        } catch (_: Throwable) {
            null
        }
    }

    fun deleteCredential(context: Context, accountId: String): Boolean {
        val cleanId = accountId.trim()
        if (cleanId.isEmpty()) return false
        return try {
            context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit()
                .remove("acct_$cleanId")
                .apply()
            true
        } catch (_: Throwable) {
            false
        }
    }

    fun clearAll(context: Context): Boolean {
        return try {
            context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit()
                .clear()
                .apply()
            true
        } catch (_: Throwable) {
            false
        }
    }
}

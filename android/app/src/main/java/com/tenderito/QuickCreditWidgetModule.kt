package com.tenderito

import android.content.Context
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

class QuickCreditWidgetModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    override fun getName(): String = "QuickCreditWidget"

    @ReactMethod
    fun syncCustomers(customersJson: String) {
        val prefs = reactContext.getSharedPreferences(
            QuickCreditWidget.PREFS_NAME,
            Context.MODE_PRIVATE
        )
        prefs.edit().putString(QuickCreditWidget.KEY_CUSTOMERS_JSON, customersJson).apply()
        QuickCreditWidget.updateAllWidgets(reactContext)
    }

    @ReactMethod
    fun syncSession(
        supabaseUrl: String,
        supabaseAnonKey: String,
        accessToken: String,
        refreshToken: String,
        userId: String,
        storeId: String
    ) {
        val prefs = reactContext.getSharedPreferences(
            QuickCreditWidget.PREFS_NAME,
            Context.MODE_PRIVATE
        )
        prefs.edit()
            .putString(QuickCreditWidget.KEY_SUPABASE_URL, supabaseUrl.trim().trimEnd('/'))
            .putString(QuickCreditWidget.KEY_SUPABASE_ANON_KEY, supabaseAnonKey.trim())
            .putString(QuickCreditWidget.KEY_ACCESS_TOKEN, accessToken.trim())
            .putString(QuickCreditWidget.KEY_REFRESH_TOKEN, refreshToken.trim())
            .putString(QuickCreditWidget.KEY_USER_ID, userId.trim())
            .putString(QuickCreditWidget.KEY_STORE_ID, storeId.trim())
            .apply()
    }

    @ReactMethod
    fun consumePendingCredits(promise: Promise) {
        try {
            val prefs = reactContext.getSharedPreferences(
                QuickCreditWidget.PREFS_NAME,
                Context.MODE_PRIVATE
            )
            val raw = prefs.getString(QuickCreditWidget.KEY_PENDING_CREDITS_JSON, "[]") ?: "[]"
            if (raw != "[]" && raw.isNotBlank()) {
                prefs.edit().putString(QuickCreditWidget.KEY_PENDING_CREDITS_JSON, "[]").apply()
            }
            promise.resolve(raw)
        } catch (e: Exception) {
            promise.resolve("[]")
        }
    }

    @ReactMethod
    fun clearCustomers() {
        val prefs = reactContext.getSharedPreferences(
            QuickCreditWidget.PREFS_NAME,
            Context.MODE_PRIVATE
        )
        prefs.edit()
            .remove(QuickCreditWidget.KEY_CUSTOMERS_JSON)
            .remove(QuickCreditWidget.KEY_ACCESS_TOKEN)
            .remove(QuickCreditWidget.KEY_REFRESH_TOKEN)
            .remove(QuickCreditWidget.KEY_USER_ID)
            .remove(QuickCreditWidget.KEY_STORE_ID)
            .remove(QuickCreditWidget.KEY_PENDING_CREDITS_JSON)
            .apply()
        QuickCreditWidget.updateAllWidgets(reactContext)
    }
}

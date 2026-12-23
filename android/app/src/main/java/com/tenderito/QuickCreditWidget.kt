package com.tenderito

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build
import android.widget.RemoteViews
import org.json.JSONArray

class QuickCreditWidget : AppWidgetProvider() {

    override fun onUpdate(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetIds: IntArray
    ) {
        for (appWidgetId in appWidgetIds) {
            updateAppWidget(context, appWidgetManager, appWidgetId)
        }
    }

    companion object {
        const val PREFS_NAME = "tenderito_widget_prefs"
        const val KEY_CUSTOMERS_JSON = "customers_json"
        const val KEY_PENDING_CREDITS_JSON = "pending_credits_json"
        const val KEY_SUPABASE_URL = "supabase_url"
        const val KEY_SUPABASE_ANON_KEY = "supabase_anon_key"
        const val KEY_ACCESS_TOKEN = "access_token"
        const val KEY_REFRESH_TOKEN = "refresh_token"
        const val KEY_USER_ID = "user_id"
        const val KEY_STORE_ID = "store_id"

        fun updateAllWidgets(context: Context) {
            val appWidgetManager = AppWidgetManager.getInstance(context)
            val ids = appWidgetManager.getAppWidgetIds(
                ComponentName(context, QuickCreditWidget::class.java)
            )
            for (id in ids) {
                updateAppWidget(context, appWidgetManager, id)
            }
        }

        fun incrementCustomerBalance(context: Context, customerId: String, deltaAmount: Long) {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val raw = prefs.getString(KEY_CUSTOMERS_JSON, null) ?: return
            try {
                val arr = JSONArray(raw)
                var changed = false
                for (i in 0 until arr.length()) {
                    val obj = arr.optJSONObject(i) ?: continue
                    if (obj.optString("id") == customerId) {
                        val current = obj.optLong("balance", 0L)
                        obj.put("balance", current + deltaAmount)
                        changed = true
                        break
                    }
                }
                if (changed) {
                    prefs.edit().putString(KEY_CUSTOMERS_JSON, arr.toString()).apply()
                    updateAllWidgets(context)
                }
            } catch (_: Exception) {}
        }

        fun updateAppWidget(
            context: Context,
            appWidgetManager: AppWidgetManager,
            appWidgetId: Int
        ) {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val raw = prefs.getString(KEY_CUSTOMERS_JSON, null)
            val customerCount = try {
                if (raw.isNullOrBlank()) 0 else JSONArray(raw).length()
            } catch (_: Exception) {
                0
            }

            val subtitle = if (customerCount > 0) {
                "$customerCount clientes"
            } else {
                context.getString(R.string.widget_quick_credit_subtitle)
            }

            val intent = Intent(context, QuickCreditWidgetActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
            }

            val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            } else {
                PendingIntent.FLAG_UPDATE_CURRENT
            }

            val pendingIntent = PendingIntent.getActivity(context, 1001, intent, flags)

            val views = RemoteViews(context.packageName, R.layout.widget_quick_credit).apply {
                setTextViewText(R.id.widget_subtitle, subtitle)
                setOnClickPendingIntent(R.id.widget_container, pendingIntent)
                setOnClickPendingIntent(R.id.widget_icon_badge, pendingIntent)
            }

            appWidgetManager.updateAppWidget(appWidgetId, views)
        }
    }
}

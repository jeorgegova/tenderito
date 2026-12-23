package com.tenderito

import android.app.AlertDialog
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.text.Editable
import android.text.TextWatcher
import android.view.View
import android.widget.ArrayAdapter
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ListView
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.text.NumberFormat
import java.util.Locale

data class WidgetCustomer(
    val id: String,
    val name: String,
    val balance: Long
)

class QuickCreditWidgetActivity : AppCompatActivity() {

    private var customers: List<WidgetCustomer> = emptyList()
    private var selectedCustomer: WidgetCustomer? = null
    private var isFormattingAmount = false
    private var isSubmitting = false
    private val copFormat: NumberFormat = NumberFormat.getIntegerInstance(Locale("es", "CO"))
    private val uuidRegex = Regex("^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_quick_credit_widget)

        val backdrop = findViewById<FrameLayout>(R.id.dialog_backdrop)
        val emptyContainer = findViewById<LinearLayout>(R.id.empty_state_container)
        val formContainer = findViewById<LinearLayout>(R.id.form_container)

        backdrop.setOnClickListener {
            if (!isSubmitting) finish()
        }

        customers = loadCustomers()

        if (customers.isEmpty()) {
            emptyContainer.visibility = View.VISIBLE
            formContainer.visibility = View.GONE

            findViewById<Button>(R.id.btn_empty_close).setOnClickListener { finish() }
            findViewById<Button>(R.id.btn_open_app).setOnClickListener {
                val launch = packageManager.getLaunchIntentForPackage(packageName)
                if (launch != null) {
                    launch.flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
                    startActivity(launch)
                }
                finish()
            }
            return
        }

        emptyContainer.visibility = View.GONE
        formContainer.visibility = View.VISIBLE

        val btnPickCustomer = findViewById<TextView>(R.id.btn_pick_customer)
        val tvBalance = findViewById<TextView>(R.id.tv_customer_balance)
        val etAmount = findViewById<EditText>(R.id.et_amount)
        val etConcept = findViewById<EditText>(R.id.et_concept)
        val tvError = findViewById<TextView>(R.id.tv_error)
        val btnCancel = findViewById<Button>(R.id.btn_cancel)
        val btnSubmit = findViewById<Button>(R.id.btn_submit)

        btnPickCustomer.setOnClickListener {
            if (isSubmitting) return@setOnClickListener
            showCustomerPickerDialog { picked ->
                selectedCustomer = picked
                btnPickCustomer.text = picked.name
                btnPickCustomer.setTextColor(0xFF0F172A.toInt())
                tvBalance.text = "Saldo actual: $ ${copFormat.format(picked.balance)}"
                tvBalance.visibility = View.VISIBLE
                tvError.visibility = View.GONE
            }
        }

        // Formato automático de miles en el valor
        etAmount.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}
            override fun afterTextChanged(s: Editable?) {
                if (isFormattingAmount) return
                isFormattingAmount = true
                val digits = s?.toString()?.replace(Regex("[^0-9]"), "") ?: ""
                if (digits.isEmpty()) {
                    etAmount.setText("")
                } else {
                    val value = digits.toLongOrNull() ?: 0L
                    val formatted = if (value > 0) copFormat.format(value) else ""
                    etAmount.setText(formatted)
                    etAmount.setSelection(formatted.length)
                }
                tvError.visibility = View.GONE
                isFormattingAmount = false
            }
        })

        fun addQuickAmount(delta: Long) {
            if (isSubmitting) return
            val current = etAmount.text.toString().replace(Regex("[^0-9]"), "").toLongOrNull() ?: 0L
            val next = current + delta
            isFormattingAmount = true
            val formatted = copFormat.format(next)
            etAmount.setText(formatted)
            etAmount.setSelection(formatted.length)
            tvError.visibility = View.GONE
            isFormattingAmount = false
        }

        findViewById<TextView>(R.id.chip_5k).setOnClickListener { addQuickAmount(5000L) }
        findViewById<TextView>(R.id.chip_10k).setOnClickListener { addQuickAmount(10000L) }
        findViewById<TextView>(R.id.chip_20k).setOnClickListener { addQuickAmount(20000L) }

        btnCancel.setOnClickListener {
            if (!isSubmitting) finish()
        }

        btnSubmit.setOnClickListener {
            if (isSubmitting) return@setOnClickListener

            val customer = selectedCustomer
            val amountVal = etAmount.text.toString().replace(Regex("[^0-9]"), "").toLongOrNull() ?: 0L
            val conceptText = etConcept.text.toString().trim().ifEmpty { "Fiado rápido" }

            if (customer == null) {
                tvError.text = "Selecciona un cliente de la lista."
                tvError.visibility = View.VISIBLE
                return@setOnClickListener
            }

            if (amountVal <= 0L) {
                tvError.text = "Ingresa un valor mayor a cero."
                tvError.visibility = View.VISIBLE
                return@setOnClickListener
            }

            isSubmitting = true
            tvError.visibility = View.GONE
            btnSubmit.isEnabled = false
            btnCancel.isEnabled = false
            btnSubmit.text = "Guardando…"

            Thread {
                val result = submitCreditDirectly(customer, amountVal, conceptText)
                runOnUiThread {
                    if (result.success) {
                        Toast.makeText(
                            applicationContext,
                            result.message,
                            Toast.LENGTH_LONG
                        ).show()
                        finish()
                    } else {
                        isSubmitting = false
                        btnSubmit.isEnabled = true
                        btnCancel.isEnabled = true
                        btnSubmit.text = "Registrar fiado"
                        tvError.text = result.message
                        tvError.visibility = View.VISIBLE
                    }
                }
            }.start()
        }
    }

    private data class SubmitResult(val success: Boolean, val message: String)

    private fun submitCreditDirectly(
        customer: WidgetCustomer,
        amount: Long,
        concept: String
    ): SubmitResult {
        val prefs = getSharedPreferences(QuickCreditWidget.PREFS_NAME, Context.MODE_PRIVATE)
        val supabaseUrl = prefs.getString(QuickCreditWidget.KEY_SUPABASE_URL, "") ?: ""
        val anonKey = prefs.getString(QuickCreditWidget.KEY_SUPABASE_ANON_KEY, "") ?: ""
        var accessToken = prefs.getString(QuickCreditWidget.KEY_ACCESS_TOKEN, "") ?: ""
        var refreshToken = prefs.getString(QuickCreditWidget.KEY_REFRESH_TOKEN, "") ?: ""
        val userId = prefs.getString(QuickCreditWidget.KEY_USER_ID, "") ?: ""
        val storeId = prefs.getString(QuickCreditWidget.KEY_STORE_ID, "") ?: ""

        // Si el cliente aún no tiene UUID del servidor o falta sesión sincronizada, encolar para la app
        if (
            !uuidRegex.matches(customer.id) ||
            supabaseUrl.isBlank() ||
            anonKey.isBlank() ||
            accessToken.isBlank() ||
            userId.isBlank() ||
            storeId.isBlank()
        ) {
            queuePendingCredit(customer.id, amount, concept)
            QuickCreditWidget.incrementCustomerBalance(applicationContext, customer.id, amount)
            return SubmitResult(
                true,
                "Fiado guardado ($ ${copFormat.format(amount)}). Se sincronizará al abrir Tenderito."
            )
        }

        val payload = JSONObject().apply {
            put("store_id", storeId)
            put("customer_id", customer.id)
            put("created_by", userId)
            put("concept", concept)
            put("amount", amount)
            put("status", "pending")
        }.toString()

        return try {
            var response = postJson(
                url = "$supabaseUrl/rest/v1/credits",
                anonKey = anonKey,
                accessToken = accessToken,
                body = payload,
                prefer = "return=representation"
            )

            // Si el token expiró (401), intentar refrescar automáticamente con refresh_token
            if (response.code == 401 && refreshToken.isNotBlank()) {
                val refreshed = refreshAccessToken(supabaseUrl, anonKey, refreshToken)
                if (refreshed != null) {
                    accessToken = refreshed.first
                    refreshToken = refreshed.second
                    prefs.edit()
                        .putString(QuickCreditWidget.KEY_ACCESS_TOKEN, accessToken)
                        .putString(QuickCreditWidget.KEY_REFRESH_TOKEN, refreshToken)
                        .apply()

                    response = postJson(
                        url = "$supabaseUrl/rest/v1/credits",
                        anonKey = anonKey,
                        accessToken = accessToken,
                        body = payload,
                        prefer = "return=representation"
                    )
                }
            }

            if (response.code in 200..299) {
                val movementId = try {
                    val arr = JSONArray(response.body)
                    arr.optJSONObject(0)?.optString("id", "") ?: ""
                } catch (_: Exception) {
                    ""
                }

                QuickCreditWidget.incrementCustomerBalance(applicationContext, customer.id, amount)

                // Notificación push en segundo plano (no bloquea ni falla el registro)
                sendPushNotificationAsync(
                    supabaseUrl = supabaseUrl,
                    anonKey = anonKey,
                    accessToken = accessToken,
                    storeId = storeId,
                    customerId = customer.id,
                    amount = amount,
                    concept = concept,
                    movementId = movementId
                )

                SubmitResult(
                    true,
                    "Fiado registrado: $ ${copFormat.format(amount)} a ${customer.name}"
                )
            } else {
                val errMsg = try {
                    val obj = JSONObject(response.body)
                    obj.optString("message")
                        .ifBlank { obj.optString("error_description") }
                        .ifBlank { obj.optString("error") }
                } catch (_: Exception) {
                    ""
                }

                if (response.code == 401) {
                    SubmitResult(
                        false,
                        "Tu sesión expiró. Abre Tenderito para actualizarla e intenta de nuevo."
                    )
                } else {
                    SubmitResult(
                        false,
                        errMsg.ifBlank { "No se pudo registrar el fiado (error ${response.code})." }
                    )
                }
            }
        } catch (_: IOException) {
            // Sin internet: guardar en cola local para sincronizar al abrir la app
            queuePendingCredit(customer.id, amount, concept)
            QuickCreditWidget.incrementCustomerBalance(applicationContext, customer.id, amount)
            SubmitResult(
                true,
                "Guardado sin internet ($ ${copFormat.format(amount)}). Se sincronizará al abrir Tenderito."
            )
        } catch (e: Exception) {
            SubmitResult(false, e.message ?: "Error al registrar el fiado.")
        }
    }

    private data class HttpResult(val code: Int, val body: String)

    private fun postJson(
        url: String,
        anonKey: String,
        accessToken: String?,
        body: String,
        prefer: String? = null
    ): HttpResult {
        val conn = (URL(url).openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            connectTimeout = 8000
            readTimeout = 10000
            doOutput = true
            setRequestProperty("apikey", anonKey)
            setRequestProperty("Content-Type", "application/json")
            if (!accessToken.isNullOrBlank()) {
                setRequestProperty("Authorization", "Bearer $accessToken")
            }
            if (!prefer.isNullOrBlank()) {
                setRequestProperty("Prefer", prefer)
            }
        }
        try {
            conn.outputStream.use { os ->
                os.write(body.toByteArray(Charsets.UTF_8))
            }
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val text = stream?.bufferedReader()?.use { it.readText() } ?: ""
            return HttpResult(code, text)
        } finally {
            conn.disconnect()
        }
    }

    private fun refreshAccessToken(
        supabaseUrl: String,
        anonKey: String,
        refreshToken: String
    ): Pair<String, String>? {
        return try {
            val body = JSONObject().put("refresh_token", refreshToken).toString()
            val res = postJson(
                url = "$supabaseUrl/auth/v1/token?grant_type=refresh_token",
                anonKey = anonKey,
                accessToken = null,
                body = body
            )
            if (res.code in 200..299) {
                val obj = JSONObject(res.body)
                val newAccess = obj.optString("access_token", "")
                val newRefresh = obj.optString("refresh_token", refreshToken)
                if (newAccess.isNotBlank()) Pair(newAccess, newRefresh) else null
            } else {
                null
            }
        } catch (_: Exception) {
            null
        }
    }

    private fun sendPushNotificationAsync(
        supabaseUrl: String,
        anonKey: String,
        accessToken: String,
        storeId: String,
        customerId: String,
        amount: Long,
        concept: String,
        movementId: String
    ) {
        Thread {
            try {
                val raw = JSONObject().apply {
                    put("eventType", "credit")
                    put("type", "credit")
                    put("table", "credits")
                    put("status", "active")
                    put("customerId", customerId)
                    put("customer_id", customerId)
                    put("storeId", storeId)
                    put("store_id", storeId)
                    put("amount", amount)
                    put("concept", concept)
                    if (movementId.isNotBlank()) put("movementId", movementId)
                    put(
                        "record",
                        JSONObject().apply {
                            if (movementId.isNotBlank()) put("id", movementId)
                            put("customer_id", customerId)
                            put("store_id", storeId)
                            put("amount", amount)
                            put("concept", concept)
                            put("status", "pending")
                        }
                    )
                }
                val payload = JSONObject().apply {
                    put("body", raw)
                    val keys = raw.keys()
                    while (keys.hasNext()) {
                        val k = keys.next()
                        put(k, raw.get(k))
                    }
                }.toString()

                postJson(
                    url = "$supabaseUrl/functions/v1/push-notification",
                    anonKey = anonKey,
                    accessToken = accessToken,
                    body = payload
                )
            } catch (_: Exception) {}
        }.start()
    }

    private fun queuePendingCredit(customerId: String, amount: Long, concept: String) {
        try {
            val prefs = getSharedPreferences(QuickCreditWidget.PREFS_NAME, Context.MODE_PRIVATE)
            val raw = prefs.getString(QuickCreditWidget.KEY_PENDING_CREDITS_JSON, "[]") ?: "[]"
            val arr = try {
                JSONArray(raw)
            } catch (_: Exception) {
                JSONArray()
            }
            arr.put(
                JSONObject().apply {
                    put("customer_id", customerId)
                    put("amount", amount)
                    put("concept", concept)
                    put("created_at", System.currentTimeMillis())
                }
            )
            prefs.edit().putString(QuickCreditWidget.KEY_PENDING_CREDITS_JSON, arr.toString()).apply()
        } catch (_: Exception) {}
    }

    private fun loadCustomers(): List<WidgetCustomer> {
        val prefs = getSharedPreferences(QuickCreditWidget.PREFS_NAME, Context.MODE_PRIVATE)
        val raw = prefs.getString(QuickCreditWidget.KEY_CUSTOMERS_JSON, null) ?: return emptyList()
        return try {
            val arr = JSONArray(raw)
            val list = mutableListOf<WidgetCustomer>()
            for (i in 0 until arr.length()) {
                val obj = arr.optJSONObject(i) ?: continue
                val id = obj.optString("id", "").trim()
                val name = obj.optString("name", "").trim()
                val balance = obj.optLong("balance", 0L)
                if (id.isNotEmpty() && name.isNotEmpty()) {
                    list.add(WidgetCustomer(id = id, name = name, balance = balance))
                }
            }
            list
        } catch (_: Exception) {
            emptyList()
        }
    }

    private fun showCustomerPickerDialog(onSelect: (WidgetCustomer) -> Unit) {
        val container = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            val pad = (16 * resources.displayMetrics.density).toInt()
            setPadding(pad, pad / 2, pad, 0)
        }

        val searchInput = EditText(this).apply {
            hint = "Buscar cliente…"
            isSingleLine = true
            setBackgroundResource(R.drawable.widget_dialog_input_bg)
            val padH = (12 * resources.displayMetrics.density).toInt()
            val padV = (10 * resources.displayMetrics.density).toInt()
            setPadding(padH, padV, padH, padV)
        }

        val listView = ListView(this).apply {
            val lp = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                (300 * resources.displayMetrics.density).toInt()
            )
            lp.topMargin = (10 * resources.displayMetrics.density).toInt()
            layoutParams = lp
        }

        var filtered = customers.toMutableList()
        val adapter = ArrayAdapter(
            this,
            android.R.layout.simple_list_item_1,
            filtered.map { formatCustomerRow(it) }.toMutableList()
        )
        listView.adapter = adapter

        val dialog = AlertDialog.Builder(this)
            .setTitle("Elige un cliente")
            .setView(container)
            .setNegativeButton("Cerrar", null)
            .create()

        searchInput.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}
            override fun afterTextChanged(s: Editable?) {
                val q = s?.toString()?.trim()?.lowercase(Locale.getDefault()) ?: ""
                filtered = if (q.isEmpty()) {
                    customers.toMutableList()
                } else {
                    customers.filter { it.name.lowercase(Locale.getDefault()).contains(q) }.toMutableList()
                }
                adapter.clear()
                adapter.addAll(filtered.map { formatCustomerRow(it) })
                adapter.notifyDataSetChanged()
            }
        })

        listView.setOnItemClickListener { _, _, position, _ ->
            val picked = filtered.getOrNull(position)
            if (picked != null) {
                onSelect(picked)
            }
            dialog.dismiss()
        }

        container.addView(searchInput)
        container.addView(listView)
        dialog.show()
    }

    private fun formatCustomerRow(customer: WidgetCustomer): String {
        return if (customer.balance > 0) {
            "${customer.name}  ·  $ ${copFormat.format(customer.balance)}"
        } else {
            customer.name
        }
    }
}

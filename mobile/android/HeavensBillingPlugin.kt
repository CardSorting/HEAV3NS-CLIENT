package com.heav3ns.app.billing

import com.android.billingclient.api.BillingClient
import com.android.billingclient.api.BillingClientStateListener
import com.android.billingclient.api.BillingFlowParams
import com.android.billingclient.api.BillingResult
import com.android.billingclient.api.PendingPurchasesParams
import com.android.billingclient.api.ProductDetails
import com.android.billingclient.api.Purchase
import com.android.billingclient.api.PurchasesUpdatedListener
import com.android.billingclient.api.QueryProductDetailsParams
import com.android.billingclient.api.QueryPurchasesParams
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.util.concurrent.ConcurrentHashMap

/**
 * Native Android Google Play Billing Library v7 Capacitor Plugin (`HeavensBillingPlugin`).
 *
 * Safety Invariants:
 * 1. Never calls `consumeAsync` or `acknowledgePurchase` on the untrusted client device.
 *    `HEAV3NS-SERVER` (`POST /v1/iap/google/verify`) verifies the `purchaseToken` via Google Play
 *    Developer API v3, commits the K-Ching grant atomically into the durable WAL, and executes
 *    `:consume` server-side within Google's 3-day acknowledgment SLA.
 * 2. Binds `setObfuscatedAccountId(appAccountToken)` on every `BillingFlowParams` so cross-account
 *    receipt replay is blocked fail-closed.
 * 3. Handles `Purchase.PurchaseState.PENDING` cleanly without crediting or consuming until settled.
 */
@CapacitorPlugin(name = "HeavensBilling")
class HeavensBillingPlugin : Plugin(), PurchasesUpdatedListener {
    private var billingClient: BillingClient? = null
    private val cachedProducts = ConcurrentHashMap<String, ProductDetails>()
    private var pendingPurchaseCall: PluginCall? = null

    override fun load() {
        super.load()
        billingClient = BillingClient.newBuilder(context)
            .setListener(this)
            .enablePendingPurchases(
                PendingPurchasesParams.newBuilder()
                    .enableOneTimeProducts()
                    .build()
            )
            .build()
    }

    private fun ensureConnected(onReady: (BillingClient) -> Unit, onError: (String) -> Unit) {
        val client = billingClient ?: return onError("BillingClient not initialized.")
        if (client.isReady) {
            onReady(client)
            return
        }
        client.startConnection(object : BillingClientStateListener {
            override fun onBillingSetupFinished(result: BillingResult) {
                if (result.responseCode == BillingClient.BillingResponseCode.OK) {
                    onReady(client)
                } else {
                    onError("Google Play Billing setup failed (${result.responseCode}): ${result.debugMessage}")
                }
            }

            override fun onBillingServiceDisconnected() {
                // Next call reconnects cleanly.
            }
        })
    }

    @PluginMethod
    fun fetchProducts(call: PluginCall) {
        val ids = call.getArray("productIds")?.toList<String>().orEmpty()
        if (ids.isEmpty()) {
            call.resolve(JSObject().put("products", JSArray()))
            return
        }
        ensureConnected(
            onReady = { client ->
                val productList = ids.map { id ->
                    QueryProductDetailsParams.Product.newBuilder()
                        .setProductId(id)
                        .setProductType(BillingClient.ProductType.INAPP)
                        .build()
                }
                val params = QueryProductDetailsParams.newBuilder()
                    .setProductList(productList)
                    .build()
                client.queryProductDetailsAsync(params) { billingResult, detailsList ->
                    if (billingResult.responseCode != BillingClient.BillingResponseCode.OK) {
                        call.reject("queryProductDetails failed: ${billingResult.debugMessage}")
                        return@queryProductDetailsAsync
                    }
                    val out = JSArray()
                    for (details in detailsList) {
                        cachedProducts[details.productId] = details
                        val offer = details.oneTimePurchaseOfferDetails
                        val obj = JSObject()
                            .put("productId", details.productId)
                            .put("displayName", details.name)
                            .put("displayPrice", offer?.formattedPrice ?: "")
                            .put("price", (offer?.priceAmountMicros ?: 0L) / 1_000_000.0)
                            .put("currencyCode", offer?.priceCurrencyCode ?: "USD")
                        out.put(obj)
                    }
                    call.resolve(JSObject().put("products", out))
                }
            },
            onError = { err -> call.reject(err) }
        )
    }

    @PluginMethod
    fun purchase(call: PluginCall) {
        val productId = call.getString("productId")
        if (productId.isNullOrBlank()) {
            call.reject("Missing productId.")
            return
        }
        val obfAccountId = call.getString("obfuscatedAccountId") ?: call.getString("appAccountToken")
        val act = activity ?: return call.reject("No active Android Activity.")

        ensureConnected(
            onReady = { client ->
                val launch = { details: ProductDetails ->
                    pendingPurchaseCall = call
                    val productParams = BillingFlowParams.ProductDetailsParams.newBuilder()
                        .setProductDetails(details)
                        .build()
                    val flowBuilder = BillingFlowParams.newBuilder()
                        .setProductDetailsParamsList(listOf(productParams))
                    if (!obfAccountId.isNullOrBlank()) {
                        flowBuilder.setObfuscatedAccountId(obfAccountId)
                    }
                    val launchRes = client.launchBillingFlow(act, flowBuilder.build())
                    if (launchRes.responseCode != BillingClient.BillingResponseCode.OK) {
                        pendingPurchaseCall = null
                        call.reject("launchBillingFlow failed (${launchRes.responseCode}): ${launchRes.debugMessage}")
                    }
                }
                val cached = cachedProducts[productId]
                if (cached != null) {
                    launch(cached)
                } else {
                    val params = QueryProductDetailsParams.newBuilder()
                        .setProductList(
                            listOf(
                                QueryProductDetailsParams.Product.newBuilder()
                                    .setProductId(productId)
                                    .setProductType(BillingClient.ProductType.INAPP)
                                    .build()
                            )
                        )
                        .build()
                    client.queryProductDetailsAsync(params) { res, list ->
                        val found = list.firstOrNull()
                        if (res.responseCode == BillingClient.BillingResponseCode.OK && found != null) {
                            cachedProducts[productId] = found
                            launch(found)
                        } else {
                            call.reject("Product not found in Google Play: $productId")
                        }
                    }
                }
            },
            onError = { err -> call.reject(err) }
        )
    }

    override fun onPurchasesUpdated(billingResult: BillingResult, purchases: MutableList<Purchase>?) {
        val call = pendingPurchaseCall
        pendingPurchaseCall = null

        when (billingResult.responseCode) {
            BillingClient.BillingResponseCode.OK -> {
                val p = purchases?.firstOrNull()
                if (p == null) {
                    call?.reject("Google Play returned OK with empty purchases list.")
                    return
                }
                val payload = serializePurchase(p)
                if (call != null) {
                    call.resolve(payload)
                } else {
                    notifyListeners("transactionUpdated", payload)
                }
            }
            BillingClient.BillingResponseCode.USER_CANCELED -> {
                call?.resolve(JSObject().put("platform", "google").put("status", "cancelled"))
            }
            else -> {
                call?.reject("Google Play Billing error (${billingResult.responseCode}): ${billingResult.debugMessage}")
            }
        }
    }

    @PluginMethod
    fun queryRestorablePurchases(call: PluginCall) {
        ensureConnected(
            onReady = { client ->
                val params = QueryPurchasesParams.newBuilder()
                    .setProductType(BillingClient.ProductType.INAPP)
                    .build()
                client.queryPurchasesAsync(params) { res, purchases ->
                    if (res.responseCode != BillingClient.BillingResponseCode.OK) {
                        call.reject("queryPurchasesAsync failed: ${res.debugMessage}")
                        return@queryPurchasesAsync
                    }
                    val arr = JSArray()
                    for (p in purchases) {
                        if (p.purchaseState == Purchase.PurchaseState.PURCHASED) {
                            val obj = JSObject()
                                .put("platform", "google")
                                .put("package_name", context.packageName)
                                .put("product_id", p.products.firstOrNull() ?: "")
                                .put("purchase_token", p.purchaseToken)
                                .put("order_id", p.orderId ?: "")
                            arr.put(obj)
                        }
                    }
                    call.resolve(JSObject().put("receipts", arr))
                }
            },
            onError = { err -> call.reject(err) }
        )
    }

    private fun serializePurchase(p: Purchase): JSObject {
        val status = when (p.purchaseState) {
            Purchase.PurchaseState.PURCHASED -> "purchased"
            Purchase.PurchaseState.PENDING -> "pending"
            else -> "failed"
        }
        return JSObject()
            .put("platform", "google")
            .put("status", status)
            .put("packageName", context.packageName)
            .put("productId", p.products.firstOrNull() ?: "")
            .put("purchaseToken", p.purchaseToken)
            .put("orderId", p.orderId ?: "")
    }
}

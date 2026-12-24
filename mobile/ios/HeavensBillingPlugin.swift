import Foundation
import StoreKit
import Capacitor

/// Native iOS StoreKit 2 Capacitor Plugin for HEAV3NS (`HeavensBillingPlugin`).
///
/// Safety Invariants:
/// 1. `purchase()` NEVER calls `transaction.finish()`. It returns `verificationResult.jwsRepresentation`
///    to the TypeScript `PlatformBillingBridge`, which verifies and settles it atomically on
///    `HEAV3NS-SERVER` (`POST /v1/iap/apple/verify`) and ONLY calls `finishTransaction()` after `200 OK`
///    with `finish_allowed: true`.
/// 2. `load()` spawns a detached `Transaction.updates` task so interrupted purchases, Ask-to-Buy
///    approvals, and external renewals are delivered automatically to the server on launch.
/// 3. `queryRestorablePurchases()` enumerates `Transaction.unfinished` and `Transaction.currentEntitlements`
///    for Apple App Store Guideline 3.1.1 Restore Purchases compliance.
@available(iOS 15.0, *)
@objc(HeavensBillingPlugin)
public class HeavensBillingPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "HeavensBillingPlugin"
    public let jsName = "HeavensBilling"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "fetchProducts", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "purchase", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "finishTransaction", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "queryRestorablePurchases", returnType: CAPPluginReturnPromise),
    ]

    private var updatesTask: Task<Void, Never>?

    public override func load() {
        super.load()
        updatesTask = Task.detached(priority: .background) { [weak self] in
            for await verification in Transaction.updates {
                guard let self else { break }
                if let payload = self.serializeVerification(verification) {
                    self.notifyListeners("transactionUpdated", data: payload)
                }
            }
        }
    }

    deinit {
        updatesTask?.cancel()
    }

    @objc func fetchProducts(_ call: CAPPluginCall) {
        let productIds = call.getArray("productIds", String.self) ?? []
        guard !productIds.isEmpty else {
            call.resolve(["products": []])
            return
        }
        Task {
            do {
                let storeProducts = try await Product.products(for: Set(productIds))
                let serialized: [[String: Any]] = storeProducts.map { product in
                    [
                        "productId": product.id,
                        "displayName": product.displayName,
                        "displayPrice": product.displayPrice,
                        "price": NSDecimalNumber(decimal: product.price).doubleValue,
                        "currencyCode": product.priceFormatStyle.currencyCode,
                    ]
                }
                call.resolve(["products": serialized])
            } catch {
                call.reject("Failed to query StoreKit 2 products: \(error.localizedDescription)")
            }
        }
    }

    @objc func purchase(_ call: CAPPluginCall) {
        guard let productId = call.getString("productId"), !productId.isEmpty else {
            call.reject("Missing productId.")
            return
        }
        let accountTokenStr = call.getString("appAccountToken")

        Task {
            do {
                let products = try await Product.products(for: [productId])
                guard let product = products.first else {
                    call.reject("Unknown App Store product: \(productId)")
                    return
                }
                var options: Set<Product.PurchaseOption> = []
                if let tokenStr = accountTokenStr, let uuid = UUID(uuidString: tokenStr) {
                    options.insert(.appAccountToken(uuid))
                }
                let result = try await product.purchase(options: options)
                switch result {
                case .success(let verification):
                    guard let payload = self.serializeVerification(verification) else {
                        call.reject("Apple StoreKit 2 transaction verification failed on device.")
                        return
                    }
                    // Intentionally DO NOT finish transaction here — server WAL finality precedes finish!
                    call.resolve(payload)
                case .userCancelled:
                    call.resolve(["platform": "apple", "status": "cancelled", "productId": productId])
                case .pending:
                    call.resolve([
                        "platform": "apple",
                        "status": "pending",
                        "productId": productId,
                    ])
                @unknown default:
                    call.reject("Unexpected StoreKit 2 purchase outcome.")
                }
            } catch {
                call.reject("StoreKit 2 purchase failed: \(error.localizedDescription)")
            }
        }
    }

    @objc func finishTransaction(_ call: CAPPluginCall) {
        guard let txIdStr = call.getString("transactionId"), let txId = UInt64(txIdStr) else {
            call.reject("Invalid transactionId.")
            return
        }
        Task {
            for await verification in Transaction.unfinished {
                if case .verified(let tx) = verification, tx.id == txId {
                    await tx.finish()
                    call.resolve(["finished": true, "transactionId": txIdStr])
                    return
                }
            }
            call.resolve(["finished": false, "transactionId": txIdStr])
        }
    }

    @objc func queryRestorablePurchases(_ call: CAPPluginCall) {
        Task {
            var receipts: [[String: Any]] = []
            var seenIds = Set<UInt64>()

            for await verification in Transaction.unfinished {
                if case .verified(let tx) = verification, seenIds.insert(tx.id).inserted {
                    receipts.append([
                        "platform": "apple",
                        "signed_transaction_info": verification.jwsRepresentation,
                    ])
                }
            }
            for await verification in Transaction.currentEntitlements {
                if case .verified(let tx) = verification, seenIds.insert(tx.id).inserted {
                    receipts.append([
                        "platform": "apple",
                        "signed_transaction_info": verification.jwsRepresentation,
                    ])
                }
            }
            call.resolve(["receipts": receipts])
        }
    }

    private func serializeVerification(_ verification: VerificationResult<Transaction>) -> [String: Any]? {
        switch verification {
        case .verified(let tx):
            let envRaw: String
            if #available(iOS 16.0, *) {
                envRaw = tx.environment.rawValue
            } else {
                envRaw = tx.environmentStringRepresentation
            }
            return [
                "platform": "apple",
                "status": "purchased",
                "productId": tx.productID,
                "transactionId": String(tx.id),
                "originalTransactionId": String(tx.originalID),
                "signedTransactionInfo": verification.jwsRepresentation,
                "environment": envRaw,
            ]
        case .unverified:
            return nil
        }
    }
}

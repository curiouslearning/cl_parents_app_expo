import ExpoModulesCore
import StoreKit

// Thin bridge over Apple's SKAdNetwork conversion-value API. The app uses
// this for privacy-preserving install attribution: SKAdNetwork postbacks are
// aggregated and carry NO device identifier, which is why it replaces
// IDFA-based tracking entirely (the app never requests ATT and never
// collects the IDFA).
public class SkanModule: Module {
  public func definition() -> ModuleDefinition {
    Name("Skan")

    // Update the SKAdNetwork postback conversion value.
    //  - fine: 0...63 fine-grained conversion value
    //  - coarse: "low" | "medium" | "high" (iOS 16.1+ only; ignored below)
    //  - lockWindow: finalize the current postback window early (iOS 16.1+)
    // Resolves to true when an update API was invoked, false when the OS is
    // too old to support any conversion-value API.
    AsyncFunction("updateConversionValue") { (fine: Int, coarse: String, lockWindow: Bool, promise: Promise) in
      if #available(iOS 16.1, *) {
        let coarseValue: SKAdNetwork.CoarseConversionValue
        switch coarse {
        case "high": coarseValue = .high
        case "medium": coarseValue = .medium
        default: coarseValue = .low
        }
        SKAdNetwork.updatePostbackConversionValue(fine, coarseValue: coarseValue, lockWindow: lockWindow) { error in
          if let error = error {
            promise.reject("ERR_SKAN_UPDATE", error.localizedDescription)
          } else {
            promise.resolve(true)
          }
        }
      } else if #available(iOS 15.4, *) {
        SKAdNetwork.updatePostbackConversionValue(fine) { error in
          if let error = error {
            promise.reject("ERR_SKAN_UPDATE", error.localizedDescription)
          } else {
            promise.resolve(true)
          }
        }
      } else {
        SKAdNetwork.updateConversionValue(fine)
        promise.resolve(true)
      }
    }
  }
}

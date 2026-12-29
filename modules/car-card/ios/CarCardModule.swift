import ActivityKit
import ExpoModulesCore

struct CardRecord: Record {
  @Field var car: String = ""
  @Field var coolant: Int?
  @Field var fuel: Int?
  @Field var volts: Double?
  @Field var codes: Int?
  @Field var warning: Bool = false
}

public class CarCardModule: Module {
  /// After this long without news the card says so.
  private static let fresh: TimeInterval = 90

  public func definition() -> ModuleDefinition {
    Name("CarCard")

    /// Updates the card, or puts it up. iOS allows the latter only while the app is open. False when there is no card.
    AsyncFunction("show") { (r: CardRecord) async -> Bool in
      let state = CarAttributes.ContentState(car: r.car, coolant: r.coolant, fuel: r.fuel, volts: r.volts, codes: r.codes, warning: r.warning)
      let content = ActivityContent(state: state, staleDate: Date().addingTimeInterval(Self.fresh))
      if let card = Activity<CarAttributes>.activities.first(where: { $0.activityState == .active || $0.activityState == .stale }) {
        await card.update(content)
        return true
      }
      guard ActivityAuthorizationInfo().areActivitiesEnabled else { return false }
      return (try? Activity.request(attributes: CarAttributes(), content: content, pushType: nil)) != nil
    }

    AsyncFunction("hide") { () async in
      for card in Activity<CarAttributes>.activities {
        await card.end(nil, dismissalPolicy: .immediate)
      }
    }
  }
}

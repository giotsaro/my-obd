import ActivityKit

/// What the card shows. The plugin compiles this file into the card as well: iOS matches the two by this type's name.
struct CarAttributes: ActivityAttributes {
  struct ContentState: Codable, Hashable {
    var car: String
    var coolant: Int?
    var fuel: Int?
    var volts: Double?
    var codes: Int?
    /// The battery or the fuel is low.
    var warning: Bool
  }
}

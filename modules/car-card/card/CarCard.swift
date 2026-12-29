import ActivityKit
import SwiftUI
import WidgetKit

typealias Car = ActivityViewContext<CarAttributes>

@main
struct Cards: WidgetBundle {
  var body: some Widget { CarCard() }
}

struct CarCard: Widget {
  var body: some WidgetConfiguration {
    let card = ActivityConfiguration(for: CarAttributes.self) { car in
      Banner(car: car)
        .activityBackgroundTint(Color(red: 0.055, green: 0.067, blue: 0.086))
        .activitySystemActionForegroundColor(.white)
    } dynamicIsland: { car in
      DynamicIsland {
        DynamicIslandExpandedRegion(.bottom) { Wide(car: car) }
      } compactLeading: {
        Sign(car: car)
      } compactTrailing: {
        Text(car.state.coolant.map { "\($0)°" } ?? "–").monospacedDigit()
      } minimal: {
        Sign(car: car)
      }
    }
    if #available(iOS 18.0, *) {
      // The small one is what CarPlay (iOS 26) and Apple Watch show.
      return card.supplementalActivityFamilies([.small])
    } else {
      return card
    }
  }
}

struct Banner: View {
  let car: Car
  var body: some View {
    if #available(iOS 18.0, *) { ByFamily(car: car) } else { Wide(car: car).padding() }
  }
}

@available(iOS 18.0, *)
struct ByFamily: View {
  @Environment(\.activityFamily) var family
  let car: Car
  var body: some View {
    if family == .small { Small(car: car) } else { Wide(car: car).padding() }
  }
}

extension Car {
  var hasCodes: Bool { (state.codes ?? 0) > 0 }
  var status: (text: String, color: Color) {
    if isStale { return ("კავშირი არ არის", .gray) }
    if hasCodes { return ("კოდები: \(state.codes!)", .red) }
    if state.warning { return ("ყურადღება", .orange) }
    return state.codes == nil ? ("დაკავშირებულია", .green) : ("კოდები არ არის", .green)
  }
}

struct Sign: View {
  let car: Car
  var body: some View {
    Image(systemName: car.hasCodes ? "exclamationmark.triangle.fill" : "car.fill").foregroundStyle(car.status.color)
  }
}

struct Values: View {
  let car: Car
  var body: some View {
    HStack {
      value("thermometer.medium", car.state.coolant.map { "\($0)°C" })
      Spacer(minLength: 4)
      value("fuelpump.fill", car.state.fuel.map { "\($0)%" })
      Spacer(minLength: 4)
      value("minus.plus.batteryblock.fill", car.state.volts.map { String(format: "%.1f V", $0) })
    }
    .opacity(car.isStale ? 0.5 : 1)
  }

  private func value(_ icon: String, _ text: String?) -> some View {
    HStack(spacing: 3) {
      Image(systemName: icon).foregroundStyle(.secondary).imageScale(.small)
      Text(text ?? "–").fontWeight(.semibold).monospacedDigit().lineLimit(1).minimumScaleFactor(0.6)
    }
  }
}

struct Wide: View {
  let car: Car
  var body: some View {
    VStack(alignment: .leading, spacing: 10) {
      HStack {
        Sign(car: car)
        Text(car.state.car).fontWeight(.semibold).lineLimit(1)
        Spacer()
        Text(car.status.text).font(.subheadline).foregroundStyle(car.status.color)
      }
      Values(car: car).font(.title3)
    }
    .foregroundStyle(.white)
  }
}

struct Small: View {
  let car: Car
  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      HStack(spacing: 4) {
        Sign(car: car)
        Text(car.status.text).fontWeight(.semibold).foregroundStyle(car.status.color).lineLimit(1).minimumScaleFactor(0.6)
      }
      Values(car: car).font(.footnote)
    }
    .padding(8)
    .foregroundStyle(.white)
  }
}

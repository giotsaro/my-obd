#!/bin/bash
# Builds the app for a simulator and runs it against made-up adapters and a made-up site. Only for a build service's Mac.
# Screenshots end up in out/. The last lines say what went wrong: only those reach GitHub from Codemagic.
set -uo pipefail
[ -n "${CI:-}" ] || { echo "Only for a build service."; exit 1; }
cd "$(dirname "$0")/.." || exit 1
stop() { echo "===== FAILED: $1 ====="; exit 1; }
trap 'kill $(jobs -p) 2>/dev/null' EXIT

npx expo prebuild --platform ios > prebuild.log 2>&1 || { tail -30 prebuild.log; stop "prebuild"; }
cd ios
WORKSPACE=$(ls -d *.xcworkspace)
xcodebuild -workspace "$WORKSPACE" -scheme "${WORKSPACE%.xcworkspace}" -configuration Release \
  -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' -derivedDataPath build CODE_SIGN_IDENTITY=- 2>&1 |
  tee ../build.log | awk 'NR % 1000 == 0 { print "... " NR; fflush() }' || {
    grep -E "error:|Cycle inside|^The following build commands failed" -A1 ../build.log | sort -u | cut -c1-400 | head -25
    stop "build"
  }
cd ..
echo "Built."

curl -fsSL https://get.maestro.mobile.dev | bash > maestro-install.log 2>&1 || { tail -5 maestro-install.log; stop "installing Maestro"; }
UDID=$(xcrun simctl list devices available -j | jq -r '[.devices | to_entries[] | select(.key | contains("iOS")) | .value[] | select(.name | startswith("iPhone"))][0].udid')
[ "$UDID" != null ] || stop "no simulator"
xcrun simctl boot "$UDID" && xcrun simctl bootstatus "$UDID" > /dev/null || stop "starting the simulator"
xcrun simctl install "$UDID" ios/build/Build/Products/Release-iphonesimulator/*.app || stop "installing the app"
xcrun simctl list devices booted

npx tsx test/adapter-server.ts > adapter-running.log &
npx tsx test/adapter-server.ts 35001 off > adapter.log &
npx tsx test/site-server.ts > site.log &

mkdir -p out
shots() {
  xcrun simctl io booted screenshot last.png > /dev/null 2>&1
  find . \( -path ./node_modules -o -path ./ios -o -path ./out \) -prune -o \( -path '*shots/*.png' -o -name last.png \) -print |
    while read -r f; do sips -Z 1400 "$f" --out "out/$(basename "$f")" > /dev/null; done
}
flow() { # name, then what Maestro needs
  local name=$1; shift
  ~/.maestro/bin/maestro test --debug-output "debug/$name" "$@" > "$name.log" 2>&1 && return 0
  shots
  tail -c 2500 "$name.log"
  # On GitHub this part is shown beside the run.
  tail -c 3000 "$name.log" | sed 's/%/%25/g' | awk '{printf "%s%%0A", $0}' | sed 's/^/::error title=maestro::/'
  echo; stop "$name"
}

flow session .maestro/wifi-session.yaml
echo "Connecting, codes, trips and the site: passed."

# iOS pauses an app after some seconds in the background, so only the last minute counts.
asked() { sleep 40; N=$(wc -l < adapter.log); sleep 60; echo $(( $(wc -l < adapter.log) - N )); }
flow background-on -e WORK=on .maestro/background.yaml
ON=$(asked)
grep -E "live card|LIVE CARD" background-on.log
flow background-off -e WORK=off .maestro/background.yaml
OFF=$(asked)
shots
echo "10 s periods with questions to the car during a minute in the background: with location $ON, without $OFF"
[ "$ON" -ge 5 ] || stop "background"
echo "===== ALL PASSED ====="

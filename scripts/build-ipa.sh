#!/bin/bash
# Builds an unsigned IPA on a build service's Mac. If the CarPlay card breaks the build, builds the app without it.
# It changes the checkout, so it only runs there.
set -uo pipefail
unset SITE_KEY # already built in; must not reach the logs
[ -n "${CI:-}" ] || { echo "Only for a build service."; exit 1; }
cd "$(dirname "$0")/.." || exit 1

build() { # name of the IPA, log
  rm -rf ios Payload
  npx expo prebuild --platform ios || return 1
  local workspace
  workspace=$(cd ios && ls -d *.xcworkspace) || return 1
  # The whole log is long: it goes to a file, and the page only shows that the work goes on.
  (cd ios && xcodebuild -workspace "$workspace" -scheme "${workspace%.xcworkspace}" -configuration Release \
    -sdk iphoneos -derivedDataPath "$PWD/../build" CODE_SIGNING_ALLOWED=NO 2>&1) |
    tee "$2" | awk 'NR % 1000 == 0 { print "... " NR; fflush() }' || return 1
  mkdir Payload && cp -R build/Build/Products/Release-iphoneos/*.app Payload/ && zip -qry "$1" Payload
}

errors() { grep -E "error:|Cycle inside|^The following build commands failed" -A1 "$1" | sort -u | cut -c1-400 | head -25; }

if build my-obd.ipa build-with-card.log; then
  ls Payload/*.app/PlugIns/CarCardExtension.appex/Info.plist && echo "DONE: my-obd.ipa, with the CarPlay card" && exit 0
  echo "The card is missing from the app."
fi
rm -f my-obd.ipa
echo "===== THE BUILD WITH THE CARD FAILED ====="
errors build-with-card.log | tee card-errors.txt
echo "===== BUILDING WITHOUT THE CARD ====="
rm -rf modules/car-card build/Build/Products
node -e '
  const fs = require("fs"), app = JSON.parse(fs.readFileSync("app.json"));
  app.expo.plugins = app.expo.plugins.filter((p) => !String(p).includes("car-card"));
  fs.writeFileSync("app.json", JSON.stringify(app, null, 2));'
if build my-obd-without-card.ipa build-without-card.log; then
  echo "DONE: my-obd-without-card.ipa, without the CarPlay card"
else
  echo "===== THE BUILD WITHOUT THE CARD FAILED TOO ====="
  errors build-without-card.log
  exit 1
fi

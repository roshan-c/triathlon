#!/usr/bin/env bash
# Build, bundle, sign, and optionally install/package the standalone Rune iOS Triathlon app.
# Usage:
#   ./bundle-ios.sh [--target sim|device] [--release] [--install] [--ipa] [--sign <identity>] [--icon <png>]
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

TARGET_MODE="sim"
PROFILE="debug"
INSTALL_SIM=0
MAKE_IPA=0
SIGN_IDENTITY=""
ICON_PATH=""
BUNDLE_ID="${BUNDLE_ID:-dev.triathlon.ios}"
APP_NAME="Triathlon"
BIN_NAME="triathlon-ios"
DEPLOYMENT_TARGET="${IPHONEOS_DEPLOYMENT_TARGET:-15.0}"

while [ "$#" -gt 0 ]; do
  case "$1" in
    --target) shift; TARGET_MODE="$1" ;;
    --release) PROFILE="release" ;;
    --debug) PROFILE="debug" ;;
    --install) INSTALL_SIM=1 ;;
    --ipa) MAKE_IPA=1 ;;
    --sign) shift; SIGN_IDENTITY="$1" ;;
    --icon) shift; ICON_PATH="$1" ;;
    --bundle-id) shift; BUNDLE_ID="$1" ;;
    *) echo "Unknown option: $1" >&2; exit 1 ;;
  esac
  shift
done

case "$TARGET_MODE" in
  sim|simulator) RUST_TARGET="aarch64-apple-ios-sim"; IS_SIM=1 ;;
  device) RUST_TARGET="aarch64-apple-ios"; IS_SIM=0 ;;
  *) echo "Unsupported --target: $TARGET_MODE (use sim or device)" >&2; exit 1 ;;
esac

if command -v rustup >/dev/null 2>&1; then
  if ! rustup target list --installed | grep -qx "$RUST_TARGET"; then
    echo "Installing Rust target $RUST_TARGET..."
    rustup target add "$RUST_TARGET"
  fi
fi

export IPHONEOS_DEPLOYMENT_TARGET="$DEPLOYMENT_TARGET"
CARGO_ARGS=(build --bin "$BIN_NAME" --target "$RUST_TARGET")
[ "$PROFILE" = "release" ] && CARGO_ARGS+=(--release)

echo "Building $BIN_NAME ($RUST_TARGET, $PROFILE, iOS $DEPLOYMENT_TARGET)..."
cargo build -p triathlon-ios --bin "$BIN_NAME" --target "$RUST_TARGET" $([ "$PROFILE" = "release" ] && echo --release)

EXEC_SRC="$SCRIPT_DIR/target/$RUST_TARGET/$PROFILE/$BIN_NAME"
OUT_DIR="$SCRIPT_DIR/target/ios/$RUST_TARGET/$PROFILE"
APP_DIR="$OUT_DIR/${APP_NAME}.app"
rm -rf "$APP_DIR"
mkdir -p "$APP_DIR"

cp "$EXEC_SRC" "$APP_DIR/$BIN_NAME"
chmod +x "$APP_DIR/$BIN_NAME"
printf 'APPL????' > "$APP_DIR/PkgInfo"

ICON_PLIST_FRAGMENT=""
if [ -n "$ICON_PATH" ] && [ -f "$ICON_PATH" ]; then
  if command -v sips >/dev/null 2>&1; then
    sips -z 120 120 "$ICON_PATH" --out "$APP_DIR/AppIcon60x60@2x.png" >/dev/null
    sips -z 180 180 "$ICON_PATH" --out "$APP_DIR/AppIcon60x60@3x.png" >/dev/null
    sips -z 152 152 "$ICON_PATH" --out "$APP_DIR/AppIcon76x76@2x.png" >/dev/null
    sips -z 167 167 "$ICON_PATH" --out "$APP_DIR/AppIcon83.5x83.5@2x.png" >/dev/null
  fi
  ICON_PLIST_FRAGMENT='    <key>CFBundleIcons</key>
    <dict>
        <key>CFBundlePrimaryIcon</key>
        <dict>
            <key>CFBundleIconFiles</key>
            <array>
                <string>AppIcon60x60</string>
            </array>
        </dict>
    </dict>'
fi

cat > "$APP_DIR/Info.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>CFBundleDevelopmentRegion</key>
    <string>en</string>
    <key>CFBundleDisplayName</key>
    <string>${APP_NAME}</string>
    <key>CFBundleExecutable</key>
    <string>${BIN_NAME}</string>
    <key>CFBundleIdentifier</key>
    <string>${BUNDLE_ID}</string>
    <key>CFBundleInfoDictionaryVersion</key>
    <string>6.0</string>
    <key>CFBundleName</key>
    <string>${APP_NAME}</string>
    <key>CFBundlePackageType</key>
    <string>APPL</string>
    <key>CFBundleShortVersionString</key>
    <string>0.2.0</string>
    <key>CFBundleVersion</key>
    <string>1</string>
    <key>LSRequiresIPhoneOS</key>
    <true/>
    <key>MinimumOSVersion</key>
    <string>${DEPLOYMENT_TARGET}</string>
    <key>CADisableMinimumFrameDurationOnPhone</key>
    <true/>
    <key>UIApplicationSupportsIndirectInputEvents</key>
    <true/>
    <key>UIApplicationSceneManifest</key>
    <dict>
        <key>UIApplicationSupportsMultipleScenes</key>
        <false/>
        <key>UISceneConfigurations</key>
        <dict>
            <key>UIWindowSceneSessionRoleApplication</key>
            <array>
                <dict>
                    <key>UISceneConfigurationName</key>
                    <string>Default Configuration</string>
                    <key>UISceneDelegateClassName</key>
                    <string>RuneIosSceneDelegate</string>
                </dict>
            </array>
        </dict>
    </dict>
    <key>UIDeviceFamily</key>
    <array>
        <integer>1</integer>
        <integer>2</integer>
    </array>
    <key>UILaunchScreen</key>
    <dict/>
    <key>UIRequiredDeviceCapabilities</key>
    <array>
        <string>arm64</string>
        <string>metal</string>
    </array>
    <key>UISupportedInterfaceOrientations</key>
    <array>
        <string>UIInterfaceOrientationPortrait</string>
        <string>UIInterfaceOrientationLandscapeLeft</string>
        <string>UIInterfaceOrientationLandscapeRight</string>
    </array>
${ICON_PLIST_FRAGMENT}
</dict>
</plist>
EOF

cat > "$APP_DIR/PrivacyInfo.xcprivacy" <<'EOF'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>NSPrivacyTracking</key>
    <false/>
    <key>NSPrivacyTrackingDomains</key>
    <array/>
    <key>NSPrivacyCollectedDataTypes</key>
    <array/>
    <key>NSPrivacyAccessedAPITypes</key>
    <array/>
</dict>
</plist>
EOF

plutil -lint "$APP_DIR/Info.plist" >/dev/null
plutil -lint "$APP_DIR/PrivacyInfo.xcprivacy" >/dev/null

if [ -z "$SIGN_IDENTITY" ] && [ "$IS_SIM" -eq 1 ]; then
  SIGN_IDENTITY="-"
fi

if [ -n "$SIGN_IDENTITY" ]; then
  if [ "$SIGN_IDENTITY" = "-" ]; then
    codesign --force --sign - --timestamp=none "$APP_DIR"
  else
    codesign --force --sign "$SIGN_IDENTITY" "$APP_DIR"
  fi
  codesign --verify --strict "$APP_DIR"
fi

echo "Built iOS app bundle: $APP_DIR"

if [ "$MAKE_IPA" -eq 1 ]; then
  IPA_OUT="$OUT_DIR/${APP_NAME}.ipa"
  STAGE="$(mktemp -d)"
  mkdir -p "$STAGE/Payload"
  cp -R "$APP_DIR" "$STAGE/Payload/${APP_NAME}.app"
  rm -f "$IPA_OUT"
  (cd "$STAGE" && zip -qry "$IPA_OUT" Payload)
  rm -rf "$STAGE"
  echo "Built IPA: $IPA_OUT"
fi

if [ "$INSTALL_SIM" -eq 1 ] && [ "$IS_SIM" -eq 1 ]; then
  xcrun simctl install booted "$APP_DIR"
  xcrun simctl launch booted "$BUNDLE_ID"
fi

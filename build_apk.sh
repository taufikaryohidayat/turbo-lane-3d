#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="$ROOT_DIR/android/app/src/main"
BUILD_DIR="$ROOT_DIR/android/build_cli"
OUT_APK="$ROOT_DIR/TurboLane3D.apk"

ANDROID_HOME="${ANDROID_HOME:-/opt/android-sdk}"
BUILD_TOOLS="$ANDROID_HOME/build-tools/35.0.0"
PLATFORM_JAR="$ANDROID_HOME/platforms/android-35/android.jar"

AAPT2="$BUILD_TOOLS/aapt2"
D8="$BUILD_TOOLS/d8"
ZIPALIGN="$BUILD_TOOLS/zipalign"
APKSIGNER="$BUILD_TOOLS/apksigner"

echo "[1/6] Syncing web/ -> android assets/www/"
rm -rf "$APP_DIR/assets/www" "$BUILD_DIR"
mkdir -p "$APP_DIR/assets/www" "$BUILD_DIR/res_compiled" "$BUILD_DIR/gen" "$BUILD_DIR/classes" "$BUILD_DIR/dex"
cp -r "$ROOT_DIR/web/"* "$APP_DIR/assets/www/"

echo "[2/6] Compiling Android resources with aapt2..."
"$AAPT2" compile --dir "$APP_DIR/res" -o "$BUILD_DIR/res_compiled/resources.zip"

echo "[3/6] Linking APK and generating R.java..."
"$AAPT2" link \
  -o "$BUILD_DIR/unaligned.apk" \
  -I "$PLATFORM_JAR" \
  --manifest "$APP_DIR/AndroidManifest.xml" \
  --java "$BUILD_DIR/gen" \
  -A "$APP_DIR/assets" \
  --min-sdk-version 24 \
  --target-sdk-version 35 \
  --version-code 2 \
  --version-name "1.0.1" \
  -0 glb \
  --auto-add-overlay \
  "$BUILD_DIR/res_compiled/resources.zip"

echo "[4/6] Compiling Java sources..."
javac -source 11 -target 11 \
  -classpath "$PLATFORM_JAR" \
  -d "$BUILD_DIR/classes" \
  "$BUILD_DIR/gen/com/turbolane/arcade/R.java" \
  "$APP_DIR/java/com/turbolane/arcade/MainActivity.java"

echo "[5/6] Converting bytecode to DEX with d8..."
"$D8" --min-api 24 --lib "$PLATFORM_JAR" --output "$BUILD_DIR/dex" \
  $(find "$BUILD_DIR/classes" -name "*.class")

# Add classes.dex to APK root
(cd "$BUILD_DIR/dex" && zip -q "$BUILD_DIR/unaligned.apk" classes.dex)

echo "[6/6] Aligning and signing APK..."
"$ZIPALIGN" -f -p 4 "$BUILD_DIR/unaligned.apk" "$BUILD_DIR/aligned.apk"

KEYSTORE="$HOME/.android/debug.keystore"
if [ ! -f "$KEYSTORE" ]; then
  mkdir -p "$(dirname "$KEYSTORE")"
  keytool -genkeypair -v -keystore "$KEYSTORE" \
    -storepass android -alias androiddebugkey -keypass android \
    -keyalg RSA -keysize 2048 -validity 10000 \
    -dname "CN=TurboLane3D,O=Arcade,C=ID" >/dev/null 2>&1
fi

"$APKSIGNER" sign \
  --v1-signing-enabled true \
  --v2-signing-enabled true \
  --v3-signing-enabled true \
  --ks "$KEYSTORE" \
  --ks-pass pass:android \
  --ks-key-alias androiddebugkey \
  --key-pass pass:android \
  --out "$OUT_APK" \
  "$BUILD_DIR/aligned.apk"

"$APKSIGNER" verify --verbose "$OUT_APK" | head -n 10
ls -lh "$OUT_APK"
echo "[DONE] Built signed APK: $OUT_APK"

#!/bin/bash
# Builds the release APK (arm64-v8a for phones, x86_64 for emulators on Intel/older setups),
# signed with the keystore outside the repo, and copies it into builds/ with its SHA-256.
# Run from the repo root: scripts/build-android.sh
set -euo pipefail
cd "$(dirname "$0")/.."

# Vite 8 and Vitest 5 need Node 22 or newer; use Homebrew's if the default one is older. Its own
# folder, not /opt/homebrew/bin, so Homebrew's Rust (if any) doesn't come along.
if [ "$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)" -lt 22 ] && [ -x /opt/homebrew/opt/node/bin/node ]; then
  export PATH="/opt/homebrew/opt/node/bin:$PATH"
fi
export PATH="$HOME/.cargo/bin:$PATH"   # rustup's cargo, which reads rust-toolchain.toml
echo "Node $(node -v), $(rustc --version)"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
export NDK_HOME="${NDK_HOME:-$(ls -d "$ANDROID_HOME"/ndk/* | sort -V | tail -1)}"
export JAVA_HOME="${JAVA_HOME:-$(/usr/libexec/java_home -v 21)}"
SIGNING="${ESPER_ANDROID_SIGNING:-$HOME/.esper-magician/android-signing.properties}"
[ -f "$SIGNING" ] || echo "Note: no $SIGNING, so the APK will be unsigned (see README, 'Signing')."

npm ci
npm test
npx tauri android build --apk --target aarch64 --target x86_64

VERSION=$(node -p "require('./src-tauri/tauri.conf.json').version")
APK=$(ls src-tauri/gen/android/app/build/outputs/apk/universal/release/*.apk | head -1)
mkdir -p builds
OUT="builds/Kybernetics-${VERSION}-android.apk"
cp "$APK" "$OUT"
(cd builds && shasum -a 256 "$(basename "$OUT")" > "$(basename "$OUT").sha256")
echo; echo "APK: $OUT"; cat "$OUT.sha256"
"$ANDROID_HOME"/build-tools/*/apksigner verify --print-certs "$OUT" 2>/dev/null | head -3 || true
unzip -l "$OUT" | grep -E "lib/.*\.so" || true

#!/bin/zsh
# Builds the app for the Boox (64-bit ARM only) and signs it with a key that
# stays on this computer. Needs JAVA_HOME and ANDROID_HOME,
# and Node on the PATH, because Gradle calls `node` by name (see packages/README.md).
set -euo pipefail
app=${0:A:h:h}
out=${1:-$app/out/freeloader.apk}
keys=${FREELOADER_KEYS:-$HOME/.config/freeloader/android}
: ${JAVA_HOME:?set it to a JDK 17 or later} ${ANDROID_HOME:?set it to the Android SDK}
tools=$(print -l $ANDROID_HOME/build-tools/*(n) | tail -1)
export CI=1 NODE_ENV=production EXPO_NO_TELEMETRY=1

# Android only installs an update signed with the same key, so keep this folder.
if [[ ! -f $keys/release.keystore ]]; then
  (umask 077
   mkdir -p $keys
   openssl rand -hex 24 > $keys/password
   $JAVA_HOME/bin/keytool -genkeypair -keystore $keys/release.keystore -storepass:file $keys/password \
     -alias freeloader -keyalg RSA -keysize 4096 -validity 20000 -dname CN=Freeloader)
fi

cd $app
bun --bun expo prebuild --platform android --no-install --clean
(cd android && ./gradlew --no-daemon --console=plain :app:assembleRelease -PreactNativeArchitectures=arm64-v8a)

mkdir -p ${out:h}
$tools/apksigner sign --ks $keys/release.keystore --ks-pass file:$keys/password \
  --out $out android/app/build/outputs/apk/release/app-release.apk
rm -f $out.idsig
$tools/apksigner verify --print-certs $out
shasum -a 256 $out

#!/usr/bin/env bash
# Fills ios-pods/onnxruntime-c from Microsoft's NuGet package, checked against the SHA-512 that
# nuget.org publishes for it. Run before `pod install` (CI does).
set -euo pipefail
VERSION=1.24.3
SHA512=brjMic9KUW3XnGlHlDfc2M6RMqUI3Ykzp6pugj+LeidN08GyWPqXUGgSyRk4UdJ6tEMy9+i0AlHqVwNNkdCynA==
cd "$(dirname "$0")/.."
DEST=ios-pods/onnxruntime-c
if [ -d "$DEST/onnxruntime.xcframework" ] && [ -f "$DEST/.version" ] && [ "$(cat "$DEST/.version")" = "$VERSION" ]; then
  echo "onnxruntime-c $VERSION already in $DEST"; exit 0
fi
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
curl -fsSL -o "$TMP/ort.nupkg" "https://api.nuget.org/v3-flatcontainer/microsoft.ml.onnxruntime/$VERSION/microsoft.ml.onnxruntime.$VERSION.nupkg"
GOT=$(openssl dgst -sha512 -binary "$TMP/ort.nupkg" | base64 | tr -d '\n')
[ "$GOT" = "$SHA512" ] || { echo "SHA-512 mismatch: $GOT"; exit 1; }
unzip -q -o "$TMP/ort.nupkg" runtimes/ios/native/onnxruntime.xcframework.zip LICENSE -d "$TMP/pkg"
rm -rf "$DEST/onnxruntime.xcframework" "$DEST/Headers"
unzip -q -o "$TMP/pkg/runtimes/ios/native/onnxruntime.xcframework.zip" -d "$DEST"
mkdir -p "$DEST/Headers"
cp "$DEST/onnxruntime.xcframework/ios-arm64/onnxruntime.framework/Headers/"*.h "$DEST/Headers/"
cp "$TMP/pkg/LICENSE" "$DEST/LICENSE"
echo "$VERSION" > "$DEST/.version"
echo "onnxruntime-c $VERSION ready in $DEST"

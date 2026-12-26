// The Podfile takes onnxruntime-c from ios-pods/ (filled from Microsoft's NuGet package by
// scripts/ios-onnxruntime-pod.sh), not from CocoaPods trunk, whose download host is broken.
const fs = require('fs');
const path = require('path');
const { withDangerousMod } = require('expo/config-plugins');

const LINE = "  pod 'onnxruntime-c', :path => '../ios-pods/onnxruntime-c'";

module.exports = (config) =>
  withDangerousMod(config, [
    'ios',
    (c) => {
      const file = path.join(c.modRequest.platformProjectRoot, 'Podfile');
      let s = fs.readFileSync(file, 'utf8');
      if (!s.includes("pod 'onnxruntime-c'")) {
        s = s.replace(/^(target .+ do)$/m, `$1\n${LINE}`);
        fs.writeFileSync(file, s);
      }
      return c;
    },
  ]);

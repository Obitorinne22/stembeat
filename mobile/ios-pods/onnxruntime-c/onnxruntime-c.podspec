# ONNX Runtime for iOS from Microsoft's official NuGet package (Microsoft.ML.OnnxRuntime): the
# CocoaPods trunk spec downloads from download.onnxruntime.ai, which no longer serves it (wrong
# certificate, then 404; microsoft/onnxruntime#34408). scripts/ios-onnxruntime-pod.sh fills this
# folder (onnxruntime.xcframework, Headers/, LICENSE) before `pod install`; the Podfile takes the
# pod from here (plugins/withOnnxruntimePod.js).
Pod::Spec.new do |s|
  s.name                = 'onnxruntime-c'
  s.version             = '1.24.3'
  s.summary             = 'ONNX Runtime C/C++ library, from the official NuGet package'
  s.homepage            = 'https://github.com/microsoft/onnxruntime'
  s.license             = { :type => 'MIT', :file => 'LICENSE' }
  s.authors             = { 'ONNX Runtime' => 'onnxruntime@microsoft.com' }
  s.platforms           = { :ios => '15.1' }
  s.source              = { :http => 'file:///dev/null' }
  s.vendored_frameworks = 'onnxruntime.xcframework'
  s.source_files        = 'Headers/*.h'
  s.public_header_files = 'Headers/*.h'
  s.frameworks          = 'Foundation', 'CoreML'
  s.libraries           = 'c++'
end

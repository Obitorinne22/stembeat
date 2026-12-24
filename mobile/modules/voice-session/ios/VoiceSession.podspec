Pod::Spec.new do |s|
  s.name           = 'VoiceSession'
  s.version        = '1.0.0'
  s.summary        = 'Студия: the iOS audio session for recording a voice over the beat'
  s.description    = 'Sets AVAudioSession like a voice recorder app: built-in or wired microphone, Bluetooth headphones only as an output (A2DP).'
  s.author         = ''
  s.homepage       = 'https://github.com/obitorinne22/stembeat'
  s.license        = 'MIT'
  s.platforms      = { :ios => '15.1' }
  s.source         = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.{h,m,swift}'
end

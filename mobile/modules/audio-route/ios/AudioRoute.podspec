Pod::Spec.new do |s|
  s.name           = 'AudioRoute'
  s.version        = '1.0.0'
  s.summary        = 'Player: where the sound goes (this iPhone, headphones, AirPlay) and the system picker'
  s.description    = 'Reads the current audio output and shows AVRoutePickerView, the AirPlay and Bluetooth device list.'
  s.author         = ''
  s.homepage       = 'https://github.com/obitorinne22/stembeat'
  s.license        = 'MIT'
  s.platforms      = { :ios => '15.1' }
  s.source         = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.{h,m,swift}'
end

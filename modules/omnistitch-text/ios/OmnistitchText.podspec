Pod::Spec.new do |s|
  s.name           = 'OmnistitchText'
  s.version        = '1.0.0'
  s.summary        = 'On-device text line detection for OmniStitch (Apple Vision)'
  s.description    = 'Finds text line boxes so image cuts never split a line of text.'
  s.author         = ''
  s.homepage       = 'https://docs.expo.dev/modules/'
  s.platforms      = {
    :ios => '16.4'
  }
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'Vision', 'ImageIO'

  # Swift/Objective-C compatibility
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = "**/*.{h,m,mm,swift,hpp,cpp}"
end

Pod::Spec.new do |s|
  s.name           = 'Skan'
  s.version        = '1.0.0'
  s.summary        = 'iOS SKAdNetwork conversion-value updates'
  s.description    = 'Exposes SKAdNetwork.updatePostbackConversionValue to JS for privacy-preserving ad attribution.'
  s.author         = 'Curious Learning'
  s.homepage       = 'https://www.curiouslearning.org/'
  s.platforms      = { :ios => '16.4' }
  s.source         = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.license        = { :type => 'MIT' }

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = "**/*.{h,m,swift}"
end

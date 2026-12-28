Pod::Spec.new do |s|
  s.name = "MacShell"
  s.version = "0.1.0"
  s.summary = "Windows, the menu bar and the file dialog."
  s.homepage = "https://github.com/jonaswahringer/freeloader"
  s.author = "Freeloader"
  s.license = { :type => "See docs/system/open-decisions.md" }
  s.source = { :git => "" }
  s.platforms = { :osx => "14.0" }
  s.swift_version = "5.9"
  s.static_framework = true
  s.dependency "ExpoModulesCore"
  s.source_files = "*.swift"
  s.pod_target_xcconfig = { "DEFINES_MODULE" => "YES" }
end

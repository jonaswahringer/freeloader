Pod::Spec.new do |s|
  s.name = "PdfEngine"
  s.version = "0.1.0"
  s.summary = "Reads the text, pictures and lines of PDF pages with MuPDF."
  s.homepage = "https://github.com/jonaswahringer/freeloader"
  s.author = "Freeloader"
  s.license = { :type => "See docs/system/open-decisions.md" }
  s.source = { :git => "" }
  s.platforms = { :osx => "14.0" }
  s.swift_version = "5.9"
  s.static_framework = true
  s.dependency "ExpoModulesCore"
  s.source_files = "*.{h,c,swift}"
  s.public_header_files = "PageEvents.h"
  s.preserve_paths = "../vendor/**/*"
  # Built by scripts/build-mupdf.sh.
  s.pod_target_xcconfig = { "DEFINES_MODULE" => "YES", "HEADER_SEARCH_PATHS" => '"$(PODS_TARGET_SRCROOT)/../vendor/include"' }
  s.user_target_xcconfig = {
    "LIBRARY_SEARCH_PATHS" => "\"#{File.expand_path("../vendor", __dir__)}\"",
    "OTHER_LDFLAGS" => "-lmupdf -lmupdf-third",
  }
end

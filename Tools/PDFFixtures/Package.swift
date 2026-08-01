// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "PDFFixtures",
    platforms: [.macOS(.v13)],
    targets: [
        .executableTarget(name: "pdffixtures", path: "Sources/pdffixtures")
    ]
)

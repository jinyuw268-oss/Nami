// swift-tools-version: 6.0
import PackageDescription

let package = Package(
  name: "helper",
  platforms: [.macOS(.v14)],
  dependencies: [
    .package(url: "https://example.test/listed.git", exact: "1.0.0"),
    // .package(url: "https://example.test/commented.git", from: "1.0.0")
  ],
  targets: [.executableTarget(name: "helper")]
)

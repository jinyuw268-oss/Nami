// swift-tools-version: 6.0
import PackageDescription

let package = Package(
  name: "helper",
  platforms: [.macOS(.v14)],
  dependencies: [
    .package(url: "https://example.test/not-listed.git", exact: "1.0.0"), // expect: E-09
    .package(url: "https://example.test/listed.git", from: "1.0.0"), // expect: CR-25
    .package(url: "https://example.test/other.git", exact: "2.0.0"), // expect: CR-25
    .package(path: "../local"), // expect: E-09
  ],
  targets: [.executableTarget(name: "helper")]
)

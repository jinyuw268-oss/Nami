// swift-tools-version:6.0
import PackageDescription

let package = Package(
  name: "product-helper",
  platforms: [.macOS(.v15)], // expect: check:toolchain
  targets: []
)

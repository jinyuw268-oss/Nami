// swift-tools-version:5.9
// Auxiliary program for this product (06b (i) Packaging usage: sandbox-run, sandbox-probe, sandbox-watch (Section 6);
// img-convert One-time sub-ordered.ImgConvert Body (Section 4.9, Z-529. not to draw on third party banks (Section 10.1).
import PackageDescription

let package = Package(
    name: "product-helper",
    platforms: [.macOS(.v14)],
    targets: [
        .target(name: "SandboxWrap", path: "Sources/SandboxWrap", resources: [.embedInCode("BaseProfile.sb")]),
        .target(name: "ImgConvert", path: "Sources/ImgConvert"),
        .executableTarget(name: "product-helper", dependencies: ["SandboxWrap", "ImgConvert"], path: "Sources/product-helper"),
        .testTarget(name: "ImgConvertTests", dependencies: ["ImgConvert"], path: "Tests/ImgConvertTests"),
    ]
)

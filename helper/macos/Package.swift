// swift-tools-version:5.9
// 本产品的辅助程序（06b）。包装用法：sandbox-run、sandbox-probe、sandbox-watch（第 6 节）；
// img-convert 一次性子命令接 ImgConvert 本体（第 4.9 节，Z-529）。不引第三方库（第 10.1 节）。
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

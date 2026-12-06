// img.convert 转换本体（06b 第 4.9 节，Z-368）：ImageIO 解码（动图首帧）、等比缩小、编码。
// 本切片不接 CLI / HelperCommand（等 phase2-lanes 第 5 节第 5 条）；只交出可测的函数。
import CryptoKit
import Foundation
import ImageIO
import UniformTypeIdentifiers

public enum ImgConvertFormat: String, Sendable {
  case png
  case jpeg
}

public enum ImgConvertError: Error, Equatable, Sendable {
  case badRequest
  case unsupported
  case ioError
  case deadlineExceeded
}

public struct ImgConvertRequest: Sendable {
  public var inPath: String
  public var outPath: String
  public var format: ImgConvertFormat
  public var maxEdge: Int?
  public var quality: Int?
  /// 默认 10_000（06b 第 4.9 节，同截图）。
  public var deadlineMs: Int?

  public init(
    inPath: String,
    outPath: String,
    format: ImgConvertFormat,
    maxEdge: Int? = nil,
    quality: Int? = nil,
    deadlineMs: Int? = nil
  ) {
    self.inPath = inPath
    self.outPath = outPath
    self.format = format
    self.maxEdge = maxEdge
    self.quality = quality
    self.deadlineMs = deadlineMs
  }
}

public struct ImgConvertOutcome: Sendable {
  public var path: String
  public var size: Int
  public var sha256: String
  public var width: Int
  public var height: Int
}

private let defaultDeadlineMs = 10_000
private let defaultJpegQuality = 70

private func nowMs() -> Int64 {
  Int64((Date().timeIntervalSince1970 * 1000).rounded())
}

private func checkDeadline(_ deadlineAt: Int64) throws {
  // 到期当下就算超时（deadlineMs 为 0 时立即 deadline_exceeded）。
  if nowMs() >= deadlineAt { throw ImgConvertError.deadlineExceeded }
}

private func utType(for format: ImgConvertFormat) -> CFString {
  switch format {
  case .png: return UTType.png.identifier as CFString
  case .jpeg: return UTType.jpeg.identifier as CFString
  }
}

private func loadFirstFrame(data: Data) throws -> (CGImage, Int, Int) {
  guard let source = CGImageSourceCreateWithData(data as CFData, nil) else {
    throw ImgConvertError.unsupported
  }
  guard CGImageSourceGetCount(source) >= 1,
        let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else {
    throw ImgConvertError.unsupported
  }
  return (image, image.width, image.height)
}

private func scaleDown(_ image: CGImage, maxEdge: Int) throws -> (CGImage, Int, Int) {
  let width = image.width
  let height = image.height
  let longEdge = max(width, height)
  if longEdge <= maxEdge {
    return (image, width, height)
  }
  let scale = Double(maxEdge) / Double(longEdge)
  let outW = max(1, Int((Double(width) * scale).rounded(.down)))
  let outH = max(1, Int((Double(height) * scale).rounded(.down)))
  guard let colorSpace = image.colorSpace ?? CGColorSpace(name: CGColorSpace.sRGB),
        let ctx = CGContext(
          data: nil,
          width: outW,
          height: outH,
          bitsPerComponent: 8,
          bytesPerRow: 0,
          space: colorSpace,
          bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
        ) else {
    throw ImgConvertError.unsupported
  }
  ctx.interpolationQuality = .high
  ctx.draw(image, in: CGRect(x: 0, y: 0, width: outW, height: outH))
  guard let scaled = ctx.makeImage() else { throw ImgConvertError.unsupported }
  return (scaled, outW, outH)
}

private func writeImage(_ image: CGImage, to outPath: String, format: ImgConvertFormat, quality: Int) throws {
  let url = URL(fileURLWithPath: outPath)
  let dir = url.deletingLastPathComponent().path
  do {
    try FileManager.default.createDirectory(atPath: dir, withIntermediateDirectories: true)
  } catch {
    throw ImgConvertError.ioError
  }
  guard let destination = CGImageDestinationCreateWithURL(url as CFURL, utType(for: format), 1, nil) else {
    throw ImgConvertError.ioError
  }
  var props: [CFString: Any] = [:]
  if format == .jpeg {
    let q = max(1, min(100, quality))
    props[kCGImageDestinationLossyCompressionQuality] = Double(q) / 100.0
  }
  CGImageDestinationAddImage(destination, image, props as CFDictionary)
  guard CGImageDestinationFinalize(destination) else {
    throw ImgConvertError.ioError
  }
}

private func sha256Hex(_ data: Data) -> String {
  SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
}

/// 按 06b 第 4.9 节做转换；成功写出 `outPath` 并返回尺寸与摘要。
public func convertImage(_ request: ImgConvertRequest) throws -> ImgConvertOutcome {
  if request.inPath.isEmpty || request.outPath.isEmpty {
    throw ImgConvertError.badRequest
  }
  if let edge = request.maxEdge, edge <= 0 {
    throw ImgConvertError.badRequest
  }
  if let quality = request.quality, (quality < 1 || quality > 100) {
    throw ImgConvertError.badRequest
  }

  let deadlineAt = nowMs() + Int64(request.deadlineMs ?? defaultDeadlineMs)
  try checkDeadline(deadlineAt)

  let data: Data
  do {
    data = try Data(contentsOf: URL(fileURLWithPath: request.inPath))
  } catch {
    throw ImgConvertError.ioError
  }
  try checkDeadline(deadlineAt)

  let (raw, _, _) = try loadFirstFrame(data: data)
  try checkDeadline(deadlineAt)

  let edge = request.maxEdge
  let (image, width, height): (CGImage, Int, Int)
  if let edge {
    (image, width, height) = try scaleDown(raw, maxEdge: edge)
  } else {
    (image, width, height) = (raw, raw.width, raw.height)
  }
  try checkDeadline(deadlineAt)

  let quality = request.quality ?? defaultJpegQuality
  try writeImage(image, to: request.outPath, format: request.format, quality: quality)
  try checkDeadline(deadlineAt)

  let outData: Data
  do {
    outData = try Data(contentsOf: URL(fileURLWithPath: request.outPath))
  } catch {
    throw ImgConvertError.ioError
  }
  return ImgConvertOutcome(
    path: request.outPath,
    size: outData.count,
    sha256: sha256Hex(outData),
    width: width,
    height: height
  )
}

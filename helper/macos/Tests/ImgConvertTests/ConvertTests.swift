// ImgConvert Self-measured: 06b Section 4.9 (decoded headline, and the equivalent is reduced, png/jpeg- The default period.
import CoreGraphics
import Foundation
import ImageIO
import ImgConvert
import UniformTypeIdentifiers
import XCTest

final class ConvertTests: XCTestCase {
  private var tempDir: URL!

  override func setUpWithError() throws {
    tempDir = FileManager.default.temporaryDirectory.appendingPathComponent("imgconvert-\(UUID().uuidString)", isDirectory: true)
    try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)
  }

  override func tearDownWithError() throws {
    try? FileManager.default.removeItem(at: tempDir)
  }

  private func writePNG(width: Int, height: Int, name: String) throws -> String {
    let url = tempDir.appendingPathComponent(name)
    let colorSpace = CGColorSpaceCreateDeviceRGB()
    guard let ctx = CGContext(
      data: nil,
      width: width,
      height: height,
      bitsPerComponent: 8,
      bytesPerRow: 0,
      space: colorSpace,
      bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
    ) else {
      throw NSError(domain: "ImgConvertTests", code: 1)
    }
    // Fill out a non-transparent colour to avoid the blanks being specifically processed by the encoder.
    ctx.setFillColor(red: 0.2, green: 0.4, blue: 0.8, alpha: 1)
    ctx.fill(CGRect(x: 0, y: 0, width: width, height: height))
    guard let image = ctx.makeImage(),
          let dest = CGImageDestinationCreateWithURL(url as CFURL, UTType.png.identifier as CFString, 1, nil)
    else {
      throw NSError(domain: "ImgConvertTests", code: 1)
    }
    CGImageDestinationAddImage(dest, image, nil)
    XCTAssertTrue(CGImageDestinationFinalize(dest))
    return url.path
  }

  private func writeGIF(width: Int, height: Int, name: String) throws -> String {
    let url = tempDir.appendingPathComponent(name)
    let colorSpace = CGColorSpaceCreateDeviceRGB()
    guard let ctx = CGContext(
      data: nil,
      width: width,
      height: height,
      bitsPerComponent: 8,
      bytesPerRow: 0,
      space: colorSpace,
      bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
    ) else {
      throw NSError(domain: "ImgConvertTests", code: 2)
    }
    ctx.setFillColor(red: 1, green: 0, blue: 0, alpha: 1)
    ctx.fill(CGRect(x: 0, y: 0, width: width, height: height))
    guard let frame1 = ctx.makeImage() else { throw NSError(domain: "ImgConvertTests", code: 3) }
    ctx.setFillColor(red: 0, green: 1, blue: 0, alpha: 1)
    ctx.fill(CGRect(x: 0, y: 0, width: width, height: height))
    guard let frame2 = ctx.makeImage() else { throw NSError(domain: "ImgConvertTests", code: 4) }
    guard let dest = CGImageDestinationCreateWithURL(url as CFURL, UTType.gif.identifier as CFString, 2, nil) else {
      throw NSError(domain: "ImgConvertTests", code: 5)
    }
    let frameProps = [kCGImagePropertyGIFDictionary: [kCGImagePropertyGIFDelayTime: 0.1]] as CFDictionary
    CGImageDestinationAddImage(dest, frame1, frameProps)
    CGImageDestinationAddImage(dest, frame2, frameProps)
    XCTAssertTrue(CGImageDestinationFinalize(dest))
    return url.path
  }

  func testPngToJpegKeepsPixelsWhenNoMaxEdge() throws {
    let input = try writePNG(width: 64, height: 48, name: "in.png")
    let output = tempDir.appendingPathComponent("out.jpg").path
    let result = try convertImage(ImgConvertRequest(inPath: input, outPath: output, format: .jpeg, quality: 85))
    XCTAssertEqual(result.width, 64)
    XCTAssertEqual(result.height, 48)
    XCTAssertEqual(result.path, output)
    XCTAssertGreaterThan(result.size, 0)
    XCTAssertEqual(result.sha256.count, 64)
    XCTAssertTrue(FileManager.default.fileExists(atPath: output))
  }

  func testMaxEdgeScalesDownAndDoesNotUpscale() throws {
    let big = try writePNG(width: 400, height: 200, name: "big.png")
    let small = try writePNG(width: 40, height: 20, name: "small.png")
    let outBig = tempDir.appendingPathComponent("big-out.png").path
    let outSmall = tempDir.appendingPathComponent("small-out.png").path

    let scaled = try convertImage(ImgConvertRequest(inPath: big, outPath: outBig, format: .png, maxEdge: 100))
    XCTAssertEqual(scaled.width, 100)
    XCTAssertEqual(scaled.height, 50)

    let kept = try convertImage(ImgConvertRequest(inPath: small, outPath: outSmall, format: .png, maxEdge: 100))
    XCTAssertEqual(kept.width, 40)
    XCTAssertEqual(kept.height, 20)
  }

  func testGifUsesFirstFrameOnly() throws {
    let input = try writeGIF(width: 32, height: 32, name: "anim.gif")
    let output = tempDir.appendingPathComponent("gif.png").path
    let result = try convertImage(ImgConvertRequest(inPath: input, outPath: output, format: .png))
    XCTAssertEqual(result.width, 32)
    XCTAssertEqual(result.height, 32)
  }

  func testUnsupportedAndBadRequestAndDeadline() throws {
    let junk = tempDir.appendingPathComponent("x.bin")
    try Data([0x00, 0x01, 0x02]).write(to: junk)
    let out = tempDir.appendingPathComponent("nope.png").path

    XCTAssertThrowsError(try convertImage(ImgConvertRequest(inPath: junk.path, outPath: out, format: .png))) { error in
      XCTAssertEqual(error as? ImgConvertError, .unsupported)
    }
    XCTAssertThrowsError(try convertImage(ImgConvertRequest(inPath: "", outPath: out, format: .png))) { error in
      XCTAssertEqual(error as? ImgConvertError, .badRequest)
    }
    XCTAssertThrowsError(try convertImage(ImgConvertRequest(inPath: junk.path, outPath: out, format: .png, maxEdge: 0))) { error in
      XCTAssertEqual(error as? ImgConvertError, .badRequest)
    }

    let input = try writePNG(width: 8, height: 8, name: "tiny.png")
    // deadlineMs is 0: Expire immediately after entering the function, overwrites the syntax of the default term (expiring back)deadline_exceeded).
    XCTAssertThrowsError(
      try convertImage(ImgConvertRequest(inPath: input, outPath: out, format: .png, deadlineMs: 0))
    ) { error in
      XCTAssertEqual(error as? ImgConvertError, .deadlineExceeded)
    }
  }
}

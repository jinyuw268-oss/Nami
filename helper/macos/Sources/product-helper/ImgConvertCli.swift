// img-convert：一次性子命令（Z-529）。标准输入一行 JSON（06b 第 4.9 节参数），标准输出一行结果 JSON；
// 失败时标准输出一行 {"error":"<code>"} 并以非 0 退出。不常驻、不要权限与租约。
import Foundation
import ImgConvert

private func readLineLimited(_ maxBytes: Int) -> Data? {
  var buffer = Data()
  let handle = FileHandle.standardInput
  while buffer.count < maxBytes {
    let chunk = handle.readData(ofLength: 1)
    if chunk.isEmpty { break }
    if chunk[0] == UInt8(ascii: "\n") { break }
    buffer.append(chunk)
  }
  return buffer.isEmpty ? nil : buffer
}

private func writeJSON(_ object: [String: Any]) {
  guard let data = try? JSONSerialization.data(withJSONObject: object, options: [.sortedKeys]) else { return }
  FileHandle.standardOutput.write(data + Data("\n".utf8))
}

private func fail(_ code: String) -> Int32 {
  writeJSON(["error": code])
  return 1
}

func imgConvertMain() -> Int32 {
  guard let raw = readLineLimited(256 * 1024),
        let obj = try? JSONSerialization.jsonObject(with: raw) as? [String: Any]
  else {
    return fail("bad_request")
  }

  guard let inPath = obj["inPath"] as? String,
        let outPath = obj["outPath"] as? String,
        let formatRaw = obj["format"] as? String,
        let format = ImgConvertFormat(rawValue: formatRaw)
  else {
    return fail("bad_request")
  }

  func intField(_ key: String) -> Int? {
    guard let value = obj[key] else { return nil }
    if let number = value as? Int { return number }
    if let number = value as? NSNumber { return number.intValue }
    return nil
  }
  if obj["maxEdge"] != nil, intField("maxEdge") == nil { return fail("bad_request") }
  if obj["quality"] != nil, intField("quality") == nil { return fail("bad_request") }
  if obj["deadlineMs"] != nil, intField("deadlineMs") == nil { return fail("bad_request") }
  let maxEdge = intField("maxEdge")
  let quality = intField("quality")
  let deadlineMs = intField("deadlineMs")

  do {
    let outcome = try convertImage(ImgConvertRequest(
      inPath: inPath,
      outPath: outPath,
      format: format,
      maxEdge: maxEdge,
      quality: quality,
      deadlineMs: deadlineMs
    ))
    writeJSON([
      "path": outcome.path,
      "size": outcome.size,
      "sha256": outcome.sha256,
      "width": outcome.width,
      "height": outcome.height,
    ])
    return 0
  } catch let error as ImgConvertError {
    switch error {
    case .badRequest: return fail("bad_request")
    case .unsupported: return fail("unsupported")
    case .ioError: return fail("io_error")
    case .deadlineExceeded: return fail("deadline_exceeded")
    }
  } catch {
    return fail("internal")
  }
}

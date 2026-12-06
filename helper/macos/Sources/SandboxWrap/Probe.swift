import Darwin
import Foundation

// sandbox-probe：打一行 SandboxSupport（06b 第 6.1 节）。只报这一版真做得到的：
// read.mode='only' 要平台清单的 runtimeReadRoots，启动说明里没有，先报不支持。
// os_log 一档由常驻的 sandbox-watch 给（第 6.5 节）；它起不来时由本机服务从 detection 里去掉，这里只报辅助程序做得到。

func userTempDir() -> String? {
    let size = confstr(_CS_DARWIN_USER_TEMP_DIR, nil, 0)
    guard size > 0 else { return nil }
    var buffer = [CChar](repeating: 0, count: size)
    guard confstr(_CS_DARWIN_USER_TEMP_DIR, &buffer, size) > 0, let resolved = realpath(buffer, nil) else { return nil }
    defer { free(resolved) }
    return String(cString: resolved)
}

public func sandboxProbeMain() -> Int32 {
    var support: [String: Any] = [
        "mechanism": mechanism,
        "netModes": ["none", "proxy"],
        "proxyOnlyLoopback": true,
        "loopbackDenyPorts": true,
        "unixSocketAllow": true,
        "writeDeny": true,
        "readAllowList": false,
        "execRestriction": true,
        "detection": ["os_error", "os_log", "inferred"],
        "limits": ["wall"],
    ]
    if let dir = userTempDir() { support["userTempDir"] = dir }
    guard let data = try? JSONSerialization.data(withJSONObject: support, options: [.sortedKeys]) else { return 1 }
    FileHandle.standardOutput.write(data + Data("\n".utf8))
    return 0
}

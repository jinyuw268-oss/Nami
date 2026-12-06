import Darwin
import Foundation

// sandbox-probe: a line SandboxSupport (06b Section 6.1. This edition is the only one that can be reported:
// read.mode='only'The list of platforms.runtimeReadRoots Not in the startup note. The prefix is not supported.
// os_log The first is permanent.sandbox-watch Here (Section 6.5); it starts from the machine service detection It's gone. It's only for auxiliary programs.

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

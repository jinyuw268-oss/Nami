import Darwin
import Foundation

// Start Note (%1)06b Section 6.2 and Strategy (06 Section 4.1 SandboxPolicy; env Read and verified on startup instructions.
// Keys not known, type not right, path not true, all the same.bad_spec;unable to use strategy items unsupported_policy (Section 6.3, step 2)

public let maxSpecBytes = 256 * 1024

public struct SetupError: Error {
    public let code: String      // bad_spec | unsupported_policy | spawn_failed | sandbox_failed
    public let message: String
}

func badSpec(_ message: String) -> SetupError { SetupError(code: "bad_spec", message: message) }
func unsupported(_ message: String) -> SetupError { SetupError(code: "unsupported_policy", message: message) }

public struct PathRule { public let path: String; public let subtree: Bool }

public enum Loopback { case proxyOnly; case denyPorts([Int]) }

/// root is the true path, literally; pattern Yes.root The relative pattern below, only recognize `**`(Arbitrary, one paragraph must be exclusive) and `*`(any character in a single paragraph)
public struct PathPattern { public let root: String; public let pattern: String }

public enum NetPolicy { case none; case proxy(port: Int, loopback: Loopback) }

public enum ExecPolicy { case any; case initialOnly; case allow([PathRule]) }

public struct SandboxPolicy {
    public let readDeny: [PathRule]
    public let write: [PathRule]
    public let writeDeny: [PathRule]
    public let writeDenyPatterns: [PathPattern]
    public let net: NetPolicy
    public let unixSockets: [PathRule]
    public let exec: ExecPolicy
    public let wallSeconds: Double?
}

public struct LaunchSpec {
    public let runId: String
    public let program: String
    public let args: [String]
    public let cwd: String
    public let policy: SandboxPolicy?      // nil That's...sandbox Yes none
    public let env: [String: String]
    public let dataDir: String
    public let servicePid: pid_t
    public let graceMs: Int
    public var runDir: String { dataDir + "/exec/runs/" + runId }
}

/// The outcome document was written when the directory of operations and data was recognized: the failure to interpret brought back both.
public struct SpecFailure: Error {
    public let error: SetupError
    public let runId: String?
    public let dataDir: String?
    public let sandbox: String
}

/// Read bytes from standard input to first line break, not more than one byte; over 256 KB I'm not reading anymore.
public func readSpecLine(fd: Int32 = 0) throws -> Data {
    var data = Data()
    var byte: UInt8 = 0
    while true {
        let n = read(fd, &byte, 1)
        if n == 1 {
            if byte == 0x0A { return data }
            if data.count == maxSpecBytes { throw badSpec("launch spec exceeds 256 KB") }
            data.append(byte)
        } else if n == 0 {
            if data.isEmpty { throw badSpec("no launch spec on stdin") }
            return data
        } else if errno != EINTR {
            throw badSpec("read stdin failed: errno \(errno)")
        }
    }
}

private let runIdPattern = try! NSRegularExpression(pattern: "^run_[0-9A-HJKMNP-TV-Z]{26}$")

private func isBool(_ value: Any) -> Bool {
    guard let number = value as? NSNumber else { return false }
    return CFGetTypeID(number) == CFBooleanGetTypeID()
}

private func int(_ value: Any?, _ name: String, min: Int, max: Int) throws -> Int {
    guard let value, !isBool(value), let number = value as? NSNumber else { throw badSpec("\(name) must be an integer") }
    let double = number.doubleValue
    guard double.rounded() == double, double >= Double(min), double <= Double(max) else { throw badSpec("\(name) must be an integer in [\(min), \(max)]") }
    return number.intValue
}

private func string(_ value: Any?, _ name: String) throws -> String {
    guard let text = value as? String, !text.isEmpty, !text.contains("\0") else { throw badSpec("\(name) must be a non-empty string") }
    return text
}

private func object(_ value: Any?, _ name: String, keys: Set<String>, required: Set<String> = []) throws -> [String: Any] {
    guard let dict = value as? [String: Any] else { throw badSpec("\(name) must be an object") }
    if let extra = Set(dict.keys).subtracting(keys).sorted().first { throw badSpec("\(name) has unknown key \(extra)") }
    if let missing = required.subtracting(dict.keys).sorted().first { throw badSpec("\(name) is missing \(missing)") }
    return dict
}

/// Absolute, normative (no empty sections,... and...) and the longest prefix existing after the true path is consistent with the original.
func checkRealPath(_ path: String, _ name: String) throws {
    guard path.hasPrefix("/") else { throw badSpec("\(name) must be absolute: \(path)") }
    let parts = path.split(separator: "/", omittingEmptySubsequences: false).dropFirst()
    if path != "/" && parts.contains(where: { $0.isEmpty || $0 == "." || $0 == ".." }) { throw badSpec("\(name) is not normalized: \(path)") }
    var prefix = path
    var st = stat()
    while prefix != "/" && lstat(prefix, &st) != 0 { prefix = (prefix as NSString).deletingLastPathComponent }
    guard let resolved = realpath(prefix, nil) else { throw badSpec("\(name): cannot resolve \(prefix)") }
    defer { free(resolved) }
    if String(cString: resolved) != prefix { throw badSpec("\(name) is not a real path: \(prefix) resolves to \(String(cString: resolved))") }
}

func isWithin(_ path: String, _ root: String) -> Bool { path == root || path.hasPrefix(root == "/" ? "/" : root + "/") }

private func pathRules(_ value: Any?, _ name: String) throws -> [PathRule] {
    guard let list = value as? [Any] else { throw badSpec("\(name) must be an array") }
    return try list.enumerated().map { index, item in
        let rule = try object(item, "\(name)[\(index)]", keys: ["path", "subtree"], required: ["path", "subtree"])
        guard let subtree = rule["subtree"], isBool(subtree), let flag = subtree as? Bool else { throw badSpec("\(name)[\(index)].subtree must be a boolean") }
        let path = try string(rule["path"], "\(name)[\(index)].path")
        try checkRealPath(path, "\(name)[\(index)].path")
        return PathRule(path: path, subtree: flag)
    }
}

private func parseNet(_ value: Any?) throws -> NetPolicy {
    let net = try object(value, "policy.net", keys: ["mode", "proxyPort", "loopback"], required: ["mode"])
    switch net["mode"] as? String {
    case "none": if net.count != 1 { throw badSpec("policy.net none takes no other keys") }; return .none
    case "full": throw unsupported("policy.net.mode full was removed (06b section 10.1): exec.netAllowAll goes through the proxy")
    case "proxy":
        let port = try int(net["proxyPort"], "policy.net.proxyPort", min: 1, max: 65535)
        if let mode = net["loopback"] as? String {
            if mode == "proxy_only" { return .proxy(port: port, loopback: .proxyOnly) }
            if mode == "all" { throw unsupported("policy.net.loopback all was removed (06b section 9): it would reach the product's own ports") }
            throw badSpec("policy.net.loopback must be proxy_only or { denyPorts }")
        }
        let loop = try object(net["loopback"], "policy.net.loopback", keys: ["denyPorts"], required: ["denyPorts"])
        guard let list = loop["denyPorts"] as? [Any] else { throw badSpec("policy.net.loopback.denyPorts must be an array") }
        let ports = try list.enumerated().map { try int($1, "policy.net.loopback.denyPorts[\($0)]", min: 1, max: 65535) }
        return .proxy(port: port, loopback: .denyPorts(ports))
    default: throw badSpec("policy.net.mode must be none or proxy")
    }
}

private func pathPatterns(_ value: Any?, _ name: String) throws -> [PathPattern] {
    guard let list = value as? [Any] else { throw badSpec("\(name) must be an array") }
    return try list.enumerated().map { index, item in
        let entry = try object(item, "\(name)[\(index)]", keys: ["root", "pattern"], required: ["root", "pattern"])
        let root = try string(entry["root"], "\(name)[\(index)].root")
        try checkRealPath(root, "\(name)[\(index)].root")
        let pattern = try string(entry["pattern"], "\(name)[\(index)].pattern")
        for segment in pattern.split(separator: "/", omittingEmptySubsequences: false) {
            if segment.isEmpty || segment == "." || segment == ".." { throw badSpec("\(name)[\(index)].pattern must be relative and normalized: \(pattern)") }
            if segment != "**" && segment.contains("**") { throw badSpec("\(name)[\(index)].pattern: ** must be a whole segment: \(pattern)") }
        }
        return PathPattern(root: root, pattern: pattern)
    }
}

private func parseExec(_ value: Any?) throws -> ExecPolicy {
    let exec = try object(value, "policy.exec", keys: ["mode", "paths"], required: ["mode"])
    switch exec["mode"] as? String {
    case "any": return .any
    case "initial_only": return .initialOnly
    case "allow": return .allow(try pathRules(exec["paths"], "policy.exec.paths"))
    default: throw badSpec("policy.exec.mode must be any, initial_only or allow")
    }
}

private func parsePolicy(_ value: Any?, dataDir: String) throws -> SandboxPolicy {
    let policy = try object(value, "policy", keys: ["v", "read", "write", "writeDeny", "writeDenyPatterns", "net", "unixSockets", "exec", "limits"], required: ["v", "read", "write", "net", "exec"])
    guard try int(policy["v"], "policy.v", min: 1, max: 1) == 1 else { throw badSpec("policy.v must be 1") }
    let read = try object(policy["read"], "policy.read", keys: ["mode", "deny", "allow"], required: ["mode"])
    guard let readMode = read["mode"] as? String else { throw badSpec("policy.read.mode must be a string") }
    if readMode == "only" { throw unsupported("policy.read.mode only is not supported (SandboxSupport.readAllowList is false)") }
    guard readMode == "all_except", read["allow"] == nil else { throw badSpec("policy.read must be { mode: all_except, deny }") }
    let readDeny = try pathRules(read["deny"], "policy.read.deny")
    let write = try pathRules(policy["write"], "policy.write")
    let writeDeny = policy["writeDeny"] == nil ? [] : try pathRules(policy["writeDeny"], "policy.writeDeny")
    let patterns = policy["writeDenyPatterns"] == nil ? [] : try pathPatterns(policy["writeDenyPatterns"], "policy.writeDenyPatterns")
    let sockets = policy["unixSockets"] == nil ? [] : try pathRules(policy["unixSockets"], "policy.unixSockets")
    for path in (write + writeDeny + sockets).map(\.path) + patterns.map(\.root) where isWithin(path, dataDir) {
        throw badSpec("policy path \(path) is inside the data directory")
    }
    var wall: Double? = nil
    if policy["limits"] != nil {
        let limits = try object(policy["limits"], "policy.limits", keys: ["wallSeconds", "processes", "memoryBytes"])
        if limits["processes"] != nil || limits["memoryBytes"] != nil { throw unsupported("only limits.wallSeconds is supported") }
        if let value = limits["wallSeconds"] {
            guard !isBool(value), let seconds = (value as? NSNumber)?.doubleValue, seconds > 0, seconds < 1e7 else { throw badSpec("policy.limits.wallSeconds must be a positive number") }
            wall = seconds
        }
    }
    return SandboxPolicy(readDeny: readDeny, write: write, writeDeny: writeDeny, writeDenyPatterns: patterns, net: try parseNet(policy["net"]), unixSockets: sockets,
                         exec: try parseExec(policy["exec"]), wallSeconds: wall)
}

public func parseLaunchSpec(_ line: Data) throws -> LaunchSpec {
    guard let any = try? JSONSerialization.jsonObject(with: line), let top = any as? [String: Any] else {
        throw SpecFailure(error: badSpec("launch spec is not a JSON object"), runId: nil, dataDir: nil, sandbox: "enforce")
    }
    var runId: String? = nil
    var dataDir: String? = nil
    let sandbox = (top["sandbox"] as? String) ?? "enforce"
    do {
        let id = try string(top["runId"], "runId")
        guard runIdPattern.firstMatch(in: id, range: NSRange(id.startIndex..., in: id)) != nil else { throw badSpec("runId must be run_ plus 26 Crockford Base32 characters") }
        runId = id
        let data = try string(top["dataDir"], "dataDir")
        guard data.hasPrefix("/") else { throw badSpec("dataDir must be absolute") }
        dataDir = data
        let spec = try object(top, "launch spec", keys: ["v", "runId", "program", "args", "cwd", "sandbox", "policy", "env", "dataDir", "servicePid", "graceMs"],
                              required: ["v", "runId", "program", "args", "cwd", "sandbox", "env", "dataDir", "servicePid"])
        guard try int(spec["v"], "v", min: 1, max: 1) == 1 else { throw badSpec("v must be 1") }
        let program = try string(spec["program"], "program")
        guard program.hasPrefix("/") else { throw badSpec("program must be an absolute path") }
        guard let argList = spec["args"] as? [Any] else { throw badSpec("args must be an array") }
        let args = try argList.enumerated().map { index, item -> String in
            guard let text = item as? String, !text.contains("\0") else { throw badSpec("args[\(index)] must be a string") }
            return text
        }
        let cwd = try string(spec["cwd"], "cwd")
        guard cwd.hasPrefix("/") else { throw badSpec("cwd must be absolute") }
        guard let envDict = spec["env"] as? [String: Any] else { throw badSpec("env must be an object") }
        var env: [String: String] = [:]
        for (key, value) in envDict {
            guard !key.isEmpty, !key.contains("="), !key.contains("\0"), let text = value as? String, !text.contains("\0") else { throw badSpec("env.\(key) must be a string without NUL") }
            env[key] = text
        }
        let servicePid = try int(spec["servicePid"], "servicePid", min: 1, max: Int(Int32.max))
        let graceMs = spec["graceMs"] == nil ? 3000 : try int(spec["graceMs"], "graceMs", min: 0, max: 600_000)
        var policy: SandboxPolicy? = nil
        switch sandbox {
        case "enforce":
            guard spec["policy"] != nil else { throw badSpec("policy is required when sandbox is enforce") }
            try checkRealPath(data, "dataDir")
            policy = try parsePolicy(spec["policy"], dataDir: data)
        case "none":
            guard spec["policy"] == nil else { throw badSpec("policy is not allowed when sandbox is none") }
        default: throw badSpec("sandbox must be enforce or none")
        }
        return LaunchSpec(runId: id, program: program, args: args, cwd: cwd, policy: policy, env: env,
                          dataDir: data, servicePid: pid_t(servicePid), graceMs: graceMs)
    } catch let error as SetupError {
        throw SpecFailure(error: error, runId: runId, dataDir: dataDir, sandbox: sandbox == "none" ? "none" : "enforce")
    }
}

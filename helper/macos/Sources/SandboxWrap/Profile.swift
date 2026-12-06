import Foundation

// Policy SBPL (06b Section 10.1: Bottom-up rule (Fixing rule)BaseProfile.sb) In the front, the following is the following line, which is the following group of 3, 4, 7 and the restart program, and the priority of the later.
// Every single thing that's obvious.deny Both with running marks; all paths are real (Spec.swift Checked.

public let baseProfileVersion = 1
public var mechanism: String { "sandbox-exec/base-v\(baseProfileVersion)" }

func quoted(_ text: String) -> String {
    "\"" + text.replacingOccurrences(of: "\\", with: "\\\\").replacingOccurrences(of: "\"", with: "\\\"") + "\""
}

func regexEscaped(_ text: String) -> String {
    var out = ""
    for ch in text {
        if "\\^$.|?*+()[]{}".contains(ch) { out.append("\\") }
        out.append(ch)
    }
    return out
}

func pathFilter(_ rule: PathRule) -> String {
    rule.subtree ? "(subpath \(quoted(rule.path)))" : "(literal \(quoted(rule.path)))"
}

func ancestors(of path: String) -> [String] {
    var out: [String] = []
    var current = (path as NSString).deletingLastPathComponent
    while true {
        out.append(current)
        if current == "/" { return out }
        current = (current as NSString).deletingLastPathComponent
    }
}

/// writeDenyPatterns A translation of regex (06b Section 10.1 Group 4, PHYSICAL sandbox-runtime It's...globToRegex): root The blogger says:
/// `** /`♪ (.* /)?, at the end `**`* Reproduced as received.`*`♪ And then I'm gonna be like a ♪
func patternRegex(_ item: PathPattern) -> String {
    var body = ""
    let segments = item.pattern.split(separator: "/")
    for (index, segment) in segments.enumerated() {
        let last = index == segments.count - 1
        if segment == "**" { body += last ? ".*" : "(.*/)?"; continue }
        body += segment.split(separator: "*", omittingEmptySubsequences: false).map { regexEscaped(String($0)) }.joined(separator: "[^/]*")
        if !last { body += "/" }
    }
    let head = item.root == "/" ? "^/" : "^" + regexEscaped(item.root) + "/"
    return "(regex \(quoted(head + body + "$")))"
}

struct WriteDenyExpansion { var filters: [String] = []; var moveFilters: [String] = [] }

func expandWriteDeny(_ rules: [PathRule], _ patterns: [PathPattern]) -> WriteDenyExpansion {
    var out = WriteDenyExpansion()
    var anchors: [String] = []
    for rule in rules {
        out.filters.append(pathFilter(rule))
        out.moveFilters.append(pathFilter(rule))
        anchors.append((rule.path as NSString).deletingLastPathComponent)
    }
    for item in patterns {
        let regex = patternRegex(item)
        out.filters.append(regex)
        out.moveFilters.append(regex)
        anchors.append(item.root)
    }
    // Non-transferability: refusal to move the superiors and mode of protected path root The police and their superiors (shows)sandbox-runtime It's...moveBlockingFilters).
    var seen = Set<String>()
    for anchor in anchors {
        for dir in [anchor] + (anchor == "/" ? [] : ancestors(of: anchor)) where seen.insert(dir).inserted {
            out.moveFilters.append("(literal \(quoted(dir)))")
        }
    }
    return out
}

public func baseProfileText(tag: String) -> String {
    String(decoding: PackageResources.BaseProfile_sb, as: UTF8.self).replacingOccurrences(of: "{runTag}", with: tag)
}

public func buildProfile(_ spec: LaunchSpec, _ policy: SandboxPolicy) -> String {
    let tag = " (with message \(quoted(spec.runId)))"
    var lines = [baseProfileText(tag: tag), ";; ---- 以下随策略生成 ----"]
    func deny(_ ops: String, _ filters: [String]) {
        if !filters.isEmpty { lines.append("(deny \(ops)\(tag) " + filters.joined(separator: " ") + ")") }
    }

    switch policy.exec {
    case .any: lines.append("(allow process-exec)")
    case .initialOnly: lines.append("(allow process-exec (literal \(quoted(resolvedProgram(spec.program)))))")
    case .allow(let rules):
        lines.append("(allow process-exec (literal \(quoted(resolvedProgram(spec.program)))) " + rules.map(pathFilter).joined(separator: " ") + ")")
    }

    lines.append("(allow file-read*)")
    deny("file-read*", policy.readDeny.map(pathFilter))

    if !policy.write.isEmpty { lines.append("(allow file-write* " + policy.write.map(pathFilter).joined(separator: " ") + ")") }
    let expansion = expandWriteDeny(policy.writeDeny, policy.writeDenyPatterns)
    deny("file-write*", expansion.filters)
    if !expansion.filters.isEmpty { deny("file-write-unlink file-write-create", expansion.moveFilters) }

    // The data catalogue is not readable in any policy (06 Section 4.1), after the read-written rules.
    let data = PathRule(path: spec.dataDir, subtree: true)
    deny("file-read*", [pathFilter(data)])
    deny("file-write*", [pathFilter(data)])

    lines.append("(allow system-socket)")
    switch policy.net {
    case .none: break
    case .proxy(let port, .proxyOnly):
        lines.append("(allow network-outbound (remote tcp \(quoted("localhost:\(port)"))))")
    case .proxy(_, .denyPorts(let ports)):
        // Release and refuse.tcp, udp Write it together: deny default) Only when you're at the bottom tcp, the port of the post-writing file is denied validity (F2 The news is that the police are not using the police.macOS 26.2).
        lines.append("(allow network-bind (local ip \"localhost:*\"))")
        lines.append("(allow network-inbound (local ip \"localhost:*\"))")
        lines.append("(allow network-outbound (remote tcp \"localhost:*\") (remote udp \"localhost:*\"))")
        deny("network-outbound", ports.map { "(remote tcp \(quoted("localhost:\($0)"))) (remote udp \(quoted("localhost:\($0)")))" })
    }
    // Use the description (in %2)F2, macOS 26.2, V-06-18): path-literal I'm not sure I'm going to be able to do this.subpath Recognize the entire directory.
    if !policy.unixSockets.isEmpty {
        let filters = policy.unixSockets.map { "(remote unix-socket (\($0.subtree ? "subpath" : "path-literal") \(quoted($0.path))))" }
        lines.append("(allow network-outbound " + filters.joined(separator: " ") + ")")
    }
    return lines.joined(separator: "\n") + "\n"
}

/// process-exec Compare it with the true path: the target is to release the file to which it points when the symbol link.
func resolvedProgram(_ program: String) -> String {
    guard let resolved = realpath(program, nil) else { return program }
    defer { free(resolved) }
    return String(cString: resolved)
}

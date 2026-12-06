import Darwin
import Foundation

// sandbox-watch（06b 第 6.5 节，Z-234）：常驻读系统日志里 sender == "Sandbox" 的违规记录，按规则带的运行标记
// （打底和每条显式 deny 的 with message，第 10.1 节第 1 组）每条打一行 WatchedDenial 到标准输出。
// 日志的实时流没有公开的接口（OSLogStore 只能读已落盘的，读本机全部要管理员），所以起一个子进程 /usr/bin/log stream；
// 普通用户读得到，不要授权（V-06-2）。生命周期写在标准错误上，一行一个 JSON：{"watch":"ready",…}、{"watch":"error",…}。
// 退出：收到 SIGTERM、SIGINT、SIGHUP，或起它的进程不在了，退出码 0；log stream 起不来、10 秒内没看到自检记录、
// 中途退出，退出码 69，本机服务据此重启它或在 SandboxSupport.detection 里去掉 os_log。
// 它自己是进程组长（组号就是它的进程号），强杀时要对整组发信号。

let logTool = "/usr/bin/log"
public let watchUnavailableExitCode: Int32 = 69
let watchReadySeconds = 10.0

/// 实测的记录格式（macOS 26.2）：首行 "Sandbox: <进程名>(<进程号>) deny(<n>) <操作> <目标>"，规则的 message 另起一行。
/// 合并的重复记录以 "<n> duplicate report(s) for Sandbox: …" 开头，不当新的一条（同一个操作和目标已经交过）。
private let denialLine = try! NSRegularExpression(pattern: "^Sandbox: (.+)\\((\\d+)\\) deny\\(\\d+\\) (\\S+)(?: (.*))?$")
private let runTag = try! NSRegularExpression(pattern: "^run_[0-9A-HJKMNP-TV-Z]{26}$")

/// 06 第 4.4 节：forbidden-link-priv 算写（建链接）；signal、lsopen 一类记 exec；mach-lookup、sysctl 一类记 read。
/// 认不出的操作名记 exec（X0-07 的归法）。
func denialOp(_ operation: String) -> String {
    if operation.hasPrefix("file-read") { return "read" }
    if operation.hasPrefix("file-write") || operation.hasPrefix("file-link") || operation.hasPrefix("forbidden-link") || operation == "file-ioctl" { return "write" }
    if operation.hasPrefix("network") { return "net" }
    for prefix in ["mach-lookup", "sysctl", "process-info", "iokit", "ipc-posix", "user-preference"] where operation.hasPrefix(prefix) { return "read" }
    return "exec"
}

private let logTimestamp: DateFormatter = {
    let formatter = DateFormatter()
    formatter.locale = Locale(identifier: "en_US_POSIX")
    formatter.dateFormat = "yyyy-MM-dd HH:mm:ss.SSSSSSZ"
    return formatter
}()

/// 日志的一条 → WatchedDenial；不是违规记录、或认不出运行标记的，返回 nil（丢弃）。
func watchedDenial(eventMessage: String, timestamp: String?) -> [String: Any]? {
    let lines = eventMessage.split(separator: "\n", omittingEmptySubsequences: true).map(String.init)
    guard let first = lines.first else { return nil }
    let range = NSRange(first.startIndex..., in: first)
    guard let match = denialLine.firstMatch(in: first, range: range), let pidText = Range(match.range(at: 2), in: first),
          let opText = Range(match.range(at: 3), in: first), let pid = Int(first[pidText]) else { return nil }
    let tag = lines.dropFirst().map { $0.trimmingCharacters(in: .whitespaces) }
        .first { runTag.firstMatch(in: $0, range: NSRange($0.startIndex..., in: $0)) != nil }
    guard let runId = tag else { return nil }
    let operation = String(first[opText])
    var target = "unknown"
    if let targetText = Range(match.range(at: 4), in: first) {
        let trimmed = first[targetText].trimmingCharacters(in: .whitespaces)
        if !trimmed.isEmpty { target = trimmed }
    }
    let at = timestamp.flatMap { logTimestamp.date(from: $0) }.map { Int64(($0.timeIntervalSince1970 * 1000).rounded()) } ?? nowMs()
    return ["runId": runId, "op": denialOp(operation), "operation": operation, "target": target, "pid": pid, "at": at]
}

private func lifecycle(_ fields: [String: Any]) {
    guard let data = try? JSONSerialization.data(withJSONObject: fields, options: [.sortedKeys]) else { return }
    FileHandle.standardError.write(data + Data("\n".utf8))
}

private func writeAll(_ fd: Int32, _ data: Data) -> Bool {
    data.withUnsafeBytes { raw in
        guard let base = raw.baseAddress else { return true }
        var offset = 0
        while offset < raw.count {
            let n = write(fd, base + offset, raw.count - offset)
            if n < 0 { if errno == EINTR { continue }; return false }
            offset += n
        }
        return true
    }
}

private func spawnQuiet(_ path: String, _ args: [String], stdoutFd: Int32? = nil) -> pid_t? {
    var actions: posix_spawn_file_actions_t?
    posix_spawn_file_actions_init(&actions)
    defer { posix_spawn_file_actions_destroy(&actions) }
    posix_spawn_file_actions_addopen(&actions, 0, "/dev/null", O_RDONLY, 0)
    if let fd = stdoutFd { posix_spawn_file_actions_adddup2(&actions, fd, 1) } else { posix_spawn_file_actions_addopen(&actions, 1, "/dev/null", O_WRONLY, 0) }
    posix_spawn_file_actions_addopen(&actions, 2, "/dev/null", O_WRONLY, 0)
    let argv: [UnsafeMutablePointer<CChar>?] = ([path] + args).map { strdup($0) } + [nil]
    defer { for arg in argv { free(arg) } }
    var pid: pid_t = 0
    let rc = posix_spawn(&pid, path, &actions, nil, argv, environ)
    return rc == 0 ? pid : nil
}

final class Watcher {
    let queue = DispatchQueue(label: "sandbox-watch")
    let canary = "product-watch-canary-" + String(UInt64.random(in: 0...UInt64.max), radix: 16)
    var logPid: pid_t = 0
    var ready = false
    var finishing = false
    var sources: [DispatchSourceProtocol] = []
    let begun = Date()

    func finish(_ code: Int32, _ message: String? = nil) -> Never {
        queue.sync { finishing = true }
        if let message { lifecycle(["watch": "error", "message": message]) }
        if logPid > 0 {
            _ = kill(logPid, SIGTERM)
            let deadline = Date().addingTimeInterval(1)
            var status: Int32 = 0
            while waitpid(logPid, &status, WNOHANG) == 0 && Date() < deadline { usleep(10_000) }
            if waitpid(logPid, &status, WNOHANG) == 0 { _ = kill(logPid, SIGKILL); _ = waitpid(logPid, &status, 0) }
        }
        exit(code)
    }

    /// 读 log stream 的输出：自检记录用来确认流已经通了；违规记录转成 WatchedDenial 写到标准输出。
    func read(fd: Int32) {
        var buffer = Data()
        var chunk = [UInt8](repeating: 0, count: 65536)
        while true {
            let n = Darwin.read(fd, &chunk, chunk.count)
            if n < 0 && errno == EINTR { continue }
            if n <= 0 { break }
            buffer.append(contentsOf: chunk[0..<n])
            while let newline = buffer.firstIndex(of: 0x0A) {
                let line = buffer[buffer.startIndex..<newline]
                buffer.removeSubrange(buffer.startIndex...newline)
                handle(line: Data(line))
            }
        }
        let quitting = queue.sync { finishing }
        if !quitting { finish(watchUnavailableExitCode, "log stream exited") }
    }

    func handle(line: Data) {
        guard let object = try? JSONSerialization.jsonObject(with: line) as? [String: Any],
              let message = object["eventMessage"] as? String else { return }
        if message.contains(canary) {
            let first = queue.sync { () -> Bool in defer { ready = true }; return !ready }
            if first { lifecycle(["watch": "ready", "logPid": Int(logPid), "ms": Int(Date().timeIntervalSince(begun) * 1000)]) }
            return
        }
        guard let denial = watchedDenial(eventMessage: message, timestamp: object["timestamp"] as? String),
              let data = try? JSONSerialization.data(withJSONObject: denial, options: [.sortedKeys]) else { return }
        // 读的一方不在了（本机服务关了管道）就当它走了
        if !writeAll(1, data + Data("\n".utf8)) { finish(0) }
    }

    /// 流通没通只能看自检：每 250 毫秒用 sandbox-exec 触发一条带 canary 的拒绝，直到在流里读到它。
    func pingUntilReady() {
        let profile = "(version 1)(allow default)(deny file-read-data (literal \"/usr/bin/true\") (with message \"\(canary)\"))"
        while !queue.sync(execute: { ready }) {
            if Date().timeIntervalSince(begun) > watchReadySeconds { finish(watchUnavailableExitCode, "log stream showed no sandbox records within \(Int(watchReadySeconds)) s") }
            if let pid = spawnQuiet(sandboxExec, ["-p", profile, "/bin/cat", "/usr/bin/true"]) {
                var status: Int32 = 0
                _ = waitpid(pid, &status, 0)
            }
            usleep(250_000)
        }
    }

    func run() -> Never {
        signal(SIGPIPE, SIG_IGN)
        let parent = getppid()
        if parent == 1 { exit(0) }
        for sig in [SIGTERM, SIGINT, SIGHUP] {
            signal(sig, SIG_IGN)
            let source = DispatchSource.makeSignalSource(signal: sig, queue: .global())
            source.setEventHandler { [unowned self] in self.finish(0) }
            source.resume()
            sources.append(source)
        }
        let parentSource = DispatchSource.makeProcessSource(identifier: parent, eventMask: .exit, queue: .global())
        parentSource.setEventHandler { [unowned self] in self.finish(0) }
        parentSource.resume()
        sources.append(parentSource)
        if getppid() != parent { exit(0) }

        // 自己当进程组长，log stream 在同一组里：本进程被强杀时 log stream 不会跟着退（实测，管道断了也照跑），
        // 起它的一方对整组（进程号取负）发 SIGKILL 才收得干净。
        _ = setpgid(0, 0)
        var fds: [Int32] = [0, 0]
        guard pipe(&fds) == 0 else { finish(watchUnavailableExitCode, "pipe: \(String(cString: strerror(errno)))") }
        _ = fcntl(fds[0], F_SETFD, FD_CLOEXEC)
        guard let pid = spawnQuiet(logTool, ["stream", "--style", "ndjson", "--predicate", "sender == \"Sandbox\""], stdoutFd: fds[1]) else {
            finish(watchUnavailableExitCode, "cannot start \(logTool)")
        }
        logPid = pid
        close(fds[1])
        let reader = Thread { [unowned self] in self.read(fd: fds[0]) }
        reader.start()
        pingUntilReady()
        while true { sleep(3600) }
    }
}

public func sandboxWatchMain() -> Never {
    Watcher().run()
}

import Darwin
import Foundation

// sandbox-watch (06b Section 6.5, Z-234: In the permanent reading system log sender == "Sandbox" The record of violations, the standard tags
// (Back and every single visible form)deny It's...with message Section 10.1 Group 1) and lined each WatchedDenial To standard output.
// There are no open interfaces for the real-time stream of the log (OSLogStore Read only the down-boarded, all the readers want) so start a subprocess/usr/bin/log stream;
// Read without authorization by ordinary users (%)V-06-2) Life cycle written on standard error, one line JSON:{"watch":"ready",...},{"watch":"error",...}.
// Withdrawal: received SIGTERM, SIGINT, SIGHUP Or the process of starting it is gone, exit code 0; log stream I can't get up. I don't see a self-check in 10 seconds.
// Exit in the middle, exit code 69. This is where the service restarts it or SandboxSupport.detection Get it out of there.os_log.
// It's the process leader, and it's gonna signal the whole group when it's killed.

let logTool = "/usr/bin/log"
public let watchUnavailableExitCode: Int32 = 69
let watchReadySeconds = 10.0

/// A measured record format (in macOS 26.2: First line "Sandbox: Process name (Procedure No.)deny (<n"Opportunity, "in the rules.message Let's get another line.
/// Consolidated duplicate record with " <n> duplicate report (s) for Sandbox:"...the beginning, not the new one.
private let denialLine = try! NSRegularExpression(pattern: "^Sandbox: (.+)\\((\\d+)\\) deny\\(\\d+\\) (\\S+)(?: (.*))?$")
private let runTag = try! NSRegularExpression(pattern: "^run_[0-9A-HJKMNP-TV-Z]{26}$")

/// Section 4.4: forbidden-link-priv Counting (linking); signal, lsopen First category exec; mach-lookup, sysctl First category read.
/// Unrecognized operational name exec (X0-07- I'm not going to do it.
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

/// A log.WatchedDenial;not a violation record or failure to recognize a running tag, return nil (screws)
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

    /// Read it.log stream Output: Self-checking records to confirm flow is passed; violation records are converted WatchedDenial Write to standard output.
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
        // The reading party is gone.
        if !writeAll(1, data + Data("\n".utf8)) { finish(0) }
    }

    /// The circulation is not working, but self-censorship: every 250 ms sandbox-exec Trigger a belt canary And refused until it was read in the stream.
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

        // The government is not a party leader.log stream In the same group: when this process is being forcefully killed log stream No retreat.
        // The one who's up there is going to fire the whole group.SIGKILL I'm not gonna take it.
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

import Darwin
import Foundation

// sandbox-run steps (in the case of the 06b Section 6.3: Read a line of start-up instructions and verify enforce Translation SBPL♪ And by the way ♪sandbox-exec Start.none, directly initiating the operation;
// Both are on the top. Marks are on.started.json Release (List)Z-409)→
// The target went into the new process group, inherited the remaining standard input output, and the packaging process then shut down its three guardianships (termination signal).servicePid No, no, no. Wall clock ceiling.
// The rest of the group ends after the main process is out, then the temporary file is renamed, and the target exit code is withdrawn.

public let setupExitCode: Int32 = 125
let sandboxExec = "/usr/bin/sandbox-exec"
let execFailedStatus: Int32 = 71   // sandbox-exec For yourself.execvp Exit code when target fails (X0-03 (Inventory)

func nowMs() -> Int64 { Int64((Date().timeIntervalSince1970 * 1000).rounded()) }

func eprint(_ text: String) { FileHandle.standardError.write(Data(("product-helper: " + text + "\n").utf8)) }

func signalName(_ sig: Int32) -> String {
    let names: [Int32: String] = [SIGHUP: "SIGHUP", SIGINT: "SIGINT", SIGQUIT: "SIGQUIT", SIGILL: "SIGILL", SIGTRAP: "SIGTRAP",
                                  SIGABRT: "SIGABRT", SIGBUS: "SIGBUS", SIGFPE: "SIGFPE", SIGKILL: "SIGKILL", SIGUSR1: "SIGUSR1",
                                  SIGSEGV: "SIGSEGV", SIGUSR2: "SIGUSR2", SIGPIPE: "SIGPIPE", SIGALRM: "SIGALRM", SIGTERM: "SIGTERM",
                                  SIGXCPU: "SIGXCPU", SIGXFSZ: "SIGXFSZ"]
    return names[sig] ?? "SIG\(sig)"
}

func runDir(runId: String, dataDir: String) -> String { dataDir + "/exec/runs/" + runId }

/// The files in the running directory are always written in the same temporary file as the directory and rename: the reading party must have the complete name when it sees it.06b Section 6.4.
@discardableResult
func writeRunFile(runId: String, dataDir: String, name: String, object: [String: Any]) -> Bool {
    let dir = runDir(runId: runId, dataDir: dataDir)
    do {
        try FileManager.default.createDirectory(atPath: dir, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        let data = try JSONSerialization.data(withJSONObject: object, options: [.sortedKeys])
        let tmp = dir + "/.\(name).tmp-\(getpid())"
        try data.write(to: URL(fileURLWithPath: tmp))
        guard rename(tmp, dir + "/" + name) == 0 else { eprint("rename \(name) failed: errno \(errno)"); return false }
        return true
    } catch {
        eprint("write \(name) failed: \(error)")
        return false
    }
}

func writeResult(runId: String, dataDir: String, sandbox: String, fields: [String: Any]) {
    var result: [String: Any] = ["v": 1, "runId": runId, "endedAt": nowMs(), "exitCode": NSNull(), "signal": NSNull(), "killed": "no",
                                 "sandbox": sandbox, "leftovers": [Any](), "reaped": 0, "mechanism": sandbox == "none" ? "none" : mechanism]
    result.merge(fields) { _, new in new }
    writeRunFile(runId: runId, dataDir: dataDir, name: "result.json", object: result)
}

/// Marks started (in %2)Z-409 The target is still hanging, and a single directive is not executed, so it must have been unwieldy without a mark; the outcome document is missing and marked, and the packaging process is gone.
/// If you can't write the tag, you won't let go: otherwise, when the packaging process is gone, the service will miscalculate "may have run" as "not up."
func writeStarted(_ spec: LaunchSpec, pid: pid_t, startedAt: Int64) -> Bool {
    writeRunFile(runId: spec.runId, dataDir: spec.dataDir, name: "started.json",
                 object: ["v": 1, "runId": spec.runId, "pid": Int(pid), "startedAt": startedAt])
}

func abandonSuspended(_ child: pid_t, _ spec: LaunchSpec) -> Int32 {
    _ = kill(child, SIGKILL)
    _ = waitStatus(child)
    return setupFailure(spec, SetupError(code: "sandbox_failed", message: "cannot write the started marker in the run directory; target not started"))
}

func setupFailure(_ spec: LaunchSpec, _ error: SetupError) -> Int32 {
    eprint("\(error.code): \(error.message)")
    writeResult(runId: spec.runId, dataDir: spec.dataDir, sandbox: spec.policy == nil ? "none" : "enforce",
                fields: ["setupError": ["code": error.code, "message": error.message]])
    return setupExitCode
}

final class Monitor {
    let lock = NSLock()
    let queue = DispatchQueue(label: "product-helper.monitor")
    let stopDone = DispatchSemaphore(value: 0)
    var pid: pid_t = 0
    var pendingStop: (String, Int)? = nil
    var stopping = false
    var finished = false
    var trigger: String? = nil
    var killed = "no"
    var snapshot: [ProcInfo] = []
    var sources: [DispatchSourceProtocol] = []

    /// The group will send a stop signal.graceMs If there's a process in the group, we kill them; we start with a descendant in the chain, and we report it after.leftovers.
    func beginStop(_ why: String, graceMs: Int) {
        lock.lock()
        if pid == 0 { pendingStop = pendingStop ?? (why, graceMs); lock.unlock(); return }
        if stopping || finished { lock.unlock(); return }
        stopping = true
        trigger = why
        killed = "graceful"
        let group = pid
        lock.unlock()
        snapshot = descendants(of: group)
        _ = killpg(group, SIGTERM)
        let deadline = DispatchTime.now() + .milliseconds(graceMs)
        func poll() {
            if !groupAlive(group) { stopDone.signal(); return }
            if DispatchTime.now() >= deadline {
                lock.lock(); killed = "forced"; lock.unlock()
                _ = killpg(group, SIGKILL)
                stopDone.signal()
                return
            }
            queue.asyncAfter(deadline: .now() + .milliseconds(10), execute: poll)
        }
        queue.async(execute: poll)
    }

    func watch(spec: LaunchSpec) {
        for sig in [SIGTERM, SIGINT, SIGHUP] {
            signal(sig, SIG_IGN)
            let source = DispatchSource.makeSignalSource(signal: sig, queue: queue)
            source.setEventHandler { [unowned self] in self.beginStop("stop", graceMs: spec.graceMs) }
            source.resume()
            sources.append(source)
        }
        let service = DispatchSource.makeProcessSource(identifier: spec.servicePid, eventMask: .exit, queue: queue)
        service.setEventHandler { [unowned self] in self.beginStop("parent_gone", graceMs: 500) }
        service.resume()
        sources.append(service)
        if let wall = spec.policy?.wallSeconds {
            let timer = DispatchSource.makeTimerSource(queue: queue)
            timer.schedule(deadline: .now() + .milliseconds(Int((wall + 30) * 1000)))
            timer.setEventHandler { [unowned self] in self.beginStop("wall_limit", graceMs: spec.graceMs) }
            timer.resume()
            sources.append(timer)
        }
    }

    func started(_ child: pid_t, spec: LaunchSpec) {
        lock.lock()
        pid = child
        let pending = pendingStop
        lock.unlock()
        if let (why, grace) = pending { queue.async { self.beginStop(why, graceMs: grace) } }
        if !processAlive(spec.servicePid) { queue.async { self.beginStop("parent_gone", graceMs: 500) } }
    }
}

/// posix_spawn Public Settings: New Process Group, signal recovery default, inheriting standard input output errors only.
func spawnTarget(path: String, argv: [String], spec: LaunchSpec, suspended: Bool) -> (pid_t, Int32) {
    var attr: posix_spawnattr_t? = nil
    posix_spawnattr_init(&attr)
    defer { posix_spawnattr_destroy(&attr) }
    var all = sigset_t(); sigfillset(&all)
    var none = sigset_t(); sigemptyset(&none)
    posix_spawnattr_setsigdefault(&attr, &all)
    posix_spawnattr_setsigmask(&attr, &none)
    posix_spawnattr_setpgroup(&attr, 0)
    var flags = POSIX_SPAWN_SETPGROUP | POSIX_SPAWN_SETSIGDEF | POSIX_SPAWN_SETSIGMASK | POSIX_SPAWN_CLOEXEC_DEFAULT
    if suspended { flags |= POSIX_SPAWN_START_SUSPENDED }
    posix_spawnattr_setflags(&attr, Int16(flags))
    var actions: posix_spawn_file_actions_t? = nil
    posix_spawn_file_actions_init(&actions)
    defer { posix_spawn_file_actions_destroy(&actions) }
    for fd: Int32 in [0, 1, 2] { posix_spawn_file_actions_addinherit_np(&actions, fd) }
    posix_spawn_file_actions_addchdir_np(&actions, spec.cwd)
    var cArgv: [UnsafeMutablePointer<CChar>?] = argv.map { strdup($0) } + [nil]
    var cEnv: [UnsafeMutablePointer<CChar>?] = spec.env.sorted { $0.key < $1.key }.map { strdup("\($0.key)=\($0.value)") } + [nil]
    defer { cArgv.forEach { free($0) }; cEnv.forEach { free($0) } }
    var pid: pid_t = 0
    let rc = posix_spawn(&pid, path, &actions, &attr, &cArgv, &cEnv)
    return (pid, rc)
}

/// sandbox-exec When you get up, you wait for it to actually do the thing: start up, hang up.NOTE_EXEC Let go again.
/// Not yet.exec The exit was the failure of the rules, the collapse of the sandbox program or the absence of a target -- it was not a start-up success, and it was not a return to the unruled operation.
func awaitExec(_ pid: pid_t) -> Bool {
    let kq = kqueue()
    defer { close(kq) }
    var change = kevent(ident: UInt(pid), filter: Int16(EVFILT_PROC), flags: UInt16(EV_ADD | EV_ENABLE),
                        fflags: UInt32(NOTE_EXEC) | NOTE_EXIT, data: 0, udata: nil)
    let registered = kevent(kq, &change, 1, nil, 0, nil) == 0
    _ = kill(pid, SIGCONT)
    guard registered else { return false }
    while true {
        var event = kevent()
        let n = kevent(kq, nil, 0, &event, 1, nil)
        if n < 0 && errno == EINTR { continue }
        if n <= 0 { return false }
        if event.fflags & UInt32(NOTE_EXEC) != 0 { return true }
        if event.fflags & NOTE_EXIT != 0 { return false }
    }
}

func waitStatus(_ pid: pid_t) -> Int32 {
    var status: Int32 = 0
    while waitpid(pid, &status, 0) < 0 && errno == EINTR {}
    return status
}

func closeStdio() {
    let devNull = open("/dev/null", O_RDWR)
    guard devNull >= 0 else { return }
    for fd: Int32 in [0, 1, 2] { _ = dup2(devNull, fd) }
    if devNull > 2 { close(devNull) }
}

public func sandboxRunMain() -> Int32 {
    signal(SIGPIPE, SIG_IGN)
    let spec: LaunchSpec
    do {
        spec = try parseLaunchSpec(try readSpecLine())
    } catch let failure as SpecFailure {
        eprint("\(failure.error.code): \(failure.error.message)")
        if let runId = failure.runId, let dataDir = failure.dataDir {
            writeResult(runId: runId, dataDir: dataDir, sandbox: failure.sandbox,
                        fields: ["setupError": ["code": failure.error.code, "message": failure.error.message]])
        }
        return setupExitCode
    } catch let error as SetupError {
        eprint("\(error.code): \(error.message)")
        return setupExitCode
    } catch {
        eprint("bad_spec: \(error)")
        return setupExitCode
    }
    guard processAlive(spec.servicePid) else { return setupFailure(spec, badSpec("servicePid \(spec.servicePid) is not running")) }
    guard access(spec.program, X_OK) == 0 else {
        return setupFailure(spec, SetupError(code: "spawn_failed", message: "\(spec.program): \(String(cString: strerror(errno)))"))
    }

    let monitor = Monitor()
    monitor.watch(spec: spec)
    let startedAt = nowMs()
    let pid: pid_t
    if let policy = spec.policy {
        let profile = buildProfile(spec, policy)
        let (child, rc) = spawnTarget(path: sandboxExec, argv: [sandboxExec, "-p", profile, "--", spec.program] + spec.args, spec: spec, suspended: true)
        if rc != 0 { return setupFailure(spec, SetupError(code: rc == E2BIG ? "sandbox_failed" : "spawn_failed", message: "posix_spawn sandbox-exec: \(String(cString: strerror(rc)))")) }
        guard writeStarted(spec, pid: child, startedAt: startedAt) else { return abandonSuspended(child, spec) }
        if !awaitExec(child) {
            unlink(runDir(runId: spec.runId, dataDir: spec.dataDir) + "/started.json")
            let status = waitStatus(child)
            let exited = status & 0x7f == 0
            let code = (status >> 8) & 0xff
            if exited && code == execFailedStatus { return setupFailure(spec, SetupError(code: "spawn_failed", message: "sandbox-exec could not execute \(spec.program)")) }
            let how = exited ? "exited with \(code)" : "was killed by \(signalName(status & 0x7f))"
            return setupFailure(spec, SetupError(code: "sandbox_failed", message: "sandbox-exec \(how) before starting the target (profile rejected or sandbox crashed); not running without rules"))
        }
        pid = child
    } else {
        let (child, rc) = spawnTarget(path: spec.program, argv: [spec.program] + spec.args, spec: spec, suspended: true)
        if rc != 0 { return setupFailure(spec, SetupError(code: "spawn_failed", message: "posix_spawn: \(String(cString: strerror(rc)))")) }
        guard writeStarted(spec, pid: child, startedAt: startedAt) else { return abandonSuspended(child, spec) }
        _ = kill(child, SIGCONT)
        pid = child
    }
    closeStdio()
    monitor.started(pid, spec: spec)

    let status = waitStatus(pid)
    monitor.lock.lock()
    let wasStopping = monitor.stopping
    monitor.finished = true
    monitor.lock.unlock()
    var reaped = 0
    if wasStopping {
        monitor.stopDone.wait()
    } else {
        reaped = groupMemberCount(pid)
    }
    if reaped > 0 {
        // There are processes in the group after the main process exits: they are part of this operation and end together; zero are detected without sending a signal (see figure).06b Section 6.3 step 4, Z-289).
        _ = killpg(pid, SIGTERM)
        let deadline = Date().addingTimeInterval(Double(spec.graceMs) / 1000)
        while groupAlive(pid) && Date() < deadline { usleep(10_000) }
        if groupAlive(pid) { _ = killpg(pid, SIGKILL) }
    }
    monitor.lock.lock()
    let killed = monitor.killed
    let trigger = monitor.trigger
    monitor.lock.unlock()
    let leftovers = wasStopping
        ? monitor.snapshot.filter { processAlive($0.pid) && getpgid($0.pid) != pid }.map { ["pid": Int($0.pid), "command": $0.command] as [String: Any] }
        : []

    var fields: [String: Any] = ["pid": Int(pid), "startedAt": startedAt, "killed": killed, "leftovers": leftovers, "reaped": reaped]
    if let trigger { fields["trigger"] = trigger }
    let exitCode: Int32
    if status & 0x7f == 0 {
        exitCode = (status >> 8) & 0xff
        fields["exitCode"] = Int(exitCode)
    } else {
        fields["signal"] = signalName(status & 0x7f)
        exitCode = 128 + (status & 0x7f)
    }
    writeResult(runId: spec.runId, dataDir: spec.dataDir, sandbox: spec.policy == nil ? "none" : "enforce", fields: fields)
    return exitCode
}

import Darwin

// If you stop, check the offspring of this operation once in the chain of father and son (see also the table below).06b Section 6.3 step 4, Z-235: Only in public sysctl The schedule, no questions.

public struct ProcInfo { public let pid: pid_t; public let ppid: pid_t; public let command: String }

func processTable() -> [ProcInfo] {
    var mib: [Int32] = [CTL_KERN, KERN_PROC, KERN_PROC_ALL, 0]
    var size = 0
    guard sysctl(&mib, 4, nil, &size, nil, 0) == 0 else { return [] }
    let stride = MemoryLayout<kinfo_proc>.stride
    var procs = [kinfo_proc](repeating: kinfo_proc(), count: size / stride + 32)
    size = procs.count * stride
    guard sysctl(&mib, 4, &procs, &size, nil, 0) == 0 else { return [] }
    return procs.prefix(size / stride).map { proc in
        var comm = proc.kp_proc.p_comm
        let command = withUnsafeBytes(of: &comm) { raw in
            String(decoding: raw.prefix(while: { $0 != 0 }), as: UTF8.self)
        }
        return ProcInfo(pid: proc.kp_proc.p_pid, ppid: proc.kp_eproc.e_ppid, command: command)
    }
}

/// root All descendants of the root- In itself.
func descendants(of root: pid_t) -> [ProcInfo] {
    let table = processTable()
    var children: [pid_t: [ProcInfo]] = [:]
    for proc in table where proc.pid != proc.ppid { children[proc.ppid, default: []].append(proc) }
    var out: [ProcInfo] = []
    var queue = [root]
    var seen: Set<pid_t> = [root]
    while let next = queue.popLast() {
        for child in children[next] ?? [] where seen.insert(child.pid).inserted {
            out.append(child)
            queue.append(child.pid)
        }
    }
    return out
}

/// Number of processes in the process group that are still alive.reaped (06b Section 6.3 step 4, Z-289).
func groupMemberCount(_ pgid: pid_t) -> Int {
    var mib: [Int32] = [CTL_KERN, KERN_PROC, KERN_PROC_PGRP, pgid]
    var size = 0
    guard sysctl(&mib, 4, nil, &size, nil, 0) == 0 else { return 0 }
    let stride = MemoryLayout<kinfo_proc>.stride
    var procs = [kinfo_proc](repeating: kinfo_proc(), count: size / stride + 8)
    size = procs.count * stride
    guard sysctl(&mib, 4, &procs, &size, nil, 0) == 0 else { return 0 }
    return procs.prefix(size / stride).filter { $0.kp_proc.p_stat != SZOMB }.count
}

func groupAlive(_ pgid: pid_t) -> Bool { killpg(pgid, 0) == 0 || errno == EPERM }

func processAlive(_ pid: pid_t) -> Bool { kill(pid, 0) == 0 || errno == EPERM }

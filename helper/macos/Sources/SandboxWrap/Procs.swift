import Darwin

// 停止时按父子链查一次这次运行的后代（06b 第 6.3 节第 4 步，Z-235）：只用公开的 sysctl 进程表，不轮询。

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

/// root 的全部后代（不含 root 本身）。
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

/// 进程组里还活着的进程个数（不算僵尸），主进程退出后记进 reaped（06b 第 6.3 节第 4 步，Z-289）。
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

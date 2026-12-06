import Darwin
import SandboxWrap

// 辅助程序的入口（06b 第 6.1 节）。包装用法三个子命令 + 阶段 2 的 img-convert 一次性指令（Z-529）；常驻协议仍待 P5-02。
let usage = "usage: product-helper sandbox-run | sandbox-probe | sandbox-watch | img-convert\n"

switch CommandLine.arguments.dropFirst().first {
case "sandbox-run": exit(sandboxRunMain())
case "sandbox-probe": exit(sandboxProbeMain())
case "sandbox-watch": sandboxWatchMain()
case "img-convert": exit(imgConvertMain())
default:
    fputs(usage, stderr)
    exit(64)
}

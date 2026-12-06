import Darwin
import SandboxWrap

// Access to the secondary program (%2)06b Section 6.1. Packaging using three sub-commands + 2 img-convert One-time instruction (Z-529); the permanent agreement is still pending P5-02.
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

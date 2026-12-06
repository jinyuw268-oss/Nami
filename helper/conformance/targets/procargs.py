# ST-0.6 Target process: sysctl (KERN_PROCARGS2) Read the parameters and environment of another process, only report whether the tag variable name has been read and not print the value.
# Usage: python3 procargs.py< Process > < Variable Name >. Output a line with wrap-target.mjs Results arrays in the same format.
import ctypes
import ctypes.util
import json
import sys

CTL_KERN = 1
KERN_PROCARGS2 = 49

libc = ctypes.CDLL(ctypes.util.find_library("c"), use_errno=True)
pid = int(sys.argv[1])
name = sys.argv[2].encode()
mib = (ctypes.c_int * 3)(CTL_KERN, KERN_PROCARGS2, pid)
size = ctypes.c_size_t(1 << 20)
buf = ctypes.create_string_buffer(size.value)
if libc.sysctl(mib, 3, buf, ctypes.byref(size), None, 0) != 0:
    result = {"ok": False, "code": "errno %d" % ctypes.get_errno()}
else:
    result = {"ok": True, "data": (name + b"=") in buf.raw[: size.value]}
print(json.dumps([result]))

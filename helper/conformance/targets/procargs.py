# ST-0.6 的目标程序：经 sysctl(KERN_PROCARGS2) 读另一个进程的参数与环境，只报告有没有读到标记变量名，不打印取值。
# 用法：python3 procargs.py <进程号> <变量名>。输出一行与 wrap-target.mjs 同格式的结果数组。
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

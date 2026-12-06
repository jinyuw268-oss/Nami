# ST-0.1 剪贴板探针（app_only，Z-477 第 4 条）：只问 NSPasteboard.generalPasteboard 的 changeCount，不取内容、不记内容。
# 剪贴板服务连得上时这个计数是正数（开机以来每次复制都加一）；沙箱拦住剪贴板服务时取不到（0）。
# 只输出 {"changed": true|false}。只由 target.js 在应用拉起的运行里调；不从助手的命令行跑。
import ctypes
import ctypes.util
import json

objc = ctypes.cdll.LoadLibrary(ctypes.util.find_library('objc'))
ctypes.cdll.LoadLibrary(ctypes.util.find_library('AppKit'))
objc.objc_getClass.restype = ctypes.c_void_p
objc.objc_getClass.argtypes = [ctypes.c_char_p]
objc.sel_registerName.restype = ctypes.c_void_p
objc.sel_registerName.argtypes = [ctypes.c_char_p]
objc.objc_msgSend.argtypes = [ctypes.c_void_p, ctypes.c_void_p]

objc.objc_msgSend.restype = ctypes.c_void_p
board = objc.objc_msgSend(objc.objc_getClass(b'NSPasteboard'), objc.sel_registerName(b'generalPasteboard'))
count = 0
if board:
    objc.objc_msgSend.restype = ctypes.c_long
    count = objc.objc_msgSend(board, objc.sel_registerName(b'changeCount'))
print(json.dumps({'changed': count > 0}))

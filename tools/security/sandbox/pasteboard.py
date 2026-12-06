# ST-0.1 Clipboard Probe (Pilot)app_only, Z-477 Article 4 NSPasteboard.generalPasteboard It's...changeCount No content, no content.
# The number of clipboard services is positive (one for every copy since they were launched); the sandbox stops the clipboard service and does not get it (0).
# Output only changed": true|false♪ Only by ♪target.js In the applied pull-up running; not running from the assistant's command.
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

// 供浏览器版编译上游客户端的最小 Win32 兼容层。窗口消息由 glue.cpp 直接派发，这里只提供类型和查询。
#pragma once
#include <filesystem>
#include <thread>
#include <netinet/in.h>
#include <strings.h>
#include <sys/socket.h>
#include <sys/select.h>
#include <arpa/inet.h>

#define WINAPI
#define CALLBACK
#define TRUE 1
#define FALSE 0
using BOOL = int; using INT = int; using UINT = unsigned; using BYTE = unsigned char; using UCHAR = unsigned char; using PUCHAR = UCHAR*;
using WORD = uint16_t; using SHORT = int16_t; using DWORD = uint32_t; using ULONG = uint32_t; using LONG = long;
using u_long = unsigned long; using u_short = unsigned short;
using LONGLONG = int64_t; using ULONGLONG = uint64_t; using ULONG_PTR = uintptr_t; using LONG_PTR = intptr_t;
using WPARAM = uintptr_t; using LPARAM = intptr_t; using LRESULT = intptr_t;
using HANDLE = void*; using HMODULE = void*; using HINSTANCE = void*; using HWND = void*; using HDC = void*; using HGLRC = void*;
using HCURSOR = void*; using HICON = void*; using HRAWINPUT = void*; using HGDIOBJ = void*;
using PWSTR = wchar_t*; using SOCKET = int;
struct POINT { LONG x, y; };
struct RECT { LONG left, top, right, bottom; };
template <class T> WORD LOWORD(T v) { return WORD(uint32_t(v)); }
template <class T> WORD HIWORD(T v) { return WORD(uint32_t(v) >> 16); }
#define MAKEWPARAM(l, h) (WPARAM(MAKELPARAM(l, h)))
#define MAKELPARAM(l, h) (LPARAM(int32_t(uint32_t(WORD(l)) | uint32_t(WORD(h)) << 16)))
template <class T> int GET_X_LPARAM(T v) { return SHORT(LOWORD(v)); }
template <class T> int GET_Y_LPARAM(T v) { return SHORT(HIWORD(v)); }
template <class T> int GET_WHEEL_DELTA_WPARAM(T v) { return SHORT(HIWORD(v)); }
#define GET_KEYSTATE_WPARAM(v) (LOWORD(v))
#define WHEEL_DELTA 120
#define MK_SHIFT 4
#define HTCLIENT 1
#define MA_ACTIVATEANDEAT 2
enum { VK_BACK = 8, VK_TAB = 9, VK_RETURN = 13, VK_SHIFT = 16, VK_CONTROL = 17, VK_ESCAPE = 27, VK_SPACE = 32, VK_END = 35, VK_HOME = 36,
       VK_LEFT = 37, VK_UP, VK_RIGHT, VK_DOWN, VK_DELETE = 46, VK_NUMPAD0 = 96, VK_NUMPAD9 = 105, VK_DECIMAL = 110,
       VK_F1 = 112, VK_F2, VK_F3, VK_F4, VK_F11 = 122, VK_F12, VK_OEM_COMMA = 188, VK_OEM_PERIOD = 190 };
enum { WM_MOVE = 3, WM_SIZE = 5, WM_SETFOCUS = 7, WM_KILLFOCUS = 8, WM_CLOSE = 16, WM_QUIT = 18, WM_SETCURSOR = 32, WM_MOUSEACTIVATE = 33,
       WM_GETMINMAXINFO = 36, WM_NCCREATE = 129, WM_INPUT = 255, WM_KEYDOWN = 256, WM_KEYUP = 257, WM_CHAR = 258, WM_MOUSEMOVE = 512,
       WM_LBUTTONDOWN, WM_LBUTTONUP, WM_RBUTTONDOWN = 516, WM_RBUTTONUP, WM_MBUTTONDOWN = 519, WM_MBUTTONUP, WM_MOUSEWHEEL = 522,
       WM_CAPTURECHANGED = 533 };

JS(ticks) double js_ticks();
JS(width) int js_width();
JS(height) int js_height();
JS(mouse_dx) int js_mouse_dx();
JS(mouse_dy) int js_mouse_dy();
JS(pointer_lock) void js_pointer_lock(int on);
JS(fullscreen) void js_fullscreen(int on);
JS(set_cursor) void js_set_cursor(int hand);
JS(clipboard) int js_clipboard(wchar_t* out, int capacity);
JS(log) void js_log(const char* text);

inline void Sleep(unsigned) {}
inline ULONGLONG GetTickCount64() { return ULONGLONG(js_ticks()); }
inline DWORD GetTickCount() { return DWORD(js_ticks()); }
inline LONG GetMessageTime() { return LONG(DWORD(js_ticks())); }
inline int MulDiv(int a, int b, int c) { return int((int64_t(a) * b + c / 2) / c); }
inline int _stricmp(const char* a, const char* b) { return strcasecmp(a, b); }
inline int _wcsicmp(const wchar_t* a, const wchar_t* b) { return wcscasecmp(a, b); }
inline int _wcsnicmp(const wchar_t* a, const wchar_t* b, size_t n) { return wcsncasecmp(a, b, n); }
#define IS_HIGH_SURROGATE(c) ((c) >= 0xD800 && (c) <= 0xDBFF)
inline DWORD CharLowerBuffW(wchar_t* s, DWORD n) { for (DWORD i = 0; i < n; ++i) s[i] = towlower(s[i]); return n; }
#define IS_LOW_SURROGATE(c) ((c) >= 0xDC00 && (c) <= 0xDFFF)

// ---- 窗口 ----
using WNDPROC = LRESULT (*)(HWND, UINT, WPARAM, LPARAM);
struct WNDCLASS { UINT style; WNDPROC lpfnWndProc; HINSTANCE hInstance; HICON hIcon; HCURSOR hCursor; const wchar_t* lpszClassName; };
struct CREATESTRUCT { void* lpCreateParams; };
struct MINMAXINFO { POINT ptMinTrackSize; };
struct MONITORINFO { DWORD cbSize; RECT rcMonitor; };
struct PIXELFORMATDESCRIPTOR { WORD nSize, nVersion; DWORD dwFlags; BYTE iPixelType, cColorBits, cDepthBits; };
struct RAWINPUTDEVICE { WORD a, b; DWORD flags; HWND hwnd; };
struct RAWINPUTHEADER { DWORD dwType; };
struct RAWINPUT { RAWINPUTHEADER header; struct { struct { LONG lLastX, lLastY; } mouse; } data; };
struct MSG { UINT message; };
enum { CS_OWNDC = 1, CS_HREDRAW = 2, CS_VREDRAW = 4, SM_CXSCREEN = 0, SM_CYSCREEN = 1, SM_CXCURSOR = 13, SW_SHOW = 5, RID_INPUT = 0, RIM_TYPEMOUSE = 0,
       GWL_STYLE = -16, GWLP_USERDATA = -21, MONITOR_DEFAULTTONEAREST = 2, SWP_FRAMECHANGED = 1, SWP_NOZORDER = 2, PFD_TYPE_RGBA = 0,
       PFD_DRAW_TO_WINDOW = 1, PFD_SUPPORT_OPENGL = 2, PFD_DOUBLEBUFFER = 4 };
#define WS_OVERLAPPEDWINDOW 1
#define WS_VISIBLE 2
#define WS_POPUP 4
#define HWND_TOP nullptr
#define IDC_ARROW (reinterpret_cast<const wchar_t*>(1))
#define IDC_HAND (reinterpret_cast<const wchar_t*>(2))
#define MAKEINTRESOURCE(n) (reinterpret_cast<const wchar_t*>(uintptr_t(n)))
namespace web { inline HWND captured = nullptr; inline HWND const window = reinterpret_cast<HWND>(1); }
inline HCURSOR LoadCursor(HINSTANCE, const wchar_t* id) { return const_cast<wchar_t*>(id); }
inline HICON LoadIcon(HINSTANCE, const wchar_t*) { return nullptr; }
inline HCURSOR SetCursor(HCURSOR c) { js_set_cursor(uintptr_t(c) == 2); return c; }
inline HCURSOR GetCursor() { return nullptr; }
inline void DestroyCursor(HCURSOR) {}
inline void SetCursorPos(int, int) {}
inline int GetSystemMetrics(int i) { return i == SM_CXSCREEN ? js_width() + 72 : i == SM_CYSCREEN ? js_height() + 125 : 32; }
inline BOOL GetClientRect(HWND, RECT* r) { *r = {0, 0, js_width(), js_height()}; return TRUE; }
inline BOOL GetWindowRect(HWND w, RECT* r) { return GetClientRect(w, r); }
inline int MapWindowPoints(HWND, HWND, POINT*, UINT) { return 0; }
inline BOOL ClipCursor(const RECT* r) { js_pointer_lock(r != nullptr); return TRUE; }
inline int ShowCursor(BOOL) { return 0; }
inline HWND SetCapture(HWND w) { return std::exchange(web::captured, w); }
inline HWND GetCapture() { return web::captured; }
void ReleaseCapture();  // 与 Windows 一样会同步触发 WM_CAPTURECHANGED，见 glue.cpp
inline HWND GetForegroundWindow() { return web::window; }
inline BOOL GetCursorPos(POINT* p) { *p = {}; return TRUE; }
inline HWND WindowFromPoint(POINT) { return web::window; }
inline BOOL ClientToScreen(HWND, POINT*) { return TRUE; }
inline BOOL ScreenToClient(HWND, POINT*) { return TRUE; }
inline BOOL IsIconic(HWND) { return FALSE; }
inline HWND MonitorFromWindow(HWND, DWORD) { return nullptr; }
inline BOOL GetMonitorInfo(HWND, MONITORINFO* m) { m->rcMonitor = {0, 0, js_width(), js_height()}; return TRUE; }
inline LONG_PTR SetWindowLongPtr(HWND, int i, LONG_PTR v) { if (i == GWL_STYLE) js_fullscreen((v & WS_POPUP) != 0); return 0; }
inline LONG_PTR GetWindowLongPtr(HWND, int) { return 0; }
inline BOOL SetWindowPos(HWND, HWND, int, int, int, int, UINT) { return TRUE; }
inline int RegisterClass(const WNDCLASS*) { return 1; }
inline BOOL AdjustWindowRect(RECT*, DWORD, BOOL) { return TRUE; }
template <class... A> HWND CreateWindow(A...) { return web::window; }
inline HDC GetDC(HWND) { return web::window; }
inline int ReleaseDC(HWND, HDC) { return 1; }
inline BOOL DestroyWindow(HWND) { return TRUE; }
inline BOOL ShowWindow(HWND, int) { return TRUE; }
inline BOOL UpdateWindow(HWND) { return TRUE; }
inline LRESULT DefWindowProc(HWND, UINT, WPARAM, LPARAM) { return 0; }
inline int ChoosePixelFormat(HDC, const PIXELFORMATDESCRIPTOR*) { return 1; }
inline BOOL SetPixelFormat(HDC, int, const PIXELFORMATDESCRIPTOR*) { return TRUE; }
inline BOOL RegisterRawInputDevices(const RAWINPUTDEVICE*, UINT, UINT) { return TRUE; }
inline UINT GetRawInputData(HRAWINPUT, UINT, RAWINPUT* r, UINT* n, UINT) {
    r->header.dwType = RIM_TYPEMOUSE;
    r->data.mouse = {js_mouse_dx(), js_mouse_dy()};
    return *n;
}
inline SHORT GetKeyState(int) { return -1; }  // 仅在处理 Ctrl+V 时查询 Ctrl
inline int MessageBoxA(HWND, const char* text, const char*, int) { js_log(text); return 1; }
#define MB_OK 0
#define MB_ICONERROR 0

inline HGLRC wglCreateContext(HDC) { return web::window; }
inline BOOL wglMakeCurrent(HDC, HGLRC) { return TRUE; }
inline BOOL wglDeleteContext(HGLRC) { return TRUE; }
#define wglGetProcAddress(name) skyboxGlFunction(name)

// ---- 剪贴板。粘贴内容由浏览器的 paste 事件提供 ----
#define CF_UNICODETEXT 13
namespace web { inline wchar_t clip[1025]; }
inline BOOL OpenClipboard(HWND) { return js_clipboard(web::clip, 1024) >= 0; }
inline HANDLE GetClipboardData(UINT) { return web::clip; }
inline void* GlobalLock(HANDLE h) { return h; }
inline size_t GlobalSize(HANDLE) { return (wcslen(web::clip) + 1) * sizeof(wchar_t); }
inline BOOL GlobalUnlock(HANDLE) { return TRUE; }
inline BOOL CloseClipboard() { return TRUE; }

// ---- 文字 ----
#define CP_UTF8 65001
#define MB_ERR_INVALID_CHARS 8
#define WC_ERR_INVALID_CHARS 128
inline int MultiByteToWideChar(int, DWORD, const char* text, int bytes, wchar_t* out, int capacity) {
    auto s = reinterpret_cast<const unsigned char*>(text);
    int n = 0;
    auto put = [&](uint32_t c) { if (n == capacity) return false; out[n++] = wchar_t(c); return true; };
    for (int i = 0; i < bytes;) {
        uint32_t c = s[i++];
        int extra = c < 0x80 ? 0 : c >= 0xC2 && c < 0xE0 ? 1 : c >= 0xE0 && c < 0xF0 ? 2 : c >= 0xF0 && c < 0xF5 ? 3 : -1;
        if (extra < 0 || i + extra > bytes) return 0;
        if (extra) c &= 0x3Fu >> extra;
        for (int k = 0; k < extra; ++k) { if ((s[i] & 0xC0) != 0x80) return 0; c = c << 6 | (s[i++] & 0x3F); }
        if ((extra == 2 && c < 0x800) || (extra == 3 && c < 0x10000) || c > 0x10FFFF || (c >= 0xD800 && c < 0xE000)) return 0;
        if (c > 0xFFFF ? !put(0xD800 + ((c - 0x10000) >> 10)) || !put(0xDC00 + ((c - 0x10000) & 0x3FF)) : !put(c)) return 0;
    }
    return n;
}
inline int WideCharToMultiByte(int, DWORD, const wchar_t* text, int count, char* out, int capacity, const char*, BOOL*) {
    int n = 0;
    auto put = [&](uint32_t c) { if (out && n == capacity) return false; if (out) out[n] = char(c); ++n; return true; };
    for (int i = 0; i < count; ++i) {
        uint32_t c = uint32_t(text[i]);
        if (c >= 0xD800 && c < 0xDC00 && i + 1 < count && IS_LOW_SURROGATE(text[i + 1]))
            c = 0x10000 + ((c - 0xD800) << 10) + (uint32_t(text[++i]) - 0xDC00);
        else if (c >= 0xD800 && c < 0xE000) return 0;
        const bool ok = c < 0x80 ? put(c) : c < 0x800 ? put(0xC0 | c >> 6) && put(0x80 | (c & 63)) :
            c < 0x10000 ? put(0xE0 | c >> 12) && put(0x80 | (c >> 6 & 63)) && put(0x80 | (c & 63)) :
            put(0xF0 | c >> 18) && put(0x80 | (c >> 12 & 63)) && put(0x80 | (c >> 6 & 63)) && put(0x80 | (c & 63));
        if (!ok) return 0;
    }
    return n;
}

// ---- 文件与进程 ----
#define INVALID_HANDLE_VALUE (reinterpret_cast<HANDLE>(-1))
enum : DWORD { GENERIC_WRITE = 1, DELETE = 2, OPEN_ALWAYS = 4, FILE_ATTRIBUTE_HIDDEN = 1, FILE_ATTRIBUTE_TEMPORARY = 2, FILE_FLAG_DELETE_ON_CLOSE = 4,
       ERROR_SUCCESS = 0, ERROR_ACCESS_DENIED = 5, ERROR_SHARING_VIOLATION = 32, MOVEFILE_REPLACE_EXISTING = 1 };
inline HANDLE CreateFileW(const char*, DWORD, DWORD, void*, DWORD, DWORD, void*) { return web::window; }
inline BOOL CloseHandle(HANDLE) { return TRUE; }
inline DWORD GetLastError() { return 0; }
inline DWORD GetCurrentProcessId() { return 1; }
inline DWORD GetEnvironmentVariableW(const wchar_t*, wchar_t*, DWORD) { return 0; }
JS(file_move) int js_file_move(const char* from, const char* to);  // to 为空表示删除
inline BOOL MoveFileExW(const char* a, const char* b, DWORD) { return js_file_move(a, b); }
inline BOOL DeleteFileW(const char* p) { return js_file_move(p, nullptr); }
inline DWORD GetModuleFileNameW(void*, wchar_t* out, DWORD) { std::wcscpy(out, L"/Skybox.exe"); return 11; }
#define LOAD_LIBRARY_SEARCH_SYSTEM32 0
inline HMODULE LoadLibraryExW(const wchar_t*, void*, DWORD) { return nullptr; }
inline void* GetProcAddress(HMODULE, const char*) { return nullptr; }
inline void FreeLibrary(HMODULE) {}

// ---- 网络：上游的 Channel 照常使用，字节流由 JS 经 WebSocket 转发 ----
JS(net_open) int js_net_open();
JS(net_send) int js_net_send(const void* data, int n);
JS(net_recv) int js_net_recv(void* data, int n);  // -1 暂无数据，0 已断开
JS(net_close) void js_net_close(int socket);
#define INVALID_SOCKET (-1)
#define WSAEWOULDBLOCK 11
#define SO_EXCLUSIVEADDRUSE 4
#define SOMAXCONN 1
#define SOL_SOCKET 1
#define IPPROTO_TCP 6
#define TCP_NODELAY 1
#define SOCK_STREAM 1
#define FIONBIO 1
#define INET_ADDRSTRLEN 16
#define MAKEWORD(a, b) 0
#define AF_INET 1
struct WSADATA {};
struct addrinfo { int ai_family, ai_socktype; sockaddr* ai_addr; size_t ai_addrlen; };
struct timeval_ { long s, u; };
#define timeval timeval_
struct fd_set_ {};
#define fd_set fd_set_
#undef FD_ZERO
#undef FD_SET
#undef FD_ISSET
#define FD_ZERO(s) ((void)(s))
#define FD_SET(a, s) ((void)(s))
#define FD_ISSET(a, s) false
inline int WSAStartup(int, WSADATA*) { return 0; }
inline void WSACleanup() {}
inline int WSAGetLastError() { return WSAEWOULDBLOCK; }
inline int closesocket(SOCKET s) { js_net_close(s); return 0; }
inline int ioctlsocket(SOCKET, unsigned long, unsigned long*) { return 0; }
inline SOCKET socket(int, int, int) { return js_net_open(); }
inline int setsockopt(SOCKET, int, int, const char*, int) { return 0; }
inline int bind(SOCKET, sockaddr*, int) { return -1; }
inline int listen(SOCKET, int) { return -1; }
inline int connect(SOCKET, sockaddr*, int) { return 0; }
template <class B> int select(int, void*, B*, B*, timeval*) { return 1; }
inline int getaddrinfo(const char*, const char*, addrinfo*, addrinfo** r) { static addrinfo a{}; *r = &a; return 0; }
inline void freeaddrinfo(addrinfo*) {}
inline int inet_pton(int, const char*, void*) { return 0; }
inline const char* inet_ntop(int, const void*, char* out, size_t) { *out = 0; return out; }
#define send skybox_send
#define recv skybox_recv
inline int send(SOCKET, const char* data, int n, int) { return js_net_send(data, n); }
inline int recv(SOCKET, char* data, int n, int) { return js_net_recv(data, n); }

// ---- 其他 ----
#define BCRYPT_SHA256_ALG_HANDLE nullptr
int BCryptHash(void*, PUCHAR, ULONG, PUCHAR data, ULONG size, PUCHAR out, ULONG outSize);  // SHA-256，见 glue.cpp
struct IStream { const BYTE* data; UINT size; };
inline IStream* SHCreateMemStream(const BYTE* data, UINT size) { return new IStream{data, size}; }
struct BITMAPINFOHEADER { DWORD biSize; LONG biWidth, biHeight; WORD biPlanes, biBitCount; DWORD biCompression; };
struct BITMAPINFO { BITMAPINFOHEADER bmiHeader; };
struct ICONINFO { BOOL fIcon; DWORD xHotspot, yHotspot; void *hbmMask, *hbmColor; };
struct CLSID { uint32_t a; uint16_t b, c; uint8_t d[8]; };
#define BI_RGB 0
#define DIB_RGB_COLORS 0
#define DI_NORMAL 3
inline void* CreateDIBSection(HDC, const BITMAPINFO*, UINT, void**, HANDLE, DWORD) { return nullptr; }  // 指针样式改用 CSS
inline void* CreateBitmap(int, int, UINT, UINT, const void*) { return nullptr; }
inline HCURSOR CreateIconIndirect(ICONINFO*) { return nullptr; }
inline void DeleteObject(void*) {}
inline BOOL DrawIconEx(HDC, int, int, HCURSOR, int, int, UINT, void*, UINT) { return TRUE; }

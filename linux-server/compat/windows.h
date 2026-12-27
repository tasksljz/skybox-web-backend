// 仅供在 Linux 上编译 SkyboxServer 的最小 Win32 兼容层。不修改上游源码。
#pragma once
#include <arpa/inet.h>
#include <cerrno>
#include <csignal>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <chrono>
#include <dlfcn.h>
#include <fcntl.h>
#include <filesystem>
#include <netdb.h>
#include <netinet/in.h>
#include <netinet/tcp.h>
#include <string>
#include <strings.h>
#include <sys/ioctl.h>
#include <sys/select.h>
#include <sys/socket.h>
#include <thread>
#include <unistd.h>

#define WINAPI
#define TRUE 1
#define FALSE 0
using BOOL = int;
using DWORD = uint32_t;
using LONGLONG = int64_t;
using HANDLE = intptr_t;
using HMODULE = void*;
using HINSTANCE = void*;
using PWSTR = wchar_t*;
using SOCKET = int;

inline void Sleep(unsigned ms) { std::this_thread::sleep_for(std::chrono::milliseconds(ms)); }
inline int _stricmp(const char* a, const char* b) { return strcasecmp(a, b); }

// ---- sockets ----
#define INVALID_SOCKET (-1)
#define WSAEWOULDBLOCK EAGAIN
// Windows 上该选项禁止抢占端口。Linux 默认即禁止，SO_REUSEADDR 只用于快速重启。
#define SO_EXCLUSIVEADDRUSE SO_REUSEADDR
#define MAKEWORD(a, b) ((a) | ((b) << 8))
struct WSADATA {};
inline int WSAStartup(int, WSADATA*) { std::signal(SIGPIPE, SIG_IGN); return 0; }
inline void WSACleanup() {}
inline int WSAGetLastError() { return errno == EINPROGRESS || errno == EWOULDBLOCK ? EAGAIN : errno; }
inline int closesocket(SOCKET s) { return ::close(s); }
inline int ioctlsocket(SOCKET s, unsigned long op, u_long* value) {
    int on = int(*value);
    return ::ioctl(s, op, &on);
}
// Winsock 的 accept 使用 int* 长度参数。
inline SOCKET accept(SOCKET s, sockaddr* a, int* n) {
    socklen_t size = socklen_t(*n);
    SOCKET r = ::accept4(s, a, &size, SOCK_CLOEXEC);
    *n = int(size);
    return r;
}

// ---- files ----
#define INVALID_HANDLE_VALUE (HANDLE(-1))
#define GENERIC_WRITE 1
#define FILE_APPEND_DATA 4
#define FILE_SHARE_READ 1
#define CREATE_NEW 1
#define CREATE_ALWAYS 2
#define OPEN_EXISTING 3
#define OPEN_ALWAYS 4
#define FILE_ATTRIBUTE_NORMAL 0x80
#define FILE_FLAG_WRITE_THROUGH 0x80000000u
#define FILE_BEGIN SEEK_SET
#define FILE_END SEEK_END
#define MOVEFILE_REPLACE_EXISTING 1
#define MOVEFILE_WRITE_THROUGH 8
union LARGE_INTEGER { int64_t QuadPart; };
inline HANDLE CreateFileW(const char* path, DWORD, DWORD, void*, DWORD mode, DWORD attributes, void*) {
    int flags = O_WRONLY | O_CLOEXEC;
    if (attributes & FILE_FLAG_WRITE_THROUGH) flags |= O_DSYNC;
    if (mode == CREATE_NEW) flags |= O_CREAT | O_EXCL;
    if (mode == CREATE_ALWAYS) flags |= O_CREAT | O_TRUNC;
    if (mode == OPEN_ALWAYS) flags |= O_CREAT;
    return ::open(path, flags, 0644);
}
inline BOOL WriteFile(HANDLE f, const void* data, DWORD n, DWORD* written, void*) {
    ssize_t r = ::write(int(f), data, n);
    *written = r < 0 ? 0 : DWORD(r);
    return r >= 0;
}
inline BOOL SetFilePointerEx(HANDLE f, LARGE_INTEGER to, LARGE_INTEGER* at, DWORD whence) {
    off_t r = ::lseek(int(f), to.QuadPart, int(whence));
    if (at) at->QuadPart = r;
    return r >= 0;
}
inline BOOL GetFileSizeEx(HANDLE f, LARGE_INTEGER* n) {
    off_t here = ::lseek(int(f), 0, SEEK_CUR);
    n->QuadPart = ::lseek(int(f), 0, SEEK_END);
    ::lseek(int(f), here, SEEK_SET);
    return n->QuadPart >= 0;
}
inline BOOL SetEndOfFile(HANDLE f) { return !::ftruncate(int(f), ::lseek(int(f), 0, SEEK_CUR)); }
inline BOOL FlushFileBuffers(HANDLE f) { return !::fsync(int(f)); }
inline BOOL CloseHandle(HANDLE f) { return !::close(int(f)); }
inline BOOL MoveFileExW(const char* from, const char* to, DWORD) {
    int f = ::open(from, O_RDONLY | O_CLOEXEC);
    if (f < 0) return FALSE;
    bool synced = !::fsync(f);
    ::close(f);
    return synced && !::rename(from, to);
}

// ---- process ----
inline DWORD GetModuleFileNameW(void*, wchar_t* out, DWORD n) {
    auto path = std::filesystem::read_symlink("/proc/self/exe").wstring();
    if (path.size() >= n) return 0;
    std::wmemcpy(out, path.c_str(), path.size() + 1);
    return DWORD(path.size());
}
#define LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR 0
#define LOAD_LIBRARY_SEARCH_DEFAULT_DIRS 0
// 上游只会加载 python314.dll，这里换成系统的 libpython。
inline HMODULE LoadLibraryExW(const char*, void*, DWORD) {
    if (const char* chosen = std::getenv("SKYBOX_LIBPYTHON")) return dlopen(chosen, RTLD_NOW | RTLD_GLOBAL);
    for (const char* name : {"libpython3.14.so.1.0", "libpython3.13.so.1.0", "libpython3.12.so.1.0",
                             "libpython3.11.so.1.0"})
        if (void* dll = dlopen(name, RTLD_NOW | RTLD_GLOBAL)) return dll;
    return nullptr;
}
inline void* GetProcAddress(HMODULE dll, const char* name) { return dlsym(dll, name); }
inline void FreeLibrary(HMODULE) {}  // 重复卸载 CPython 不安全，进程退出时回收
#define CTRL_C_EVENT 0
#define CTRL_CLOSE_EVENT 2
#define CTRL_SHUTDOWN_EVENT 6
inline BOOL (*skyboxCtrlHandler)(DWORD) = nullptr;
inline BOOL SetConsoleCtrlHandler(BOOL (*handler)(DWORD), BOOL) {
    skyboxCtrlHandler = handler;
    for (int s : {SIGINT, SIGTERM}) std::signal(s, [](int) { skyboxCtrlHandler(CTRL_C_EVENT); });
    return TRUE;
}
#define MB_OK 0
#define MB_ICONERROR 0
inline int MessageBoxA(void*, const char* text, const char*, int) { return std::fprintf(stderr, "%s\n", text); }

// ---- text ----
#define CP_UTF8 65001
#define MB_ERR_INVALID_CHARS 8
// 与 Windows 一致：按 UTF-16 单元计数，非法 UTF-8 或缓冲区不足返回 0。
inline int MultiByteToWideChar(int, DWORD, const char* text, int bytes, wchar_t* out, int capacity) {
    auto s = reinterpret_cast<const unsigned char*>(text);
    int n = 0;
    for (int i = 0; i < bytes;) {
        uint32_t c = s[i++];
        int extra = c < 0x80 ? 0 : c >= 0xC2 && c < 0xE0 ? 1 : c >= 0xE0 && c < 0xF0 ? 2 : c >= 0xF0 && c < 0xF5 ? 3 : -1;
        if (extra < 0 || i + extra > bytes) return 0;
        if (extra) c &= 0x3Fu >> extra;
        for (int k = 0; k < extra; ++k) {
            if ((s[i] & 0xC0) != 0x80) return 0;
            c = c << 6 | (s[i++] & 0x3F);
        }
        if ((extra == 2 && c < 0x800) || (extra == 3 && c < 0x10000) || c > 0x10FFFF || (c >= 0xD800 && c < 0xE000)) return 0;
        if (n + (c > 0xFFFF ? 2 : 1) > capacity) return 0;
        if (c > 0xFFFF) {
            c -= 0x10000;
            out[n++] = wchar_t(0xD800 + (c >> 10));
            out[n++] = wchar_t(0xDC00 + (c & 0x3FF));
        } else out[n++] = wchar_t(c);
    }
    return n;
}

// 工具链运行库缺少的几个符号。
#include <cstddef>
#include <cstdlib>
extern "C" {
__attribute__((import_module("js"), import_name("fatal"), noreturn)) void js_fatal(const char*);
int __cxa_thread_atexit(void (*)(void*), void*, void*) { return 0; }
void* __cxa_allocate_exception(size_t) { js_fatal("内存不足"); }  // libc++ 只在分配失败时抛出
[[noreturn]] void __cxa_throw(void*, void*, void (*)(void*)) { js_fatal("内存不足"); }
}

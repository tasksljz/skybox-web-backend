// 浏览器移植层的公共部分，由 -include 注入到每个编译单元。不修改上游源码。
#pragma once
#include <algorithm>
#include <array>
#include <atomic>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <cwchar>
#include <cwctype>
#include <deque>
#include <fstream>
#include <functional>
#include <iomanip>
#include <iostream>
#include <iterator>
#include <list>
#include <map>
#include <memory>
#include <numeric>
#include <optional>
#include <queue>
#include <random>
#include <set>
#include <sstream>
#include <stdexcept>
#include <string>
#include <string_view>
#include <tuple>
#include <unordered_map>
#include <unordered_set>
#include <utility>
#include <vector>
#define JS(name) extern "C" __attribute__((import_module("js"), import_name(#name)))
JS(fatal) [[noreturn]] void js_fatal(const char* text);
// 工具链的 libc++ 不带异常支持。上游只在致命错误时抛出，这里直接转成页面上的错误提示。
namespace web {
struct Raise {
    [[noreturn]] void operator<<(const std::exception& e) const { js_fatal(e.what()); }
};
[[noreturn]] inline void rethrow() { js_fatal("unexpected rethrow"); }
inline const std::runtime_error& noException() { static std::runtime_error none("none"); return none; }
} // namespace web
#define throw ::web::Raise{} <<
#define try if (true)
#define catch(...) else if (__VA_ARGS__ = ::web::noException(); false)
#include "../../linux-server/compat/detmath.hpp"

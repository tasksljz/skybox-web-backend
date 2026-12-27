// 用标准输入输出替代 Windows 托盘控制台。命令与上游相同：status、admin、clock、restart、quit。
#include "server/console.hpp"
#include <cstdlib>
#include <filesystem>
#include <ctime>
#include <iostream>
#include <poll.h>
#include <unistd.h>

namespace skybox {
struct Console::Window {
    std::string buffer;
    bool open = true;
    std::string read() {
        pollfd p{STDIN_FILENO, POLLIN, 0};
        if (open && poll(&p, 1, 0) > 0) {
            char data[1024];
            ssize_t n = ::read(STDIN_FILENO, data, sizeof data);
            if (n > 0) buffer.append(data, size_t(n));
            else open = false;
        }
        auto end = buffer.find('\n');
        if (end == std::string::npos) return {};
        auto line = buffer.substr(0, end);
        buffer.erase(0, end + 1);
        if (!line.empty() && line.back() == '\r') line.pop_back();
        return line;
    }
};
int Console::viewer() { return 0; }
Console::Console(bool) : window(std::make_unique<Window>()) {}
Console::~Console() = default;
void Console::log(const std::string& message) {
    std::time_t t = std::time(nullptr);
    char stamp[32];
    std::strftime(stamp, sizeof stamp, "[%H:%M:%S] ", std::localtime(&t));
    std::cout << stamp << message << std::endl;
}
void Console::show() {}
std::string Console::input() { return window->read(); }
std::string Console::command() { return window->read(); }
} // namespace skybox

int wWinMain(void*, void*, wchar_t*, int);
int main() {
    // 上游用 python314._pth 指定脚本目录，这里用 PYTHONPATH。
    auto runtime = std::filesystem::read_symlink("/proc/self/exe").parent_path() / "engine/runtime";
    setenv("PYTHONPATH", runtime.c_str(), 1);
    wchar_t args[] = L"--headless";
    return wWinMain(nullptr, nullptr, args, 0);
}

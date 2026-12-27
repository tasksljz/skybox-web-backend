// 浏览器入口：把上游 Game 的私有循环拆成逐帧调用，并实现兼容层里需要状态的部分。
// 以 -fno-access-control 编译，因此可以直接访问上游类的私有成员。
#include "renderer.hpp"
#include "xr.hpp"
#include <Xinput.h>
#include <gdiplus.h>
#include "task.hpp"

JS(task_start) int js_task_start(const void* data, int n);             // 返回任务号
JS(task_drop) void js_task_drop(int ticket);
JS(task_part) int js_task_part(int ticket, int part);                  // 该部分的字节数，未完成返回 -1
JS(task_copy) void js_task_copy(int ticket, int part, int offset, void* out, int n);
JS(gamepad) int js_gamepad(int index, XINPUT_GAMEPAD* out);
JS(net_waiting) int js_net_waiting();
JS(event) void js_event(const char* name, double value);

namespace web {
using namespace skybox;
static std::vector<TerrainEdit> edits;  // 当前世界的地形改动，按顺序同步给 Worker
static uint32_t generation = 0;
static size_t shared = 0;
static int newest = 0;

bool applyTerrain(Planet& p, const TerrainEdit& e) {
    if (!p.terrain) { edits.clear(); shared = 0; ++generation; }
    if (!skybox::applyTerrain(p, e)) return false;
    edits.push_back(e);
    return true;
}
static Task task(int kind, const Planet& p) {
    Task t;
    t.kind = kind;
    t.planet = p;
    t.generation = generation;
    t.sculpted = p.terrain != nullptr;
    if (t.sculpted) { t.edits.assign(edits.begin() + long(shared), edits.end()); shared = edits.size(); }
    return t;
}
static int post(const Task& t) {
    const auto bytes = t.pack();
    return newest = js_task_start(bytes.data(), int(bytes.size()));
}
int lastRequest() { return newest; }
int requestMap(const Planet& p, double x, double y, double zoom) {
    auto t = task(Task::Map, p);
    t.x = x; t.y = y; t.zoom = zoom;
    return post(t);
}

// 一块地形可达 90 MB。分帧搬进主实例，避免单帧卡顿。
static struct { int ticket = 0; Landscape land; } arriving;
bool finished(int ticket) {
    const int bytes = js_task_part(ticket, 0);
    if (bytes < 0) return false;
    if (js_task_part(ticket, 1) < 0) return true;  // 地图只有一部分
    auto& a = arriving;
    if (a.ticket != ticket) {
        a.ticket = ticket;
        a.land = {};
        a.land.terrain.vertices.reserve(size_t(bytes) / sizeof(Vertex));
        a.land.terrain.indices.reserve(size_t(js_task_part(ticket, 1)) / 4);
    }
    int budget = 12 << 20;
    auto pull = [&](auto& list, int part) {
        using T = typename std::decay_t<decltype(list)>::value_type;
        const size_t total = size_t(js_task_part(ticket, part)) / sizeof(T), have = list.size();
        const size_t n = std::min(total - have, size_t(budget) / sizeof(T));
        if (n) {
            list.resize(have + n);
            js_task_copy(ticket, part, int(have * sizeof(T)), list.data() + have, int(n * sizeof(T)));
            budget -= int(n * sizeof(T));
        }
        return list.size() == total;
    };
    return pull(a.land.terrain.vertices, 0) && pull(a.land.terrain.indices, 1);
}
void abandon(int ticket) {
    if (arriving.ticket == ticket) arriving = {};
    js_task_drop(ticket);
}
template <> void collect(int ticket, Landscape& out) {
    // 重置世界时上游会取走并丢弃未完成的任务
    if (!finished(ticket)) return abandon(ticket);
    out = std::move(arriving.land);
    out.plants.resize(size_t(js_task_part(ticket, 2)) / sizeof(PlantRange));
    js_task_copy(ticket, 2, 0, out.plants.data(), int(out.plants.size() * sizeof(PlantRange)));
    struct { Chart chart; Vec center; } head;
    js_task_copy(ticket, 3, 0, &head, sizeof head);
    out.chart = head.chart;
    out.center = head.center;
    arriving = {};
    js_task_drop(ticket);
}
template <> void collect(int ticket, cartography::RegionImage& out) {
    if (js_task_part(ticket, 0) < 0) return abandon(ticket);
    struct { double x, y, zoom; } head;
    const int bytes = js_task_part(ticket, 0);
    js_task_copy(ticket, 0, 0, &head, sizeof head);
    out.x = head.x; out.y = head.y; out.zoom = head.zoom;
    out.pixels.resize((size_t(bytes) - sizeof head) / 4);
    js_task_copy(ticket, 0, sizeof head, out.pixels.data(), int(out.pixels.size() * 4));
    js_task_drop(ticket);
}
} // namespace web

namespace skybox {
static int firstGround = 0;  // Renderer::reset 等待中的第一块地形
// 渲染器在 async 里调用它。主实例只发请求，计算在 worker.cpp。
Landscape buildLandscape(Planet p, Chart chart, Vec center, const ClearedPlants& cleared) {
    auto t = web::task(web::Task::Land, p);
    t.chart = chart;
    t.center = center;
    t.cleared.assign(cleared.begin(), cleared.end());
    const int ticket = web::post(t);
    if (web::background) return {};
    // reset 会同步索取地形。先返回空地面，到达后由 landFirstGround 补上，坐标系保持一致
    if (firstGround) web::abandon(firstGround);
    firstGround = ticket;
    return {chart, center, {}, {}};
}
static void landFirstGround(Renderer& r) {
    if (!firstGround || !web::finished(firstGround)) return;
    Landscape land;
    web::collect(std::exchange(firstGround, 0), land);
    r.terrain[r.active].upload(land.terrain);
    r.plantRanges = std::move(land.plants);
    r.dirty = true;
    for (auto id : r.whileBuilding)
        for (const auto& range : r.plantRanges)
            if (range.id == id) { r.terrain[r.active].hide(range); break; }
}
// 头显由后续的 WebXR 实现，目前保持关闭。
struct Headset::Impl {};
Headset::Headset() = default;
Headset::~Headset() = default;
void Headset::open(void*, void*) {}
bool Headset::begin(StereoFrame&, VrInput&) { return false; }
void Headset::end() {}
bool Headset::closing() const { return true; }
void Headset::recenter() {}
} // namespace skybox

#define applyTerrain web::applyTerrain
#include "game.inc"  // 由 build.sh 从上游 main.cpp 裁剪生成
#undef applyTerrain

static skybox::Game* game;
void ReleaseCapture() {
    if (!std::exchange(web::captured, nullptr)) return;
    if (game) game->dispatch(WM_CAPTURECHANGED, 0, 0);
}
DWORD XInputGetState(DWORD index, XINPUT_STATE* out) { return js_gamepad(int(index), &out->Gamepad) ? ERROR_SUCCESS : 1; }

int BCryptHash(void*, PUCHAR, ULONG, PUCHAR data, ULONG size, PUCHAR out, ULONG) {
    static const auto k = [] {  // 前 64 个素数立方根的小数部分
        std::array<uint32_t, 64> v{};
        for (int n = 0, p = 2; n < 64; ++p) {
            bool prime = true;
            for (int d = 2; d * d <= p; ++d) prime &= p % d != 0;
            if (prime) { const long double c = cbrtl((long double)p); v[size_t(n++)] = uint32_t((c - floorl(c)) * 4294967296.L); }
        }
        return v;
    }();
    uint32_t h[8] = {0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19};
    auto rot = [](uint32_t x, int n) { return x >> n | x << (32 - n); };
    auto block = [&](const BYTE* p) {
        uint32_t w[64], s[8];
        for (int i = 0; i < 16; ++i) w[i] = uint32_t(p[4 * i]) << 24 | uint32_t(p[4 * i + 1]) << 16 | uint32_t(p[4 * i + 2]) << 8 | p[4 * i + 3];
        for (int i = 16; i < 64; ++i)
            w[i] = w[i - 16] + (rot(w[i - 15], 7) ^ rot(w[i - 15], 18) ^ w[i - 15] >> 3) + w[i - 7] + (rot(w[i - 2], 17) ^ rot(w[i - 2], 19) ^ w[i - 2] >> 10);
        std::copy(h, h + 8, s);
        for (int i = 0; i < 64; ++i) {
            const uint32_t a = s[7] + (rot(s[4], 6) ^ rot(s[4], 11) ^ rot(s[4], 25)) + ((s[4] & s[5]) ^ (~s[4] & s[6])) + k[size_t(i)] + w[i];
            const uint32_t b = (rot(s[0], 2) ^ rot(s[0], 13) ^ rot(s[0], 22)) + ((s[0] & s[1]) ^ (s[0] & s[2]) ^ (s[1] & s[2]));
            for (int j = 7; j; --j) s[j] = s[j - 1];
            s[4] += a;
            s[0] = a + b;
        }
        for (int i = 0; i < 8; ++i) h[i] += s[i];
    };
    ULONG at = 0;
    for (; at + 64 <= size; at += 64) block(data + at);
    BYTE tail[128]{};
    const ULONG rest = size - at, length = rest < 56 ? 64 : 128;
    std::copy(data + at, data + size, tail);
    tail[rest] = 0x80;
    for (int i = 0; i < 8; ++i) tail[length - 1 - ULONG(i)] = BYTE(uint64_t(size) * 8 >> (8 * i));
    block(tail);
    if (length == 128) block(tail + 64);
    for (int i = 0; i < 32; ++i) out[i] = BYTE(h[i / 4] >> (24 - 8 * (i % 4)));
    return 0;
}

// 电视的动态画面。GIF 的逐帧像素必须同步取得，浏览器没有对应接口。
bool Gdiplus::decodeGif(const BYTE* d, UINT size, int& w, int& h, std::vector<std::vector<uint32_t>>& frames, std::vector<UINT>& delays) {
    UINT i = 13;
    auto more = [&](UINT n) { return i + n <= size; };
    auto palette = [&](BYTE flags) {
        std::vector<uint32_t> p(256, 0xff000000);
        if (flags & 0x80) for (int n = 2 << (flags & 7), c = 0; c < n && more(3); ++c, i += 3) p[size_t(c)] = 0xff000000u | uint32_t(d[i]) << 16 | uint32_t(d[i + 1]) << 8 | d[i + 2];
        return p;
    };
    if (size < 14) return false;
    w = d[6] | d[7] << 8; h = d[8] | d[9] << 8;
    if (w <= 0 || h <= 0 || w > 2048 || h > 2048) return false;
    const auto global = palette(d[10]);
    std::vector<uint32_t> screen(size_t(w) * h, 0);
    int transparent = -1, disposal = 0;
    UINT delay = 0;
    while (more(1)) {
        const BYTE kind = d[i++];
        if (kind == 0x3b) break;
        if (kind == 0x21) {
            if (more(7) && d[i] == 0xf9) { disposal = d[i + 2] >> 2 & 7; delay = d[i + 3] | d[i + 4] << 8; transparent = d[i + 2] & 1 ? d[i + 5] : -1; }
            for (++i; more(1) && d[i]; i += d[i] + 1u) {}
            ++i;
            continue;
        }
        if (kind != 0x2c || !more(10) || frames.size() >= 256 || (frames.size() + 1) * screen.size() > 18000000) return false;
        const int x0 = d[i] | d[i + 1] << 8, y0 = d[i + 2] | d[i + 3] << 8, fw = d[i + 4] | d[i + 5] << 8, fh = d[i + 6] | d[i + 7] << 8;
        const BYTE flags = d[i + 8];
        i += 9;
        const auto local = flags & 0x80 ? palette(flags) : global;
        if (!more(1) || x0 + fw > w || y0 + fh > h || fw <= 0 || fh <= 0) return false;
        const int minimum = d[i++];
        if (minimum < 2 || minimum > 8) return false;
        std::string data;
        while (more(1) && d[i]) { const UINT n = d[i]; if (!more(n + 1)) return false; data.append(reinterpret_cast<const char*>(d + i + 1), n); i += n + 1; }
        ++i;
        const auto before = screen;
        std::array<uint16_t, 4096> prefix{};
        std::array<BYTE, 4096> suffix{}, stack{};
        const int clear = 1 << minimum;
        int width = minimum + 1, next = clear + 2, old = -1, bits = 0, pixel = 0;
        uint32_t hold = 0;
        BYTE first = 0;
        for (int c = 0; c < clear; ++c) suffix[size_t(c)] = BYTE(c);
        for (size_t at = 0; at < data.size() && pixel < fw * fh;) {
            while (bits < width && at < data.size()) { hold |= uint32_t(BYTE(data[at++])) << bits; bits += 8; }
            if (bits < width) break;
            int code = int(hold & ((1u << width) - 1));
            hold >>= width; bits -= width;
            if (code == clear) { width = minimum + 1; next = clear + 2; old = -1; continue; }
            if (code == clear + 1) break;
            if (code > next || (code == next && old < 0)) return false;
            int depth = 0, c = code;
            if (code == next) { stack[size_t(depth++)] = first; c = old; }
            while (c >= clear) { stack[size_t(depth++)] = suffix[size_t(c)]; c = prefix[size_t(c)]; }
            first = suffix[size_t(c)];
            stack[size_t(depth++)] = first;
            if (old >= 0 && next < 4096) {
                prefix[size_t(next)] = uint16_t(old); suffix[size_t(next)] = first;
                if (++next == 1 << width && width < 12) ++width;
            }
            old = code;
            while (depth-- && pixel < fw * fh) {
                const int index = stack[size_t(depth)], row = pixel / fw;
                int y = row;
                if (flags & 0x40) { const int a = (fh + 7) / 8, b = (fh + 3) / 8, e = (fh + 1) / 4; y = row < a ? row * 8 : row < a + b ? (row - a) * 8 + 4 : row < a + b + e ? (row - a - b) * 4 + 2 : (row - a - b - e) * 2 + 1; }
                if (index != transparent) screen[size_t(y0 + y) * w + size_t(x0 + pixel % fw)] = local[size_t(index)];
                ++pixel;
            }
        }
        frames.push_back(screen);
        delays.push_back(delay);
        if (disposal == 3) screen = before;
        if (disposal == 2) for (int y = 0; y < fh; ++y) std::fill_n(screen.begin() + (y0 + y) * w + x0, fw, 0u);
        transparent = -1; disposal = 0;
    }
    return !frames.empty();
}

#define EXPORT(name) extern "C" __attribute__((export_name(#name)))
EXPORT(alloc) void* skybox_alloc(int n) { return std::malloc(size_t(n)); }
EXPORT(release) void skybox_release(void* p) { std::free(p); }
EXPORT(start) void skybox_start() {
    using namespace skybox;
    game = new Game;
    game->win.open(nullptr, nullptr, nullptr, false);
    game->renderer = std::make_unique<Renderer>();
    game->profile = game->profileSlot.acquire();
    game->loadProfile();
    game->preferVR = false;
    game->menu();
}
EXPORT(sound) void skybox_sound() { game->sound.start(false); }
EXPORT(enter) void skybox_enter(const char* name) {
    game->ui.player = name;
    game->ui.address = "skybox:1";  // 实际地址由 JS 决定，这里只需通过格式检查
    game->connect();
}
EXPORT(leave) void skybox_leave() { game->menu(); }
EXPORT(problem) const char* skybox_problem() { return game->ui.message.c_str(); }
EXPORT(message) int skybox_message(unsigned msg, unsigned wp, int lp) { return int(game->dispatch(msg, wp, lp)); }
EXPORT(refresh_ui) void skybox_refresh_ui() { game->renderer->ui.cached.clear(); }
EXPORT(refresh_coats) void skybox_refresh_coats() {
    auto& r = *game->renderer;
    glDeleteTextures(1, &r.coatMaps);
    glDeleteTextures(1, &r.fishMaps);
    r.coatMaps = r.fishMaps = 0;
}
static double previous = 0;
static void exchange(skybox::Game& g) {
    using namespace skybox;
    // 页面停顿（切标签页、编译着色器）期间收不到数据，不能算作服务器超时
    static double last = now();
    if (const double gap = now() - std::exchange(last, now()); gap > 1.) g.packetTime += gap;
    g.network();
    // Channel 每次最多取 64 KB。帧率低时在同一帧里多取几次，进场不随帧率变慢
    for (const double until = now() + .012; js_net_waiting() && g.net && now() < until;) g.network();
}
// 标签页在后台时每秒调用一次：不渲染，只维持连接和移动预测
EXPORT(background) void skybox_background() {
    const double t = skybox::now(), dt = std::clamp(t - previous, 0., .12);
    previous = t;
    exchange(*game);
    game->simulate(dt);
}
// 对应上游 Game::run 的循环体
EXPORT(frame) void skybox_frame() {
    using namespace skybox;
    if (!previous) previous = now();
    auto& g = *game;
    const double t = now(), dt = std::clamp(t - previous, 0., .12);
    previous = t;
    if (g.saveViewAt && t >= g.saveViewAt) g.saveProfile();
    g.handleVR();
    exchange(g);
    g.trackHead(dt);
    g.simulate(dt);
    g.updateHandCursor();
    landFirstGround(*g.renderer);
    if (!firstGround) g.draw();  // 等待地形时保留上一帧
    if (g.quit) { g.quit = false; g.menu(); js_event("quit", 0); }
    if (g.snap) { g.snap = false; js_event("photo", 0); }
}
// 供页面显示状态：0 页面 1 在世界中 2 视角距离档 3 是否建造 4 是否载具 5 物体数 6 附近玩家 7 聊天中 8 三角形数
EXPORT(status) double skybox_status(int what) {
    auto& g = *game;
    switch (what) {
    case 0: return int(g.ui.page);
    case 1: return g.ui.inWorld && g.ui.page != skybox::Page::Connecting;
    case 2: return g.zoomSteps;
    case 3: return g.ui.buildMode();
    case 4: return g.boatId != 0;
    case 5: return double(g.blocks.size());
    case 6: return double(g.view.visitors.size());
    case 7: return g.ui.chatting || g.ui.worldInput() || g.ui.editing || g.ui.naming;
    case 8: return g.renderer->terrain[g.renderer->active].count / 3.;
    case 9: return g.view.body.foot.length() - g.planet.radius;
    case 10: return g.renderer->landscapeReady();
    case 11: return g.view.body.foot.x;
    case 12: return g.view.body.foot.y;
    case 13: return g.view.body.foot.z;
    case 14: return double(g.pending.size());
    case 15: return g.ui.menu();
    case 16: return g.ui.hover;
    case 17: return g.ui.canFly;
    case 18: return double(g.renderer->stats.batches);
    }
    return 0;
}

// 验证人站在船上时脚踩在船的真实表面上，而不是悬在包围盒顶上。由 test-boats.sh 编译运行。
#include "world.hpp"
#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <iterator>
using namespace skybox;
static int failures = 0;
static void check(bool ok, const char* what, double value) { printf("%s %s（%.3f）\n", ok ? "通过" : "失败", what, value); failures += !ok; }

int main(int argc, char** argv) {
    Planet planet;
    Vec up{};
    for (int i = 0; i < 200000 && up.length2() == 0; ++i) {
        const double y = 1 - 2 * (i + .5) / 200000, r = std::sqrt(1 - y * y), a = i * 2.39996;
        const Vec n{r * std::cos(a), y, r * std::sin(a)};
        if (sample(planet, n).height < -12) up = n;
    }
    const int kinds[] = {20, 21}, slots[] = {40, 41};
    Blocks blocks;
    for (int k = 0; k < 2; ++k) {
        std::ifstream file(argv[1 + k], std::ios::binary);
        const std::string bytes((std::istreambuf_iterator<char>(file)), {});
        auto& a = assets[slots[k]];
        a.kind = kinds[k]; a.ready = true; a.relief = Relief::read(a.kind, bytes);
        if (!a.relief) { puts("模型读取失败"); return 1; }
        a.half = k ? Vec{1.1057, 1.003, 3.4725} : Vec{.4786, .3337, 2.2295};
        Block b{};
        b.id = k + 1; b.size = 1; b.finish = slots[k] * 2;
        const Vec side = orient(up, {1, 0, 0}).x, n = unit(up * planet.radius + side * (12. * k));
        b.center = n * (planet.radius + (k ? .75 : canoeFreeboard));
        b.axes = orient(n, side);
        blocks.push_back(b);
    }
    auto drop = [&](const Block& b, double x, double z) {
        Body body{b.axes, b.center + b.axes.world({x, 2.2, z})};
        body.axes = orient(unit(body.foot), b.axes.x);
        for (int i = 0; i < 180; ++i) move(body, {}, planet, blocks);
        return body;
    };
    auto level = [](const Block& b, const Body& body) { return b.axes.local(body.foot - b.center).y; };
    const auto &canoe = blocks[0], &taxi = blocks[1];
    // 以下高度来自模型网格：独木舟舱底约 -0.22，座板约 0.01，船舷约 0.10；包围盒顶是 0.334
    const auto hull = drop(canoe, 0, -.72);
    check(level(canoe, hull) < -.12 && level(canoe, hull) > -.24, "独木舟：站在舱底", level(canoe, hull));
    check(level(canoe, drop(canoe, 0, 0)) < .05, "独木舟：站在座板上", level(canoe, drop(canoe, 0, 0)));
    // 水上出租艇：船尾甲板约 0.17，包围盒顶是 1.003
    const auto deck = drop(taxi, 0, 2.5);
    check(level(taxi, deck) < .3 && level(taxi, deck) > -.1, "出租艇：站在船尾", level(taxi, deck));
    check(level(taxi, drop(taxi, 0, -.6)) > .5, "出租艇：可以站在舱顶", level(taxi, drop(taxi, 0, -.6)));
    // 从船尾往船头走：先踩上座位，再登上低矮的舱顶，不会钻进船舱
    auto walker = deck;
    Motion go;
    go.forward = 1;
    const Vec ahead = taxi.axes.z * -1.;
    go.yaw = atan2(dot(ahead, walker.axes.forward(1.5707963)), dot(ahead, walker.axes.forward(0)));
    double lowest = 1;
    for (int i = 0; i < 60; ++i) {
        move(walker, go, planet, blocks);
        const Vec at = taxi.axes.local(walker.foot - taxi.center);
        if (at.z < 1.6 && at.z > -2) lowest = std::min(lowest, at.y);
    }
    check(lowest > .5 && lowest < 1, "出租艇：走过船舱时踩在舱顶", lowest);
    // 在独木舟里能走动，也能跨出船舷
    auto leaver = hull;
    go.yaw = 0;
    for (int i = 0; i < 120; ++i) move(leaver, go, planet, blocks);
    check((leaver.foot - hull.foot).length() > .8, "独木舟：可以走动和离开", (leaver.foot - hull.foot).length());
    // 传送或入水后脚正好落在座板内部：应抬到座板上，而不是漏到船底
    Body inside{canoe.axes, unit(canoe.center) * planet.radius};
    for (int i = 0; i < 120; ++i) move(inside, {}, planet, blocks);
    check(level(canoe, inside) > -.24 && level(canoe, inside) < .05, "独木舟：不会从船底漏下去", level(canoe, inside));
    // 从旁边的水里游过来跳上船，最后应站在船里
    Body swimmer{canoe.axes, canoe.center + canoe.axes.world({2.2, -1.35, .3})};
    swimmer.axes = orient(unit(swimmer.foot), canoe.axes.x);
    const Vec toward = canoe.axes.x * -1.;
    bool aboard = false;
    for (int i = 0; i < 400 && !aboard; ++i) {
        Motion m;
        m.yaw = atan2(dot(toward, swimmer.axes.forward(1.5707963)), dot(toward, swimmer.axes.forward(0)));
        const Vec at = canoe.axes.local(swimmer.foot - canoe.center);
        m.forward = at.x > .1;
        m.vertical = at.x < 1.4 && at.y < -.5;
        m.waterJump = m.vertical;
        move(swimmer, m, planet, blocks);
        aboard = i > 30 && at.y > -.25 && at.y < .15 && fabs(at.x) < .3 && swimmer.velocity.length2() == 0;
    }
    check(aboard, "独木舟：可以从水里跳上船并站稳", level(canoe, swimmer));
    return failures ? 1 : 0;
}

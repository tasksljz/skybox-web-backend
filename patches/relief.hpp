#pragma once
// 船和摆设的真实外形高度图。上游把它们当成实心长方体，人会站在盒子顶面上，看起来悬空。
// 服务端和浏览器端用同一份模型数据生成，所以两边的落脚点一致。
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <memory>
#include <string>
#include <vector>

namespace skybox {
struct Relief {
    static constexpr double foot = .10;   // 脚掌半径：小于身体半径，否则站在船舱里会被船舷抬起来
    static constexpr double knee = .36;   // 低于膝盖的边沿不挡路，可以跨过去
    int nx = 0, nz = 0;
    double x0 = 0, z0 = 0, dx = 1, dz = 1;
    std::vector<float> low, high;         // 每格表面的最低点和最高点；low > high 表示空格

    /** 遍历以 (x,z) 为圆心、width 为半径的圆碰到的非空格子。p 和 size 都在物体自己的坐标系里。 */
    template <class Visit> void around(double x, double z, double width, double size, Visit visit) const {
        const double sx = dx * size, sz = dz * size, ox = x0 * size, oz = z0 * size;
        const int i0 = std::max(0, int(std::floor((x - width - ox) / sx))), i1 = std::min(nx - 1, int(std::floor((x + width - ox) / sx)));
        const int j0 = std::max(0, int(std::floor((z - width - oz) / sz))), j1 = std::min(nz - 1, int(std::floor((z + width - oz) / sz)));
        for (int i = i0; i <= i1; ++i) for (int j = j0; j <= j1; ++j) {
            const double a = low[i * nz + j], b = high[i * nz + j];
            if (a > b) continue;
            const double ex = x - std::clamp(x, ox + i * sx, ox + (i + 1) * sx), ez = z - std::clamp(z, oz + j * sz, oz + (j + 1) * sz);
            const double d2 = ex * ex + ez * ez;
            if (d2 < width * width) visit(a * size, b * size, ex, ez, d2);
        }
    }

    static std::shared_ptr<const Relief> read(int kind, const std::string& bytes) {
        if ((kind != 20 && kind != 21) || bytes.size() < 24) return {};
        uint32_t head[6];
        std::memcpy(head, bytes.data(), sizeof head);
        const uint32_t nv = head[4], ni = head[5];
        if (head[3] != 0x314d574f || !nv || nv > 16384 || !ni || ni % 3 || ni > 49152 || bytes.size() < 24 + size_t(nv) * 36 + size_t(ni) * 2) return {};
        struct Point { float x, y, z; };
        std::vector<Point> points(nv);
        for (uint32_t i = 0; i < nv; ++i) {
            std::memcpy(&points[i], bytes.data() + 24 + size_t(i) * 36, 12);
            if (!(std::fabs(points[i].x) <= 6 && std::fabs(points[i].y) <= 6 && std::fabs(points[i].z) <= 6)) return {};
        }
        Point a = points[0], b = a;
        for (auto p : points) {
            a = {std::min(a.x, p.x), a.y, std::min(a.z, p.z)};
            b = {std::max(b.x, p.x), b.y, std::max(b.z, p.z)};
        }
        auto map = std::make_shared<Relief>();
        auto cells = [](double span) { return std::clamp(int(std::ceil(span / .07)), 1, 96); };
        map->nx = cells(b.x - a.x); map->nz = cells(b.z - a.z);
        map->x0 = a.x; map->z0 = a.z;
        map->dx = std::max(1.e-4, double(b.x - a.x) / map->nx); map->dz = std::max(1.e-4, double(b.z - a.z) / map->nz);
        map->low.assign(size_t(map->nx) * map->nz, 1.e9f); map->high.assign(size_t(map->nx) * map->nz, -1.e9f);
        const double pitch = .5 * std::min(map->dx, map->dz);
        for (uint32_t i = 0; i < ni; i += 3) {
            Point t[3];
            for (int k = 0; k < 3; ++k) {
                uint16_t id;
                std::memcpy(&id, bytes.data() + 24 + size_t(nv) * 36 + size_t(i + k) * 2, 2);
                if (id >= nv) return {};
                t[k] = points[id];
            }
            double longest = 0;
            for (int k = 0; k < 3; ++k) longest = std::max(longest, std::hypot(double(t[k].x - t[(k + 1) % 3].x), double(t[k].z - t[(k + 1) % 3].z)));
            const int n = std::clamp(int(std::ceil(longest / pitch)), 1, 200);
            for (int r = 0; r <= n; ++r) for (int s = 0; s <= n - r; ++s) {
                const double u = double(r) / n, v = double(s) / n, w = 1 - u - v;
                const double x = t[0].x * w + t[1].x * u + t[2].x * v, y = t[0].y * w + t[1].y * u + t[2].y * v, z = t[0].z * w + t[1].z * u + t[2].z * v;
                const int ci = std::clamp(int((x - map->x0) / map->dx), 0, map->nx - 1), cj = std::clamp(int((z - map->z0) / map->dz), 0, map->nz - 1);
                auto& lo = map->low[ci * map->nz + cj]; auto& hi = map->high[ci * map->nz + cj];
                lo = std::min(lo, float(y)); hi = std::max(hi, float(y));
            }
        }
        return map;
    }
};
} // namespace skybox

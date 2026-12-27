#pragma once
// 给模型的弯曲部分加面：只细分轮廓真正弯曲的边，平面和直角保持原样。
// 顶点位移只由边两端的位置和法线决定，相邻三角形得到同一个点，所以不会出现裂缝。
#include "mesh.hpp"
#include <unordered_map>

namespace skybox {
namespace refining {
struct Edge { Vec shift; double power = 0; bool fixed = false; };
/** 一轮细分，返回 1 已细分、0 不需要、-1 超出面数上限。corner(i) 返回顶点位置和法线，same(a,b) 判断两点属性能否插值，middle(a,b,shift) 新增中点并返回编号。 */
template <class Index, class Corner, class Same, class Middle>
int pass(std::vector<Index>& indices, size_t count, size_t limit, double tolerance, Corner corner, Same same, Middle middle) {
    std::unordered_map<uint64_t, std::vector<uint32_t>> buckets;
    std::vector<uint32_t> weld(count);
    std::vector<Vec> spots;
    buckets.reserve(count);
    for (uint32_t i = 0; i < count; ++i) {
        const Vec p = corner(i).first;
        auto part = [](double v) { return uint64_t(int64_t(std::llround(v * 50000.)) & 0x1fffff); };
        auto& list = buckets[part(p.x) | part(p.y) << 21 | part(p.z) << 42];
        uint32_t id = ~0u;
        for (auto k : list) if ((spots[k] - p).length2() < 1.e-9) id = k;
        if (id == ~0u) { id = uint32_t(spots.size()); spots.push_back(p); list.push_back(id); }
        weld[i] = id;
    }
    auto name = [&](uint32_t a, uint32_t b) { const uint64_t x = weld[a], y = weld[b]; return x < y ? x << 32 | y : y << 32 | x; };
    std::unordered_map<uint64_t, Edge> edges;
    edges.reserve(indices.size());
    for (size_t i = 0; i < indices.size(); i += 3) for (int k = 0; k < 3; ++k) {
        const uint32_t a = indices[i + k], b = indices[i + (k + 1) % 3];
        auto& edge = edges[name(a, b)];
        if (!same(a, b)) { edge.fixed = true; continue; }
        const auto [p, m] = corner(a);
        const auto [q, n] = corner(b);
        const double cosine = dot(m, n);
        if (cosine < .42 || cosine > .9995) continue;   // 接近直角的不是曲面，几乎同向的已经够平滑
        const Vec half = (q - p) * .5;
        // 中点分别投影到两端的切平面，再取平均
        Vec shift = (m * -dot(half, m) + n * dot(half, n)) * .36;
        const double most = .22 * half.length(), length = shift.length();
        if (length > most) shift = shift * (most / length);
        const double power = shift.length2();
        if (power > edge.power) { edge.power = power; edge.shift = shift; }
    }
    size_t extra = 0;
    for (size_t i = 0; i < indices.size(); i += 3) for (int k = 0; k < 3; ++k) {
        const auto& e = edges[name(indices[i + k], indices[i + (k + 1) % 3])];
        extra += !e.fixed && e.power > tolerance * tolerance;
    }
    if (!extra) return 0;
    if (indices.size() / 3 + extra > limit) return -1;
    std::unordered_map<uint64_t, uint32_t> made;
    std::vector<Index> next;
    next.reserve(indices.size() + extra * 3);
    auto cut = [&](uint32_t a, uint32_t b) -> int64_t {
        const auto& e = edges[name(a, b)];
        if (e.fixed || e.power <= tolerance * tolerance) return -1;
        auto [at, fresh] = made.try_emplace(a < b ? uint64_t(a) << 32 | b : uint64_t(b) << 32 | a, 0u);
        if (fresh) at->second = middle(std::min(a, b), std::max(a, b), e.shift);
        return at->second;
    };
    auto put = [&](int64_t a, int64_t b, int64_t c) { next.push_back(Index(a)); next.push_back(Index(b)); next.push_back(Index(c)); };
    for (size_t i = 0; i < indices.size(); i += 3) {
        int64_t v[3], m[3];
        int cuts = 0;
        for (int k = 0; k < 3; ++k) v[k] = indices[i + k];
        for (int k = 0; k < 3; ++k) { m[k] = cut(uint32_t(v[k]), uint32_t(v[(k + 1) % 3])); cuts += m[k] >= 0; }
        if (!cuts) put(v[0], v[1], v[2]);
        else if (cuts == 3) { put(v[0], m[0], m[2]); put(m[0], v[1], m[1]); put(m[2], m[1], v[2]); put(m[0], m[1], m[2]); }
        else if (cuts == 1) {
            const int k = m[0] >= 0 ? 0 : m[1] >= 0 ? 1 : 2;
            put(v[k], m[k], v[(k + 2) % 3]); put(m[k], v[(k + 1) % 3], v[(k + 2) % 3]);
        } else {
            const int k = m[0] < 0 ? 0 : m[1] < 0 ? 1 : 2;   // 没有切开的那条边 v[k]→v[k+1]
            const int64_t a = v[k], b = v[(k + 1) % 3], c = v[(k + 2) % 3], right = m[(k + 1) % 3], left = m[(k + 2) % 3];
            put(a, b, right); put(a, right, left); put(left, right, c);
        }
    }
    indices.swap(next);
    return 1;
}
} // namespace refining

/** 细分一个静态模型，返回是否有改动。 */
inline bool refineModel(Mesh& mesh, double tolerance, double growth) {
    const size_t limit = std::min<size_t>(48000, 600 + size_t(growth * (mesh.indices.size() / 3)));
    bool changed = false;
    for (int round = 0, tries = 0; round < 2 && tries < 6; ++tries) {
        auto& v = mesh.vertices;
        const int done = refining::pass(mesh.indices, v.size(), limit, tolerance,
            [&](uint32_t i) { return std::pair<Vec, Vec>{v[i].pos, unit(v[i].normal)}; },
            [&](uint32_t a, uint32_t b) {
                // 车轮、车门、方向盘和门扇把转轴编号写在 uv 里，不能跨零件插值
                const bool tagged = std::fabs(v[a].uv.x) >= 20.f || std::fabs(v[b].uv.x) >= 20.f;
                return v[a].material.x == v[b].material.x && v[a].material.y == v[b].material.y && v[a].uv.z == v[b].uv.z &&
                       (!tagged || (v[a].uv.x == v[b].uv.x && v[a].uv.y == v[b].uv.y));
            },
            [&](uint32_t a, uint32_t b, Vec shift) {
                Vertex m = v[a];
                const Vertex& n = v[b];
                m.pos = (Vec(m.pos) + Vec(n.pos)) * .5 + shift;
                m.normal = unit(unit(m.normal) + unit(n.normal));
                m.material.z = (m.material.z + n.material.z) * .5f;
                m.uv.x = (m.uv.x + n.uv.x) * .5f; m.uv.y = (m.uv.y + n.uv.y) * .5f;
                v.push_back(m);
                return uint32_t(v.size() - 1);
            });
        if (done < 0) { tolerance *= 1.5; continue; }   // 超出上限时只保留更明显的弯曲
        if (!done) break;
        changed = true;
        ++round;
    }
    return changed;
}
} // namespace skybox

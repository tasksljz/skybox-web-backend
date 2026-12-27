// 主线程与地形 Worker 之间的任务格式。两边由同一编译器编译，直接传内存布局。
#pragma once
#include "map.hpp"
#include "mesh.hpp"
namespace web {
struct Writer {
    std::string out;
    template <class T> void operator()(T& v) { out.append(reinterpret_cast<const char*>(&v), sizeof v); }
    template <class L> void list(L& l) { size_t n = l.size(); (*this)(n); out.append(reinterpret_cast<const char*>(l.data()), n * sizeof(*l.data())); }
};
struct Reader {
    const char* at;
    template <class T> void operator()(T& v) { std::memcpy(&v, at, sizeof v); at += sizeof v; }
    template <class L> void list(L& l) { size_t n; (*this)(n); l.resize(n); if (n) std::memcpy(l.data(), at, n * sizeof(*l.data())); at += n * sizeof(*l.data()); }
};
struct Task {
    enum { Land, Map };
    int kind = Land;
    skybox::Planet planet;
    uint32_t generation = 0;
    bool sculpted = false;
    std::vector<skybox::TerrainEdit> edits;  // 自上次任务以来的新增改动
    skybox::Chart chart{};
    skybox::Vec center{};
    std::vector<uint64_t> cleared;
    double x = 0, y = 0, zoom = 1;

    template <class Io> void each(Io& io) {
        io(kind); io(planet.seed); io(planet.radius); io(planet.ocean); io(planet.continents);
        io(generation); io(sculpted); io(chart); io(center); io(x); io(y); io(zoom);
        io.list(edits); io.list(cleared);
        size_t n = planet.foliageRules.size();
        io(n);
        planet.foliageRules.resize(n);
        for (auto& r : planet.foliageRules) {
            io(r.species); io(r.biomes); io(r.spawnrate); io(r.size); io(r.color); io(r.card); io(r.layer);
            io.list(r.silhouette);
        }
    }
    std::string pack() const {
        Writer io;
        const_cast<Task*>(this)->each(io);
        return std::move(io.out);
    }
    static Task unpack(const char* data) {
        Reader io{data};
        Task t;
        t.each(io);
        return t;
    }
};
} // namespace web

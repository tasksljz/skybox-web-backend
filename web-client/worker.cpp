// 地形与地图的计算实例，运行在 Web Worker 里。
#include "task.hpp"
using namespace skybox;
static Planet world;  // 保存已同步的地形改动
static uint32_t generation = 0;
static Landscape ground;
static std::string map;
static struct { Chart chart; Vec center; } head;
#define EXPORT(name) extern "C" __attribute__((export_name(#name)))
EXPORT(alloc) void* skybox_alloc(int n) { return std::malloc(size_t(n)); }
EXPORT(run) int skybox_run(char* data) {
    auto t = web::Task::unpack(data);
    std::free(data);
    if (generation != t.generation) { world = {}; generation = t.generation; }
    for (auto& e : t.edits) {
        world.seed = t.planet.seed; world.radius = t.planet.radius; world.ocean = t.planet.ocean; world.continents = t.planet.continents;
        applyTerrain(world, e);
    }
    if (t.sculpted) t.planet.terrain = world.terrain;
    ground = {};
    if (t.kind == web::Task::Land) {
        ground = buildLandscape(t.planet, t.chart, t.center, ClearedPlants(t.cleared.begin(), t.cleared.end()));
        head = {ground.chart, ground.center};
        return 4;
    }
    const auto image = cartography::make(t.planet, t.x, t.y, t.zoom);
    const double where[]{image.x, image.y, image.zoom};
    map.assign(reinterpret_cast<const char*>(where), sizeof where);
    map.append(reinterpret_cast<const char*>(image.pixels.data()), image.pixels.size() * 4);
    return 1;
}
EXPORT(part) const void* skybox_part(int i, int size) {
    const std::pair<const void*, size_t> parts[]{
        {ground.terrain.vertices.data(), ground.terrain.vertices.size() * sizeof(Vertex)},
        {ground.terrain.indices.data(), ground.terrain.indices.size() * 4},
        {ground.plants.data(), ground.plants.size() * sizeof(PlantRange)}, {&head, sizeof head}};
    const auto p = ground.terrain.vertices.empty() ? std::pair<const void*, size_t>{map.data(), map.size()} : parts[i];
    return size ? reinterpret_cast<const void*>(p.second) : p.first;
}

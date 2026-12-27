// 让服务端（glibc）与网页客户端（WASM/musl）算出逐位相同的世界。用 -include 注入，不改上游源码：
// 上游在 namespace skybox 内以无限定名调用 sin/cos，会优先找到这里的版本。
// 只用加减乘，IEEE 754 保证各平台结果一致（编译时须 -ffp-contract=off）。
#pragma once
#include <cmath>
namespace skybox {
struct SinCos { double s, c; };
inline SinCos sincosDet(double x) {
    // 按 pi/2 约化。三段常数的前两段低位为零，|x| < 1e6 时乘积无舍入误差。
    const double k = std::nearbyint(x * 0.63661977236758134308);
    const double a = x - k * 1.57079632673412561417e+00, b = k * 6.07710050630396597660e-11;
    const double r = a - b, tail = (a - r) - b - k * 2.02226624879595063154e-21, z = r * r;
    const double s = r + (r * z * (-1. / 6 + z * (1. / 120 + z * (-1. / 5040 + z * (1. / 362880 + z * (-1. / 39916800 +
        z * (1. / 6227020800. + z * (-1. / 1307674368000.))))))) + tail);
    const double h = .5 * z, w = 1. - h;
    const double c = w + (((1. - w) - h) + (z * z * (1. / 24 + z * (-1. / 720 + z * (1. / 40320 + z * (-1. / 3628800 +
        z * (1. / 479001600. + z * (-1. / 87178291200. + z / 20922789888000.)))))) - r * tail));
    switch (static_cast<long long>(k) & 3) {
    case 0: return {s, c};
    case 1: return {c, -s};
    case 2: return {-s, -c};
    default: return {-c, s};
    }
}
inline double sin(double x) { return std::fabs(x) < 1e6 ? sincosDet(x).s : std::sin(x); }
inline double cos(double x) { return std::fabs(x) < 1e6 ? sincosDet(x).c : std::cos(x); }
} // namespace skybox

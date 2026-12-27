// GDI+ 子集，绘制映射到 Canvas 2D（web/gdi.js）。
#pragma once
#include "windows.h"
JS(gdi_canvas) int js_canvas(int w, int h);
JS(gdi_file) int js_image_file(const char* path, int* size);                         // 失败返回 0
JS(gdi_encoded) int js_image_encoded(const void* data, int n, int w, int h);         // 异步解码，绘制会自动补上
JS(gdi_pixels) int js_image_pixels(const void* bgra, int w, int h, int premultiplied);
JS(gdi_free) void js_image_free(int id);
JS(gdi_read) int js_image_read(int id, void* bgra, int w, int h);                    // 尚未解码完返回 0
JS(gdi_clear) void js_clear(int id, unsigned argb);
JS(gdi_state) void js_state(int id, int op, float a, float b, float c, float d);     // 0 保存 1 恢复 2 平移 3 缩放 4 旋转 5 重置 6 裁剪 7 取消裁剪 8 平滑 9 覆盖合成 10 后乘平移
JS(gdi_fill) void js_fill(int id, const float* path, int n, const float* brush);
JS(gdi_stroke) void js_stroke(int id, const float* path, int n, const float* pen);
JS(gdi_image) void js_draw_image(int id, int image, float x, float y, float w, float h, float sx, float sy, float sw, float sh);
JS(gdi_text) void js_text(int id, const wchar_t* text, int n, const wchar_t* face, float size, const float* layout, unsigned argb);
JS(gdi_measure) void js_measure(const wchar_t* text, int n, const wchar_t* face, float size, float width, int wrap, float* out);
namespace Gdiplus {
using REAL = float;
enum Status { Ok = 0, GenericError = 1 };
enum { UnitPixel = 2, FontStyleRegular = 0 };
enum SmoothingMode { SmoothingModeNone = 3, SmoothingModeAntiAlias = 4 };
enum InterpolationMode { InterpolationModeBilinear = 3, InterpolationModeNearestNeighbor = 5, InterpolationModeHighQualityBicubic = 7 };
enum { PixelOffsetModeHalf = 4, TextRenderingHintAntiAliasGridFit = 3, CompositingModeSourceCopy = 1, MatrixOrderPrepend = 0, MatrixOrderAppend = 1 };
enum LineCap { LineCapFlat = 0, LineCapSquare = 1, LineCapRound = 2 };
enum DashCap { DashCapFlat = 0, DashCapRound = 2 };
enum LineJoin { LineJoinMiter = 0, LineJoinRound = 2 };
enum StringAlignment { StringAlignmentNear = 0, StringAlignmentCenter = 1, StringAlignmentFar = 2 };
enum { StringFormatFlagsNoWrap = 0x1000, StringTrimmingEllipsisCharacter = 3, WrapModeTileFlipX = 1, WrapModeTileFlipY = 2 };
enum { ImageLockModeRead = 1, ImageLockModeWrite = 2 };
enum PixelFormat { PixelFormat32bppRGB = 1, PixelFormat32bppARGB = 2, PixelFormat32bppPARGB = 3 };
enum { PropertyTagFrameDelay = 0x5100, PropertyTagTypeLong = 4 };
struct GdiplusStartupInput {};
inline Status GdiplusStartup(ULONG_PTR* t, const GdiplusStartupInput*, void*) { *t = 1; return Ok; }
inline void GdiplusShutdown(ULONG_PTR) {}
struct Color {
    unsigned v = 0xff000000;
    Color() = default;
    explicit Color(DWORD argb) : v(argb) {}
    Color(int r, int g, int b) : Color(255, r, g, b) {}
    Color(int a, int r, int g, int b) : v(unsigned(a) << 24 | unsigned(r) << 16 | unsigned(g) << 8 | unsigned(b)) {}
};
template <class T> struct PointT { T X = 0, Y = 0; PointT() = default; PointT(T x, T y) : X(x), Y(y) {} };
template <class T> struct RectT {
    T X = 0, Y = 0, Width = 0, Height = 0;
    RectT() = default;
    RectT(T x, T y, T w, T h) : X(x), Y(y), Width(w), Height(h) {}
    T GetLeft() const { return X; }
    T GetTop() const { return Y; }
    T GetRight() const { return X + Width; }
    T GetBottom() const { return Y + Height; }
    bool Contains(T x, T y) const { return x >= X && x < GetRight() && y >= Y && y < GetBottom(); }
    bool Contains(PointT<T> p) const { return Contains(p.X, p.Y); }
    bool Contains(const RectT& r) const { return X <= r.X && Y <= r.Y && r.GetRight() <= GetRight() && r.GetBottom() <= GetBottom(); }
    bool IntersectsWith(const RectT& r) const { return X < r.GetRight() && Y < r.GetBottom() && GetRight() > r.X && GetBottom() > r.Y; }
    void Inflate(T dx, T dy) { X -= dx; Y -= dy; Width += 2 * dx; Height += 2 * dy; }
    bool Intersect(const RectT& r) {
        T right = std::min(GetRight(), r.GetRight()), bottom = std::min(GetBottom(), r.GetBottom());
        X = std::max(X, r.X); Y = std::max(Y, r.Y); Width = right - X; Height = bottom - Y;
        return Width > 0 && Height > 0;
    }
};
using PointF = PointT<float>; using Point = PointT<int>; using RectF = RectT<float>; using Rect = RectT<int>;
enum FillMode { FillModeAlternate = 0, FillModeWinding = 1 };
struct GraphicsPath {
    explicit GraphicsPath(FillMode = FillModeWinding) {}
    std::vector<float> ops;  // 0 移动 1 直线 2 贝塞尔 3 圆弧(角度) 4 闭合
    void add(std::initializer_list<float> v) { ops.insert(ops.end(), v); }
    void AddArc(float x, float y, float w, float h, float start, float sweep) { add({3, x, y, w, h, start, sweep}); }
    void AddLine(float a, float b, float c, float d) { add({1, a, b, 1, c, d}); }
    void AddLine(PointF a, PointF b) { AddLine(a.X, a.Y, b.X, b.Y); }
    void AddBezier(float a, float b, float c, float d, float e, float f, float g, float h) { add({1, a, b, 2, c, d, e, f, g, h}); }
    void AddEllipse(float x, float y, float w, float h) { add({0, x + w, y + h / 2, 3, x, y, w, h, 0, 360, 4}); }
    void AddEllipse(RectF r) { AddEllipse(r.X, r.Y, r.Width, r.Height); }
    void CloseFigure() { add({4}); }
};
struct Brush { float data[7]{}; };  // 类型、颜色、渐变起止点、终点颜色
inline float packed(unsigned v) { float f; std::memcpy(&f, &v, 4); return f; }
struct SolidBrush : Brush { explicit SolidBrush(Color c) { data[1] = packed(c.v); } };
struct LinearGradientBrush : Brush {
    LinearGradientBrush(PointF a, PointF b, Color from, Color to) {
        const float v[]{1, packed(from.v), a.X, a.Y, b.X, b.Y, packed(to.v)};
        std::copy(v, v + 7, data);
    }
    void SetWrapMode(int) {}
};
struct Pen {
    float data[4]{};  // 颜色、线宽、端点、连接
    Pen(Color c, float width = 1) { data[0] = packed(c.v); data[1] = width; }
    void SetLineCap(LineCap a, LineCap, DashCap) { data[2] = float(a); }
    void SetStartCap(LineCap c) { data[2] = float(c); }
    void SetEndCap(LineCap c) { data[2] = float(c); }
    void SetLineJoin(LineJoin j) { data[3] = float(j); }
};
struct Font { std::wstring face; float size; Font(const wchar_t* f, float s, int, int) : face(f), size(s) {} };
struct StringFormat {
    int horizontal = 0, vertical = 0, trim = 0;
    bool wrap = true, padded = true;
    static const StringFormat* GenericTypographic() { static StringFormat f = [] { StringFormat s; s.padded = false; return s; }(); return &f; }
    static const StringFormat* GenericDefault() { static StringFormat f; return &f; }
    StringFormat() = default;
    StringFormat(const StringFormat* f) : StringFormat(*f) {}
    void SetAlignment(StringAlignment a) { horizontal = a; }
    void SetLineAlignment(StringAlignment a) { vertical = a; }
    void SetFormatFlags(int f) { wrap = !(f & StringFormatFlagsNoWrap); }
    void SetTrimming(int t) { trim = t; }
};
struct BitmapData { UINT Width, Height; INT Stride; int PixelFormat; void* Scan0; };
struct PropertyItem { ULONG id, length; WORD type; void* value; };
struct GUID_ {};
inline const GUID_ FrameDimensionTime{};
// 交给 glTexImage2D 的特殊指针：表示直接从画布上传，省去一次回读
struct CanvasPixels { uint32_t magic = 0x43564e53; int id = 0; };
inline CanvasPixels canvasPixels;
bool decodeGif(const BYTE* data, UINT size, int& w, int& h, std::vector<std::vector<uint32_t>>& frames, std::vector<UINT>& delays);
class Bitmap {
    int id = 0, w = 0, h = 0;
    BYTE* memory = nullptr;  // 外部像素缓冲
    INT stride = 0;
    int format = PixelFormat32bppARGB;
    bool encoded = false;
    std::vector<uint32_t> buffer;
    std::vector<std::vector<uint32_t>> frames;
    std::vector<UINT> delays;
    UINT frame = 0;
    friend class Graphics;
    int image() {  // 绘制时把内存位图送给 JS
        if (memory) { if (id) js_image_free(id); id = js_image_pixels(memory, w, h, format == PixelFormat32bppPARGB); }
        return id;
    }
public:
    Bitmap(int width, int height, int fmt = PixelFormat32bppARGB) : id(js_canvas(width, height)), w(width), h(height), format(fmt) {}
    Bitmap(int width, int height, INT s, int fmt, BYTE* data) : w(width), h(height), memory(data), stride(s), format(fmt) {}
    explicit Bitmap(const char* path) { int size[2]{}; id = js_image_file(path, size); w = size[0]; h = size[1]; }
    explicit Bitmap(IStream* s) {
        const BYTE* d = s->data;
        if (s->size > 24 && !std::memcmp(d, "\x89PNG", 4)) { w = d[18] << 8 | d[19]; h = d[22] << 8 | d[23]; }
        else if (s->size > 10 && !std::memcmp(d, "GIF8", 4)) { if (!decodeGif(d, s->size, w, h, frames, delays)) w = h = 0; return; }
        else for (UINT i = 2; i + 9 < s->size && d[i] == 0xff; i += 2 + (d[i + 2] << 8 | d[i + 3]))
            if (d[i + 1] >= 0xc0 && d[i + 1] <= 0xc3) { h = d[i + 5] << 8 | d[i + 6]; w = d[i + 7] << 8 | d[i + 8]; break; }
        if (w && h) { id = js_image_encoded(d, int(s->size), w, h); encoded = true; }
    }
    Bitmap(const Bitmap&) = delete;
    ~Bitmap() { if (id) js_image_free(id); }
    UINT GetWidth() const { return UINT(w); }
    UINT GetHeight() const { return UINT(h); }
    Status GetLastStatus() const { return w && h ? Ok : GenericError; }
    UINT GetFrameCount(const GUID_*) const { return frames.empty() ? 1 : UINT(frames.size()); }
    Status SelectActiveFrame(const GUID_*, UINT i) { frame = i; return Ok; }
    UINT GetPropertyItemSize(int) const { return frames.empty() ? 0 : UINT(sizeof(PropertyItem) + 4 * delays.size()); }
    Status GetPropertyItem(int, UINT, PropertyItem* p) {
        *p = {PropertyTagFrameDelay, ULONG(4 * delays.size()), PropertyTagTypeLong, delays.data()};
        return Ok;
    }
    Status LockBits(const Rect*, int mode, int fmt, BitmapData* out) {
        out->Width = UINT(w); out->Height = UINT(h); out->Stride = w * 4;
        if (!frames.empty()) { out->Scan0 = frames[frame].data(); return Ok; }
        if (mode == ImageLockModeRead && fmt == PixelFormat32bppPARGB) { canvasPixels.id = id; out->Scan0 = &canvasPixels; return Ok; }
        buffer.assign(size_t(w) * h, 0xff808080);
        if (mode == ImageLockModeRead) js_image_read(id, buffer.data(), w, h);
        out->Scan0 = buffer.data();
        return Ok;
    }
    Status UnlockBits(BitmapData*) {
        if (!buffer.empty() && !encoded) {
            js_image_free(id);
            id = js_image_pixels(buffer.data(), w, h, format == PixelFormat32bppPARGB);
        }
        std::vector<uint32_t>().swap(buffer);
        return Ok;
    }
    Status Save(const char*, const CLSID*) { return Ok; }
};
using GraphicsState = int;
class Graphics {
    int id;
    Bitmap* target;
    int smoothing = 0, interpolation = InterpolationModeBilinear;
    void state(int op, float a = 0, float b = 0, float c = 0, float d = 0) { js_state(id, op, a, b, c, d); }
    void fill(const Brush* b, std::initializer_list<float> p) { js_fill(id, p.begin(), int(p.size()), b->data); }
    static std::vector<float> polyline(const PointF* p, int n, bool close) {
        std::vector<float> v;
        for (int i = 0; i < n; ++i) v.insert(v.end(), {i ? 1.f : 0.f, p[i].X, p[i].Y});
        if (close) v.push_back(4);
        return v;
    }
    Status text(const wchar_t* t, int n, const Font* f, RectF r, bool box, const StringFormat* fmt, const Brush* b) {
        const StringFormat& s = fmt ? *fmt : *StringFormat::GenericDefault();
        const float layout[]{r.X, r.Y, r.Width, r.Height, float(box), float(s.horizontal), float(s.vertical), float(s.wrap), float(s.trim), float(s.padded)};
        unsigned c; std::memcpy(&c, &b->data[1], 4);
        js_text(id, t, n, f->face.c_str(), f->size, layout, c);
        return Ok;
    }
public:
    explicit Graphics(Bitmap* b) : target(b) {
        if (b->memory) b->id = js_canvas(b->w, b->h);
        id = b->id;
        js_state(id, 11, 0, 0, 0, 0);  // 新的绘图会话从默认状态开始
    }
    ~Graphics() { if (target->memory) js_image_read(id, target->memory, target->w, target->h); }
    Graphics(const Graphics&) = delete;
    Status Clear(Color c) { js_clear(id, c.v); return Ok; }
    GraphicsState Save() { state(0); return 1; }
    void Restore(GraphicsState) { state(1); }
    void TranslateTransform(float x, float y, int order = MatrixOrderPrepend) { state(order ? 10 : 2, x, y); }
    void ScaleTransform(float x, float y) { state(3, x, y); }
    void RotateTransform(float a) { state(4, a); }
    void ResetTransform() { state(5); }
    void SetClip(RectF r) { state(6, r.X, r.Y, r.Width, r.Height); }
    void SetClip(Rect r) { state(6, float(r.X), float(r.Y), float(r.Width), float(r.Height)); }
    void ResetClip() { state(7); }
    void SetSmoothingMode(int m) { smoothing = m; }
    SmoothingMode GetSmoothingMode() const { return SmoothingMode(smoothing); }
    void SetTextRenderingHint(int) {}
    void SetInterpolationMode(int m) { interpolation = m; state(8, m == InterpolationModeNearestNeighbor ? 0.f : 1.f); }
    InterpolationMode GetInterpolationMode() const { return InterpolationMode(interpolation); }
    void SetPixelOffsetMode(int) {}
    void SetCompositingMode(int m) { state(9, float(m)); }
    Status FillPath(const Brush* b, const GraphicsPath* p) { js_fill(id, p->ops.data(), int(p->ops.size()), b->data); return Ok; }
    Status DrawPath(const Pen* pen, const GraphicsPath* p) { js_stroke(id, p->ops.data(), int(p->ops.size()), pen->data); return Ok; }
    Status FillRectangle(const Brush* b, float x, float y, float w, float h) { fill(b, {0, x, y, 1, x + w, y, 1, x + w, y + h, 1, x, y + h, 4}); return Ok; }
    Status FillRectangle(const Brush* b, RectF r) { return FillRectangle(b, r.X, r.Y, r.Width, r.Height); }
    Status FillRectangles(const Brush* b, const RectF* r, int n) {
        std::vector<float> v;
        for (int i = 0; i < n; ++i) { auto& q = r[i]; v.insert(v.end(), {0, q.X, q.Y, 1, q.GetRight(), q.Y, 1, q.GetRight(), q.GetBottom(), 1, q.X, q.GetBottom(), 4}); }
        js_fill(id, v.data(), int(v.size()), b->data);
        return Ok;
    }
    Status FillEllipse(const Brush* b, float x, float y, float w, float h) { fill(b, {0, x + w, y + h / 2, 3, x, y, w, h, 0, 360, 4}); return Ok; }
    Status FillEllipse(const Brush* b, RectF r) { return FillEllipse(b, r.X, r.Y, r.Width, r.Height); }
    Status FillPolygon(const Brush* b, const PointF* p, int n) { auto v = polyline(p, n, true); js_fill(id, v.data(), int(v.size()), b->data); return Ok; }
    Status DrawPolygon(const Pen* pen, const PointF* p, int n) { auto v = polyline(p, n, true); js_stroke(id, v.data(), int(v.size()), pen->data); return Ok; }
    Status DrawLines(const Pen* pen, const PointF* p, int n) { auto v = polyline(p, n, false); js_stroke(id, v.data(), int(v.size()), pen->data); return Ok; }
    Status DrawLine(const Pen* pen, float a, float b, float c, float d) { const PointF p[]{{a, b}, {c, d}}; return DrawLines(pen, p, 2); }
    Status DrawLine(const Pen* pen, PointF a, PointF b) { const PointF p[]{a, b}; return DrawLines(pen, p, 2); }
    Status DrawEllipse(const Pen* pen, float x, float y, float w, float h) { GraphicsPath p; p.AddEllipse(x, y, w, h); return DrawPath(pen, &p); }
    Status DrawEllipse(const Pen* pen, RectF r) { return DrawEllipse(pen, r.X, r.Y, r.Width, r.Height); }
    Status DrawArc(const Pen* pen, float x, float y, float w, float h, float a, float s) { GraphicsPath p; p.AddArc(x, y, w, h, a, s); return DrawPath(pen, &p); }
    Status DrawArc(const Pen* pen, RectF r, float a, float s) { return DrawArc(pen, r.X, r.Y, r.Width, r.Height, a, s); }
    Status DrawBezier(const Pen* pen, float a, float b, float c, float d, float e, float f, float g, float h) { GraphicsPath p; p.AddBezier(a, b, c, d, e, f, g, h); return DrawPath(pen, &p); }
    Status DrawBezier(const Pen* pen, PointF a, PointF b, PointF c, PointF d) { return DrawBezier(pen, a.X, a.Y, b.X, b.Y, c.X, c.Y, d.X, d.Y); }
    Status DrawImage(Bitmap* b, RectF to, float sx, float sy, float sw, float sh, int) {
        if (!b->w) return GenericError;
        js_draw_image(id, b->image(), to.X, to.Y, to.Width, to.Height, sx, sy, sw, sh);
        return Ok;
    }
    Status DrawImage(Bitmap* b, RectF to) { return DrawImage(b, to, 0, 0, float(b->w), float(b->h), UnitPixel); }
    Status DrawImage(Bitmap* b, Rect r, int sx, int sy, int sw, int sh, int u) { return DrawImage(b, RectF(float(r.X), float(r.Y), float(r.Width), float(r.Height)), float(sx), float(sy), float(sw), float(sh), u); }
    Status DrawImage(Bitmap* b, int x, int y, int w, int h) { return DrawImage(b, RectF(float(x), float(y), float(w), float(h))); }
    Status DrawString(const wchar_t* t, int n, const Font* f, PointF p, const StringFormat* s, const Brush* b) { return text(t, n, f, {p.X, p.Y, 0, 0}, false, s, b); }
    Status DrawString(const wchar_t* t, int n, const Font* f, PointF p, const Brush* b) { return text(t, n, f, {p.X, p.Y, 0, 0}, false, nullptr, b); }
    Status DrawString(const wchar_t* t, int n, const Font* f, RectF r, const StringFormat* s, const Brush* b) { return text(t, n, f, r, true, s, b); }
    Status MeasureString(const wchar_t* t, int n, const Font* f, RectF r, const StringFormat* s, RectF* out) {
        float v[2]{};
        js_measure(t, n, f->face.c_str(), f->size, r.Width, !s || s->wrap, v);
        *out = {r.X, r.Y, v[0] + (!s || s->padded ? f->size / 3 : 0), v[1]};
        return Ok;
    }
    Status MeasureString(const wchar_t* t, int n, const Font* f, PointF p, const StringFormat* s, RectF* out) { return MeasureString(t, n, f, RectF(p.X, p.Y, 1e6f, 1e6f), s, out); }
    HDC GetHDC() { return nullptr; }
    void ReleaseHDC(HDC) {}
};
} // namespace Gdiplus

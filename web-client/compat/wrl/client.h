#pragma once
namespace Microsoft::WRL {
template <class T> class ComPtr {
    T* p = nullptr;
public:
    ComPtr() = default;
    ComPtr(const ComPtr&) = delete;
    ~ComPtr() { delete p; }
    void Attach(T* x) { delete p; p = x; }
    T* Get() const { return p; }
    explicit operator bool() const { return p; }
};
}

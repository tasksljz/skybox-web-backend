// OpenGL 3.3 接口，由 web/gl.js 映射到 WebGL2。
#pragma once
#include <cstddef>
#include <cstdint>
#define APIENTRY
using GLenum = unsigned; using GLuint = unsigned; using GLint = int; using GLsizei = int; using GLbitfield = unsigned;
using GLfloat = float; using GLdouble = double; using GLboolean = unsigned char; using GLubyte = unsigned char;
#define GL_FALSE 0x0
#define GL_TRUE 0x1
#define GL_NO_ERROR 0x0
#define GL_NONE 0x0
#define GL_ZERO 0x0
#define GL_ONE 0x1
#define GL_TRIANGLES 0x4
#define GL_TRIANGLE_STRIP 0x5
#define GL_DEPTH_BUFFER_BIT 0x100
#define GL_COLOR_BUFFER_BIT 0x4000
#define GL_LESS 0x201
#define GL_EQUAL 0x202
#define GL_LEQUAL 0x203
#define GL_GREATER 0x204
#define GL_SRC_ALPHA 0x302
#define GL_ONE_MINUS_SRC_ALPHA 0x303
#define GL_CULL_FACE 0xb44
#define GL_DEPTH_TEST 0xb71
#define GL_BLEND 0xbe2
#define GL_TEXTURE_2D 0xde1
#define GL_UNSIGNED_BYTE 0x1401
#define GL_UNSIGNED_INT 0x1405
#define GL_FLOAT 0x1406
#define GL_DEPTH_COMPONENT 0x1902
#define GL_RGBA 0x1908
#define GL_NEAREST 0x2600
#define GL_LINEAR 0x2601
#define GL_LINEAR_MIPMAP_LINEAR 0x2703
#define GL_TEXTURE_MAG_FILTER 0x2800
#define GL_TEXTURE_MIN_FILTER 0x2801
#define GL_TEXTURE_WRAP_S 0x2802
#define GL_TEXTURE_WRAP_T 0x2803
#define GL_REPEAT 0x2901
#define GL_RGBA8 0x8058
#define GL_EXTENSIONS 0x1f03
#define GL_VENDOR 0x1f00
#define GL_RENDERER 0x1f01
#define GL_VERSION 0x1f02
extern "C" __attribute__((import_module("gl"), import_name("ActiveTexture"))) void glActiveTexture(GLenum);
extern "C" __attribute__((import_module("gl"), import_name("AttachShader"))) void glAttachShader(GLuint, GLuint);
extern "C" __attribute__((import_module("gl"), import_name("BindBuffer"))) void glBindBuffer(GLenum, GLuint);
extern "C" __attribute__((import_module("gl"), import_name("BindFramebuffer"))) void glBindFramebuffer(GLenum, GLuint);
extern "C" __attribute__((import_module("gl"), import_name("BindTexture"))) void glBindTexture(GLenum, GLuint);
extern "C" __attribute__((import_module("gl"), import_name("BindVertexArray"))) void glBindVertexArray(GLuint);
extern "C" __attribute__((import_module("gl"), import_name("BlendFunc"))) void glBlendFunc(GLenum, GLenum);
extern "C" __attribute__((import_module("gl"), import_name("BlitFramebuffer"))) void glBlitFramebuffer(GLint, GLint, GLint, GLint, GLint, GLint, GLint, GLint, GLbitfield, GLenum);
extern "C" __attribute__((import_module("gl"), import_name("BufferData"))) void glBufferData(GLenum, ptrdiff_t, const void*, GLenum);
extern "C" __attribute__((import_module("gl"), import_name("BufferSubData"))) void glBufferSubData(GLenum, ptrdiff_t, ptrdiff_t, const void*);
extern "C" __attribute__((import_module("gl"), import_name("CheckFramebufferStatus"))) GLenum glCheckFramebufferStatus(GLenum);
extern "C" __attribute__((import_module("gl"), import_name("Clear"))) void glClear(GLbitfield);
extern "C" __attribute__((import_module("gl"), import_name("ClearColor"))) void glClearColor(GLfloat, GLfloat, GLfloat, GLfloat);
extern "C" __attribute__((import_module("gl"), import_name("ClearDepth"))) void glClearDepth(GLdouble);
extern "C" __attribute__((import_module("gl"), import_name("ClipControl"))) void glClipControl(GLenum, GLenum);
extern "C" __attribute__((import_module("gl"), import_name("ColorMask"))) void glColorMask(GLboolean, GLboolean, GLboolean, GLboolean);
extern "C" __attribute__((import_module("gl"), import_name("CompileShader"))) void glCompileShader(GLuint);
extern "C" __attribute__((import_module("gl"), import_name("CreateProgram"))) GLuint glCreateProgram();
extern "C" __attribute__((import_module("gl"), import_name("CreateShader"))) GLuint glCreateShader(GLenum);
extern "C" __attribute__((import_module("gl"), import_name("DeleteBuffers"))) void glDeleteBuffers(GLsizei, const GLuint*);
extern "C" __attribute__((import_module("gl"), import_name("DeleteFramebuffers"))) void glDeleteFramebuffers(GLsizei, const GLuint*);
extern "C" __attribute__((import_module("gl"), import_name("DeleteProgram"))) void glDeleteProgram(GLuint);
extern "C" __attribute__((import_module("gl"), import_name("DeleteShader"))) void glDeleteShader(GLuint);
extern "C" __attribute__((import_module("gl"), import_name("DeleteTextures"))) void glDeleteTextures(GLsizei, const GLuint*);
extern "C" __attribute__((import_module("gl"), import_name("DeleteVertexArrays"))) void glDeleteVertexArrays(GLsizei, const GLuint*);
extern "C" __attribute__((import_module("gl"), import_name("DepthFunc"))) void glDepthFunc(GLenum);
extern "C" __attribute__((import_module("gl"), import_name("DepthMask"))) void glDepthMask(GLboolean);
extern "C" __attribute__((import_module("gl"), import_name("Disable"))) void glDisable(GLenum);
extern "C" __attribute__((import_module("gl"), import_name("DrawArrays"))) void glDrawArrays(GLenum, GLint, GLsizei);
extern "C" __attribute__((import_module("gl"), import_name("DrawBuffer"))) void glDrawBuffer(GLenum);
extern "C" __attribute__((import_module("gl"), import_name("DrawElements"))) void glDrawElements(GLenum, GLsizei, GLenum, const void*);
extern "C" __attribute__((import_module("gl"), import_name("Enable"))) void glEnable(GLenum);
extern "C" __attribute__((import_module("gl"), import_name("EnableVertexAttribArray"))) void glEnableVertexAttribArray(GLuint);
extern "C" __attribute__((import_module("gl"), import_name("FramebufferTexture2D"))) void glFramebufferTexture2D(GLenum, GLenum, GLenum, GLuint, GLint);
extern "C" __attribute__((import_module("gl"), import_name("GenBuffers"))) void glGenBuffers(GLsizei, GLuint*);
extern "C" __attribute__((import_module("gl"), import_name("GenFramebuffers"))) void glGenFramebuffers(GLsizei, GLuint*);
extern "C" __attribute__((import_module("gl"), import_name("GenTextures"))) void glGenTextures(GLsizei, GLuint*);
extern "C" __attribute__((import_module("gl"), import_name("GenVertexArrays"))) void glGenVertexArrays(GLsizei, GLuint*);
extern "C" __attribute__((import_module("gl"), import_name("GenerateMipmap"))) void glGenerateMipmap(GLenum);
extern "C" __attribute__((import_module("gl"), import_name("GetError"))) GLenum glGetError();
extern "C" __attribute__((import_module("gl"), import_name("GetIntegerv"))) void glGetIntegerv(GLenum, GLint*);
extern "C" __attribute__((import_module("gl"), import_name("GetProgramInfoLog"))) void glGetProgramInfoLog(GLuint, GLsizei, GLsizei*, char*);
extern "C" __attribute__((import_module("gl"), import_name("GetProgramiv"))) void glGetProgramiv(GLuint, GLenum, GLint*);
extern "C" __attribute__((import_module("gl"), import_name("GetShaderInfoLog"))) void glGetShaderInfoLog(GLuint, GLsizei, GLsizei*, char*);
extern "C" __attribute__((import_module("gl"), import_name("GetShaderiv"))) void glGetShaderiv(GLuint, GLenum, GLint*);
extern "C" __attribute__((import_module("gl"), import_name("GetStringi"))) const GLubyte* glGetStringi(GLenum, GLuint);
extern "C" __attribute__((import_module("gl"), import_name("GetUniformLocation"))) GLint glGetUniformLocation(GLuint, const char*);
extern "C" __attribute__((import_module("gl"), import_name("LinkProgram"))) void glLinkProgram(GLuint);
extern "C" __attribute__((import_module("gl"), import_name("ReadBuffer"))) void glReadBuffer(GLenum);
extern "C" __attribute__((import_module("gl"), import_name("ReadPixels"))) void glReadPixels(GLint, GLint, GLsizei, GLsizei, GLenum, GLenum, void*);
extern "C" __attribute__((import_module("gl"), import_name("ShaderSource"))) void glShaderSource(GLuint, GLsizei, const char* const*, const GLint*);
extern "C" __attribute__((import_module("gl"), import_name("TexImage2D"))) void glTexImage2D(GLenum, GLint, GLint, GLsizei, GLsizei, GLint, GLenum, GLenum, const void*);
extern "C" __attribute__((import_module("gl"), import_name("TexImage3D"))) void glTexImage3D(GLenum, GLint, GLint, GLsizei, GLsizei, GLsizei, GLint, GLenum, GLenum, const void*);
extern "C" __attribute__((import_module("gl"), import_name("TexParameteri"))) void glTexParameteri(GLenum, GLenum, GLint);
extern "C" __attribute__((import_module("gl"), import_name("TexSubImage2D"))) void glTexSubImage2D(GLenum, GLint, GLint, GLint, GLsizei, GLsizei, GLenum, GLenum, const void*);
extern "C" __attribute__((import_module("gl"), import_name("Uniform1f"))) void glUniform1f(GLint, GLfloat);
extern "C" __attribute__((import_module("gl"), import_name("Uniform1i"))) void glUniform1i(GLint, GLint);
extern "C" __attribute__((import_module("gl"), import_name("Uniform3f"))) void glUniform3f(GLint, GLfloat, GLfloat, GLfloat);
extern "C" __attribute__((import_module("gl"), import_name("UseProgram"))) void glUseProgram(GLuint);
extern "C" __attribute__((import_module("gl"), import_name("VertexAttribPointer"))) void glVertexAttribPointer(GLuint, GLint, GLenum, GLboolean, GLsizei, const void*);
extern "C" __attribute__((import_module("gl"), import_name("Viewport"))) void glViewport(GLint, GLint, GLsizei, GLsizei);
inline void glFlush() {}
// 供 wglGetProcAddress 查表
inline void* skyboxGlFunction(const char* name) {
#define F(n) if (!__builtin_strcmp(name, "gl" #n)) return reinterpret_cast<void*>(gl##n);
    F(ActiveTexture)
    F(AttachShader)
    F(BindBuffer)
    F(BindFramebuffer)
    F(BindTexture)
    F(BindVertexArray)
    F(BlendFunc)
    F(BlitFramebuffer)
    F(BufferData)
    F(BufferSubData)
    F(CheckFramebufferStatus)
    F(Clear)
    F(ClearColor)
    F(ClearDepth)
    F(ClipControl)
    F(ColorMask)
    F(CompileShader)
    F(CreateProgram)
    F(CreateShader)
    F(DeleteBuffers)
    F(DeleteFramebuffers)
    F(DeleteProgram)
    F(DeleteShader)
    F(DeleteTextures)
    F(DeleteVertexArrays)
    F(DepthFunc)
    F(DepthMask)
    F(Disable)
    F(DrawArrays)
    F(DrawBuffer)
    F(DrawElements)
    F(Enable)
    F(EnableVertexAttribArray)
    F(FramebufferTexture2D)
    F(GenBuffers)
    F(GenFramebuffers)
    F(GenTextures)
    F(GenVertexArrays)
    F(GenerateMipmap)
    F(GetError)
    F(GetIntegerv)
    F(GetProgramInfoLog)
    F(GetProgramiv)
    F(GetShaderInfoLog)
    F(GetShaderiv)
    F(GetStringi)
    F(GetUniformLocation)
    F(LinkProgram)
    F(ReadBuffer)
    F(ReadPixels)
    F(ShaderSource)
    F(TexImage2D)
    F(TexImage3D)
    F(TexParameteri)
    F(TexSubImage2D)
    F(Uniform1f)
    F(Uniform1i)
    F(Uniform3f)
    F(UseProgram)
    F(VertexAttribPointer)
    F(Viewport)
#undef F
    return nullptr;
}

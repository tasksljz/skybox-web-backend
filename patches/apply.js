// 复制一份上游源码并打上本项目的改动。上游仓库本身不会被修改；上游代码变化导致对不上时直接报错。
// 用法: node apply.js <Skybox/src> <输出目录>
import fs from 'node:fs';
import path from 'node:path';
const [src, out] = process.argv.slice(2), here = import.meta.dirname;
fs.cpSync(src, out, { recursive: true });
for (const f of ['relief.hpp', 'refine.hpp']) fs.copyFileSync(path.join(here, f), path.join(out, f === 'relief.hpp' ? f : 'client/' + f));

function patch(file, ...edits) {
  const name = path.join(out, file);
  let text = fs.readFileSync(name, 'utf8').replaceAll('\r\n', '\n');
  for (const [from, to, times = 1] of edits) {
    const found = text.split(from).length - 1;
    if (found !== times) throw new Error(`${file}：预期出现 ${times} 次，实际 ${found} 次：${from.slice(0, 80)}`);
    text = text.replaceAll(from, () => to);
  }
  fs.writeFileSync(name, text);
}

// ---- 站在船和摆设的真实表面上，而不是包围盒顶上 ----
patch('world.hpp',
  ['struct Asset {\n', '} // namespace skybox\n#include "relief.hpp"\nnamespace skybox {\nstruct Asset {\n    std::shared_ptr<const Relief> relief;\n'],
  ['inline bool display(int slot) {', 'inline const Relief* reliefOf(int slot) { return slot > litTable && slot < materialCount ? assets[slot].relief.get() : nullptr; }\ninline bool display(int slot) {']);
patch('world.cpp',
  ['        double align = dot(o.axes.y, up);\n        if (align < .99995) {\n            Contact c;\n            if (!tiltedContact(o, delta, up, bodyWidth, step, c)) return false;',
    `        double align = dot(o.axes.y, up);
        if (const auto* shape = reliefOf(o.finish/2); shape && align > .97) {
            const Vec a = o.axes.local(delta);
            shape->around(a.x, a.z, Relief::foot, o.size, [&](double low, double high, double, double, double) {
                // 脚已经陷进座板或甲板里（比如从水里跳上船）时抬到表面，不能从船底漏下去
                if (high <= a.y + (low <= a.y ? std::max(step, Relief::knee) : step) + .00001) result.bottom = std::max(result.bottom, height + (high - a.y) / align);
                else if (low >= a.y + bodyHeight - .00001) result.ceiling = std::min(result.ceiling, height + (low - a.y) / align - bodyHeight - .0001);
            });
            return false;
        }
        if (align < .99995) {
            Contact c;
            if (!tiltedContact(o, delta, up, bodyWidth, step, c)) return false;`],
  ['            Vec delta = target - o.center;\n            if (dot(o.axes.y, up) < .99995) {',
    `            Vec delta = target - o.center;
            if (const auto* shape = reliefOf(o.finish/2); shape && dot(o.axes.y, up) > .97) {
                const Vec a = o.axes.local(delta);
                const double over = a.y + std::max(step, Relief::knee) + .00001;
                bool inside = false;
                shape->around(a.x, a.z, bodyWidth, o.size, [&](double low, double high, double x, double z, double d2) {
                    if (high <= over || low >= a.y + bodyHeight) return;
                    if (d2 < 1.e-16) { inside = true; return; }
                    const double distance = sqrt(d2);
                    if (bodyWidth - distance > deepest) {
                        deepest = bodyWidth - distance;
                        correction = o.axes.world({x, 0, z}) * ((deepest + .00001) / distance);
                    }
                });
                return inside;
            }
            if (dot(o.axes.y, up) < .99995) {`],
  ['    Vec up = unit(feet);\n    if (dot(axes.y, up) < .99995) {\n        Contact c;\n        return tiltedContact(*this,',
    `    Vec up = unit(feet);
    if (const auto* shape = reliefOf(finish/2); shape && dot(axes.y, up) > .97) {
        const Vec a = axes.local(delta);
        bool hit = false;
        shape->around(a.x, a.z, width, size, [&](double low, double high, double, double, double) {
            hit |= high > a.y + Relief::knee && low < a.y + bodyHeight;
        });
        return hit;
    }
    if (dot(axes.y, up) < .99995) {
        Contact c;
        return tiltedContact(*this,`],
  // 人可以站进船和摆设的包围盒里，镜头也要按真实外形避让，否则会被压到眼前
  ['        reach = std::min(reach, rayBox(object, origin, dir, normal, .18, true));\n', `        double near = rayBox(object, origin, dir, normal, .18, true);
        if (const auto* shape = reliefOf(object.finish/2); shape && near < reach) {
            const Vec o = object.axes.local(origin - object.center), d = object.axes.local(dir);
            bool blocked = false;
            for (; near < reach && !blocked; near += .12) {
                const Vec q = o + d*near;
                shape->around(q.x, q.z, .18, object.size, [&](double low, double high, double, double, double) {
                    blocked |= q.y > low - .18 && q.y < high + .18;
                });
            }
            near = blocked ? std::max(0., near - .24) : reach;
        }
        reach = std::min(reach, near);
`]);
patch('server/main.cpp', ['            a.ready = a.bytes > 0;\n', '            a.ready = a.bytes > 0;\n            a.relief = Relief::read(a.kind, payloads[slot]);\n']);

// ---- 模型的弯曲部分加面，40 米外换回原来的面数 ----
patch('client/furniture.hpp',
  ['        size_t authoredIndices=0;\n', '        size_t authoredIndices=0, distantAuthored=0;\n'],
  ['        if (slot <= litTable || slot >= materialCount || !assets[slot].city) return false;\n        if (automobile(slot)) return metres > 80.;\n        return assets[slot].kind == 22 && metres > 160.;',
    `        if (slot <= litTable || slot >= materialCount) return false;
        if (assets[slot].city && automobile(slot)) return metres > 80.;
        if (assets[slot].city && assets[slot].kind == 22) return metres > 160.;
        return false;`]);
patch('client/furniture.cpp',
  ['#include "model_edges.hpp"\n', '#include "model_edges.hpp"\n#include "refine.hpp"\n'],
  ['    auto model = std::make_unique<Model>();\n    if (!readModel(model->mesh, assets[slot], file, mesh))\n        return false;\n',
    `    auto model = std::make_unique<Model>();
    if (!readModel(model->mesh, assets[slot], file, mesh))
        return false;
    assets[slot].relief = Relief::read(assets[slot].kind, bytes);
    const Mesh coarse = model->mesh;
    const bool rounded = !display(slot) && !diffuser(slot) &&
        refineModel(model->mesh, automobile(slot) ? .0022 : .0011, automobile(slot) ? 1.7 : 3.);
`],
  [`    if (assets[slot].kind>=19 && !assets[slot].city && assets[slot].kind!=22)
        easeJoinery(model->mesh);
    if (assets[slot].kind>=13 && assets[slot].kind!=22)
        blendModelSeams(model->mesh);
    if (!assets[slot].city && assets[slot].kind>=13 && assets[slot].kind!=22)
        shadeModel(model->mesh);
`, `    auto dress = [&](Mesh& mesh) {
        if (assets[slot].kind>=19 && !assets[slot].city && assets[slot].kind!=22)
            easeJoinery(mesh);
        if (assets[slot].kind>=13 && assets[slot].kind!=22)
            blendModelSeams(mesh);
        if (!assets[slot].city && assets[slot].kind>=13 && assets[slot].kind!=22)
            shadeModel(mesh);
    };
    dress(model->mesh);
    if (rounded) {
        model->distant = coarse;
        model->distantAuthored = coarse.indices.size();
        dress(model->distant);
    }
`],
  ['        model->distant = cityLod(model->mesh, assets[slot]);', '        model->distant = cityLod(rounded ? coarse : model->mesh, assets[slot]);'],
  ['    const auto& model = distantPlant\n', '    distantPlant = distantPlant && !models[slot]->distant.indices.empty();\n    const auto& model = distantPlant\n'],
  ['std::min(model.indices.size(),models[slot]->authoredIndices)', 'std::min(model.indices.size(),distantPlant ? models[slot]->distantAuthored : models[slot]->authoredIndices)']);
patch('client/renderer.cpp',
  ['Furniture::distant(type,sqrt(d)/(b.prop() ? b.size : 1.))}', 'Furniture::distant(type,sqrt(d)/(b.prop() ? b.size : 1.)) || farCell}'],
  ['        auto& batch = pages[{screenSlot,page,cell(local.x),cell(local.y),cell(local.z)}];\n',
    `        auto& batch = pages[{screenSlot,page,cell(local.x),cell(local.y),cell(local.z)}];
        // 按 32 米的格子整体切换细节，走动时不会反复重建同一批物体
        auto off = [&](double v, double c) { return 32. * cell(v) + 16. - c; };
        const bool farCell = type > litTable && !foliage(type) && !automobile(type) && assets[type].kind != 22 &&
            hypot(off(local.x, center.x), off(local.z, center.z)) > 42.;
`]);

// ---- 近处的人物、树和岩石用更多的面 ----
patch('client/forms.cpp',
  ['        if (!detail) sides=std::max(6,sides/2);\n', '        if (!detail) sides=std::max(6,sides/2);\n        else if (sides<=12 || sides==16) sides*=2;\n'],
  ['        if (!detail) sides=sides>=12 ? 8 : 4;\n',
    `        double widest=0;
        for (auto k:path) widest=std::max(widest,std::max(k.width,k.depth));
        if (!detail) sides=sides>=12 ? 8 : 4;
        else if ((sides<=12 || sides==16) && widest>.006) sides*=2;   // 缝线、鞋带这类细条不需要
`]);
patch('client/grove.cpp',
  ['    Vec tangent = unit(b - a);\n', '    const bool fluted = sides>=10;\n    if (sides>=6) sides = sides*3/2;\n    Vec tangent = unit(b - a);\n'],
  ['            if(sides>=10) {\n', '            if(fluted) {\n'],
  ['    int rings = dist < 15 ? 6 : dist < 64 ? 5 : 4;\n    int sides = dist < 15 ? 11 :', '    int rings = dist < 15 ? 8 : dist < 64 ? 5 : 4;\n    int sides = dist < 15 ? 16 :'],
  ['    int count = dist < 31 ? 46 :', '    int count = dist < 17 ? 66 : dist < 31 ? 46 :']);
patch('client/mesh.cpp', [`                    scenery::stone({},radius,rng,mineral,[&](Vec a,Vec b,Vec c,Vec mat) {
                        Vec plane=unit(cross(b-a,c-a));
`, `                    // 近处的石头每个面再切两次，用只取决于位置的起伏打破平直的轮廓
                    const int cuts=radius<.12 ? 0 : d<13. ? 2 : d<27. ? 1 : 0;
                    const uint32_t vein=uint32_t(p.seed)+uint32_t(mineral*97.);
                    auto weather=[&](Vec v) {
                        if (!cuts) return v;
                        const Vec q=v/radius;
                        const double bump=(noise(q*3.1+Vec{radius*91.,7.,3.},vein)-.5)*.13+(noise(q*7.3+Vec{5.,radius*57.,1.},vein+1)-.5)*.055;
                        return v+unit(Vec{v.x,v.y*.6+.12*radius,v.z})*(bump*radius);
                    };
                    auto facet=[&](Vec a,Vec b,Vec c,Vec mat) {
                        a=weather(a); b=weather(b); c=weather(c);
                        Vec plane=unit(cross(b-a,c-a));
`],
  [`                        m.indices.insert(m.indices.end(),{first,first+1,first+2});
                    });
                };
                stone(at,w*fade);`, `                        m.indices.insert(m.indices.end(),{first,first+1,first+2});
                    };
                    std::function<void(Vec,Vec,Vec,Vec,int)> split=[&](Vec a,Vec b,Vec c,Vec mat,int left) {
                        if (!left) return facet(a,b,c,mat);
                        const Vec x=(a+b)*.5,y=(b+c)*.5,z=(c+a)*.5;
                        split(a,x,z,mat,left-1); split(x,b,y,mat,left-1); split(z,y,c,mat,left-1); split(x,y,z,mat,left-1);
                    };
                    scenery::stone({},radius,rng,mineral,[&](Vec a,Vec b,Vec c,Vec mat) { split(a,b,c,mat,cuts); });
                };
                stone(at,w*fade);`],
  ['namespace skybox {\n', '#include <functional>\nnamespace skybox {\n']);

// ---- 画面：沿边缘方向取更远的样本消锯齿，平坦处恢复细节，颜色略微加深 ----
patch('client/shaders/finish.frag',
  // 环境阴影原来对每个像素用同一组采样方向，细物体旁边会出现错位的重影；逐像素错开后变成柔和的过渡
  ['    vec2 dir=vec2(.8,.6);\n    float occ=0.;\n', `    float dither=fract(52.9829189*fract(dot(floor(uv/pixel),vec2(.06711056,.00583715))));
    float turn=(dither-.5)*1.5;
    vec2 dir=mat2(cos(turn),sin(turn),-sin(turn),cos(turn))*vec2(.8,.6);
    float occ=0.;
    // 不到一个像素宽的拼缝不算遮挡，否则斜缝会变成一串黑点
    float pit=max(min(position(uv+dx,slope).z,position(uv-dx,slope).z),min(position(uv+dy,slope).z,position(uv-dy,slope).z))-p.z;
    float crevice=1.-.85*smoothstep(1.6,4.5,pit/max(pixelSize,.0001));
`],
  ['        float t=(float(i%10)+.75)*.1;\n', '        float t=(float(i%10)+.45+.6*dither)*.1;\n'],
  ['    float obscurance=1.-exp(-occ*mix', '    float obscurance=1.-exp(-crevice*occ*mix'],
  [`        c=mix(c,along,.63);
        c=mix(c,(left+right+above+below)*.25,.19);
    }`, `        vec3 wide=along*.5+(texture(sceneTex,uv+edge*2.1).rgb+texture(sceneTex,uv-edge*2.1).rgb)*.25;
        float w=luma(wide),low=min(mid,min(min(l,r),min(a,b))),high=max(mid,max(max(l,r),max(a,b)));
        c=mix(c,w<low||w>high ? along : wide,.72);
    }else{
        vec3 crisp=c+(c-(left+right+above+below)*.25)*.42;
        c=clamp(crisp,min(c,min(min(left,right),min(above,below))),max(c,max(max(left,right),max(above,below))));
    }`],
  ['        c+=vec3(.011,.009,.016)*(1.-day)*(1.-smoothstep(.04,.46,value));\n', `        c+=vec3(.011,.009,.016)*(1.-day)*(1.-smoothstep(.04,.46,value));
        c=clamp(c,0.,1.);
        c=mix(c,c*c*(3.-2.*c),.20*day);
        c=max(vec3(0.),mix(vec3(luma(c)),c,1.+.13*day));
`]);

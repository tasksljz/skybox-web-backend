// 从上游源码生成浏览器版需要的两个中间文件。上游改动导致标记失配时直接报错。
import fs from 'node:fs';
import path from 'node:path';
const [src, out] = process.argv.slice(2);
const read = f => fs.readFileSync(path.join(src, 'client', f), 'utf8').replaceAll('\r\n', '\n');
const at = (text, mark) => { const i = text.indexOf(mark); if (i < 0) throw new Error(`上游代码已变化，找不到: ${mark}`); return i; };

// main.cpp：去掉离线截图和自动测试（probe、gallery）、桌面主循环和 wWinMain
let game = read('main.cpp');
game = game.slice(0, at(game, '    void probe(int port, const fs::path& folder)')) + 'public:\n};\n} // namespace skybox\n';
at(game, 'throw;');
game = game.replaceAll('catch (const std::exception&)', 'catch (const std::exception& e)').replaceAll('throw;', 'web::rethrow();');
fs.writeFileSync(path.join(out, 'game.inc'), game);

const sound = read('sound.cpp');
at(sound, '#include "voice_audio.inl"');
fs.writeFileSync(path.join(out, 'sound.cpp'), sound.replace('#include "voice_audio.inl"', '#include "voice_web.inl"'));

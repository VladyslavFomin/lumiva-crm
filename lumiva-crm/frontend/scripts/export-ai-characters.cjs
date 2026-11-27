/* Экспорт персонажей ИИ-сотрудников (src/pages/ai-employees/AiCharacter.tsx) в PNG для бренд-карточек SMM:
 *   node scripts/export-ai-characters.cjs   (из папки frontend; пишет в ../backend/assets/ai-characters)
 * Перезапускать, когда меняется внешний вид персонажей. */
const fs = require('fs');
const path = require('path');
const ts = require('typescript');
const sharp = require(path.join(__dirname, '../../backend/node_modules/sharp'));
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

const src = fs.readFileSync(path.join(__dirname, '../src/pages/ai-employees/AiCharacter.tsx'), 'utf8').replace(/import '.\/ai-characters.css';/, '');
const js = ts.transpileModule(src, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true } }).outputText;
const m = { exports: {} };
new Function('module', 'exports', 'require', js)(m, m.exports, require);
const C = m.exports;
const out = path.join(__dirname, '../../backend/assets/ai-characters');
fs.mkdirSync(out, { recursive: true });
(async () => {
  for (const role of Object.keys(C.AI_ROLE_PALETTE)) {
    const svg = renderToStaticMarkup(React.createElement(C.AiCharacter, { role, mood: 'idle' })).replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="960" ');
    await sharp(Buffer.from(svg)).png({ compressionLevel: 9, palette: true, quality: 90 }).toFile(path.join(out, `${role}.png`));
  }
  console.log('ok', Object.keys(C.AI_ROLE_PALETTE).length);
})();

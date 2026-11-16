#!/usr/bin/env node
/**
 * Достаёт из backend/src весь «сырой» SQL: первый аргумент вызовов .query(...) / q(...).
 * Пишет JSON [{file,line,sql,dyn}] в stdout. Запускается на хосте (нужен typescript из backend/node_modules).
 * Пара к check-raw-sql.cjs — см. scripts/deploy-api.sh.
 */
const path = require('path');
const fs = require('fs');
const ts = require(path.join(__dirname, '../../node_modules/typescript'));
const root = path.join(__dirname, '../../src');
const out = [];
const walk = (d) => {
  for (const f of fs.readdirSync(d)) {
    const p = path.join(d, f);
    if (fs.statSync(p).isDirectory()) walk(p);
    else if (p.endsWith('.ts') && !p.endsWith('.spec.ts') && !p.includes('e2e')) scan(p);
  }
};
function scan(file) {
  const src = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const visit = (n) => {
    if (ts.isCallExpression(n) && n.arguments.length) {
      const e = n.expression;
      const name = ts.isPropertyAccessExpression(e) ? e.name.text : ts.isIdentifier(e) ? e.text : '';
      if (name === 'query' || name === 'q') {
        const a = n.arguments[0];
        let sql = null;
        let dyn = false;
        if (ts.isNoSubstitutionTemplateLiteral(a) || ts.isStringLiteral(a)) sql = a.text;
        else if (ts.isTemplateExpression(a)) {
          dyn = true;
          sql = a.head.text + a.templateSpans.map((s) => ' ' + s.literal.text).join('');
        }
        if (sql && /\b(select|insert|update|delete|with)\b/i.test(sql)) {
          out.push({ file: path.relative(root, file), line: src.getLineAndCharacterOfPosition(n.getStart()).line + 1, sql, dyn });
        }
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(src);
}
walk(root);
process.stdout.write(JSON.stringify(out));

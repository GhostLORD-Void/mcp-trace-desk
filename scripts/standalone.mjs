// Bundle only this project's static, first-party modules into an offline file.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
const read = file => readFileSync(new URL('../docs/' + file, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const js = ['trace.mjs', 'demo.mjs', 'app.mjs'].map(read).join('\n')
  .replace(/^import .*$/gm, '').replace(/^export /gm, '')
const css = read('style.css')
if (/<\/script/i.test(js) || /<\/style/i.test(css)) throw Error('Unexpected end tag')
const hash = createHash('sha256').update(js).digest('base64')
const html = read('index.html')
  .replace("script-src 'self'", "script-src 'sha256-" + hash + "'")
  .replace('<link rel="stylesheet" href="./style.css">', () => '<style>' + css + '</style>')
  .replace('<script type="module" src="./app.mjs"></script>', () => '<script type="module">' + js + '</script>')
if (html.includes('./app.mjs') || html.includes('./style.css') || !html.includes(js)) {
  throw Error('Entry points changed. Update this bundler.')
}
mkdirSync(new URL('../dist/', import.meta.url), { recursive: true })
writeFileSync(new URL('../dist/MCP-Trace-Desk.html', import.meta.url), html)

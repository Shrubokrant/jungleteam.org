// Writes what the benchmark page's script draws into its HTML, so readers without JavaScript see it.
// Run after changing the data or the script: node tools/prerender-benchmark.mjs
import { readFileSync, writeFileSync } from "node:fs";

const file = new URL("../octoputs/benchmark/index.html", import.meta.url);
let html = readFileSync(file, "utf8");
const script = html.match(/<script>([\s\S]*?)<\/script>\s*<\/body>/)[1];

const escapeHtml = s => String(s).replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
const drawn = new Map();
function element(key) {
  return {
    set innerHTML(v) { drawn.set(key, v); },
    set textContent(v) { drawn.set(key, escapeHtml(v)); },
    set hidden(v) { throw new Error(`The page hides or shows ${key}; handle that here before prerendering.`); },
    addEventListener() {},
    remove() { throw new Error(`The page removes ${key}; handle that here before prerendering.`); },
  };
}
const document = {
  getElementById: id => element(id),
  querySelector: sel => element(sel),
  querySelectorAll: () => [],
};
new Function("document", "window", "matchMedia", script)(document, {}, () => ({ matches: false }));

function fill(from, tag, content) {
  const open = html.indexOf(">", from) + 1;
  const tags = new RegExp(`<(/?)${tag}\\b[^>]*>`, "g");
  tags.lastIndex = open;
  for (let depth = 1, m; (m = tags.exec(html));) {
    depth += m[1] ? -1 : 1;
    if (depth === 0) {
      html = html.slice(0, open) + content + html.slice(m.index);
      return;
    }
  }
  throw new Error(`No closing </${tag}>`);
}

for (const [key, content] of drawn) {
  const [, id, child] = key.match(/^#?(\w+)(?: (\w+))?$/);
  const m = new RegExp(`<(\\w+)[^>]*\\bid="${id}"`).exec(html);
  if (!m) throw new Error(`No element with id ${id}`);
  if (child) fill(html.indexOf(`<${child}`, m.index), child, content);
  else fill(m.index, m[1], content);
}
writeFileSync(file, html);
console.log(`Prerendered ${drawn.size} elements`);

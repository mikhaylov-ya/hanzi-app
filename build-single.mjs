#!/usr/bin/env node
/* Собирает всё приложение в один автономный HTML.
 *
 *   node build-single.mjs
 *   → dist/hanzi.html  (открыть с телефона / отправить файлом)
 *   → dist/index.html  (для GitHub Pages)
 */
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const source = join(here, "词汇-тренажер.html");
const outDir = join(here, "dist");

function escapeScript(code) {
  return String(code).replace(/<\/script>/gi, "<\\/script>");
}

async function main() {
  let html = await readFile(source, "utf8");
  const scripts = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)];
  if (!scripts.length) throw new Error("В исходном HTML не найдено <script src=...>.");

  let inlined = 0;
  for (const match of scripts) {
    const src = match[1];
    const file = resolve(here, src);
    const code = await readFile(file, "utf8");
    html = html.replace(match[0], () => `<script>\n${escapeScript(code)}\n</script>`);
    inlined += 1;
  }

  const banner = `<!-- Hanzi standalone build: ${new Date().toISOString()} | ${inlined} scripts inlined -->`;
  html = html.replace("<head>", `<head>\n${banner}`);

  await mkdir(outDir, { recursive: true });
  await writeFile(join(outDir, "hanzi.html"), html, "utf8");
  await writeFile(join(outDir, "index.html"), html, "utf8");

  console.log(`Собрано: ${inlined} скриптов`);
  console.log(`  dist/hanzi.html  — автономный файл для телефона`);
  console.log(`  dist/index.html  — точка входа для GitHub Pages`);
  console.log(`  размер: ${(Buffer.byteLength(html) / 1024).toFixed(0)} KB`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

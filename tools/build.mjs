#!/usr/bin/env node
// content/reports/ を読み取り、data/reports.json を生成します(依存パッケージなし)。
//   node tools/build.mjs
import { readdir, readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPORTS = path.join(ROOT, 'content', 'reports');
const OUT = path.join(ROOT, 'data', 'reports.json');
const IMG = /\.(jpe?g|png|webp|gif|avif)$/i;

function parseFrontmatter(text) {
  text = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const m = text.match(/^---\n([\s\S]*?)\n---\n?/);
  if (!m) return { meta: {}, body: text.trim() };
  const meta = {};
  for (const line of m[1].split('\n')) {
    const i = line.indexOf(':');
    if (i < 1 || line.trimStart().startsWith('#')) continue;
    const key = line.slice(0, i).trim().toLowerCase();
    let val = line.slice(i + 1).trim();
    if (key === 'tags') {
      meta.tags = val.replace(/^\[|\]$/g, '').split(/[,、]/).map(unquote).filter(Boolean);
    } else meta[key] = unquote(val);
  }
  return { meta, body: text.slice(m[0].length).trim() };
}
function unquote(s) {
  s = s.trim();
  const m = s.match(/^(["'])([\s\S]*)\1$/);
  return m ? m[2].replace(/\\(["'\\])/g, '$1') : s;
}

// ---- 画像サイズ(レイアウトのガタつき防止用) ----
function imageSize(buf) {
  try {
    if (buf.length > 24 && buf.readUInt32BE(0) === 0x89504e47) return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
    if (buf.toString('ascii', 0, 3) === 'GIF') return { w: buf.readUInt16LE(6), h: buf.readUInt16LE(8) };
    if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
      const t = buf.toString('ascii', 12, 16);
      if (t === 'VP8X') return { w: 1 + buf.readUIntLE(24, 3), h: 1 + buf.readUIntLE(27, 3) };
      if (t === 'VP8 ') return { w: buf.readUInt16LE(26) & 0x3fff, h: buf.readUInt16LE(28) & 0x3fff };
      if (t === 'VP8L') { const b = buf.readUInt32LE(21); return { w: (b & 0x3fff) + 1, h: ((b >> 14) & 0x3fff) + 1 }; }
    }
    if (buf[0] === 0xff && buf[1] === 0xd8) {
      let o = 2, rot = false;
      while (o + 9 < buf.length) {
        if (buf[o] !== 0xff) { o++; continue; }
        const mk = buf[o + 1], len = buf.readUInt16BE(o + 2);
        if (mk === 0xe1 && buf.toString('ascii', o + 4, o + 8) === 'Exif') rot = exifRotated(buf.subarray(o + 10, o + 2 + len));
        if (mk >= 0xc0 && mk <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mk)) {
          const h = buf.readUInt16BE(o + 5), w = buf.readUInt16BE(o + 7);
          return rot ? { w: h, h: w } : { w, h };
        }
        o += 2 + len;
      }
    }
  } catch { /* サイズ不明のまま続行 */ }
  return {};
}
function exifRotated(t) {
  const le = t.toString('ascii', 0, 2) === 'II';
  const u16 = o => (le ? t.readUInt16LE(o) : t.readUInt16BE(o));
  const u32 = o => (le ? t.readUInt32LE(o) : t.readUInt32BE(o));
  const ifd = u32(4), n = u16(ifd);
  for (let i = 0; i < n; i++) {
    const e = ifd + 2 + i * 12;
    if (u16(e) === 0x0112) return u16(e + 8) >= 5;
  }
  return false;
}

const natural = (a, b) => a.localeCompare(b, 'ja', { numeric: true });
const plain = md => md.replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/^[#>\-*\d.\s]+/gm, '').replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim();

async function loadReport(slug, dirAbs, mdAbs) {
  const { meta, body } = parseFrontmatter(await readFile(mdAbs, 'utf8'));
  const photos = [];
  if (dirAbs !== REPORTS) {
    for (const f of (await readdir(dirAbs)).filter(f => IMG.test(f)).sort(natural)) {
      photos.push({ src: f, ...imageSize(await readFile(path.join(dirAbs, f))) });
    }
  }
  const date = (meta.date || slug.match(/^\d{4}-\d{2}-\d{2}/)?.[0] || '').slice(0, 10);
  const text = plain(body);
  return {
    slug,
    dir: path.relative(ROOT, dirAbs).split(path.sep).join('/'),
    title: meta.title || slug,
    date,
    tags: meta.tags || [],
    location: meta.location || '',
    summary: meta.summary || (text.length > 110 ? text.slice(0, 110) + '…' : text),
    cover: meta.cover || photos[0]?.src || '',
    photos,
    body,
  };
}

const reports = [];
for (const ent of await readdir(REPORTS, { withFileTypes: true }).catch(() => [])) {
  if (ent.name.startsWith('.') || ent.name.startsWith('_')) continue;
  const abs = path.join(REPORTS, ent.name);
  if (ent.isDirectory()) {
    const files = await readdir(abs);
    const md = files.find(f => f.toLowerCase() === 'index.md') || files.find(f => /\.md$/i.test(f));
    if (md) reports.push(await loadReport(ent.name, abs, path.join(abs, md)));
    else console.warn(`! ${ent.name}: index.md がないためスキップ`);
  } else if (/\.md$/i.test(ent.name)) {
    reports.push(await loadReport(ent.name.replace(/\.md$/i, ''), REPORTS, abs));
  }
}
reports.sort((a, b) => (b.date + b.slug).localeCompare(a.date + a.slug));

await mkdir(path.dirname(OUT), { recursive: true });
await writeFile(OUT, JSON.stringify({ generatedAt: new Date().toISOString(), reports }, null, 1) + '\n');
console.log(`✓ ${reports.length} 件の報告 / ${reports.reduce((n, r) => n + r.photos.length, 0)} 枚の写真 → data/reports.json`);

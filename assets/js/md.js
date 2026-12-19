// 小さな Markdown レンダラー(見出し・段落・リスト・引用・画像・リンク・強調・コード)
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const unesc = s => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");

export function resolveUrl(u, base = '') {
  u = u.trim();
  if (/^(https?:|mailto:|#|\/)/i.test(u)) return u;
  if (/^[a-z][a-z0-9+.-]*:/i.test(u)) return '#'; // javascript: などを無効化
  const enc = u.split('/').map(p => { try { return encodeURIComponent(decodeURIComponent(p)); } catch { return encodeURIComponent(p); } }).join('/');
  return base + enc;
}

function inline(raw, base) {
  let s = esc(raw);
  const codes = [];
  s = s.replace(/`([^`]+)`/g, (_, c) => `\u0000${codes.push(c) - 1}\u0000`);
  s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_, a, u) => `<img data-lb src="${esc(resolveUrl(unesc(u), base))}" alt="${a}" loading="lazy">`);
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, t, u) => {
    const url = resolveUrl(unesc(u));
    return `<a href="${esc(url)}"${/^https?:/i.test(url) ? ' target="_blank" rel="noopener"' : ''}>${t}</a>`;
  });
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${codes[i]}</code>`);
}

export function renderMarkdown(md, base = '') {
  const lines = String(md || '').replace(/\r\n/g, '\n').split('\n');
  const out = [];
  let i = 0;
  const isBlock = l => /^(#{1,4}\s|>|\s*[-*+]\s|\s*\d+[.)]\s|```|---+\s*$|!\[[^\]]*\]\([^)]+\)\s*$)/.test(l);
  while (i < lines.length) {
    const l = lines[i];
    if (!l.trim()) { i++; continue; }
    let m;
    if (l.startsWith('```')) {
      const buf = [];
      for (i++; i < lines.length && !lines[i].startsWith('```'); i++) buf.push(lines[i]);
      i++;
      out.push(`<pre><code>${esc(buf.join('\n'))}</code></pre>`);
    } else if ((m = l.match(/^(#{1,4})\s+(.*)$/))) {
      const lv = Math.min(m[1].length + 1, 5); // 本文の # は h2 から
      out.push(`<h${lv}>${inline(m[2], base)}</h${lv}>`); i++;
    } else if (/^---+\s*$/.test(l)) { out.push('<hr>'); i++; }
    else if ((m = l.match(/^!\[([^\]]*)\]\(([^)\s]+)\)\s*$/))) {
      out.push(`<figure><img data-lb src="${esc(resolveUrl(m[2], base))}" alt="${esc(m[1])}" loading="lazy">${m[1] ? `<figcaption>${esc(m[1])}</figcaption>` : ''}</figure>`); i++;
    } else if (l.startsWith('>')) {
      const buf = [];
      for (; i < lines.length && lines[i].startsWith('>'); i++) buf.push(lines[i].replace(/^>\s?/, ''));
      out.push(`<blockquote>${renderMarkdown(buf.join('\n'), base)}</blockquote>`);
    } else if (/^\s*([-*+]|\d+[.)])\s/.test(l)) {
      const ord = /^\s*\d/.test(l), buf = [];
      for (; i < lines.length && /^\s*([-*+]|\d+[.)])\s/.test(lines[i]); i++) buf.push(`<li>${inline(lines[i].replace(/^\s*([-*+]|\d+[.)])\s+/, ''), base)}</li>`);
      out.push(`<${ord ? 'ol' : 'ul'}>${buf.join('')}</${ord ? 'ol' : 'ul'}>`);
    } else {
      const buf = [];
      for (; i < lines.length && lines[i].trim() && !isBlock(lines[i]); i++) buf.push(inline(lines[i], base));
      out.push(`<p>${buf.join('<br>')}</p>`);
    }
  }
  return out.join('\n');
}

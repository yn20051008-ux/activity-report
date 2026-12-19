import { initGL } from './gl.js';
import { renderMarkdown } from './md.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const canHover = matchMedia('(hover: hover) and (pointer: fine)').matches;
const app = $('#app');
const gl = initGL($('#gl'));
const state = { site: {}, reports: [], tag: null, q: '', current: null, homeScroll: 0, pendingGoto: null };

const photoUrl = (r, src) => `${r.dir}/${src}`.split('/').map(encodeURIComponent).join('/');
const fmtDate = d => (d ? d.replaceAll('-', '.') : '');
const link = r => `#/r/${encodeURIComponent(r.slug)}`;
const dims = p => (p?.w && p?.h ? ` width="${p.w}" height="${p.h}"` : '');
const coverOf = r => r.cover && { src: photoUrl(r, r.cover), p: r.photos.find(p => p.src === r.cover) };

// ---------- 写真から「その報告の色」を取り出す ----------
function rgbToHsl(r, g, b) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  if (!d) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
function hslToRgb(h, s, l) {
  const f = n => { const k = (n + h / 30) % 12; return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
  return [f(0), f(8), f(4)];
}
const cx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
function hueOf(img) {
  try {
    cx.canvas.width = cx.canvas.height = 12;
    cx.drawImage(img, 0, 0, 12, 12);
    const d = cx.getImageData(0, 0, 12, 12).data;
    let x = 0, y = 0; // 彩度で重みづけした色相の平均
    for (let i = 0; i < d.length; i += 4) {
      const [h, s, l] = rgbToHsl(d[i] / 255, d[i + 1] / 255, d[i + 2] / 255);
      const w = s * (1 - Math.abs(2 * l - 1));
      x += Math.cos(h * Math.PI / 180) * w; y += Math.sin(h * Math.PI / 180) * w;
    }
    return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
  } catch { return null; }
}
const css = (h, s, l) => `hsl(${h.toFixed(0)} ${s * 100}% ${l * 100}%)`;
function tint(img, el, applyGL) {
  const run = () => {
    const h = hueOf(img);
    if (h == null) return;
    el.style.setProperty('--accent', css(h, .85, .7));
    if (applyGL) gl.setPalette([hslToRgb((h + 300) % 360, .7, .22), hslToRgb(h, .8, .5), hslToRgb((h + 150) % 360, .9, .62)]);
  };
  img.complete && img.naturalWidth ? run() : img.addEventListener('load', run, { once: true });
}

// ---------- 描画 ----------
function cardHTML(r, i) {
  const c = coverOf(r);
  return `<a class="card reveal" href="${link(r)}" data-slug="${esc(r.slug)}" style="view-transition-name:card-${state.reports.indexOf(r)};--d:${i % 6}">
    <div class="media">${c ? `<img src="${esc(c.src)}"${dims(c.p)} alt="" loading="lazy">` : ''}</div>
    <div class="card-body">
      <div class="meta"><time datetime="${esc(r.date)}">${fmtDate(r.date)}</time>${r.location ? ` — ${esc(r.location)}` : ''}</div>
      <h3>${esc(r.title)}</h3><p>${esc(r.summary)}</p>
      ${r.tags.length ? `<ul class="tags">${r.tags.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
    </div></a>`;
}
function filtered() {
  const q = state.q.trim().toLowerCase();
  return state.reports.filter(r => (!state.tag || r.tags.includes(state.tag)) &&
    (!q || [r.title, r.summary, r.body, r.location, ...r.tags].join(' ').toLowerCase().includes(q)));
}
function gridHTML() {
  const active = state.tag || state.q.trim();
  const list = active ? filtered() : state.reports.slice(1);
  if (!list.length) return `<p class="empty">${active ? '条件に合う報告がありません。' : state.reports.length ? 'これ以前の報告はまだありません。' : ''}</p>`;
  return list.map(cardHTML).join('');
}
function jgHTML(items, group) {
  return `<div class="jg">${items.map(it => `<button class="reveal" data-lb="${group}" data-full="${esc(it.src)}" data-cap="${esc(it.cap || '')}" style="--ar:${it.p?.w && it.p?.h ? (it.p.w / it.p.h).toFixed(3) : 1.5}" aria-label="写真を拡大">
    <img src="${esc(it.src)}"${dims(it.p)} alt="${esc(it.cap || '')}" loading="lazy"></button>`).join('')}</div>`;
}

function renderHome(instant) {
  const { site, reports } = state;
  const title = site.title || '活動報告';
  const photos = reports.flatMap(r => r.photos.map(p => ({ src: photoUrl(r, p.src), p, cap: `${fmtDate(r.date)} ${r.title}` })));
  const years = reports.map(r => +r.date.slice(0, 4)).filter(Boolean);
  const tags = [...new Set(reports.flatMap(r => r.tags))];
  const f = reports[0], fc = f && coverOf(f);
  app.innerHTML = `
  <section class="hero">
    <div class="hero-main">
      <p class="eyebrow">Activity Report${site.org ? ` — ${esc(site.org)}` : ''}</p>
      <h1 class="hero-title" style="--n:${Math.max([...title].length, 2)}" aria-label="${esc(title)}">${[...title].map((ch, i) => `<span aria-hidden="true" style="--i:${i}">${esc(ch)}</span>`).join('')}</h1>
    </div>
    <div class="hero-foot">
      <p class="hero-tag">${esc(site.tagline || '')}</p>
      <dl class="stats">
        <div><dt>REPORTS</dt><dd data-count="${reports.length}">0</dd></div>
        <div><dt>PHOTOS</dt><dd data-count="${photos.length}">0</dd></div>
        ${years.length ? `<div><dt>SINCE</dt><dd data-count="${Math.min(...years)}" data-from="${Math.min(...years) - 30}">0</dd></div>` : ''}
      </dl>
    </div>
  </section>
  ${f ? `<section id="latest">
    <div class="sec-head reveal"><h2>最新の報告</h2><span class="meta">Latest</span></div>
    <a class="feature reveal" href="${link(f)}" data-slug="${esc(f.slug)}">
      <div class="media">${fc ? `<img src="${esc(fc.src)}"${dims(fc.p)} alt="">` : ''}</div>
      <div class="feature-body">
        <div class="meta"><time datetime="${esc(f.date)}">${fmtDate(f.date)}</time>${f.location ? ` — ${esc(f.location)}` : ''}</div>
        <h3>${esc(f.title)}</h3><p>${esc(f.summary)}</p>
        ${f.tags.length ? `<ul class="tags">${f.tags.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
        <span class="more">READ →</span>
      </div></a></section>` : `<section><p class="empty">まだ報告がありません。「投稿する」から最初の報告を追加しましょう。</p></section>`}
  <section id="reports">
    <div class="sec-head reveal"><h2>活動報告</h2><span class="meta"><b>${reports.length}</b> Reports</span></div>
    <div class="filters reveal">
      <button class="chip" data-tag="" aria-pressed="${!state.tag}">すべて</button>
      ${tags.map(t => `<button class="chip" data-tag="${esc(t)}" aria-pressed="${state.tag === t}">${esc(t)}</button>`).join('')}
      <input class="search" type="search" placeholder="キーワードで探す" value="${esc(state.q)}" aria-label="報告を検索">
    </div>
    <div class="grid" id="grid">${gridHTML()}</div>
  </section>
  ${photos.length ? `<section id="gallery">
    <div class="sec-head reveal"><h2>写真</h2><span class="meta"><b>${photos.length}</b> Photos</span></div>
    ${jgHTML(photos.slice(0, 40), 'all')}</section>` : ''}
  <section id="about" class="about">
    <div class="sec-head reveal"><h2>About</h2><span class="meta">${esc(site.org || '')}</span></div>
    <div class="prose reveal">${renderMarkdown(site.about || '')}</div>
    ${site.links?.length ? `<div class="links reveal">${site.links.map(l => `<a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.label)} ↗</a>`).join('')}</div>` : ''}
  </section>`;
  document.title = site.org ? `${title} — ${site.org}` : title;
  document.documentElement.style.removeProperty('--accent');
  gl.setPalette(null);
  afterRender(instant);
  countUp();
}

function renderReport(r) {
  const i = state.reports.indexOf(r), newer = state.reports[i - 1], older = state.reports[i + 1];
  const c = coverOf(r), base = r.dir.split('/').map(encodeURIComponent).join('/') + '/';
  const photos = r.photos.map(p => ({ src: photoUrl(r, p.src), p, cap: r.title }));
  app.innerHTML = `
  <article class="report">
    <a class="back" href="#/">← 一覧へ戻る</a>
    ${c ? `<div class="report-cover"><img data-lb="report" data-full="${esc(c.src)}" src="${esc(c.src)}"${dims(c.p)} alt=""></div>` : ''}
    <header class="report-title">
      <div class="meta"><time datetime="${esc(r.date)}">${fmtDate(r.date)}</time>${r.location ? ` — ${esc(r.location)}` : ''}</div>
      <h1>${esc(r.title)}</h1>
      ${r.tags.length ? `<ul class="tags">${r.tags.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
    </header>
    <div class="prose reveal">${renderMarkdown(r.body, base)}</div>
    ${photos.length ? `<section class="report-photos"><div class="sec-head reveal"><h2>写真</h2><span class="meta"><b>${photos.length}</b> Photos</span></div>${jgHTML(photos, 'report')}</section>` : ''}
    <nav class="pager">
      ${older ? `<a class="prev" href="${link(older)}"><span class="meta">← 前の報告</span><strong>${esc(older.title)}</strong></a>` : ''}
      ${newer ? `<a class="next" href="${link(newer)}"><span class="meta">次の報告 →</span><strong>${esc(newer.title)}</strong></a>` : ''}
    </nav>
  </article>`;
  document.title = `${r.title} — ${state.site.title || '活動報告'}`;
  const img = $('.report-cover img');
  if (img) tint(img, document.documentElement, true); else gl.setPalette(null);
  afterRender(false);
}

// ---------- 演出 ----------
const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -8% 0px' });
function afterRender(instant, root = app) {
  $$('.reveal', root).forEach(el => (instant || reduce ? el.classList.add('in') : io.observe(el)));
  $$('.card img, .feature img', root).forEach(img => tint(img, img.closest('a')));
}
function countUp() {
  $$('[data-count]').forEach(el => {
    const to = +el.dataset.count, from = +(el.dataset.from ?? 0);
    if (reduce) { el.textContent = to; return; }
    const t0 = performance.now() + 700;
    const tick = now => {
      const k = Math.min(Math.max((now - t0) / 1400, 0), 1), e = 1 - Math.pow(1 - k, 4);
      el.textContent = Math.round(from + (to - from) * e);
      if (k < 1 && el.isConnected) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}
function updateGrid() {
  const run = () => { $('#grid').innerHTML = gridHTML(); afterRender(true, $('#grid')); $$('.chip').forEach(c => c.setAttribute('aria-pressed', String((c.dataset.tag || null) === state.tag))); };
  document.startViewTransition && !reduce ? document.startViewTransition(run) : run();
}

if (canHover && !reduce) {
  // カードの 3D チルトと光沢 / タイトル文字がポインタを避ける
  app.addEventListener('pointermove', e => {
    const card = e.target.closest?.('.card, .feature');
    if (card) {
      const b = card.getBoundingClientRect(), x = (e.clientX - b.left) / b.width, y = (e.clientY - b.top) / b.height;
      const k = card.classList.contains('feature') ? 3 : 7;
      card.style.setProperty('--ry', `${(x - .5) * k}deg`); card.style.setProperty('--rx', `${(.5 - y) * k}deg`);
      card.style.setProperty('--gx', `${x * 100}%`); card.style.setProperty('--gy', `${y * 100}%`);
    }
    if (!state.current && scrollY < innerHeight) {
      for (const s of $$('.hero-title span')) {
        const b = s.getBoundingClientRect(), dx = b.left + b.width / 2 - e.clientX, dy = b.top + b.height / 2 - e.clientY;
        const d = Math.hypot(dx, dy), f = Math.max(0, 1 - d / (b.height * 1.1));
        s.style.setProperty('--x', `${(dx / (d || 1)) * f * 26}px`); s.style.setProperty('--y', `${(dy / (d || 1)) * f * 26}px`);
        s.style.setProperty('--r', `${(dx / (d || 1)) * f * 7}deg`);
      }
    }
  }, { passive: true });
  app.addEventListener('pointerout', e => {
    const card = e.target.closest?.('.card, .feature');
    if (card && !card.contains(e.relatedTarget)) { card.style.setProperty('--rx', '0deg'); card.style.setProperty('--ry', '0deg'); }
  });
}

// ---------- ライトボックス ----------
const lb = $('#lb'), lbImg = $('#lb-img'), lbCap = $('#lb-cap');
let lbList = [], lbIdx = 0;
function lbShow(i) {
  lbIdx = (i + lbList.length) % lbList.length;
  const it = lbList[lbIdx];
  lbImg.style.animation = 'none'; void lbImg.offsetWidth; lbImg.style.animation = '';
  lbImg.src = it.src; lbImg.alt = it.cap;
  lbCap.textContent = `${lbIdx + 1} / ${lbList.length}${it.cap ? ` — ${it.cap}` : ''}`;
  $$('.lb-nav', lb).forEach(b => (b.hidden = lbList.length < 2));
}
function lbOpen(el) {
  const group = el.dataset.lb;
  const els = group ? $$(`[data-lb="${group}"]`) : $$('.prose img[data-lb]');
  const seen = new Set();
  lbList = els.map(n => ({ src: n.dataset.full || n.currentSrc || n.src, cap: n.dataset.cap || n.alt || '' })).filter(it => !seen.has(it.src) && seen.add(it.src));
  const src = el.dataset.full || el.currentSrc || el.src;
  lb.showModal(); lbShow(Math.max(0, lbList.findIndex(it => it.src === src)));
}
lb.addEventListener('click', e => {
  const step = e.target.closest('[data-lb-step]');
  if (step) lbShow(lbIdx + +step.dataset.lbStep);
  else if (e.target !== lbImg) lb.close();
});
lb.addEventListener('keydown', e => { if (e.key === 'ArrowLeft') lbShow(lbIdx - 1); if (e.key === 'ArrowRight') lbShow(lbIdx + 1); });
let tx = null;
lb.addEventListener('touchstart', e => (tx = e.touches[0].clientX), { passive: true });
lb.addEventListener('touchend', e => { const dx = e.changedTouches[0].clientX - tx; if (Math.abs(dx) > 50) lbShow(lbIdx + (dx < 0 ? 1 : -1)); });

// ---------- 操作 ----------
document.addEventListener('click', e => {
  const l = e.target.closest('[data-lb]');
  if (l && !lb.contains(l)) return lbOpen(l);
  const chip = e.target.closest('.chip');
  if (chip) { state.tag = chip.dataset.tag || null; return updateGrid(); }
  const go = e.target.closest('[data-goto]');
  if (go) {
    if (state.current) { state.pendingGoto = go.dataset.goto; location.hash = '#/'; }
    else document.getElementById(go.dataset.goto)?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth' });
  }
});
let qT;
document.addEventListener('input', e => {
  if (!e.target.matches('.search')) return;
  state.q = e.target.value; clearTimeout(qT); qT = setTimeout(updateGrid, 160);
});

// ---------- ルーティング(一覧 ⇄ 詳細を View Transitions でモーフィング) ----------
function route(animate) {
  const m = location.hash.match(/^#\/r\/(.+)$/);
  let slug = null; try { slug = m && decodeURIComponent(m[1]); } catch { /* 不正な URL */ }
  const next = (slug && state.reports.find(r => r.slug === slug)) || null;
  const prev = state.current;
  if (!prev && next) state.homeScroll = scrollY;
  const named = [];
  const name = slugToMark => {
    const img = $$('.card, .feature').find(a => a.dataset.slug === slugToMark)?.querySelector('img');
    if (img) { img.style.viewTransitionName = 'hero-img'; named.push(img); }
  };
  if (next && !prev) name(next.slug);
  const apply = () => {
    named.forEach(n => (n.style.viewTransitionName = ''));
    state.current = next;
    if (next) { renderReport(next); scrollTo(0, 0); }
    else {
      renderHome(!!prev);
      const goto = state.pendingGoto; state.pendingGoto = null;
      if (goto) document.getElementById(goto)?.scrollIntoView();
      else scrollTo(0, prev ? state.homeScroll : 0);
      if (prev && !goto) name(prev.slug);
    }
  };
  if (animate && document.startViewTransition && !reduce) {
    document.startViewTransition(apply).finished.finally(() => named.forEach(n => (n.style.viewTransitionName = '')));
  } else { apply(); named.forEach(n => (n.style.viewTransitionName = '')); }
}

async function boot() {
  history.scrollRestoration = 'manual';
  const get = u => fetch(u, { cache: 'no-cache' }).then(r => (r.ok ? r.json() : Promise.reject(r.status)));
  const [site, data] = await Promise.all([get('content/site.json').catch(() => ({})), get('data/reports.json').catch(() => ({ reports: [] }))]);
  state.site = site; state.reports = data.reports || [];
  $('#logo-text').textContent = site.title || '活動報告';
  $('#copy').textContent = `© ${new Date().getFullYear()} ${site.org || site.title || ''}`;
  addEventListener('hashchange', () => route(true));
  route(false);
}
boot();

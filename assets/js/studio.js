// 投稿スタジオ:ブラウザから GitHub に「記事 + 写真」を 1 コミットで保存する
import { initGL } from './gl.js';
initGL(document.getElementById('gl'));

const $ = id => document.getElementById(id);
const KEY = 'studio.settings', DRAFT = 'studio.draft';
const MAX_SIDE = 2000, QUALITY = 0.86;
const photos = []; // { blob, url }
const textIds = ['title', 'date', 'location', 'tags', 'summary', 'body'];
const cfgIds = ['owner', 'repo', 'branch', 'token'];

// ---- 設定と下書きの復元 ----
const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
const site = await fetch('content/site.json').then(r => r.json()).catch(() => ({}));
const guess = location.hostname.endsWith('.github.io')
  ? { owner: location.hostname.split('.')[0], repo: location.pathname.split('/').filter(Boolean)[0] || location.hostname }
  : {};
for (const id of cfgIds) $(id).value = saved[id] || site.repo?.[id === 'repo' ? 'name' : id] || guess[id] || $(id).value;
$('settings').open = !$('token').value || !$('owner').value || !$('repo').value;
const draft = JSON.parse(localStorage.getItem(DRAFT) || '{}');
for (const id of textIds) if (draft[id]) $(id).value = draft[id];
if (!$('date').value) { const d = new Date(); $('date').value = new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); }
$('form').addEventListener('input', () => {
  localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(cfgIds.map(id => [id, $(id).value.trim()]))));
  localStorage.setItem(DRAFT, JSON.stringify(Object.fromEntries(textIds.map(id => [id, $(id).value]))));
});

// ---- 写真 ----
const pad = n => String(n).padStart(2, '0');
const nameOf = i => `${pad(i + 1)}.jpg`;
async function shrink(file) {
  let src;
  try { src = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch {
    src = await new Promise((ok, ng) => { const im = new Image(); im.onload = () => ok(im); im.onerror = () => ng(new Error(`${file.name} を読み込めません`)); im.src = URL.createObjectURL(file); });
  }
  const w0 = src.width, h0 = src.height, k = Math.min(1, MAX_SIDE / Math.max(w0, h0));
  const c = document.createElement('canvas');
  c.width = Math.round(w0 * k); c.height = Math.round(h0 * k);
  c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
  return new Promise(ok => c.toBlob(ok, 'image/jpeg', QUALITY));
}
async function addFiles(files) {
  for (const f of files) {
    if (!f.type.startsWith('image/')) continue;
    try { const blob = await shrink(f); photos.push({ blob, url: URL.createObjectURL(blob) }); }
    catch (e) { log(e.message, 'ng'); }
    drawThumbs();
  }
}
function drawThumbs() {
  $('thumbs').innerHTML = photos.map((p, i) => `<div class="thumb"><img src="${p.url}" alt=""><b>${i ? nameOf(i) : '表紙'}</b>
    <button type="button" class="ins" data-ins="${i}">本文に挿入</button><button type="button" class="x" data-del="${i}" aria-label="削除">×</button></div>`).join('');
}
$('files').addEventListener('change', e => { addFiles([...e.target.files]); e.target.value = ''; });
const drop = $('drop');
drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); addFiles([...e.dataTransfer.files]); });
$('thumbs').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.del) {
    // 番号がずれるので、本文中の参照も付け替える
    const i = +b.dataset.del, ta = $('body');
    ta.value = ta.value.replace(/!\[([^\]]*)\]\((\d{2})\.jpg\)\n?/g, (m, alt, n) => {
      const idx = +n - 1;
      return idx === i ? '' : idx > i ? m.replace(`${n}.jpg`, nameOf(idx - 1)) : m;
    });
    URL.revokeObjectURL(photos[i].url); photos.splice(i, 1); drawThumbs();
  } else {
    const ta = $('body'), pos = ta.selectionStart ?? ta.value.length;
    const before = ta.value.slice(0, pos), ins = `${before && !before.endsWith('\n') ? '\n' : ''}\n![](${nameOf(+b.dataset.ins)})\n\n`;
    ta.value = before + ins + ta.value.slice(pos);
    ta.focus(); ta.selectionStart = ta.selectionEnd = pos + ins.length;
  }
  $('form').dispatchEvent(new Event('input'));
});

// ---- GitHub へ保存 ----
function log(msg, cls = '') { const s = document.createElement('span'); s.className = cls; s.textContent = msg + '\n'; $('log').append(s); }
const b64 = blob => new Promise(ok => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1]); r.readAsDataURL(blob); });
const q = s => `"${String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

$('form').addEventListener('submit', async e => {
  e.preventDefault();
  const v = Object.fromEntries([...textIds, ...cfgIds].map(id => [id, $(id).value.trim()]));
  $('log').textContent = '';
  if (!v.owner || !v.repo || !v.token) { $('settings').open = true; return log('接続設定(ユーザー名・リポジトリ名・トークン)を入力してください。', 'ng'); }
  const btn = $('publish'); btn.disabled = true;
  const api = async (path, body, method = body ? 'POST' : 'GET') => {
    const res = await fetch(`https://api.github.com/repos/${encodeURIComponent(v.owner)}/${encodeURIComponent(v.repo)}${path}`, {
      method, body: body && JSON.stringify(body),
      headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${v.token}`, 'X-GitHub-Api-Version': '2022-11-28', ...(body && { 'Content-Type': 'application/json' }) },
    });
    if (!res.ok) { const j = await res.json().catch(() => ({})); const err = new Error(`${res.status} ${j.message || res.statusText}`); err.status = res.status; throw err; }
    return res.json();
  };
  try {
    const now = new Date(), slug = `${v.date}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    const dir = `content/reports/${slug}`;
    const tags = v.tags.split(/[,、]/).map(t => t.trim()).filter(Boolean);
    const md = [...['---', `title: ${q(v.title)}`, `date: ${v.date}`, tags.length && `tags: [${tags.join(', ')}]`, v.location && `location: ${q(v.location)}`,
      v.summary && `summary: ${q(v.summary)}`, photos.length && `cover: ${nameOf(0)}`].filter(Boolean), '---', '', v.body, ''].join('\n');

    log('GitHub に接続中…');
    const ref = await api(`/git/ref/heads/${encodeURIComponent(v.branch)}`);
    const base = await api(`/git/commits/${ref.object.sha}`);
    const tree = [{ path: `${dir}/index.md`, mode: '100644', type: 'blob', content: md }];
    for (let i = 0; i < photos.length; i++) {
      log(`写真をアップロード中… ${i + 1} / ${photos.length}`);
      const blob = await api('/git/blobs', { content: await b64(photos[i].blob), encoding: 'base64' });
      tree.push({ path: `${dir}/${nameOf(i)}`, mode: '100644', type: 'blob', sha: blob.sha });
    }
    log('保存中…');
    const t = await api('/git/trees', { base_tree: base.tree.sha, tree });
    const commit = await api('/git/commits', { message: `報告を追加: ${v.title}`, tree: t.sha, parents: [ref.object.sha] });
    await api(`/git/refs/heads/${encodeURIComponent(v.branch)}`, { sha: commit.sha }, 'PATCH');
    log('✓ 公開しました。1〜2分でサイトに反映されます。', 'ok');
    localStorage.removeItem(DRAFT);
    photos.splice(0).forEach(p => URL.revokeObjectURL(p.url)); drawThumbs();
    for (const id of ['title', 'location', 'tags', 'summary', 'body']) $(id).value = '';
  } catch (err) {
    const hint = err.status === 401 ? 'トークンが無効か期限切れです。' : err.status === 404 ? 'リポジトリ名・ブランチ名、またはトークンの対象リポジトリを確認してください。'
      : err.status === 403 ? 'トークンに「Contents: Read and write」権限が必要です。' : err.status === 422 ? '他の更新と重なりました。もう一度お試しください。' : '';
    log(`✗ 失敗しました:${err.message}\n${hint}`, 'ng');
  } finally { btn.disabled = false; }
});

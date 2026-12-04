'use strict';
/* MiAnime: catálogo con Jikan (MyAnimeList), datos 100% locales */
const API = 'https://api.jikan.moe/v4';
const KEY = 'mianime_v1';
const STATUS = { viendo: 'Viendo', pendiente: 'Pendiente', completado: 'Completado', abandonado: 'Abandonado' };

const empty = () => ({ meta: {}, favorites: {}, status: {}, watched: {}, progress: {}, history: [] });
let db = (() => { try { return Object.assign(empty(), JSON.parse(localStorage.getItem(KEY))); } catch (e) { return empty(); } })();
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { toast('No se pudo guardar'); } };

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const fmt = s => { s = Math.floor(s || 0); const m = Math.floor(s / 60), r = s % 60; return `${m}:${String(r).padStart(2, '0')}`; };
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => t.hidden = true, 2500); }

/* ---------- API con cola (Jikan limita ~3 req/s) ---------- */
let chain = Promise.resolve();
async function fetchT(url, opts, ms = 12000) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  try { return await fetch(url, Object.assign({ signal: c.signal }, opts)); }
  catch (e) { throw new Error(e.name === 'AbortError' ? 'Tiempo de espera agotado' : 'Sin conexión con el servidor'); }
  finally { clearTimeout(t); }
}
function api(path) {
  const run = async () => {
    for (let i = 0; i < 3; i++) {
      const r = await fetchT(API + path);
      if (r.status === 429) { await sleep(1200); continue; }
      if (!r.ok) throw new Error('Jikan respondió ' + r.status);
      await sleep(380);
      return r.json();
    }
    throw new Error('Jikan está saturado');
  };
  const p = chain.then(run);
  chain = p.catch(() => {});
  return p;
}

/* ---------- Respaldo: AniList (se usa si Jikan falla) ---------- */
async function anilist(query, variables) {
  const r = await fetchT('https://graphql.anilist.co', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ query, variables })
  });
  if (!r.ok) throw new Error('AniList respondió ' + r.status);
  const j = await r.json();
  if (j.errors) throw new Error(j.errors[0].message);
  return j.data;
}
const ALF = 'idMal title{romaji english} coverImage{large} episodes format seasonYear averageScore';
const fromAL = m => ({
  mal_id: m.idMal, title: m.title.english || m.title.romaji,
  images: { jpg: { large_image_url: m.coverImage?.large } },
  episodes: m.episodes, type: m.format, year: m.seasonYear, score: m.averageScore ? m.averageScore / 10 : null
});
const alList = arr => arr.filter(x => x.idMal).map(fromAL);
function remember(a) {
  const m = {
    id: a.mal_id, title: a.title_english || a.title,
    img: a.images?.jpg?.large_image_url || a.images?.jpg?.image_url || '',
    eps: a.episodes || null, type: a.type, year: a.year || a.aired?.prop?.from?.year || null, score: a.score || null
  };
  db.meta[m.id] = Object.assign(db.meta[m.id] || {}, m);
  return db.meta[m.id];
}

/* ---------- Componentes ---------- */
function card(m) {
  const p = db.progress[m.id];
  const pct = p && p.duration ? Math.min(100, (p.time / p.duration) * 100) : 0;
  const sub = p ? `Ep ${p.ep} · ${fmt(p.time)}` : [m.type, m.year].filter(Boolean).join(' · ');
  return `<a class="card" href="#/anime/${m.id}">
    <div class="poster"><img loading="lazy" src="${esc(m.img)}" alt="">
    ${db.favorites[m.id] ? '<span class="heart">♥</span>' : ''}
    ${pct ? `<div class="bar"><i style="width:${pct}%"></i></div>` : ''}</div>
    <div class="t">${esc(m.title)}</div><div class="sub">${esc(sub)}</div></a>`;
}
const rowOf = (title, items) => items.length ? `<h2>${title}</h2><div class="row">${items.map(card).join('')}</div>` : '';

/* ---------- Vistas ---------- */
async function home(v) {
  const cont = Object.entries(db.progress)
    .sort((a, b) => b[1].updated - a[1].updated)
    .map(([id]) => db.meta[id]).filter(Boolean).slice(0, 15);
  const favs = Object.keys(db.favorites).map(id => db.meta[id]).filter(Boolean);
  v.innerHTML = rowOf('Continuar viendo', cont) + rowOf('Mis favoritos', favs) + '<div id="remote"><p class="muted pad">Cargando catálogo…</p></div>';
  let air, pop, why = '';
  try {
    air = (await api('/top/anime?filter=airing&limit=20&sfw=true')).data;
    pop = (await api('/top/anime?filter=bypopularity&limit=20&sfw=true')).data;
  } catch (e) {
    why = e.message;
    try {
      const d = await anilist(`query{a:Page(perPage:20){media(type:ANIME,status:RELEASING,sort:POPULARITY_DESC,isAdult:false){${ALF}}} b:Page(perPage:20){media(type:ANIME,sort:POPULARITY_DESC,isAdult:false){${ALF}}}}`);
      air = alList(d.a.media); pop = alList(d.b.media);
    } catch (e2) { why += ' / ' + e2.message; }
  }
  const box = $('#remote'); if (!box) return;
  if (air && pop) {
    box.innerHTML = rowOf('En emisión', air.map(remember)) + rowOf('Populares', pop.map(remember));
    save();
  } else {
    box.innerHTML = `<p class="pad err">No se pudo cargar el catálogo: ${esc(why)}.<br>Revisa que tengas internet y toca Reintentar. Tu lista y progreso siguen disponibles.</p>
      <div class="pad"><button class="btn p" id="retry">Reintentar</button></div>`;
    $('#retry').onclick = () => route();
  }
}

async function search(v, q) {
  $('#q').value = q;
  if (!q) { v.innerHTML = '<p class="pad muted">Escribe el nombre de un anime.</p>'; return; }
  let list;
  try { list = (await api(`/anime?q=${encodeURIComponent(q)}&limit=24&sfw=true&order_by=popularity`)).data; }
  catch (e) {
    const d = await anilist(`query($q:String){Page(perPage:24){media(type:ANIME,search:$q,isAdult:false,sort:SEARCH_MATCH){${ALF}}}}`, { q });
    list = alList(d.Page.media);
  }
  const items = list.map(remember); save();
  v.innerHTML = `<h2>Resultados para “${esc(q)}”</h2>` + (items.length ? `<div class="grid">${items.map(card).join('')}</div>` : '<p class="pad muted">Sin resultados.</p>');
}

let listTab = 'fav';
function mylist(v) {
  const tabs = [['fav', '♥ Favoritos'], ...Object.entries(STATUS)];
  const ids = listTab === 'fav' ? Object.keys(db.favorites) : Object.keys(db.status).filter(id => db.status[id] === listTab);
  const items = ids.map(id => db.meta[id]).filter(Boolean);
  v.innerHTML = `<div class="tabs">${tabs.map(([k, l]) => `<button class="btn sm ${k === listTab ? 'p' : ''}" data-tab="${k}">${l}</button>`).join('')}</div>` +
    (items.length ? `<div class="grid">${items.map(card).join('')}</div>` : '<p class="pad muted">Aquí no hay nada todavía.</p>');
  v.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { listTab = b.dataset.tab; mylist(v); });
}

function historyView(v) {
  const h = db.history;
  v.innerHTML = `<h2>Historial</h2>` + (h.length ? h.slice(0, 150).map(x => {
    const m = db.meta[x.id]; if (!m) return '';
    const d = new Date(x.at).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' });
    return `<a class="hist" href="#/anime/${x.id}"><img src="${esc(m.img)}" alt=""><div><b>${esc(m.title)}</b><br><small class="muted">Episodio ${x.ep} · ${d}</small></div></a>`;
  }).join('') + `<div class="pad"><button class="btn sm" id="clearh">Borrar historial</button></div>` : '<p class="pad muted">Todavía no has visto nada.</p>');
  const c = $('#clearh'); if (c) c.onclick = () => { if (confirm('¿Borrar el historial?')) { db.history = []; save(); historyView(v); } };
}

/* ---------- Detalle ---------- */
let cur = null; // {id, ep}
async function detail(v, id) {
  let a, nextEp = null;
  try { a = (await api('/anime/' + id)).data; }
  catch (e) {
    const d = await anilist(`query($id:Int){Media(idMal:$id,type:ANIME){${ALF} description genres nextAiringEpisode{episode}}}`, { id });
    const x = d.Media; if (!x) throw e;
    a = Object.assign(fromAL(x), { synopsis: (x.description || '').replace(/<[^>]*>/g, ''), genres: (x.genres || []).map(name => ({ name })) });
    nextEp = x.nextAiringEpisode ? x.nextAiringEpisode.episode - 1 : null;
  }
  const m = remember(a); save();
  const genres = (a.genres || []).map(g => `<span class="chip">${esc(g.name)}</span>`).join('');
  const t = encodeURIComponent(m.title);
  let eps = [], page = 1, hasMore = true;

  const draw = () => {
    const w = db.watched[id] || {};
    const p = db.progress[id];
    const total = eps.length || m.eps || 0;
    v.innerHTML = `
      <div class="hero"><img src="${esc(m.img)}" alt=""><div>
        <h1>${esc(m.title)}</h1>
        <div class="muted" style="font-size:12px">${esc([m.type, m.year, m.eps ? m.eps + ' eps' : '', m.score ? '★ ' + m.score : ''].filter(Boolean).join(' · '))}</div>
        <div class="chips">${genres}</div></div></div>
      <div class="actions">
        <button class="btn ${db.favorites[id] ? 'on' : ''}" id="fav">${db.favorites[id] ? '♥ En favoritos' : '♡ Favorito'}</button>
        <select class="btn" id="st"><option value="">Estado…</option>${Object.entries(STATUS).map(([k, l]) => `<option value="${k}" ${db.status[id] === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
      </div>
      <div class="actions" style="margin-top:8px">
        <a class="btn sm" target="_blank" rel="noopener" href="https://www.crunchyroll.com/search?q=${t}">Crunchyroll</a>
        <a class="btn sm" target="_blank" rel="noopener" href="https://www.netflix.com/search?q=${t}">Netflix</a>
        <a class="btn sm" target="_blank" rel="noopener" href="https://www.hidive.com/search?q=${t}">HIDIVE</a>
        <a class="btn sm" target="_blank" rel="noopener" href="https://myanimelist.net/anime/${id}">MyAnimeList</a>
      </div>
      <p class="syn">${esc(a.synopsis || 'Sin sinopsis.')}</p>
      <h2>Episodios ${Object.keys(w).length}/${total || '?'} vistos</h2>
      ${p ? `<div class="actions"><button class="btn p" data-play="${p.ep}">▶ Continuar ep ${p.ep} (${fmt(p.time)})</button></div>` : ''}
      <div id="eps">${eps.map(e => `
        <div class="ep ${w[e.n] ? 'done' : ''} ${p && p.ep === e.n ? 'cur' : ''}">
          <div class="n">${e.n}</div>
          <div class="i"><b>${esc(e.title)}</b><small>${p && p.ep === e.n ? 'Quedaste en ' + fmt(p.time) : (w[e.n] ? 'Visto' : '')}</small></div>
          <button class="btn sm" data-play="${e.n}">▶ Mi archivo</button>
          <button class="btn sm ${w[e.n] ? 'on' : ''}" data-w="${e.n}">${w[e.n] ? '✓' : '○'}</button>
        </div>`).join('') || '<p class="pad muted">No hay lista de episodios disponible.</p>'}</div>
      ${hasMore && eps.length ? '<div class="pad"><button class="btn" id="more">Cargar más episodios</button></div>' : ''}`;

    $('#fav').onclick = () => { db.favorites[id] ? delete db.favorites[id] : db.favorites[id] = true; save(); draw(); };
    $('#st').onchange = e => { e.target.value ? db.status[id] = e.target.value : delete db.status[id]; save(); toast('Estado guardado'); };
    v.querySelectorAll('[data-w]').forEach(b => b.onclick = () => { setWatched(id, +b.dataset.w, !(db.watched[id] || {})[+b.dataset.w]); draw(); });
    v.querySelectorAll('[data-play]').forEach(b => b.onclick = () => pickFile(id, +b.dataset.play));
    const more = $('#more'); if (more) more.onclick = loadEps;
  };

  async function loadEps() {
    try {
      const r = await api(`/anime/${id}/episodes?page=${page}`);
      r.data.forEach(e => eps.push({ n: e.mal_id, title: e.title || 'Episodio ' + e.mal_id }));
      hasMore = !!r.pagination?.has_next_page; page++;
    } catch (e) { hasMore = false; }
    const count = m.eps || nextEp || 0;
    if (!eps.length && count) for (let i = 1; i <= count; i++) eps.push({ n: i, title: 'Episodio ' + i });
    draw();
  }
  draw();
  await loadEps();
}

function setWatched(id, ep, on) {
  db.watched[id] = db.watched[id] || {};
  on ? db.watched[id][ep] = true : delete db.watched[id][ep];
  if (on) { addHistory(id, ep); if (!db.status[id]) db.status[id] = 'viendo'; }
  const m = db.meta[id];
  if (on && m?.eps && Object.keys(db.watched[id]).length >= m.eps) db.status[id] = 'completado';
  save();
}
function addHistory(id, ep) {
  const h = db.history[0];
  if (h && h.id === id && h.ep === ep && Date.now() - h.at < 6 * 3600e3) { h.at = Date.now(); return; }
  db.history.unshift({ id, ep, at: Date.now() });
  db.history = db.history.slice(0, 500);
}

/* ---------- Reproductor de archivos locales ---------- */
function pickFile(id, ep) { cur = { id, ep }; $('#file').value = ''; $('#file').click(); }
$('#file').onchange = e => { const f = e.target.files[0]; if (f) openPlayer(URL.createObjectURL(f)); };

function saveProg(v, done) {
  if (!cur || !isFinite(v.duration)) return;
  const { id, ep } = cur;
  db.progress[id] = { ep, time: done ? 0 : v.currentTime, duration: v.duration, updated: Date.now() };
  if (done || v.currentTime / v.duration > 0.9) setWatched(id, ep, true);
  save();
}
function openPlayer(url) {
  const { id, ep } = cur, m = db.meta[id], v = $('#video'), prev = db.progress[id];
  $('#ptitle').textContent = `${m.title} · Ep ${ep}`;
  $('#player').hidden = false;
  v.src = url;
  v.onloadedmetadata = () => { if (prev && prev.ep === ep && prev.time > 5 && prev.time < v.duration - 10) v.currentTime = prev.time; };
  addHistory(id, ep); if (!db.status[id]) db.status[id] = 'viendo'; save();
  let last = 0;
  v.ontimeupdate = () => { if (Date.now() - last > 4000) { last = Date.now(); saveProg(v); } };
  v.onpause = () => saveProg(v);
  v.onended = () => saveProg(v, true);
  v.play().catch(() => {});
}
$('#pclose').onclick = () => {
  const v = $('#video'); saveProg(v); v.pause();
  URL.revokeObjectURL(v.src); v.removeAttribute('src'); v.load();
  $('#player').hidden = true; route();
};

/* ---------- Respaldo ---------- */
async function exportBackup() {
  const data = JSON.stringify({ app: 'mianime', version: 1, exported: new Date().toISOString(), data: db }, null, 2);
  const name = `mianime-respaldo-${new Date().toISOString().slice(0, 10)}.json`;
  const C = window.Capacitor?.Plugins;
  try {
    if (C?.Filesystem && C?.Share) {
      const r = await C.Filesystem.writeFile({ path: name, data, directory: 'CACHE', encoding: 'utf8' });
      await C.Share.share({ title: 'Respaldo MiAnime', url: r.uri, dialogTitle: 'Guardar en Google Drive' });
      return;
    }
    const file = new File([data], name, { type: 'application/json' });
    if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: name }); return; }
  } catch (e) { if (e?.name === 'AbortError') return; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
  a.download = name; a.click();
}
function importBackup(file, replace) {
  const rd = new FileReader();
  rd.onload = () => {
    try {
      const j = JSON.parse(rd.result);
      if (j.app !== 'mianime' || !j.data) throw new Error('Archivo no válido');
      const inc = Object.assign(empty(), j.data);
      if (replace) db = inc;
      else {
        Object.assign(db.meta, inc.meta); Object.assign(db.favorites, inc.favorites); Object.assign(db.status, inc.status);
        for (const id in inc.watched) db.watched[id] = Object.assign(db.watched[id] || {}, inc.watched[id]);
        for (const id in inc.progress) if (!db.progress[id] || inc.progress[id].updated > db.progress[id].updated) db.progress[id] = inc.progress[id];
        const seen = new Set(db.history.map(h => h.id + '|' + h.ep + '|' + h.at));
        inc.history.forEach(h => { if (!seen.has(h.id + '|' + h.ep + '|' + h.at)) db.history.push(h); });
        db.history.sort((a, b) => b.at - a.at); db.history = db.history.slice(0, 500);
      }
      save(); toast('Respaldo importado'); route();
    } catch (e) { toast('Error: ' + e.message); }
  };
  rd.readAsText(file);
}
function settings(v) {
  v.innerHTML = `
    <div class="set"><h3>Copia de seguridad</h3>
      <p>Exporta favoritos, estados, progreso e historial en un archivo. Al exportar, elige <b>Drive</b> en el menú de compartir para guardarlo en tu Google Drive.</p>
      <button class="btn p" id="exp">Exportar respaldo</button></div>
    <div class="set"><h3>Restaurar</h3>
      <p>Elige el archivo .json (puedes buscarlo en Google Drive desde el selector). “Combinar” suma a lo que ya tienes; “Reemplazar” lo sustituye todo.</p>
      <button class="btn" id="imp1">Importar y combinar</button> <button class="btn" id="imp2">Importar y reemplazar</button></div>
    <div class="set"><h3>Datos</h3>
      <p>${Object.keys(db.favorites).length} favoritos · ${Object.keys(db.progress).length} con progreso · ${db.history.length} en historial.</p>
      <button class="btn on" id="rst">Borrar todo</button></div>
    <p class="pad muted" style="font-size:12px">Catálogo e imágenes: Jikan / MyAnimeList. Esta app no aloja ni extrae videos.</p>`;
  let mode = false;
  $('#exp').onclick = exportBackup;
  $('#imp1').onclick = () => { mode = false; $('#importfile').click(); };
  $('#imp2').onclick = () => { mode = true; $('#importfile').click(); };
  $('#importfile').onchange = e => { const f = e.target.files[0]; if (f) importBackup(f, mode); e.target.value = ''; };
  $('#rst').onclick = () => { if (confirm('Se borrará todo. ¿Seguro?')) { db = empty(); save(); settings(v); } };
}

/* ---------- Router ---------- */
async function route() {
  const [path, qs] = location.hash.slice(1).split('?');
  const parts = (path || '/').split('/').filter(Boolean);
  document.querySelectorAll('[data-nav]').forEach(a => a.classList.toggle('act', a.dataset.nav === (parts[0] || '')));
  const v = $('#view'); v.innerHTML = '<p class="muted pad">Cargando…</p>';
  try {
    if (!parts.length) await home(v);
    else if (parts[0] === 'search') await search(v, new URLSearchParams(qs).get('q') || '');
    else if (parts[0] === 'anime') await detail(v, +parts[1]);
    else if (parts[0] === 'list') mylist(v);
    else if (parts[0] === 'history') historyView(v);
    else if (parts[0] === 'settings') settings(v);
  } catch (e) { v.innerHTML = `<p class="pad err">${esc(e.message)}. Revisa tu conexión.</p>`; }
}
$('#sf').onsubmit = e => { e.preventDefault(); const q = $('#q').value.trim(); if (q) location.hash = '#/search?q=' + encodeURIComponent(q); };
window.addEventListener('hashchange', () => { window.scrollTo(0, 0); route(); });
route();

/* Giá TCG Trainer – app theo dõi giá thẻ bài & box TCG (dùng cá nhân).
   Không cần biên dịch: mở index.html qua máy chủ web (GitHub Pages) là chạy. */
'use strict';

const DATA = './data/';
const IMG = (id, big) => `https://tcgplayer-cdn.tcgplayer.com/product/${id}_${big ? 'in_1000x1000' : '200w'}.jpg`;
const OCR_LIB = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';

/* ------------------------------------------------------------ lưu trữ trên máy */
const store = {
  get(k, d) { try { const v = localStorage.getItem('tcg.' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('tcg.' + k, JSON.stringify(v)); } catch (e) { toast('Bộ nhớ máy đầy, chưa lưu được'); } },
};
const defaults = { lang: 'jp', k: 1.2, includeEvents: true, staleDays: 7, off: {}, hidden: {}, rename: {}, custom: [] };
let S = Object.assign({}, defaults, store.get('settings', {}));
let LISTS = store.get('lists', [
  { id: 'l1', name: 'Box đang giữ', items: [] },
  { id: 'l2', name: 'Thẻ muốn mua', items: [] },
]);
let MANUAL = store.get('manual', []);
const saveS = () => store.set('settings', S);
const saveLists = () => store.set('lists', LISTS);
const saveManual = () => store.set('manual', MANUAL);

/* ------------------------------------------------------------ dữ liệu */
const D = { meta: null, movers: null, cat: {}, catMap: {}, psa: null, shops: null, msrp: null, hist: {} };
const UI = { cat: 'all', dir: 'up', grade: 'raw', range: 90, listTab: 0, dealTab: 'all', searchLang: null, q: '', share: null };

async function getJSON(name) {
  const r = await fetch(DATA + name, { cache: 'no-cache' });
  if (!r.ok) throw new Error(name + ': ' + r.status);
  return r.json();
}
async function need(...keys) {
  const jobs = [];
  for (const k of keys) {
    if (k === 'meta' && !D.meta) jobs.push(getJSON('meta.json').then((v) => { D.meta = v; }));
    if (k === 'movers' && !D.movers) jobs.push(getJSON('movers.json').then((v) => { D.movers = v; }));
    if (k === 'psa' && !D.psa) jobs.push(getJSON('psa.json').then((v) => { D.psa = v; }).catch(() => { D.psa = {}; }));
    if (k === 'shops' && !D.shops) jobs.push(getJSON('shops.json').then((v) => { D.shops = v; }).catch(() => { D.shops = { config: [], prices: {} }; }));
    if (k === 'msrp' && !D.msrp) jobs.push(getJSON('msrp.json').then((v) => { D.msrp = v; }).catch(() => { D.msrp = {}; }));
    if ((k === 'jp' || k === 'en') && !D.cat[k]) {
      jobs.push(getJSON(`catalog-${k}.json`).then((rows) => {
        D.cat[k] = rows.map((r) => ({ id: r[0], n: r[1], s: r[2], num: r[3], r: r[4], k: r[5] ? 'card' : 'box', m: r[6], lo: r[7], lang: k }));
        D.catMap[k] = new Map(D.cat[k].map((it) => [it.id, it]));
      }).catch(() => { D.cat[k] = []; D.catMap[k] = new Map(); }));
    }
  }
  await Promise.all(jobs);
}
async function hist(lang, id) {
  const sh = id % 50;
  const key = lang + sh;
  if (!D.hist[key]) {
    try { D.hist[key] = await getJSON(`hist/${lang}/${sh}.json`); } catch (e) { D.hist[key] = { d: [], p: {} }; }
  }
  const h = D.hist[key];
  return { d: h.d, p: h.p[String(id)] || [] };
}
function item(lang, id) {
  id = Number(id);
  const it = D.catMap[lang] && D.catMap[lang].get(id);
  if (it) return it;
  if (D.movers && D.movers[lang]) {
    for (const c of Object.values(D.movers[lang])) {
      const f = [...c.up, ...c.down].find((x) => x.id === id);
      if (f) return Object.assign({ lang }, f);
    }
  }
  return null;
}

/* ------------------------------------------------------------ định dạng */
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fx = () => (D.meta && D.meta.fx) || { USD: 26000, JPY: 160 };
const usd2vnd = (u) => (u == null ? null : u * fx().USD);
const vnd = (v) => (v == null || isNaN(v) ? '—' : (Math.round(v / 1000) * 1000).toLocaleString('vi-VN') + ' ₫');
const pct = (p) => (p > 0 ? '▲ +' : '▼ −') + Math.abs(p).toFixed(1).replace('.', ',') + '%';
const RARE = { 'Special Illustration Rare': 'SIR', 'Special Art Rare': 'SAR', 'Illustration Rare': 'IR', 'Art Rare': 'AR',
  'Mega Ultra Rare': 'MUR', 'Hyper Rare': 'HR', 'Ultra Rare': 'UR', 'Super Rare': 'SR', 'Double Rare': 'RR',
  'Futuristic Rare': 'FUR', 'Character Rare': 'CHR', 'Character Super Rare': 'CSR', 'Shiny Rare': 'S', 'Shiny Super Rare': 'SSR', 'Promo': 'Promo' };
const rareShort = (r) => RARE[r] || (r || '').split(' ').map((w) => w[0]).join('').toUpperCase();
const dateVN = (iso) => { if (!iso) return ''; const [y, m, d] = iso.slice(0, 10).split('-'); return `${d}/${m}/${y}`; };
const daysAgo = (iso) => {
  if (!iso) return '';
  const n = Math.floor((Date.now() - new Date(iso.slice(0, 10) + 'T00:00:00+07:00').getTime()) / 864e5);
  return n <= 0 ? 'hôm nay' : n === 1 ? 'hôm qua' : `${n} ngày trước`;
};
const thumb = (it, cls) => `<div class="thumb ${it.k === 'box' ? 'box' : 'card'} ${cls || ''}"><img loading="lazy" alt="" src="${IMG(it.id)}" onerror="this.remove()"><span class="noimg" aria-hidden="true">?</span></div>`;
function tagOf(it, grade) {
  if (it.k === 'box') return '<span class="tag box">Box</span>';
  const r = rareShort(it.r);
  return `<span class="tag rare">★ ${esc(r || 'Thẻ')}${grade ? ' · ' + grade : ''}</span>`;
}

/* ------------------------------------------------------------ biểu tượng */
const I = {
  back: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
  star: (f) => `<svg width="24" height="24" viewBox="0 0 24 24" fill="${f ? '#F2C230' : 'none'}" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/></svg>`,
  trend: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/></svg>',
  tag: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.5"/></svg>',
  starO: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/></svg>',
  search: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>',
  gear: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/><circle cx="9" cy="6" r="2" fill="#A82A21"/><circle cx="15" cy="12" r="2" fill="#A82A21"/><circle cx="7" cy="18" r="2" fill="#A82A21"/></svg>',
  zoom: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" aria-hidden="true"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg>',
  close: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  plus: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
};
function nav(on) {
  const t = (id, href, icon, label) => `<a href="${href}" class="${on === id ? 'on' : ''}" ${on === id ? 'aria-current="page"' : ''}><span>${icon}</span>${label}</a>`;
  return `<nav class="nav" aria-label="Điều hướng chính">${t('movers', '#/', I.trend, 'Biến động')}${t('deals', '#/deals', I.tag, 'Săn deal')}${t('lists', '#/lists', I.starO, 'Danh sách')}${t('search', '#/search', I.search, 'Tìm kiếm')}</nav>`;
}
const bar = (title, back, right) => `<div class="bar"><a class="iconbtn" href="${back || '#/'}" aria-label="Quay lại" data-back>${I.back}</a><h1>${esc(title)}</h1>${right || '<span style="width:44px"></span>'}</div>`;
const langSeg = (cur, act) => `<div class="seg-hero" role="group" aria-label="Chọn phiên bản"><button class="${cur === 'jp' ? 'on' : ''}" data-act="${act}" data-v="jp" aria-label="Bản tiếng Nhật">JP</button><button class="${cur === 'en' ? 'on' : ''}" data-act="${act}" data-v="en" aria-label="Bản tiếng Anh">EN</button></div>`;
const loading = () => '<div class="spin" role="status" aria-label="Đang tải"></div>';

/* ------------------------------------------------------------ cửa hàng & giá VN */
function allShops() {
  const base = ((D.shops && D.shops.config) || []).map((s) => Object.assign({}, s, { src: 'config' }));
  const custom = (S.custom || []).map((s) => Object.assign({}, s, { src: 'custom' }));
  return [...base, ...custom].filter((s) => !S.hidden[s.id]).map((s) => Object.assign(s, { name: S.rename[s.id] || s.name }));
}
const shopName = (id) => (allShops().find((s) => s.id === id) || { name: id }).name;
const shopOn = (id) => !S.off[id];
function manualValid(m) {
  if (!shopOn(m.shop)) return false;
  const today = new Date().toISOString().slice(0, 10);
  if (m.type === 'event') { if (!S.includeEvents) return false; if (m.end && m.end < today) return false; }
  const age = (Date.now() - m.at) / 864e5;
  return m.type === 'event' ? true : age <= S.staleDays;
}
// Tin bán nguyên case/combo nhiều hộp: giá đã quy về 1 hộp, để riêng, không đem so như giá hộp lẻ
function bulkOffers(lang, id) {
  const web = (D.shops && D.shops.prices && D.shops.prices[`${lang}:${id}`]) || [];
  return web.filter((o) => o.qty > 1 && (o.group || 'vn') === 'vn' && o.stock && shopOn(o.shop)).sort((a, b) => a.vnd - b.vnd);
}
function offersFor(lang, id, group) {
  const key = `${lang}:${id}`;
  const out = [];
  const web = (D.shops && D.shops.prices && D.shops.prices[key]) || [];
  for (const o of web) {
    if ((o.group || 'vn') !== group || !o.stock || !shopOn(o.shop) || o.qty > 1) continue;
    out.push({ shop: o.shop, vnd: o.vnd, url: o.url, when: o.at, orig: o.orig, cur: o.cur, kind: 'web' });
  }
  if (group === 'vn') {
    for (const m of MANUAL) {
      if (m.lang === lang && m.pid === id && manualValid(m)) {
        out.push({ shop: m.shop, vnd: m.price, url: m.url, when: new Date(m.at).toISOString(), kind: m.type, end: m.end, mid: m.id });
      }
    }
  }
  return out.sort((a, b) => a.vnd - b.vnd);
}
function dealInfo(priceVnd, marketVnd) {
  if (!marketVnd) return { cls: '', text: 'Chưa có giá thị trường để so', good: false, r: null };
  const r = priceVnd / marketVnd;
  const good = r <= S.k;
  const p = Math.round((r - 1) * 100);
  return { good, r, cls: good ? 'deal' : 'bad', text: p <= 0 ? `Thấp hơn thị trường ${Math.abs(p)}%` : `Cao hơn thị trường ${p}%` };
}

/* ------------------------------------------------------------ màn: Biến động */
async function viewMovers() {
  render(`<div class="hero">${heroHead('Biến động giá', subUpdated(), langSeg(S.lang, 'lang'))}<div class="chips">${['all|Tất cả|#F2C230', 'card|Thẻ bài|#3A86D9', 'box|Box|#3FA34D'].map((x) => { const [k, l, c] = x.split('|'); return `<button class="chip ${UI.cat === k ? 'on' : ''}" data-act="cat" data-v="${k}"><span class="dot" style="background:${c}"></span>${l}</button>`; }).join('')}</div></div>
  <div class="scroll" id="main">${loading()}</div>${nav('movers')}`);
  try { await need('meta', 'movers'); } catch (e) { return fill('main', dataError(e)); }
  setHTML('.hero .sub', subUpdated());
  const block = D.movers[S.lang] && D.movers[S.lang][UI.cat];
  const list = block ? block[UI.dir] : [];
  const medal = ['#F2C230', '#C9CED8', '#D99A5B', '#fff', '#fff'];
  const rows = list.map((it, i) => `<a class="card rowlink" href="#/item/${S.lang}/${it.id}">
    <span class="rank" style="background:${medal[i]}">${i + 1}</span>${thumb(it)}
    <div class="stack"><span class="name">${esc(it.n)}</span><span class="meta">${esc(it.s)}${it.num ? ' · ' + esc(it.num) : ''}</span>${tagOf(it)}</div>
    <div class="right"><span class="money" style="font-size:17px">${vnd(usd2vnd(it.m))}</span><span class="pill ${it.chg > 0 ? 'up' : 'down'}">${pct(it.chg)}</span></div></a>`).join('');
  fill('main', `<div class="tabs2" role="tablist"><button role="tab" class="tab up ${UI.dir === 'up' ? 'on' : ''}" data-act="dir" data-v="up">▲ Tăng mạnh nhất</button><button role="tab" class="tab down ${UI.dir === 'down' ? 'on' : ''}" data-act="dir" data-v="down">▼ Giảm mạnh nhất</button></div>
    ${rows || `<div class="empty">Chưa có dữ liệu biến động.<br>Cần ít nhất 2 ngày thu thập giá để tính % thay đổi. Ngày mai quay lại nhé.</div>`}
    <p class="note">So với ngày hôm trước, theo giá thị trường TCGplayer. Chỉ tính sản phẩm từ ${vnd(usd2vnd(5))} trở lên. Tỷ giá 1 USD = ${vnd(fx().USD)}.</p>`);
}
const heroHead = (title, sub, right) => `<div class="hero-row"><div><h1>${esc(title)}</h1><span class="sub">${sub}</span></div>${right || ''}</div>`;
const subUpdated = () => (D.meta ? `Cập nhật ${dateVN(D.meta.date)} · VND` : 'Đang tải…');
const dataError = (e) => `<div class="empty">Chưa tải được dữ liệu.<br>Kiểm tra mạng, hoặc bộ thu thập trên GitHub chưa chạy lần nào.<br><small>${esc(e.message || e)}</small></div>`;

/* ------------------------------------------------------------ màn: Chi tiết */
async function viewItem(lang, id) {
  id = Number(id);
  render(`${bar('Chi tiết', '#/')}<div class="scroll" id="main">${loading()}</div>`);
  await need('meta', 'movers', lang, 'psa', 'shops', 'msrp');
  const it = item(lang, id);
  if (!it) return fill('main', '<div class="empty">Không tìm thấy sản phẩm này trong dữ liệu.</div>');
  const inList = LISTS.some((l) => l.items.some((x) => x.lang === lang && x.id === id));
  document.querySelector('.bar').outerHTML = bar(it.k === 'box' ? 'Chi tiết box' : 'Chi tiết thẻ', '#/', `<button class="iconbtn" data-act="addlist" data-lang="${lang}" data-id="${id}" aria-label="Thêm vào danh sách theo dõi">${I.star(inList)}</button>`);
  const h = await hist(lang, id);
  const pc = D.psa[`${lang}:${id}`];
  const marketV = usd2vnd(it.m);
  const vals = h.p.filter((x) => x != null);
  const chg = vals.length >= 2 ? (vals[vals.length - 1] - vals[vals.length - 2]) / vals[vals.length - 2] * 100 : null;
  const langLbl = lang === 'jp' ? 'JP' : 'EN';
  let html = `<div class="tcg"><div class="tcg-title"><span>${esc(it.n)}</span>${it.k === 'box' ? `<span class="tag box">Box · ${langLbl}</span>` : `<span class="tag rare">★ ${esc(rareShort(it.r))} · ${langLbl}</span>`}</div>
    <a class="tcg-img" href="#/img/${lang}/${id}" aria-label="Xem ảnh lớn"><img alt="" src="${IMG(id, true)}" onerror="if(this.dataset.f){this.remove()}else{this.dataset.f=1;this.src='${IMG(id)}'}"><span class="zoom">${I.zoom}</span></a>
    <div class="tcg-strip"><span>${esc(it.s)}</span><span>${esc(it.num || '')}</span></div></div>`;

  if (it.k === 'card') {
    const grades = [['raw', 'Raw'], ['psa10', 'PSA 10'], ['g9', 'PSA 9'], ['g8', 'PSA 8']];
    html += `<div class="seg" style="grid-template-columns:repeat(4,1fr)" role="group" aria-label="Chọn hạng">${grades.map(([g, l]) => `<button class="${UI.grade === g ? 'on' : ''}" data-act="grade" data-v="${g}">${l}</button>`).join('')}</div>`;
  }
  const g = it.k === 'card' ? UI.grade : 'raw';
  const x = pc && pc.x && pc.x[g];
  let mk, mkNote, conf = '';
  if (g === 'raw') {
    mk = marketV; mkNote = 'TCGplayer, cập nhật mỗi ngày';
  } else if (x && x.med) {
    mk = usd2vnd(x.med); mkNote = `Trung vị ${x.n} giao dịch trong ${x.win} ngày`;
    conf = x.n >= 5 && x.win <= 7 ? 'Tin cậy cao' : x.n >= 3 ? 'Tin cậy TB' : 'Tin cậy thấp';
  } else if (pc && pc.g && pc.g[g]) {
    mk = usd2vnd(pc.g[g]); mkNote = 'Giá tham khảo PriceCharting (ít giao dịch)'; conf = 'Tin cậy thấp';
  }
  const last = x && x.last;
  html += `<div class="card" style="overflow:hidden">
    <div class="att"><span class="orb" style="background:var(--yellow)">${I.trend}</span><div class="stack"><span style="font-size:13px;font-weight:600;color:var(--ink2)">Giá thị trường hiện tại</span><span class="meta wrap">${mk ? mkNote : 'Chưa có dữ liệu cho hạng này'}${conf ? ' · ' + conf : ''}</span></div>
      <div class="right"><span class="money" style="font-size:22px">${vnd(mk)}</span>${g === 'raw' && chg != null ? `<span class="${chg >= 0 ? 'up-t' : 'down-t'}" style="font-size:12px;font-weight:800">${pct(chg)} hôm nay</span>` : ''}</div></div>
    <div class="att"><span class="orb" style="background:var(--water)"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" aria-hidden="true"><path d="M12 7v5l3 2"/><circle cx="12" cy="12" r="8"/></svg></span><div class="stack"><span style="font-size:13px;font-weight:600;color:var(--ink2)">Giao dịch gần nhất</span><span class="meta">${last ? `eBay · ${dateVN(last[0])} · ${daysAgo(last[0])}` : 'Chưa có dữ liệu giao dịch'}</span></div>
      <div class="right"><span class="money" style="font-size:20px">${last ? vnd(usd2vnd(last[1])) : '—'}</span>${last && mk ? `<span style="font-size:12px;font-weight:700;color:var(--ink2)">${gapText(usd2vnd(last[1]), mk)}</span>` : ''}</div></div>
  </div>`;
  if (!pc && it.k === 'card') html += '<p class="note">Sản phẩm này chưa nằm trong nhóm được đọc giá PSA và giao dịch gần nhất. Thêm mã ở cuối trang vào file config/tracked.txt để theo dõi.</p>';

  if (it.k === 'box') {
    const ms = D.msrp[`${lang}:${id}`];
    const msV = ms ? (ms.cur === 'VND' ? ms.price : ms.price * (fx()[ms.cur] || 1)) : null;
    const lastV = last ? usd2vnd(last[1]) : null;
    const max = Math.max(msV || 0, lastV || 0, marketV || 0) || 1;
    const barRow = (label, v, color, note) => `<div style="display:flex;flex-direction:column;gap:5px"><div style="display:flex;justify-content:space-between;font-size:14px;font-weight:600"><span>${label}</span><span class="money" style="font-size:17px">${vnd(v)}</span></div><div class="barbox"><div style="width:${v ? Math.max(4, v / max * 100) : 0}%;background:${color}"></div></div><span class="note">${note}</span></div>`;
    html += `<div class="card pad" style="display:flex;flex-direction:column;gap:12px"><span class="h2">So sánh 3 mức giá</span>
      ${barRow('Giá phát hành', msV, '#C9CED8', ms ? `${ms.cur === 'JPY' ? '¥' + ms.price.toLocaleString('vi-VN') : ms.cur === 'USD' ? '$' + ms.price : ''} niêm yết, quy đổi theo tỷ giá hôm nay` : 'Chưa có giá phát hành (thêm vào config/msrp.json)')}
      ${barRow('Giao dịch gần nhất', lastV, 'var(--water)', last ? `eBay · ${daysAgo(last[0])}` : 'Chưa có dữ liệu giao dịch')}
      ${barRow('Giá thị trường hiện tại', marketV, 'var(--red)', 'TCGplayer, cập nhật mỗi ngày')}
      ${msV ? `<div style="background:#E3F3E5;border:2px solid var(--navy);border-radius:10px;padding:10px"><span style="font-size:12px;font-weight:600">So với giá phát hành</span><div class="money ${marketV >= msV ? 'up-t' : 'down-t'}" style="font-size:22px">${pct((marketV - msV) / msV * 100)}</div><span class="note">gấp ${(marketV / msV).toFixed(1).replace('.', ',')} lần</span></div>` : ''}</div>`;
  }

  // Giá bán
  const vn = offersFor(lang, id, 'vn');
  const jp = offersFor(lang, id, 'jp');
  const best = vn[0];
  const di = best ? dealInfo(best.vnd, marketV) : null;
  html += `<div class="card" style="overflow:hidden">
    <div class="att"><span class="orb" style="background:var(--grass)"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" aria-hidden="true"><path d="M3 9l9-6 9 6v11H3z"/><path d="M9 20v-6h6v6"/></svg></span>
      <div class="stack"><span style="font-size:13px;font-weight:600;color:var(--ink2)">Thấp nhất tại VN${it.k === 'card' ? ' (bản Raw)' : ''}</span>
      ${best ? `<span class="meta">${esc(shopName(best.shop))} · ${best.kind === 'web' ? 'web' : 'nhập tay'} · ${daysAgo(best.when)}</span><div style="display:flex;gap:4px;flex-wrap:wrap">${best.kind === 'event' ? `<span class="tag event">Sự kiện${best.end ? ' đến ' + dateVN(best.end).slice(0, 5) : ''}</span>` : ''}<span class="tag ${di.good ? 'deal' : 'bad'}">${di.good ? '★ Deal tốt · ' : ''}${di.text}</span></div>` : '<span class="meta wrap">Chưa có shop đã duyệt nào bán sản phẩm này</span>'}</div>
      <div class="right"><span class="money" style="font-size:19px">${best ? vnd(best.vnd) : '—'}</span>${best && best.url ? `<a href="${esc(best.url)}" target="_blank" rel="noopener" style="font-size:13px;font-weight:700;color:var(--link)">Mở link ›</a>` : ''}</div></div>
    ${vn.length > 1 ? `<details style="padding:0 14px 12px"><summary style="font-size:13px;font-weight:700;color:var(--link);min-height:40px;display:flex;align-items:center">Xem giá ở ${vn.length} nơi bán</summary>${vn.map((o) => `<div style="display:flex;justify-content:space-between;gap:8px;padding:8px 0;border-top:1px solid var(--dash);font-size:14px"><span>${esc(shopName(o.shop))}${o.kind === 'event' ? ' · sự kiện' : ''}</span><span style="display:flex;gap:10px"><b>${vnd(o.vnd)}</b>${o.url ? `<a href="${esc(o.url)}" target="_blank" rel="noopener" style="color:var(--link);font-weight:700">Mở</a>` : ''}</span></div>`).join('')}</details>` : ''}
    ${bulkOffers(lang, id).map((o) => `<div class="att"><span class="orb" style="background:var(--navy)"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" aria-hidden="true"><path d="M3 7l9-4 9 4v10l-9 4-9-4z"/><path d="M3 7l9 4 9-4M12 11v10"/></svg></span><div class="stack"><span style="font-size:13px;font-weight:600;color:var(--ink2)">Mua nguyên lô ${o.qty} hộp</span><span class="meta wrap">${esc(shopName(o.shop))} · cả lô ${vnd(o.total)} · ${daysAgo(o.at)}</span><span class="note">Giá đã chia ra 1 hộp để so cho đúng</span></div><div class="right"><span class="money" style="font-size:17px">${vnd(o.vnd)}<small style="font-size:11px">/hộp</small></span>${o.url ? `<a href="${esc(o.url)}" target="_blank" rel="noopener" style="font-size:13px;font-weight:700;color:var(--link)">Mở link ›</a>` : ''}</div></div>`).join('')}
    ${jp.length ? `<div class="att"><span class="orb" style="background:#fff"><span style="width:14px;height:14px;border-radius:99px;background:var(--red)"></span></span><div class="stack"><span style="font-size:13px;font-weight:600;color:var(--ink2)">Giá bán lẻ tại Nhật (${esc(shopName(jp[0].shop))})</span><span class="meta">${jp[0].cur === 'JPY' ? '¥' + Number(jp[0].orig).toLocaleString('vi-VN') + ' · ' : ''}chưa gồm ship về VN</span></div><div class="right"><span class="money" style="font-size:19px">${vnd(jp[0].vnd)}</span><a href="${esc(jp[0].url)}" target="_blank" rel="noopener" style="font-size:13px;font-weight:700;color:var(--link)">Mở link ›</a></div></div>` : ''}
  </div>`;

  // Biểu đồ
  UI._h = h;
  html += `<div class="card pad" id="pchart" style="display:flex;flex-direction:column;gap:8px">${chartCard(h)}</div>`;

  // Giao dịch gần đây
  if (x && x.sales && x.sales.length) {
    html += `<div class="card pad"><span class="h2">Giao dịch gần đây</span>${x.sales.slice(0, 6).map(([d, p]) => `<div style="display:flex;justify-content:space-between;padding:9px 0;border-top:2px dashed var(--dash);font-size:14px"><span>${dateVN(d)}</span><b>${vnd(usd2vnd(p))}</b></div>`).join('')}</div>`;
  }
  html += `<p class="note">Mã sản phẩm: <b>${lang}:${id}</b>${pc && pc.url ? ` · <a href="${esc(pc.url)}" target="_blank" rel="noopener" style="color:var(--link)">PriceCharting</a>` : ''} · <a href="https://www.tcgplayer.com/product/${id}" target="_blank" rel="noopener" style="color:var(--link)">TCGplayer</a></p>`;
  fill('main', html);
}
const gapText = (v, m) => { const p = Math.round((v / m - 1) * 1000) / 10; return p === 0 ? 'bằng giá thị trường' : `${p > 0 ? 'cao' : 'thấp'} hơn TT ${Math.abs(p).toString().replace('.', ',')}%`; };
const RANGES = [[7, '7N'], [30, '1T'], [90, '3T'], [180, '6T'], [365, '1N']];
function chartCard(h) {
  const n = Math.min(UI.range, h.d.length);
  const p = h.p.slice(-n), d = h.d.slice(-n);
  const vals = p.filter((x) => x != null);
  const ch = vals.length >= 2 ? (vals[vals.length - 1] - vals[0]) / vals[0] * 100 : null;
  const avail = RANGES.filter(([r], i) => i === 0 || h.d.length > RANGES[i - 1][0]);
  return `<div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px"><span class="h2">Hành trình giá</span>${ch != null ? `<span class="${ch >= 0 ? 'up-t' : 'down-t'}" style="font-size:13px;font-weight:800">${pct(ch)} trong ${n} ngày</span>` : ''}</div>
    ${avail.length > 1 ? `<div class="seg" style="grid-template-columns:repeat(${avail.length},1fr)" role="group" aria-label="Chọn khoảng thời gian">${avail.map(([r, l]) => `<button class="${UI.range === r ? 'on' : ''}" style="min-height:36px" data-act="range" data-v="${r}">${l}</button>`).join('')}</div>` : ''}
    ${chart(p)}
    ${d.length ? `<div style="display:flex;justify-content:space-between" class="note"><span>${dateVN(d[0])}</span><span>${dateVN(d[d.length - 1])}</span></div>` : ''}
    <span class="note">Giá thị trường TCGplayer (lịch sử từ kho lưu trữ TCGCSV), quy ra VND theo tỷ giá hôm nay.</span>`;
}
function chart(p) {
  const pts = p.map((v, i) => [i, v]).filter((x) => x[1] != null);
  if (pts.length < 2) return '<div class="note">Cần thêm vài ngày dữ liệu để vẽ biểu đồ.</div>';
  const W = 320, H = 90, n = p.length - 1 || 1;
  const vs = pts.map((x) => x[1]);
  const lo = Math.min(...vs), hi = Math.max(...vs), span = hi - lo || 1;
  const line = pts.map(([i, v]) => `${(i / n * W).toFixed(1)},${(H - 6 - (v - lo) / span * (H - 12)).toFixed(1)}`).join(' ');
  return `<svg width="100%" viewBox="0 0 ${W} ${H}" role="img" aria-label="Biểu đồ giá"><path d="M0 ${H - 1}H${W}M0 ${H / 2}H${W}" stroke="#EFE6D2" stroke-width="2"/><polyline points="${line}" fill="none" stroke="#D63A2F" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/></svg>
  <div style="display:flex;justify-content:space-between" class="note"><span>thấp nhất ${vnd(usd2vnd(lo))}</span><span>cao nhất ${vnd(usd2vnd(hi))}</span></div>`;
}

/* ------------------------------------------------------------ màn: Xem ảnh lớn (chụm 2 ngón để phóng to) */
function viewImage(lang, id) {
  render(`<div class="viewer"><div class="bar" style="background:transparent;border:0"><a class="iconbtn" href="#/item/${lang}/${id}" aria-label="Đóng" data-back>${I.close}</a><h1 class="center" style="font-size:15px">Chụm 2 ngón để phóng to</h1><a class="iconbtn" href="${IMG(id, true)}" target="_blank" rel="noopener" aria-label="Mở ảnh gốc"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg></a></div>
    <div class="stage" id="stage"><div class="frame"><img id="zimg" alt="" src="${IMG(id, true)}" onerror="if(this.dataset.f){this.replaceWith(Object.assign(document.createElement('div'),{textContent:'Không tải được ảnh',style:'padding:40px 20px;color:#1E2A4A'}))}else{this.dataset.f=1;this.src='${IMG(id)}'}"></div></div>
    <p class="note" style="color:#C9D1E6;text-align:center;padding:0 16px 20px">Ảnh: TCGplayer</p></div>`);
  const img = document.getElementById('zimg');
  const stage = document.getElementById('stage');
  let sc = 1, tx = 0, ty = 0, pts = new Map(), startDist = 0, startSc = 1, lastTap = 0, last = null;
  const apply = () => { img.style.transform = `translate(${tx}px,${ty}px) scale(${sc})`; };
  stage.addEventListener('pointerdown', (e) => {
    stage.setPointerCapture(e.pointerId);
    pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (pts.size === 2) { const [a, b] = [...pts.values()]; startDist = Math.hypot(a[0] - b[0], a[1] - b[1]); startSc = sc; }
    last = [e.clientX, e.clientY];
    const now = Date.now();
    if (now - lastTap < 300) { sc = sc > 1 ? 1 : 2.5; tx = ty = 0; apply(); }
    lastTap = now;
  });
  stage.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (pts.size === 2) {
      const [a, b] = [...pts.values()];
      sc = Math.min(5, Math.max(1, startSc * Math.hypot(a[0] - b[0], a[1] - b[1]) / startDist));
    } else if (sc > 1 && last) {
      tx += e.clientX - last[0]; ty += e.clientY - last[1];
    }
    last = [e.clientX, e.clientY];
    if (sc === 1) { tx = 0; ty = 0; }
    apply();
  });
  const up = (e) => { pts.delete(e.pointerId); last = null; };
  stage.addEventListener('pointerup', up);
  stage.addEventListener('pointercancel', up);
}

/* ------------------------------------------------------------ màn: Danh sách theo dõi */
async function viewLists() {
  const l = LISTS[UI.listTab] || LISTS[0];
  render(`<div class="hero">${heroHead('Danh sách của tôi', `${LISTS.length} danh sách`, `<button class="btn-out" style="background:var(--yellow)" data-act="newlist">+ Danh sách</button>`)}
    <div class="chips">${LISTS.map((x, i) => `<button class="chip ${i === UI.listTab ? 'on' : ''}" data-act="listtab" data-v="${i}">${esc(x.name)}</button>`).join('')}</div></div>
    <div class="scroll" id="main">${loading()}</div>${nav('lists')}`);
  if (!l) return fill('main', '<div class="empty">Chưa có danh sách nào. Bấm “+ Danh sách” để tạo.</div>');
  const langs = [...new Set(l.items.map((x) => x.lang))];
  await need('meta', 'movers', 'psa', 'msrp', ...langs);
  let total = 0, totalPrev = 0;
  const rows = [];
  for (const x of l.items) {
    const it = item(x.lang, x.id);
    if (!it) { rows.push(`<div class="card row"><div class="stack"><span class="name">${esc(x.name || x.lang + ':' + x.id)}</span><span class="meta">Không còn trong dữ liệu giá</span></div><button class="btn-out" data-act="rmitem" data-lang="${x.lang}" data-id="${x.id}">Bỏ</button></div>`); continue; }
    const h = await hist(x.lang, x.id);
    const v = h.p.filter((q) => q != null);
    const chg = v.length >= 2 ? (v[v.length - 1] - v[v.length - 2]) / v[v.length - 2] * 100 : null;
    total += it.m; totalPrev += v.length >= 2 ? v[v.length - 2] : it.m;
    const pc = D.psa[`${x.lang}:${x.id}`];
    const last = pc && pc.x && pc.x.raw && pc.x.raw.last;
    const ms = D.msrp[`${x.lang}:${x.id}`];
    const msV = ms ? (ms.cur === 'VND' ? ms.price : ms.price * (fx()[ms.cur] || 1)) : null;
    rows.push(`<div class="card pad" style="display:flex;flex-direction:column;gap:10px;padding:12px">
      <div style="display:flex;gap:12px;align-items:center"><a href="#/item/${x.lang}/${x.id}" style="display:flex;gap:12px;align-items:center;flex:1;min-width:0">${thumb(it)}<div class="stack"><span class="name">${esc(it.n)}</span><span class="meta">${x.lang.toUpperCase()} · ${it.k === 'box' ? 'Box' : esc(rareShort(it.r))} · ${esc(it.s)}</span></div></a>
      ${chg != null ? `<span class="pill ${chg >= 0 ? 'up' : 'down'}">${pct(chg)}</span>` : ''}<button class="iconbtn" style="width:36px;height:36px" data-act="rmitem" data-lang="${x.lang}" data-id="${x.id}" aria-label="Bỏ khỏi danh sách">${I.close}</button></div>
      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;background:var(--cream);border-radius:10px;padding:8px 10px">
        <div class="stack"><span class="meta">Phát hành</span><b style="font-size:13px">${msV ? vnd(msV) : '—'}</b></div>
        <div class="stack"><span class="meta">GD gần nhất</span><b style="font-size:13px">${last ? vnd(usd2vnd(last[1])) : '—'}</b></div>
        <div class="stack"><span class="meta">Thị trường</span><b style="font-size:13px;color:var(--red)">${vnd(usd2vnd(it.m))}</b></div></div></div>`);
  }
  const tc = totalPrev ? (total - totalPrev) / totalPrev * 100 : 0;
  fill('main', `<div style="display:flex;justify-content:space-between;align-items:center;background:var(--navy);color:#fff;border-radius:14px;padding:12px 14px;box-shadow:0 3px 0 var(--navy-dark)">
      <div><div style="font-size:12px;color:#C9D1E6">Tổng giá thị trường</div><div class="money" style="font-size:24px;color:var(--yellow)">${vnd(usd2vnd(total))}</div></div>
      <div style="text-align:right"><div style="font-size:12px;color:#C9D1E6">Hôm nay</div><div class="money" style="font-size:20px;color:${tc >= 0 ? '#7BE0A0' : '#FF9C8F'}">${l.items.length ? pct(tc) : '—'}</div></div></div>
    ${rows.join('') || '<div class="empty">Danh sách đang trống.<br>Mở một sản phẩm rồi bấm ngôi sao ở góc trên để thêm vào đây, hoặc dùng mục Tìm kiếm.</div>'}
    <div style="display:flex;gap:8px"><button class="btn-out" data-act="renamelist">Đổi tên danh sách</button><button class="btn-out" style="color:var(--down);border-color:var(--down)" data-act="dellist">Xóa danh sách</button></div>`);
}

/* ------------------------------------------------------------ màn: Săn deal */
async function viewDeals() {
  render(`<div class="hero">${heroHead('Săn deal tại VN', 'Đang tải…', `<a class="iconbtn boxed" href="#/settings" aria-label="Cài đặt">${I.gear}</a>`)}
    <div class="chips">${[['all', 'Tất cả'], ['deal', '★ Deal tốt'], ['event', 'Sự kiện']].map(([k, l]) => `<button class="chip ${UI.dealTab === k ? 'on' : ''}" data-act="dealtab" data-v="${k}">${l}</button>`).join('')}</div></div>
    <div class="scroll" id="main">${loading()}</div><div class="footer"><a class="btn-main" href="#/share">+ Thêm giá từ Facebook</a></div>${nav('deals')}`);
  await need('meta', 'shops', 'jp', 'en');
  const vnShops = allShops().filter((s) => (s.group || 'vn') === 'vn' && shopOn(s.id));
  setHTML('.hero .sub', `${vnShops.length} shop VN đang bật · cập nhật ${dateVN(D.meta.date)}`);
  const offers = [];
  for (const [key, list] of Object.entries(D.shops.prices || {})) {
    const [lang, id] = key.split(':');
    for (const o of list) if ((o.group || 'vn') === 'vn' && o.stock && shopOn(o.shop)) offers.push({ lang, id: Number(id), shop: o.shop, vnd: o.vnd, url: o.url, kind: 'web', when: o.at, qty: o.qty, total: o.total });
  }
  for (const m of MANUAL) if (manualValid(m)) offers.push({ lang: m.lang, id: m.pid, shop: m.shop, vnd: m.price, url: m.url, kind: m.type, end: m.end, when: new Date(m.at).toISOString(), mid: m.id });
  const rows = [];
  for (const o of offers) {
    const it = item(o.lang, o.id);
    if (!it) continue;
    const d = dealInfo(o.vnd, usd2vnd(it.m));
    rows.push({ o, it, d });
  }
  rows.sort((a, b) => (b.d.good - a.d.good) || ((a.d.r || 9) - (b.d.r || 9)));
  const shown = rows.filter((r) => UI.dealTab === 'all' || (UI.dealTab === 'deal' && r.d.good) || (UI.dealTab === 'event' && r.o.kind === 'event'));
  fill('main', `<p class="note">★ Deal tốt khi giá VN ≤ giá thị trường × ${String(S.k).replace('.', ',')} (đã tính phí ship và thuế). Đổi hệ số trong Cài đặt.</p>
    ${shown.map(({ o, it, d }) => `<div class="card pad" style="display:flex;flex-direction:column;gap:10px;padding:12px">
      <a href="#/item/${o.lang}/${o.id}" style="display:flex;gap:12px;align-items:flex-start">${thumb(it)}<div class="stack"><span class="name wrap">${esc(it.n)}</span><span class="meta">${o.lang.toUpperCase()} · ${esc(shopName(o.shop))} (${o.kind === 'web' ? 'web' : 'nhập tay'})</span>${o.qty > 1 ? `<span class="tag box">Lô ${o.qty} hộp · cả lô ${vnd(o.total)}</span>` : ''}${o.kind === 'event' ? `<span class="tag event">Sự kiện${o.end ? ' đến ' + dateVN(o.end).slice(0, 5) : ''}</span>` : ''}</div><span class="tag ${d.good ? 'deal' : 'bad'}">${d.good ? '★ Deal tốt' : 'Chưa nên mua'}</span></a>
      <div style="display:flex;align-items:center;gap:10px;background:var(--cream);border-radius:10px;padding:8px 10px"><div style="flex:1;display:flex;gap:12px"><div class="stack" style="flex:0 1 auto"><span class="meta">${o.qty > 1 ? 'Giá VN / 1 hộp' : 'Giá VN'}</span><span class="money" style="font-size:17px">${vnd(o.vnd)}</span></div><div class="stack" style="flex:0 1 auto"><span class="meta">Thị trường</span><span class="money" style="font-size:17px;font-weight:700">${vnd(usd2vnd(it.m))}</span></div></div>${o.url ? `<a class="btn-out" href="${esc(o.url)}" target="_blank" rel="noopener">Mở link</a>` : ''}</div>
      <div style="display:flex;justify-content:space-between;align-items:center"><span style="font-size:12px;font-weight:700" class="${d.good ? 'up-t' : 'down-t'}">${d.text}</span>${o.mid ? `<button class="btn-out" style="min-height:32px;font-size:12px" data-act="delmanual" data-v="${o.mid}">Xóa giá này</button>` : `<span class="meta">${daysAgo(o.when)}</span>`}</div></div>`).join('') || '<div class="empty">Chưa có giá nào ở mục này.<br>Giá từ web shop được quét mỗi sáng. Giá trên Facebook: bấm Chia sẻ bài đăng vào app, hoặc nút bên dưới.</div>'}`);
}

/* ------------------------------------------------------------ màn: Thêm giá từ Facebook */
async function readInbox() {
  try {
    const c = await caches.open('share-inbox');
    const m = await c.match('./inbox-meta');
    if (!m) return null;
    const meta = await m.json();
    let blob = null;
    if (meta.hasImage) { const r = await c.match('./inbox-image'); blob = r ? await r.blob() : null; }
    await c.delete('./inbox-meta'); await c.delete('./inbox-image');
    return { meta, blob };
  } catch (e) { return null; }
}
async function viewShare(query) {
  if (!UI.share || query.includes('shared=1')) {
    UI.share = { pid: null, lang: null, name: '', shop: '', price: '', url: '', type: 'normal', end: '', img: null, chips: [], ocr: '' };
    if (query.includes('shared=1')) {
      const inbox = await readInbox();
      if (inbox) {
        const txt = `${inbox.meta.title} ${inbox.meta.text} ${inbox.meta.url}`;
        const u = txt.match(/https?:\/\/\S+/);
        UI.share.url = u ? u[0] : '';
        UI.share.chips = parsePrices(txt);
        if (inbox.blob) UI.share.img = URL.createObjectURL(inbox.blob);
        UI.share.blob = inbox.blob;
        const link = UI.share.url.toLowerCase();
        const fb = allShops().find((s) => s.url && link && link.includes(s.url.toLowerCase().replace(/^https?:\/\/(www\.|m\.)?/, '').replace(/\/$/, '')));
        if (fb) UI.share.shop = fb.id;
      }
    }
  }
  const sh = UI.share;
  await need('meta', 'shops', 'jp', 'en');
  const vnShops = allShops().filter((s) => (s.group || 'vn') === 'vn');
  if (!sh.shop) sh.shop = (vnShops.find((s) => s.type === 'facebook' || s.type === 'manual') || vnShops[0] || {}).id || '';
  const it = sh.pid ? item(sh.lang, sh.pid) : null;
  const priceNum = toNumber(sh.price);
  const d = it && priceNum ? dealInfo(priceNum, usd2vnd(it.m)) : null;
  render(`${bar('Thêm giá từ Facebook', '#/deals')}<div class="scroll" id="main">
    <div class="card pad" style="display:flex;gap:12px;align-items:flex-start;padding:12px">
      <label class="thumb card" style="width:64px;height:88px;cursor:pointer" aria-label="Chọn ảnh chụp màn hình">${sh.img ? `<img src="${sh.img}" alt="Ảnh chụp">` : 'Ảnh chụp'}<input type="file" accept="image/*" data-act="pickimg" hidden></label>
      <div class="stack">${sh.url ? '<span class="tag ok">Đã nhận link</span>' : '<span class="meta wrap">Chưa có link. Dán link bài đăng ở ô bên dưới.</span>'}
        <span class="meta wrap" style="word-break:break-all">${esc(sh.url)}</span>
        ${sh.img ? `<button class="btn-out" style="align-self:flex-start;min-height:34px" data-act="ocr">${sh.ocr === 'run' ? 'Đang đọc giá trên ảnh…' : 'Đọc giá trên ảnh'}</button>` : '<span class="note">Chạm ô ảnh để chọn ảnh chụp màn hình, app sẽ tự đọc giá.</span>'}
        ${sh.chips.length ? `<span class="note">Giá tìm thấy, chạm để chọn:</span><div class="chips">${sh.chips.map((c) => `<button class="chip" data-act="usechip" data-v="${c}">${vnd(c)}</button>`).join('')}</div>` : (sh.ocr === 'none' ? '<span class="note">Không đọc được giá trên ảnh, anh nhập tay nhé.</span>' : '')}
      </div></div>
    <div class="field"><label for="f-q">Sản phẩm</label>
      ${it ? `<div class="card row" style="box-shadow:none">${thumb(it)}<div class="stack"><span class="name wrap">${esc(it.n)}</span><span class="meta">${sh.lang.toUpperCase()} · ${esc(it.s)} ${esc(it.num || '')}</span></div><button class="btn-out" data-act="clearpid">Đổi</button></div>`
        : `<input id="f-q" class="input" placeholder="Gõ tên thẻ hoặc box, ví dụ: storm emeralda box" value="${esc(sh.name)}" data-act="shareq" autocomplete="off"><div class="card suggest" id="sugg" style="box-shadow:none;overflow:hidden"></div>`}</div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
      <div class="field"><label for="f-shop">Shop</label><select id="f-shop" class="input" data-act="shopsel" style="padding:0 10px">${vnShops.map((s) => `<option value="${s.id}" ${s.id === sh.shop ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></div>
      <div class="field"><label for="f-price">Giá (₫)</label><input id="f-price" class="input" inputmode="numeric" value="${esc(sh.price)}" placeholder="2.050.000" data-act="price"></div></div>
    <div class="field"><label for="f-url">Link bài đăng</label><input id="f-url" class="input" value="${esc(sh.url)}" placeholder="https://facebook.com/…" data-act="url"></div>
    <div class="field"><span class="lbl">Loại giá</span><div class="seg" style="grid-template-columns:1fr 1fr"><button class="${sh.type === 'normal' ? 'on' : ''}" data-act="ptype" data-v="normal">Giá thường</button><button class="${sh.type === 'event' ? 'on' : ''}" data-act="ptype" data-v="event">Giá sự kiện</button></div></div>
    ${sh.type === 'event' ? `<div class="field"><label for="f-end">Sự kiện kết thúc ngày</label><input id="f-end" type="date" class="input" value="${esc(sh.end)}" data-act="end"><span class="note">Sau ngày này giá tự ẩn và không còn tính là giá thấp nhất.</span></div>` : ''}
    <div id="share-prev">${sharePreview(it, d)}</div>
  </div><div class="footer"><button class="btn-main" data-act="savemanual">Lưu giá</button></div>`);
  if (sh.blob && !sh.ocr) runOCR();
}
function sharePreview(it, d) {
  return d ? `<div class="card pad" style="display:flex;justify-content:space-between;align-items:center;gap:10px;box-shadow:none"><div class="stack"><span class="meta">So với giá thị trường ${vnd(usd2vnd(it.m))}</span><b>${d.text}</b></div><span class="tag ${d.good ? 'deal' : 'bad'}">${d.good ? '★ Deal tốt' : 'Chưa nên mua'}</span></div>` : '';
}
function refreshSharePreview() {
  const sh = UI.share; const box = document.getElementById('share-prev');
  if (!sh || !box) return;
  const it = sh.pid ? item(sh.lang, sh.pid) : null; const n = toNumber(sh.price);
  box.innerHTML = sharePreview(it, it && n ? dealInfo(n, usd2vnd(it.m)) : null);
}
function parsePrices(text) {
  const t = (text || '').toLowerCase().replace(/\s+/g, ' ');
  const found = [];
  const push = (v) => { v = Math.round(v); if (v >= 20000 && v <= 2e9 && !found.includes(v)) found.push(v); };
  for (const m of t.matchAll(/(\d+(?:[.,]\d+)?)\s*(?:tr|triệu|trieu|m)\s*(\d{1,3})?(?![\d])/g)) {
    const base = parseFloat(m[1].replace(',', '.'));
    const tail = m[2] ? parseFloat('0.' + m[2].padEnd(3, '0')) : 0;
    push((base + tail) * 1e6);
  }
  for (const m of t.matchAll(/(\d{1,3}(?:[.,\s]\d{3}){1,3})(?!\d)/g)) push(Number(m[1].replace(/[.,\s]/g, '')));
  for (const m of t.matchAll(/(\d+(?:[.,]\d+)?)\s*k\b/g)) push(parseFloat(m[1].replace(',', '.')) * 1000);
  return found.slice(0, 6);
}
function toNumber(s) { const n = Number(String(s || '').replace(/[^\d]/g, '')); return n || null; }
async function runOCR() {
  const sh = UI.share;
  if (!sh || !sh.blob) return;
  sh.ocr = 'run'; route();
  try {
    if (!window.Tesseract) await new Promise((ok, no) => { const s = document.createElement('script'); s.src = OCR_LIB; s.onload = ok; s.onerror = no; document.head.appendChild(s); });
    const r = await window.Tesseract.recognize(sh.blob, 'eng');
    const chips = parsePrices(r.data.text);
    sh.chips = [...new Set([...chips, ...sh.chips])].slice(0, 6);
    sh.ocr = sh.chips.length ? 'done' : 'none';
    if (sh.chips.length && !sh.price) sh.price = sh.chips[0].toLocaleString('vi-VN');
  } catch (e) { sh.ocr = 'none'; toast('Không tải được công cụ đọc ảnh (cần mạng)'); }
  if (location.hash.startsWith('#/share')) route();
}
function suggest(q) {
  const box = document.getElementById('sugg');
  if (!box) return;
  const words = q.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/\s+/).filter(Boolean);
  if (!words.length) { box.innerHTML = ''; return; }
  const res = [];
  for (const lang of ['jp', 'en']) {
    for (const it of D.cat[lang] || []) {
      const hay = (it.n + ' ' + it.s + ' ' + it.num + ' ' + lang).toLowerCase();
      if (words.every((w) => hay.includes(w))) { res.push(it); if (res.length >= 8) break; }
    }
  }
  box.innerHTML = res.map((it) => `<button data-act="pickpid" data-lang="${it.lang}" data-id="${it.id}">${thumb(it)}<span class="stack"><span class="name wrap">${esc(it.n)}</span><span class="meta">${it.lang.toUpperCase()} · ${esc(it.s)} ${esc(it.num || '')} · ${vnd(usd2vnd(it.m))}</span></span></button>`).join('') || '<div class="note" style="padding:10px">Không thấy. Thử gõ ít chữ hơn hoặc tên tiếng Anh.</div>';
}

/* ------------------------------------------------------------ màn: Tìm kiếm */
async function viewSearch() {
  const lang = UI.searchLang || S.lang;
  render(`<div class="hero">${heroHead('Tìm kiếm', 'Tên thẻ, tên box, số thẻ', langSeg(lang, 'slang'))}<input class="input" id="f-search" placeholder="Ví dụ: pikachu ex, storm emeralda" value="${esc(UI.q)}" data-act="search" autocomplete="off" style="border-color:var(--navy)"></div>
    <div class="scroll" id="main">${loading()}</div>${nav('search')}`);
  await need('meta', lang);
  doSearch();
}
function doSearch() {
  const lang = UI.searchLang || S.lang;
  const words = UI.q.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/\s+/).filter(Boolean);
  const all = D.cat[lang] || [];
  const res = [];
  for (const it of all) {
    if (!words.length) { if (res.length < 30) res.push(it); else break; continue; }
    const hay = (it.n + ' ' + it.s + ' ' + it.num + ' ' + it.r).toLowerCase();
    if (words.every((w) => hay.includes(w))) { res.push(it); if (res.length >= 60) break; }
  }
  fill('main', `<p class="note">${words.length ? `${res.length >= 60 ? 'Hơn 60' : res.length} kết quả` : `${all.length.toLocaleString('vi-VN')} sản phẩm · đang hiện 30 sản phẩm giá cao nhất`}</p>` +
    (res.map((it) => `<a class="card rowlink" href="#/item/${lang}/${it.id}">${thumb(it)}<div class="stack"><span class="name">${esc(it.n)}</span><span class="meta">${esc(it.s)}${it.num ? ' · ' + esc(it.num) : ''}</span>${tagOf(it)}</div><span class="money" style="font-size:16px">${vnd(usd2vnd(it.m))}</span></a>`).join('') || '<div class="empty">Không tìm thấy sản phẩm phù hợp.</div>'));
}

/* ------------------------------------------------------------ màn: Cài đặt */
async function viewSettings() {
  render(`${bar('Cài đặt', '#/deals')}<div class="scroll" id="main">${loading()}</div>`);
  await need('meta', 'shops');
  const shops = allShops();
  const group = (g) => shops.filter((s) => (s.group || 'vn') === g).map((s) => `<div class="list-row"><input type="checkbox" class="check" style="margin-left:14px" ${shopOn(s.id) ? 'checked' : ''} data-act="toggleshop" data-v="${s.id}" aria-label="Bật hoặc tắt ${esc(s.name)}">
    <a href="#/shop/${s.id}" style="flex:1;display:flex;align-items:center;gap:8px;min-height:56px;padding:0 14px 0 12px"><span class="stack"><span style="font-size:15px;font-weight:600">${esc(s.name)}</span><span class="meta">${srcLabel(s)}</span></span><span style="font-size:13px;color:var(--link);font-weight:700">Sửa</span></a></div>`).join('');
  const st = (D.meta && D.meta.status) || {};
  fill('main', `<div style="display:flex;justify-content:space-between;align-items:baseline"><span class="h2">Shop tại Việt Nam</span><span class="meta">tính giá thấp nhất VN</span></div>
    <div class="card" style="overflow:hidden">${group('vn')}<a href="#/shop/new" class="list-row" style="padding:0 14px;gap:8px;font-weight:800;color:var(--red);border-top:2px dashed var(--dash)">${I.plus}Thêm cửa hàng</a></div>
    <p class="note">Bỏ tick để tạm ngưng lấy giá từ shop đó. Bấm Sửa để đổi thông tin hoặc xóa shop.</p>
    <div style="display:flex;justify-content:space-between;align-items:baseline"><span class="h2">Tham khảo giá tại Nhật</span><span class="meta">không tính vào giá VN</span></div>
    <div class="card" style="overflow:hidden">${group('jp') || '<div class="note" style="padding:12px">Chưa có shop Nhật nào.</div>'}</div>
    <p class="note">Bật: trang chi tiết hiện dòng “Giá bán lẻ tại Nhật”. Tắt: ẩn dòng đó. Không ảnh hưởng giá VN và nhãn Deal tốt.</p>
    <span class="h2">Quy tắc Deal tốt</span>
    <div class="card pad" style="display:flex;flex-direction:column;gap:10px"><div style="display:flex;justify-content:space-between;align-items:center"><label for="f-k" style="font-size:15px;font-weight:600">Hệ số so với giá thị trường</label><span class="money" id="klabel" style="font-size:20px;background:var(--yellow);border:2px solid var(--navy);border-radius:8px;padding:0 8px">× ${String(S.k).replace('.', ',')}</span></div>
      <input id="f-k" type="range" min="1" max="1.5" step="0.05" value="${S.k}" data-act="k" style="width:100%;accent-color:var(--red)"><span class="note">Giá VN ≤ giá thị trường × hệ số thì được gắn nhãn ★ Deal tốt.</span></div>
    <span class="h2">Giá bán tại Việt Nam</span>
    <div class="card" style="padding:0 14px">
      <div class="list-row" style="justify-content:space-between"><span>Cách lấy giá</span><b style="font-size:14px">Thấp nhất, còn hàng</b></div>
      <label class="list-row" style="justify-content:space-between"><span>Tính giá sự kiện khi còn hạn</span><input type="checkbox" class="check" ${S.includeEvents ? 'checked' : ''} data-act="events"></label>
      <div class="list-row" style="justify-content:space-between"><label for="f-stale">Bỏ giá nhập tay cũ sau</label><select id="f-stale" class="input" style="width:auto;min-height:40px" data-act="stale">${[3, 7, 14, 30].map((n) => `<option value="${n}" ${S.staleDays === n ? 'selected' : ''}>${n} ngày</option>`).join('')}</select></div></div>
    <span class="h2">Dữ liệu và tỷ giá</span>
    <div class="card pad note" style="color:var(--navy)">Cập nhật: <b>${D.meta ? new Date(D.meta.updated).toLocaleString('vi-VN') : '—'}</b><br>1 USD = ${vnd(fx().USD)} · 1 JPY = ${fx().JPY.toFixed(1).replace('.', ',')} ₫<br>
      ${Object.entries(st).map(([k, v]) => `${esc(k)}: ${esc(typeof v === 'object' ? Object.entries(v).map(([a, b]) => a + ' ' + b).join('; ') : v)}`).join('<br>')}</div>
    <p class="note">Danh sách theo dõi, giá nhập tay và cài đặt được lưu ngay trên điện thoại này.</p>`);
}
const srcLabel = (s) => (s.type === 'facebook' || s.type === 'manual' ? 'Facebook, chia sẻ vào app' : s.src === 'custom' ? 'Website, cần thêm vào file cấu hình' : (s.group === 'jp' ? 'Website Nhật, tự động quét' : 'Website, tự động quét'));

/* ------------------------------------------------------------ màn: Thêm / sửa / xóa cửa hàng */
async function viewShop(id) {
  await need('shops');
  const isNew = id === 'new';
  const s = isNew ? { id: '', name: '', type: 'facebook', url: '', group: 'vn', src: 'custom' } : allShops().find((x) => x.id === id);
  if (!s) return render(`${bar('Cửa hàng', '#/settings')}<div class="scroll"><div class="empty">Không tìm thấy cửa hàng.</div></div>`);
  UI.shopEdit = UI.shopEdit && UI.shopEdit.key === id ? UI.shopEdit : { key: id, type: s.type === 'facebook' || s.type === 'manual' ? 'facebook' : 'web', group: s.group || 'vn' };
  const e = UI.shopEdit;
  const cfg = s.src === 'config';
  const nManual = MANUAL.filter((m) => m.shop === s.id).length;
  render(`${bar(isNew ? 'Thêm cửa hàng' : 'Sửa cửa hàng', '#/settings')}<div class="scroll" id="main">
    <div class="field"><label for="f-sn">Tên cửa hàng</label><input id="f-sn" class="input" value="${esc(s.name)}" placeholder="Ví dụ: Shop thẻ ABC"></div>
    <div class="field"><span class="lbl">Cách lấy giá</span><div class="seg" style="grid-template-columns:1fr 1fr"><button class="${e.type === 'web' ? 'on' : ''}" data-act="stype" data-v="web" ${cfg ? 'disabled' : ''}>Website tự quét</button><button class="${e.type === 'facebook' ? 'on' : ''}" data-act="stype" data-v="facebook" ${cfg ? 'disabled' : ''}>Facebook / nhập tay</button></div>
      <span class="note">${e.type === 'web' ? 'Máy quét chạy mỗi sáng đọc được web làm bằng Shopify hoặc WooCommerce (như Wafuu, BulbaShop). Shop web mới cần thêm vào file config/shops.json trên GitHub: bấm “Lưu” rồi “Sao chép cấu hình”.' : 'App không tự đọc được Facebook. Dùng nút Chia sẻ của Facebook để gửi bài đăng giá vào app.'}</span></div>
    <div class="field"><label for="f-su">${e.type === 'web' ? 'Địa chỉ website' : 'Link trang Facebook'}</label><input id="f-su" class="input" value="${esc(s.url)}" placeholder="https://" ${cfg ? 'disabled' : ''}></div>
    <div class="field"><span class="lbl">Nhóm</span><div class="seg" style="grid-template-columns:1fr 1fr"><button class="${e.group === 'vn' ? 'on' : ''}" data-act="sgroup" data-v="vn" ${cfg ? 'disabled' : ''}>Shop tại VN</button><button class="${e.group === 'jp' ? 'on' : ''}" data-act="sgroup" data-v="jp" ${cfg ? 'disabled' : ''}>Tham khảo Nhật</button></div>
      <span class="note">${e.group === 'vn' ? 'Giá của shop được tính vào “Giá thấp nhất tại VN” và nhãn Deal tốt.' : 'Giá chỉ hiện làm mốc tham khảo, không tính vào giá VN.'}</span></div>
    ${cfg ? '<p class="note">Shop này nằm trong file cấu hình của máy quét, nên chỉ đổi được tên hiển thị và bật/tắt ở đây.</p>' : ''}
    ${!isNew ? `<button class="btn-danger" data-act="askdelshop" data-v="${s.id}">Xóa cửa hàng này</button><span class="note">${nManual ? `Đã lưu ${nManual} giá nhập tay từ shop này. Xóa shop sẽ xóa luôn các giá đó.` : 'Shop này chưa có giá nhập tay.'}</span>` : ''}
    ${s.src === 'custom' && e.type === 'web' && !isNew ? '<button class="btn-out" data-act="copycfg" data-v="' + s.id + '">Sao chép cấu hình cho máy quét</button>' : ''}
  </div><div class="footer"><button class="btn-main" data-act="saveshop" data-v="${esc(id)}">${isNew ? 'Thêm cửa hàng' : 'Lưu thay đổi'}</button></div>`);
}

/* ------------------------------------------------------------ hộp thoại */
function sheet(html, dialog) {
  const root = document.getElementById('sheet-root');
  root.innerHTML = `<div class="sheet-bg ${dialog ? 'dialog-bg' : ''}" data-act="closesheet"><div class="${dialog ? 'dialog' : 'sheet'}" role="dialog" aria-modal="true">${html}</div></div>`;
}
const closeSheet = () => { document.getElementById('sheet-root').innerHTML = ''; };
function confirmBox(title, body, okLabel, onOk) {
  sheet(`<span class="money" style="font-size:22px">${esc(title)}</span><span class="note" style="font-size:14px">${esc(body)}</span><div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:6px"><button class="btn-out" style="min-height:46px" data-act="closesheet">Hủy</button><button class="btn-out" style="min-height:46px;background:var(--down);color:#fff" id="okbtn">${esc(okLabel)}</button></div>`, true);
  document.getElementById('okbtn').onclick = () => { closeSheet(); onOk(); };
}
function promptBox(title, value, onOk) {
  sheet(`<span class="money" style="font-size:22px">${esc(title)}</span><input class="input" id="pbox" value="${esc(value || '')}"><div style="display:grid;grid-template-columns:1fr 1fr;gap:10px"><button class="btn-out" style="min-height:46px" data-act="closesheet">Hủy</button><button class="btn-out" style="min-height:46px;background:var(--yellow)" id="okbtn">Lưu</button></div>`, true);
  const inp = document.getElementById('pbox'); inp.focus();
  document.getElementById('okbtn').onclick = () => { const v = inp.value.trim(); if (v) { closeSheet(); onOk(v); } };
}
function toast(msg) {
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; document.body.appendChild(t);
  setTimeout(() => t.remove(), 2600);
}

/* ------------------------------------------------------------ xử lý thao tác */
document.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-act]');
  if (!el) return;
  const a = el.dataset.act, v = el.dataset.v;
  const handlers = {
    lang: () => { S.lang = v; saveS(); route(); },
    cat: () => { UI.cat = v; route(); },
    dir: () => { UI.dir = v; route(); },
    grade: () => { UI.grade = v; route(); },
    range: () => { UI.range = Number(v); const el = document.getElementById('pchart'); if (el && UI._h) el.innerHTML = chartCard(UI._h); },
    listtab: () => { UI.listTab = Number(v); route(); },
    dealtab: () => { UI.dealTab = v; route(); },
    slang: () => { UI.searchLang = v; route(); },
    addlist: () => openListSheet(el.dataset.lang, Number(el.dataset.id)),
    togglelist: () => {
      const l = LISTS.find((x) => x.id === v); const lang = el.dataset.lang, id = Number(el.dataset.id);
      const i = l.items.findIndex((x) => x.lang === lang && x.id === id);
      if (i >= 0) l.items.splice(i, 1); else l.items.push({ lang, id, name: (item(lang, id) || {}).n });
      saveLists(); openListSheet(lang, id);
    },
    sheetnewlist: () => promptBox('Tên danh sách mới', '', (name) => { LISTS.push({ id: 'l' + Date.now(), name, items: [] }); saveLists(); openListSheet(el.dataset.lang, Number(el.dataset.id)); }),
    closesheet: () => { if (ev.target === el || el.tagName === 'BUTTON') { closeSheet(); if (location.hash.startsWith('#/item')) route(); } else { return 'skip'; } },
    newlist: () => promptBox('Tên danh sách mới', '', (name) => { LISTS.push({ id: 'l' + Date.now(), name, items: [] }); UI.listTab = LISTS.length - 1; saveLists(); route(); }),
    renamelist: () => { const l = LISTS[UI.listTab]; promptBox('Đổi tên danh sách', l.name, (name) => { l.name = name; saveLists(); route(); }); },
    dellist: () => { const l = LISTS[UI.listTab]; confirmBox(`Xóa “${l.name}”?`, `Danh sách có ${l.items.length} sản phẩm. Giá của sản phẩm vẫn còn trong app, chỉ mất danh sách này.`, 'Xóa', () => { LISTS.splice(UI.listTab, 1); UI.listTab = 0; saveLists(); route(); }); },
    rmitem: () => { const l = LISTS[UI.listTab]; l.items = l.items.filter((x) => !(x.lang === el.dataset.lang && x.id === Number(el.dataset.id))); saveLists(); route(); },
    delmanual: () => confirmBox('Xóa giá này?', 'Giá nhập tay này sẽ bị xóa khỏi app.', 'Xóa', () => { MANUAL = MANUAL.filter((m) => m.id !== v); saveManual(); route(); }),
    ptype: () => { UI.share.type = v; route(); },
    usechip: () => { UI.share.price = Number(v).toLocaleString('vi-VN'); route(); },
    pickpid: () => { UI.share.pid = Number(el.dataset.id); UI.share.lang = el.dataset.lang; route(); },
    clearpid: () => { UI.share.pid = null; route(); },
    ocr: () => runOCR(),
    savemanual: () => {
      const sh = UI.share; const price = toNumber(sh.price);
      if (!sh.pid) return toast('Chọn sản phẩm trước nhé');
      if (!price) return toast('Nhập giá nhé');
      if (sh.type === 'event' && !sh.end) return toast('Chọn ngày kết thúc sự kiện');
      MANUAL.push({ id: 'm' + Date.now(), lang: sh.lang, pid: sh.pid, shop: sh.shop, price, url: sh.url, type: sh.type, end: sh.type === 'event' ? sh.end : '', at: Date.now() });
      saveManual(); UI.share = null; toast('Đã lưu giá'); location.hash = '#/deals';
    },
    toggleshop: () => { S.off[v] = !el.checked; if (!S.off[v]) delete S.off[v]; saveS(); },
    events: () => { S.includeEvents = el.checked; saveS(); },
    stype: () => { UI.shopEdit.type = v; route(); },
    sgroup: () => { UI.shopEdit.group = v; route(); },
    saveshop: () => saveShop(v),
    askdelshop: () => {
      const n = MANUAL.filter((m) => m.shop === v).length;
      confirmBox(`Xóa ${shopName(v)}?`, `${n ? n + ' giá đã lưu từ shop này cũng sẽ bị xóa và không khôi phục được. ' : ''}Nếu chỉ muốn tạm ngưng, hãy bỏ tick thay vì xóa.`, 'Xóa', () => {
        MANUAL = MANUAL.filter((m) => m.shop !== v); saveManual();
        if ((S.custom || []).some((c) => c.id === v)) S.custom = S.custom.filter((c) => c.id !== v); else S.hidden[v] = true;
        saveS(); toast('Đã xóa cửa hàng'); location.hash = '#/settings';
      });
    },
    copycfg: () => {
      const c = (S.custom || []).find((x) => x.id === v);
      const cfg = JSON.stringify({ id: c.id, name: c.name, group: c.group, type: 'auto', url: c.url, search: 'pokemon', currency: c.group === 'jp' ? 'JPY' : 'VND', enabled: true });
      navigator.clipboard.writeText(cfg).then(() => toast('Đã sao chép. Dán vào config/shops.json trên GitHub'), () => promptBox('Sao chép dòng này', cfg, () => {}));
    },
  };
  if (!handlers[a]) return;
  if (a === 'closesheet' && ev.target !== el && el.tagName !== 'BUTTON') return; // chạm vào trong hộp thoại: không đóng
  if (el.tagName !== 'INPUT') ev.preventDefault();
  handlers[a]();
});
document.addEventListener('input', (ev) => {
  const a = ev.target.dataset.act;
  if (a === 'search') { UI.q = ev.target.value; clearTimeout(UI.t); UI.t = setTimeout(doSearch, 200); }
  if (a === 'shareq') { UI.share.name = ev.target.value; clearTimeout(UI.t); UI.t = setTimeout(() => suggest(ev.target.value), 200); }
  if (a === 'price') { UI.share.price = ev.target.value; refreshSharePreview(); }
  if (a === 'url') { UI.share.url = ev.target.value; }
  if (a === 'k') { S.k = Number(ev.target.value); saveS(); const l = document.getElementById('klabel'); if (l) l.textContent = '× ' + String(S.k).replace('.', ','); }
});
document.addEventListener('change', (ev) => {
  const a = ev.target.dataset.act;
  if (a === 'shopsel') UI.share.shop = ev.target.value;
  if (a === 'end') UI.share.end = ev.target.value;
  if (a === 'stale') { S.staleDays = Number(ev.target.value); saveS(); }
  if (a === 'pickimg' && ev.target.files[0]) {
    const f = ev.target.files[0];
    UI.share.blob = f; UI.share.img = URL.createObjectURL(f); UI.share.ocr = '';
    route();
  }
});
function openListSheet(lang, id) {
  sheet(`<span class="money" style="font-size:22px">Thêm vào danh sách</span>${LISTS.map((l) => {
    const on = l.items.some((x) => x.lang === lang && x.id === id);
    return `<button class="card row" style="box-shadow:none;width:100%;text-align:left" data-act="togglelist" data-v="${l.id}" data-lang="${lang}" data-id="${id}"><span class="stack"><b>${esc(l.name)}</b><span class="meta">${l.items.length} sản phẩm</span></span>${I.star(on)}</button>`;
  }).join('')}<button class="btn-out" style="min-height:46px" data-act="sheetnewlist" data-lang="${lang}" data-id="${id}">+ Tạo danh sách mới</button><button class="btn-main" data-act="closesheet">Xong</button>`);
}
function saveShop(key) {
  const name = document.getElementById('f-sn').value.trim();
  const url = (document.getElementById('f-su') || {}).value || '';
  if (!name) return toast('Nhập tên cửa hàng nhé');
  const e = UI.shopEdit;
  const s = allShops().find((x) => x.id === key);
  if (s && s.src === 'config') {
    if (name !== ((D.shops.config.find((c) => c.id === key) || {}).name)) S.rename[key] = name; else delete S.rename[key];
  } else if (s) {
    Object.assign(S.custom.find((c) => c.id === key), { name, url: url.trim(), type: e.type, group: e.group });
  } else {
    S.custom = S.custom || [];
    S.custom.push({ id: 'c' + Date.now(), name, url: url.trim(), type: e.type, group: e.group, enabled: true });
  }
  saveS(); UI.shopEdit = null; toast('Đã lưu'); location.hash = '#/settings';
}

/* ------------------------------------------------------------ điều hướng */
function render(html) { document.getElementById('app').innerHTML = html; }
function fill(id, html) { const el = document.getElementById(id); if (el) el.innerHTML = html; }
function setHTML(sel, html) { const el = document.querySelector(sel); if (el) el.innerHTML = html; }
async function route() {
  const [path, query = ''] = location.hash.replace(/^#/, '').split('?');
  const p = path.split('/').filter(Boolean);
  closeSheet();
  try {
    if (!p.length) return await viewMovers();
    if (p[0] === 'item') return await viewItem(p[1], p[2]);
    if (p[0] === 'img') return viewImage(p[1], p[2]);
    if (p[0] === 'lists') return await viewLists();
    if (p[0] === 'deals') return await viewDeals();
    if (p[0] === 'share') return await viewShare(query);
    if (p[0] === 'search') return await viewSearch();
    if (p[0] === 'settings') return await viewSettings();
    if (p[0] === 'shop') return await viewShop(p[1]);
    return await viewMovers();
  } catch (e) {
    console.error(e);
    render(`${bar('Có lỗi', '#/')}<div class="scroll">${dataError(e)}</div>`);
  }
}
window.addEventListener('hashchange', () => { if (!location.hash.startsWith('#/share')) UI.share = null; route(); });
route();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

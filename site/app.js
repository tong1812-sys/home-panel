'use strict';
const $ = id => document.getElementById(id);
const store = {
  get(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v === null ? d : v; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 空間不足或被停用時照常運作 */ } }
};
const MIN = 60000;
const WEATHER_EVERY = 15 * MIN, FINANCE_EVERY = 5 * MIN, NET_EVERY = MIN;
const WEATHER_STALE = 45 * MIN;
let config = { cities: [], finance: [] };
let cities = [];
const wx = {};          // 每個地區最後一次成功的資料 {at, data}
const wxFail = {};
let finance = store.get('finance', null), financeFail = false;

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
const NS = 'http://www.w3.org/2000/svg';
function sv(tag, attrs, parent) {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (parent) parent.append(e);
  return e;
}
async function getJSON(url) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), 15000);
  try {
    const r = await fetch(url, { signal: c.signal, cache: 'no-store', credentials: 'omit' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
  } finally { clearTimeout(t); }
}

/* ---------- 時間 ---------- */
function zoned(ms, tz, opt) { return new Intl.DateTimeFormat('zh-TW', { timeZone: tz, hourCycle: 'h23', ...opt }).format(new Date(ms)); }
const HOME = Intl.DateTimeFormat().resolvedOptions().timeZone;
const zmd = (ms, tz) => zoned(ms, tz, { month: 'numeric', day: 'numeric' });
function parts(ms, tz = HOME) {
  const [h, m] = zoned(ms, tz, { hour: '2-digit', minute: '2-digit' }).split(':').map(Number);
  const word = h < 5 ? '凌晨' : h < 11 ? '早上' : h < 13 ? '中午' : h < 18 ? '下午' : '晚上';
  return { h, m, word, h12: h % 12 || 12, mm: String(m).padStart(2, '0') };
}
const say = (ms, tz) => { const p = parts(ms, tz); return `${p.word} ${p.h12}:${p.mm}`; };
function stamp(ms) {
  const d = zmd(ms, HOME), now = Date.now();
  return (d === zmd(now, HOME) ? '今天' : d === zmd(now - 24 * 60 * MIN, HOME) ? '昨天' : d) + say(ms);
}
function drawClock() {
  const style = store.get('clock', 'words'), p = parts(Date.now()), c = $('clock');
  const id = style + p.h + ':' + p.m;
  if (c.dataset.id === id) return;
  c.dataset.id = id; c.className = style;
  c.setAttribute('aria-label', `現在時間 ${p.word} ${p.h12} 點 ${p.m} 分`);
  const big = t => el('b', '', t), word = t => el('span', '', t);
  if (style === 'dial') {
    const s = sv('svg', { viewBox: '-50 -50 100 100' });
    sv('circle', { r: 47 }, s);
    for (let i = 0; i < 12; i++) sv('line', { y1: -44, y2: i % 3 ? -39 : -34, transform: `rotate(${i * 30})`, class: i % 3 ? '' : 'main' }, s);
    sv('line', { y1: 6, y2: -23, class: 'hour', transform: `rotate(${p.h12 * 30 + p.m / 2})` }, s);
    sv('line', { y1: 8, y2: -36, class: 'minute', transform: `rotate(${p.m * 6})` }, s);
    c.replaceChildren(s, word(`${p.word} ${p.h12} 點 ${p.m} 分`));
  } else if (style === 'badge') c.replaceChildren(word(p.word), big(`${p.h12}:${p.mm}`));
  else c.replaceChildren(word(p.word), big(p.h12), word('點'), big(p.m), word('分'));
}
function lunar(d) {
  try {
    const f = new Intl.DateTimeFormat('zh-TW-u-ca-chinese', { month: 'long', day: 'numeric' }).formatToParts(d);
    const month = f.find(x => x.type === 'month').value.replace('冬月', '十一月').replace('臘月', '十二月'), day = parseInt(f.find(x => x.type === 'day').value, 10);
    if (!(day >= 1 && day <= 30) || /\d/.test(month)) return '';
    const n = '十一二三四五六七八九';
    return `農曆${month}` + (day === 10 ? '初十' : day === 20 ? '二十' : day === 30 ? '三十' : (day < 10 ? '初' : day < 20 ? '十' : '廿') + n[day % 10]);
  } catch { return ''; }
}
function tick() {
  const n = Date.now(), d = new Date();
  drawClock();
  $('date').textContent = `${d.getMonth() + 1} 月 ${d.getDate()} 日 星期${'日一二三四五六'[d.getDay()]}`;
  $('lunar').textContent = lunar(d);
  document.querySelectorAll('[data-tz]').forEach(e => { e.textContent = '當地' + say(n, e.dataset.tz); });
  applyTheme();
}
function applyTheme() {
  const pick = store.get('theme', 'day'), h = new Date().getHours();
  document.documentElement.classList.toggle('night', pick === 'night' || (pick === 'auto' && (h >= 18 || h < 6)));
  document.querySelectorAll('[data-theme-pick]').forEach(b => b.setAttribute('aria-pressed', b.dataset.themePick === pick));
  document.querySelectorAll('[data-clock-pick]').forEach(b => b.setAttribute('aria-pressed', b.dataset.clockPick === store.get('clock', 'words')));
}

/* ---------- 依實際可用高度縮放（網址列出現或全螢幕都要放得下） ---------- */
function fit() {
  const root = document.documentElement, m = document.querySelector('main'), w = m.clientWidth, h = m.clientHeight;
  if (!w || !h) return;
  if (h > w) { root.classList.remove('wide'); root.style.fontSize = ''; return; }
  const wide = w / h > 2;
  root.classList.toggle('wide', wide);
  let rem = Math.min(w / 64, h / (wide ? 30.3 : 38.4));
  const fin = $('finance');
  const over = () => [...fin.children].some(e => e.getBoundingClientRect().bottom > fin.getBoundingClientRect().bottom + 1) ||
    [...document.querySelectorAll('.quote,.item h2,.city-head,.now')].some(e => e.scrollWidth > e.clientWidth + 1);
  root.style.fontSize = rem + 'px';
  for (let i = 0; i < 12 && over(); i++) root.style.fontSize = (rem *= .97) + 'px';
}

/* ---------- 天氣 ---------- */
const CODES = [[0, '晴', 'sun'], [1, '大致晴朗', 'sun'], [2, '局部多雲', 'part'], [3, '陰', 'cloud'], [48, '有霧', 'fog'], [55, '毛毛雨', 'rain'], [57, '凍毛雨', 'rain'],
  [61, '小雨', 'rain'], [63, '中雨', 'rain'], [65, '大雨', 'rain'], [67, '凍雨', 'rain'], [71, '小雪', 'snow'], [73, '中雪', 'snow'], [75, '大雪', 'snow'], [77, '雪粒', 'snow'],
  [80, '短暫陣雨', 'rain'], [81, '陣雨', 'rain'], [82, '強陣雨', 'rain'], [86, '陣雪', 'snow'], [99, '雷雨', 'storm']];
const code = c => CODES.find(x => c <= x[0]) || [c, '天氣代碼 ' + c, 'cloud'];
const CLOUD = 'M9 24a5 5 0 0 1 .6-9.9A7 7 0 0 1 23 13.4 5.3 5.3 0 0 1 23 24Z';
function icon(kind, night) {
  const s = sv('svg', { viewBox: '0 0 32 32', class: 'icon', 'aria-hidden': 'true' });
  const p = (d, c) => sv('path', { d, class: c || '' }, s);
  if (kind === 'sun' && night) p('M21 20.5A9 9 0 0 1 12 8a9.5 9.5 0 1 0 9 12.5Z', 'sun');
  else if (kind === 'sun') { sv('circle', { cx: 16, cy: 16, r: 5.5, class: 'sun' }, s); p('M16 4v3M16 25v3M4 16h3M25 16h3M7.5 7.5l2.1 2.1M22.4 22.4l2.1 2.1M7.5 24.5l2.1-2.1M22.4 9.6l2.1-2.1', 'sun'); }
  else if (kind === 'part') { p(night ? 'M14 9a5 5 0 0 1-3-5 6 6 0 0 0-5 8' : 'M5.5 13a5 5 0 0 1 8.5-5M9.5 2v1.8M2.5 5.2l1.4 1.2M1.5 12h1.8M16.5 5.2l-1.4 1.2', 'sun'); p(CLOUD); }
  else if (kind === 'fog') p('M5 11h22M8 16h19M5 21h17M10 26h12');
  else {
    sv('path', { d: CLOUD, transform: kind === 'cloud' ? '' : 'translate(0 -4)' }, s);
    if (kind === 'rain') p('M11 24l-1.5 4M17 24l-1.5 4M23 24l-1.5 4', 'wet');
    if (kind === 'snow') p('M10 25v.1M16 25v.1M22 25v.1M13 29v.1M19 29v.1', 'wet');
    if (kind === 'storm') p('M17 21l-4 5h5l-3 5', 'sun');
  }
  return s;
}
const key = c => c.lat.toFixed(3) + ',' + c.lon.toFixed(3);
let wxRetry;
async function loadWeather() {
  clearTimeout(wxRetry);
  await Promise.all(cities.map(async c => {
    const k = key(c);
    try {
      const d = await getJSON(`https://api.open-meteo.com/v1/forecast?latitude=${c.lat}&longitude=${c.lon}` +
        '&current=temperature_2m,weather_code,is_day' +
        '&hourly=precipitation_probability&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max' +
        '&timezone=auto&timeformat=unixtime&forecast_days=4');
      if (!d.current || typeof d.current.temperature_2m !== 'number' || !d.hourly || !d.daily) throw new Error('格式不符');
      wx[k] = { at: Date.now(), data: d };
      wxFail[k] = false;
    } catch { wxFail[k] = true; }
  }));
  store.set('wx', Object.fromEntries(cities.map(key).filter(k => wx[k]).map(k => [k, wx[k]])));
  drawWeather();
  if (cities.some(c => wxFail[key(c)])) wxRetry = setTimeout(loadWeather, 2 * MIN);
}
const deg = v => typeof v === 'number' ? Math.round(v) + '°' : '–';
function drawWeather() {
  const root = $('weather');
  root.classList.toggle('many', cities.length > 2);
  root.classList.toggle('four', cities.length > 3);
  root.replaceChildren(...cities.map(c => {
    const box = el('article', 'city'), k = key(c), w = wx[k];
    const head = el('div', 'city-head');
    head.append(el('h2', '', c.name));
    box.append(head);
    if (!w) {
      box.append(el('div', 'empty ' + (wxFail[k] ? 'warn' : ''), wxFail[k] ? '抓不到天氣資料，會自動重試' : '天氣資料載入中'));
      return box;
    }
    const d = w.data, cur = d.current, tz = d.timezone, now = Date.now();
    if (zoned(now, tz, { day: 'numeric', hour: 'numeric' }) !== zoned(now, HOME, { day: 'numeric', hour: 'numeric' })) {
      const local = el('span', '', '當地' + say(now, tz)); local.dataset.tz = tz;
      head.append(local);
    }

    const info = code(cur.weather_code), nowRow = el('div', 'now');
    head.firstChild.after(el('div', 'desc', info[1]));
    nowRow.append(icon(info[2], !cur.is_day), el('b', '', deg(cur.temperature_2m)));
    box.append(nowRow);

    const today = zmd(now, tz), days = el('div', 'days');
    const left = d.hourly.time.map((t, i) => [t * 1000, d.hourly.precipitation_probability[i]])
      .filter(h => h[0] > now - 60 * MIN && zmd(h[0], tz) === today && typeof h[1] === 'number').map(h => h[1]);
    const from = d.daily.time.findIndex(t => zmd(t * 1000, tz) === today);
    if (from >= 0) ['今天', '明天'].forEach((name, n) => {
      const i = from + n, e = el('div', 'day');
      if (i >= d.daily.time.length) return;
      const rain = n ? d.daily.precipitation_probability_max[i] : (left.length ? Math.max(...left) : null);
      e.append(el('h3', '', name), el('div', 'range', `${deg(d.daily.temperature_2m_min[i])}~${deg(d.daily.temperature_2m_max[i])}`),
        el('div', 'rain' + (rain >= 60 ? ' wetday' : ''), typeof rain === 'number' ? `下雨 ${rain}%` : '下雨 –'));
      days.append(e);
    });
    nowRow.append(days);
    const old = now - w.at > WEATHER_STALE || wxFail[k];
    if (old) { head.querySelectorAll('span').forEach(e => e.remove()); head.append(el('span', 'warn', '更新失敗，舊資料')); }
    return box;
  }));
  drawFoot();
}

/* ---------- 財經（台灣慣例：紅漲綠跌） ---------- */
async function loadFinance() {
  try {
    const d = await getJSON('data/finance.json?t=' + Date.now());
    if (!Array.isArray(d.items)) throw new Error('格式不符');
    finance = d; financeFail = false; store.set('finance', d);
  } catch { financeFail = true; }
  drawFinance();
}
function drawFinance() {
  $('finance').replaceChildren(...config.finance.map(c => {
    const q = finance && finance.items.find(i => i.id === c.id), box = el('article', 'item');
    box.append(el('h2', '', c.name));
    if (!q || typeof q.price !== 'number') { box.append(el('div', 'missing warn', finance || financeFail ? '抓不到資料' : '載入中')); return box; }
    const fmt = v => v.toLocaleString('en-US', { minimumFractionDigits: c.digits, maximumFractionDigits: c.digits });
    const unit = 10 ** -c.digits, diff = Math.round(q.price / unit) - Math.round(q.prev / unit);
    const price = el('div', 'price', fmt(q.price));
    price.append(el('span', 'unit', c.unit));
    const row = el('div', 'quote');
    row.append(price, el('div', 'chg ' + (diff > 0 ? 'up' : diff < 0 ? 'down' : ''), diff ? `${diff > 0 ? '▲ 漲' : '▼ 跌'} ${fmt(Math.abs(diff) * unit)}` : '和前一天一樣'));
    box.firstChild.append(el('span', 'note' + (q.failed ? ' warn' : ''), (q.failed ? '更新失敗，停在' : '') + stamp(q.time)));
    box.append(row);
    return box;
  }));
  drawFoot();
}
function drawFoot() {
  const f = $('foot'), at = cities.map(c => wx[key(c)]).filter(Boolean).map(w => w.at);
  const old = finance ? financeFail || Date.now() - finance.updated > 14 * 60 * MIN : financeFail;
  const s = [];
  const wxOld = at.length && (Date.now() - Math.min(...at) > WEATHER_STALE || cities.some(c => wxFail[key(c)]));
  if (at.length) s.push(el('span', wxOld ? 'warn' : '', wxOld ? `天氣更新失敗，這是${stamp(Math.min(...at))} 的資料` : `天氣：${stamp(Math.min(...at))} 更新`));
  if (finance) s.push(el('span', old ? 'warn' : '', old ? `投資更新失敗，這是${stamp(finance.updated)} 的資料` : `投資：${stamp(finance.updated)} 更新`));
  else if (old) s.push(el('span', 'warn', '抓不到投資資料，會自動重試'));
  if (!wxOld && !old) s.push(el('span', '', '黃金不是銀樓價，匯率和銀行略有不同'));
  f.replaceChildren(...s);
  fit();
}

/* ---------- 網路：量測這台平板到網際網路的連線 ---------- */
const net = store.get('net', { log: [], down: null, lastDown: null });
async function probe() {
  const c = new AbortController(), t = setTimeout(() => c.abort(), 8000), a = performance.now();
  try { await fetch('https://www.gstatic.com/generate_204?' + Date.now(), { mode: 'no-cors', cache: 'no-store', credentials: 'omit', signal: c.signal }); return performance.now() - a; }
  catch { return null; } finally { clearTimeout(t); }
}
async function checkNet() {
  let ms = await probe();
  const second = await probe();             // 第一次含建立連線的時間，第二次才接近真實延遲
  if (second !== null) ms = second;
  const now = Date.now(), was = net.down;
  net.log = net.log.filter(x => now - x[0] < 35 * MIN).concat([[now, ms === null ? null : Math.round(ms)]]).slice(-30);
  if (ms === null) net.down = was || now;
  else if (was) { net.lastDown = [was, now]; net.down = null; loadWeather(); loadFinance(); }
  store.set('net', net);
  drawNet();
}
// 瀏覽器讀不到 Wi-Fi 訊號強度（RSSI），改用最近 5 次實測：延遲中位數與失敗次數
function netGrade() {
  const last = net.log.slice(-5);
  if (last[last.length - 1][1] === null) return 0;
  const good = last.map(x => x[1]).filter(x => x !== null).sort((a, b) => a - b), mid = good[Math.floor(good.length / 2)], fails = last.length - good.length;
  return fails === 0 && mid < 150 ? 3 : fails <= 1 && mid < 400 ? 2 : 1;
}
function drawNet() {
  const last = net.log[net.log.length - 1], s = $('netState');
  if (!last) return;
  const ok = last[1] !== null;
  const g = netGrade();
  const bars = sv('svg', { viewBox: '0 0 30 24', class: 'bars', 'aria-hidden': 'true' });
  [8, 15, 22].forEach((h, i) => sv('rect', { x: 1 + i * 10, y: 23 - h, width: 7, height: h, rx: 1, class: i < g ? 'on' : '' }, bars));
  s.className = 'net-state g' + g;
  s.setAttribute('role', 'img');
  s.setAttribute('aria-label', '網路' + ['斷線', '弱', '尚可', '強'][g]);   // 畫面只留圖示，朗讀功能仍讀得到
  s.replaceChildren(bars, ...(g ? [] : [el('span', '', '網路斷線')]));
  $('netDetail').textContent = net.down ? `從${stamp(net.down)} 開始` : '';
  const bad = net.log.filter(x => x[1] === null).length;
  $('netMore').textContent = `網路：${stamp(last[0])} 檢查，${ok ? `延遲 ${last[1]} 毫秒` : '沒有回應'}。最近 ${net.log.length} 次檢查，失敗 ${bad} 次。` + (net.lastDown ? `上次斷線：${stamp(net.lastDown[0])}。` : '');
}

/* ---------- 設定 ---------- */
function saveCities() { store.set('cities', cities); drawCityList(); drawWeather(); loadWeather(); }
function drawCityList() {
  $('cityList').replaceChildren(...cities.map((c, i) => {
    const li = el('li'), up = el('button', '', '往前'), del = el('button', '', '移除');
    up.disabled = i === 0; del.disabled = cities.length === 1;
    up.onclick = () => { cities.splice(i - 1, 0, cities.splice(i, 1)[0]); saveCities(); };
    del.onclick = () => { cities.splice(i, 1); saveCities(); };
    li.append(el('span', '', c.name), up, del);
    return li;
  }));
}
let places = null;
function pickCity(name, where, lat, lon) {
  const li = el('li'), add = el('button', '', '加入');
  add.disabled = cities.length >= 4;
  add.onclick = () => {
    if (cities.length >= 4) return;
    cities.push({ name, lat, lon });
    $('cityResults').replaceChildren(); $('cityQuery').value = ''; saveCities();
  };
  li.append(el('span', '', where), add);
  return li;
}
async function searchCity() {
  const q = $('cityQuery').value.trim().replace(/台|臺/g, '台'), out = $('cityResults');
  if (!q) return;
  out.replaceChildren(el('li', '', '搜尋中'));
  try {
    places = places || await getJSON('places.json');
    const near = places.filter(p => q.startsWith(p[0]) || p[0].startsWith(q) || p[1].toLowerCase() === q.toLowerCase());
    if (near.length) { out.replaceChildren(...near.map(p => pickCity(p[0], p[0], p[2], p[3]))); return; }
    const d = await getJSON(`https://geocoding-api.open-meteo.com/v1/search?count=5&language=en&name=${encodeURIComponent(q)}`);
    if (!d.results) { out.replaceChildren(el('li', '', '找不到，請改用英文地名，例如 Kobe')); return; }
    out.replaceChildren(...d.results.map(r => pickCity(r.name, [r.name, r.admin1, r.country].filter(Boolean).join('，'), r.latitude, r.longitude)));
  } catch { out.replaceChildren(el('li', 'warn', '搜尋失敗，請檢查網路')); }
}
$('openSettings').onclick = () => { drawCityList(); $('settings').showModal(); };
$('closeSettings').onclick = () => $('settings').close();
$('citySearch').onclick = searchCity;
$('cityQuery').addEventListener('keydown', e => { if (e.key === 'Enter') searchCity(); });
$('reset').onclick = () => { cities = config.cities.slice(); saveCities(); };
$('themeRow').onclick = e => { const p = e.target.dataset.themePick; if (p) { store.set('theme', p); applyTheme(); } };

$('clockRow').onclick = e => { const p = e.target.dataset.clockPick; if (p) { store.set('clock', p); drawClock(); applyTheme(); } };

/* ---------- 全螢幕與保持亮屏 ---------- */
let lock = null;
async function keepAwake() {
  if (!('wakeLock' in navigator) || document.visibilityState !== 'visible' || (lock && !lock.released)) return;
  try { lock = await navigator.wakeLock.request('screen'); } catch { /* 不支援時改用平板的螢幕逾時設定 */ }
}
$('full').onclick = async () => { try { if (document.fullscreenElement) await document.exitFullscreen(); else await document.documentElement.requestFullscreen(); } catch { /* 不支援就維持原狀 */ } keepAwake(); };
document.addEventListener('fullscreenchange', () => { $('full').textContent = document.fullscreenElement ? '離開全螢幕' : '全螢幕'; });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { keepAwake(); tick(); checkNet(); loadWeather(); loadFinance(); nightly(true); } });

/* ---------- 半夜換新版 ----------
   重新載入會退出「設定」裡開的全螢幕，所以只在真的有新版時才做。
   螢幕半夜是關的就改在下次亮起時檢查。先確定抓得到新網頁才重新載入，斷線時維持原畫面，10 分鐘後再試。 */
const versionOf = html => (html.match(/app\.js\?v=([\w.-]+)/) || [])[1];
const myVersion = versionOf(document.currentScript.src);
async function nightly(wake) {
  const d = new Date(), h = d.getHours();
  if ((wake !== true && (h < 3 || h > 4)) || $('settings').open) return;
  const c = new AbortController(), t = setTimeout(() => c.abort(), 15000);
  try {
    const r = await fetch('./', { cache: 'reload', credentials: 'omit', signal: c.signal });
    const v = r.ok ? versionOf(await r.text()) : null, mark = v + ' ' + d.toDateString();
    if (!v || v === myVersion || store.get('reloaded', '') === mark) return;   // 同一版一天最多試一次，避免反覆載入
    store.set('reloaded', mark);
    location.reload();
  } catch { /* 斷線，下次再試 */ } finally { clearTimeout(t); }
}

/* ---------- 啟動 ---------- */
(async () => {
  tick(); setInterval(tick, 1000); keepAwake();
  new ResizeObserver(fit).observe(document.querySelector('main'));
  Object.assign(wx, store.get('wx', {}));
  try { config = await getJSON('config.json'); store.set('config', config); } catch { config = store.get('config', config); }
  cities = store.get('cities', null) || config.cities.slice();
  drawWeather(); drawFinance(); drawNet();
  checkNet(); loadWeather(); loadFinance();
  setInterval(checkNet, NET_EVERY); setInterval(loadWeather, WEATHER_EVERY); setInterval(loadFinance, FINANCE_EVERY); setInterval(nightly, 10 * MIN);
})();

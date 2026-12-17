/* Water monitoring buoys — giao diện (không dùng thư viện ngoài) */
(function () {
  'use strict';

  // ---------------------------------------------------------------- tiện ích
  const $ = (s, r = document) => r.querySelector(s);
  function h(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (k === 'html') e.innerHTML = v; // chỉ dùng cho SVG tự sinh, không bao giờ cho dữ liệu người dùng
      else e.setAttribute(k, v === true ? '' : v);
    }
    for (const c of kids.flat()) if (c != null && c !== false) e.append(c.nodeType ? c : String(c));
    return e;
  }
  const SVGNS = 'http://www.w3.org/2000/svg';
  function s(tag, attrs, text) {
    const e = document.createElementNS(SVGNS, tag);
    for (const [k, v] of Object.entries(attrs || {})) e.setAttribute(k, v);
    if (text != null) e.textContent = text;
    return e;
  }
  const two = n => (n < 10 ? '0' : '') + n;
  function clock(t, withDay) {
    const d = new Date(t * 1000), hm = two(d.getHours()) + ':' + two(d.getMinutes());
    return withDay ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + ', ' + hm : hm;
  }
  function ago(t) {
    const s = Math.max(0, Math.round(Date.now() / 1000 - t));
    if (s < 60) return 'just now';
    if (s < 3600) return Math.floor(s / 60) + ' min ago';
    if (s < 86400) return Math.floor(s / 3600) + ' h ago';
    return Math.floor(s / 86400) + ' days ago';
  }
  function dayName(t) {
    const d = new Date(t * 1000), today = new Date(); today.setHours(0, 0, 0, 0);
    const diff = Math.round((today - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000);
    return diff === 0 ? 'Today' : diff === 1 ? 'Yesterday' : d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  }

  const M = {
    ph: { name: 'pH', unit: '', dec: 2, col: 1 },
    temperature: { name: 'Temperature', unit: '°C', dec: 1, col: 2 },
    turbidity: { name: 'Turbidity', unit: 'NTU', dec: 0, col: 3 },
    do: { name: 'Dissolved oxygen', unit: 'mg/L', dec: 2, col: 4 },
  };
  function fmt(k, v) {
    if (v == null) return '–';
    if (k === 'turbidity' && v >= 3000) return '≥3000';
    return v.toFixed(M[k].dec);
  }
  function judge(k, v, L) {
    if (v == null || !L) return null;
    if (k === 'ph') return v < L.ph_min ? ['alert', 'Too acidic'] : v > L.ph_max ? ['alert', 'Too alkaline'] : ['ok', 'In range'];
    if (k === 'temperature') return v < L.temp_min ? ['alert', 'Too cold'] : v > L.temp_max ? ['alert', 'Too warm'] : ['ok', 'In range'];
    if (k === 'turbidity') return v > L.turb_max ? ['alert', 'Too cloudy'] : ['ok', 'Clear enough'];
    return null;
  }
  const STATUS = { ok: 'Normal', alert: 'Needs attention', offline: 'Offline', nodata: 'No data yet' };
  const EVENT = {
    ph_low: ['pH too low', 'pH back in range'], ph_high: ['pH too high', 'pH back in range'],
    temp_low: ['Water too cold', 'Temperature back in range'], temp_high: ['Water too warm', 'Temperature back in range'],
    turb_high: ['Water too cloudy', 'Turbidity back in range'], offline: ['Stopped sending data', 'Sending data again'],
  };
  const UNIT_OF = { ph_low: 'ph', ph_high: 'ph', temp_low: 'temperature', temp_high: 'temperature', turb_high: 'turbidity' };

  // ---------------------------------------------------------------- phao demo
  // Số liệu phao demo do trình duyệt tự tính từ đồng hồ (cùng công thức cho mọi người xem), máy chủ không ghi gì.
  // Admin chỉ bật/tắt hiển thị (sim_on). Mỗi 5 phút một điểm.
  const DEMO = [
    { id: 'sim-a', name: 'Demo buoy A', location: 'Lake, north shore', ph: 7.4, temp: 27.0, ntu: 30, k: 0 },
    { id: 'sim-b', name: 'Demo buoy B', location: 'Fish pond', ph: 7.0, temp: 28.5, ntu: 65, k: 1 },
  ];
  const DEMO_DEFAULT = DEMO.map(d => ({ name: d.name, location: d.location }));
  function applyDemoNames(names) {  // tên do admin đặt (lưu trên máy chủ), trống thì dùng tên mặc định
    DEMO.forEach((d, i) => { const v = (names || {})[d.id]; d.name = (v && v.name) || DEMO_DEFAULT[i].name; d.location = v ? (v.location || '') : DEMO_DEFAULT[i].location; });
  }
  const DEMO_STEP = 300;
  let demoLimits = null;  // ngưỡng chung lấy từ /api/overview
  const noise = x => { const s = Math.sin(x * 12.9898) * 43758.5453; return s - Math.floor(s); };
  function demoValue(d, t, raw, fast) {
    const f1 = fast ? 1 : 0;  // dao động vài phút chỉ vẽ ở khung 1 giờ (khung dài lấy mẫu 5 phút sẽ bị răng cưa)
    const dt = new Date(t * 1000), hr = dt.getHours() + dt.getMinutes() / 60;
    // chu kỳ ngày + dao động vài phút (sóng, gió) để khung 1 giờ cũng thấy tín hiệu chạy
    const temp = d.temp + 2.2 * Math.sin((hr - 9) / 24 * 2 * Math.PI) + 0.3 * Math.sin(t / 977 + d.k) + f1 * 0.08 * Math.sin(t / 97 + d.k);
    const ph = d.ph + 0.25 * Math.sin((hr - 14) / 24 * 2 * Math.PI) + 0.05 * Math.sin(t / 1300 + d.k) + f1 * 0.03 * Math.sin(t / 131 + 2 * d.k);
    // nhiễu nội suy mượt giữa các mốc 5 phút để đường đi liên tục, không nhảy khi thêm điểm mới
    const u = t / DEMO_STEP + d.k * 7.31, f = u - Math.floor(u), sm = f * f * (3 - 2 * f);
    const nz = noise(Math.floor(u)) * (1 - sm) + noise(Math.floor(u) + 1) * sm;
    const ntu = d.ntu + 10 * Math.sin(t / 5000 + d.k) + (nz - 0.5) * 6 + f1 * 2 * Math.sin(t / 83 + d.k);
    const o2 = 14.652 - 0.41022 * temp + 0.007991 * temp ** 2 - 0.000077774 * temp ** 3;  // oxy bão hoà theo nhiệt độ
    const r2 = (x, n) => raw ? x : Math.round(x * 10 ** n) / 10 ** n;  // raw: số chưa làm tròn cho đồ thị mượt
    return { t, ph: r2(ph, 2), temperature: r2(temp, 2), turbidity: r2(Math.max(0, ntu), 0), do: r2(o2, 2) };
  }
  function demoSeries(d, hours, raw) {
    const st = hours <= 1 ? 10 : DEMO_STEP;  // khung 1 giờ: 10 giây một điểm để thấy đường chạy
    const now = Math.floor(Date.now() / 1000), end = now - now % st, out = [];
    for (let t = end - Math.floor(hours * 3600 / st) * st; t <= end; t += st) out.push(demoValue(d, t, raw, st < DEMO_STEP));
    if (now > end) out.push(demoValue(d, now, raw, st < DEMO_STEP));  // điểm cuối đúng thời điểm hiện tại: đồ thị chạy theo đồng hồ
    return out;
  }
  function demoView(d, spark) {
    const L = demoLimits, rows = demoSeries(d, 24), r = rows[rows.length - 1];
    const bad = r.ph < L.ph_min || r.ph > L.ph_max || r.temperature < L.temp_min || r.temperature > L.temp_max || r.turbidity > L.turb_max;
    const v = { id: d.id, name: d.name, location: d.location, simulated: true, status: bad ? 'alert' : 'ok', last_seen: r.t,
      latest: r, limits: L, custom_limits: false, alerts: [] };
    if (spark) v.spark = Object.fromEntries(['ph', 'temperature', 'turbidity'].map(m => [m, demoSeries(d, 24, true).filter((_, i) => i % 2 === 0).map(x => [x.t, x[m]])]));
    return v;
  }
  async function demoApi(path) {
    const m = path.match(/^\/api\/buoys\/(sim-[a-z])(\/readings)?(?:\?hours=(\d+))?/), d = m && DEMO.find(x => x.id === m[1]);
    if (!d) return null;
    if (!demoLimits) { const o = await api('/api/overview'); if (!o.sim_on) throw new Error('This buoy does not exist.'); }
    if (m[2]) return { rows: demoSeries(d, +(m[3] || 24), true).map(x => [x.t, x.ph, x.temperature, x.turbidity, x.do]) };
    return demoView(d, false);
  }
  function demoCsv(id, hours) {
    const d = DEMO.find(x => x.id === id);
    const lines = ['time,ph,temperature_C,turbidity_NTU,oxygen_mg_L_simulated'].concat(demoSeries(d, hours).map(x =>
      [new Date(x.t * 1000).toISOString().slice(0, 19), x.ph, x.temperature, x.turbidity, x.do].join(',')));
    return URL.createObjectURL(new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv' }));
  }

  // ---------------------------------------------------------------- API
  // Trang đặt trên github.io (window.PHAO_REMOTE): đọc server.json để biết máy chủ hôm nay, gọi API qua đó.
  // Trang do chính máy chủ phục vụ (localhost / mạng nội bộ): API cùng địa chỉ.
  const REMOTE = !!window.PHAO_REMOTE;
  let API = '';
  const TOKEN_KEY = 'phao_sid';
  const token = {
    get: () => { try { return localStorage.getItem(TOKEN_KEY); } catch (e) { return null; } },
    set: v => { try { v ? localStorage.setItem(TOKEN_KEY, v) : localStorage.removeItem(TOKEN_KEY); } catch (e) { /* chế độ riêng tư */ } },
  };
  function reqInit(opt) {
    const o = { credentials: 'same-origin', ...opt, headers: { ...(opt && opt.headers) } };
    const t = token.get();
    if (t) o.headers['Authorization'] = 'Bearer ' + t;
    if (API) o.headers['ngrok-skip-browser-warning'] = '1';  // không để ngrok chèn trang cảnh báo
    return o;
  }
  async function api(path, opt = {}) {
    if (!opt.method) {
      if (/^\/api\/alerts\?.*buoy=sim-/.test(path)) return { alerts: [] };  // phao demo không ghi cảnh báo
      const dv = await demoApi(path);
      if (dv) return dv;
    }
    const data = await apiFetch(path, opt);
    if (path === '/api/overview') {
      demoLimits = data.defaults;
      applyDemoNames(data.sim_names);
      if (data.sim_on) data.buoys = data.buoys.concat(DEMO.map(d => demoView(d, true)));
    }
    return data;
  }
  async function apiFetch(path, opt) {
    const o = reqInit(opt);
    if (o.body !== undefined) { o.headers['Content-Type'] = 'application/json'; o.body = JSON.stringify(o.body); }
    let r;
    try { r = await fetch(API + path, o); } catch (e) { throw new Error('The server cannot be reached. Check that the buoy server is running.'); }
    const data = r.headers.get('Content-Type')?.includes('json') ? await r.json() : null;
    if (r.status === 401 && path !== '/api/login') { token.set(null); me = null; showLogin(); throw new Error('signed-out'); }
    if (!r.ok) throw new Error((data && data.error) || 'Something went wrong (' + r.status + ').');
    return data;
  }

  let toastTimer;
  function toast(msg) {
    const t = $('#toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), 3200);
  }

  // ---------------------------------------------------------------- đăng nhập
  let me = null, poll = null;
  function showLogin() {
    clearInterval(poll);
    $('#app').hidden = true; $('#login').hidden = false;
    setTimeout(() => $('#lg-user').focus(), 0);
  }
  $('#login-form').addEventListener('submit', async e => {
    e.preventDefault();
    const btn = e.target.querySelector('button'), err = $('#lg-err');
    err.textContent = '';
    const user = $('#lg-user').value.trim(), password = $('#lg-pass').value;
    if (!user || !password) { err.textContent = 'Enter your account and password.'; return; }
    btn.disabled = true;
    try {
      me = await api('/api/login', { method: 'POST', body: { user, password } });
      token.set(me.token); delete me.token;
      $('#lg-pass').value = '';
      enterApp();
    } catch (x) { err.textContent = x.message; $('#lg-pass').select(); }
    btn.disabled = false;
  });
  async function signOut() {
    try { await api('/api/logout', { method: 'POST', body: {} }); } catch (e) { /* vẫn đăng xuất phía trang */ }
    token.set(null); me = null; location.hash = '#/'; showLogin();
  }
  $('#sign-out').addEventListener('click', signOut);
  function enterApp() {
    $('#login').hidden = true; $('#app').hidden = false;
    $('#who-name').textContent = me.user; $('#who-role').textContent = me.role === 'admin' ? 'admin' : 'view only';
    $('#nav-settings').hidden = me.role !== 'admin';
    route();
  }

  // ---------------------------------------------------------------- điều hướng
  window.addEventListener('hashchange', () => me && route());
  function route() {
    clearInterval(poll);
    const p = location.hash.replace(/^#/, '') || '/';
    const parts = p.split('/').filter(Boolean);
    const page = parts[0] || 'overview';
    document.querySelectorAll('[data-nav]').forEach(a => a.toggleAttribute('aria-current', a.dataset.nav === (page === 'buoy' ? 'overview' : page)));
    document.querySelectorAll('[data-nav][aria-current]').forEach(a => a.setAttribute('aria-current', 'page'));
    const v = $('#view');
    if (page === 'buoy' && parts[1]) return pageBuoy(v, decodeURIComponent(parts[1]));
    if (page === 'alerts') return pageAlerts(v);
    if (page === 'settings' && me.role === 'admin') return pageSettings(v);
    return pageOverview(v);
  }
  function every(ms, fn) { clearInterval(poll); poll = setInterval(() => { if (!document.hidden) fn(); }, ms); }
  function headWithSignout(title, sub, extra) {
    return h('div', { class: 'page-head' },
      h('div', null, h('h1', null, title), sub ? h('p', null, sub) : null),
      h('div', { style: 'display:flex;gap:8px;align-items:center' }, extra || null,
        h('button', { class: 'btn ghost small mobile-signout', type: 'button', onclick: signOut }, 'Sign out')));
  }
  function failBox(v, msg) {
    if (msg === 'signed-out') return;
    v.replaceChildren(h('div', { class: 'panel empty-note', role: 'alert' }, msg));
  }

  // ---------------------------------------------------------------- thanh pH
  function phScale(v, L, big) {
    const pct = x => Math.max(0, Math.min(100, (x / 14) * 100));
    const track = h('div', { class: 'ph-track' },
      L ? h('div', { class: 'ph-safe', style: `left:${pct(L.ph_min)}%;right:${100 - pct(L.ph_max)}%`, title: `Safe range ${L.ph_min} to ${L.ph_max}` }) : null,
      v != null ? h('div', { class: 'ph-pin', style: `left:${pct(v)}%` }) : null);
    const ticks = big ? [0, 2, 4, 6, 7, 8, 10, 12, 14] : [0, 7, 14];
    return h('div', { class: 'ph-scale' + (big ? ' ph-big' : '') + (v == null ? ' none' : ''), role: 'img',
      'aria-label': v == null ? 'No pH reading' : `pH ${v.toFixed(2)} on a scale from 0 to 14` + (L ? `, safe range ${L.ph_min} to ${L.ph_max}` : '') },
      track, h('div', { class: 'ph-ticks', 'aria-hidden': 'true' }, ticks.map(t => h('span', null, t))),
      big ? h('div', { class: 'ph-ticks', 'aria-hidden': 'true', style: 'margin-top:2px' }, h('span', null, 'acidic'), h('span', null, 'neutral'), h('span', null, 'alkaline')) : null);
  }

  function sparkline(pts) {
    const vals = (pts || []).filter(p => p[1] != null);
    const svg = s('svg', { class: 'spark', viewBox: '0 0 120 36', 'aria-hidden': 'true' });
    if (vals.length < 2) return svg;
    let lo = Math.min(...vals.map(p => p[1])), hi = Math.max(...vals.map(p => p[1]));
    if (hi - lo < 0.2) { const m = (hi + lo) / 2; lo = m - 0.1; hi = m + 0.1; }
    const t0 = vals[0][0], t1 = vals[vals.length - 1][0] || t0 + 1;
    const d = vals.map((p, i) => (i ? 'L' : 'M') + ((p[0] - t0) / (t1 - t0 || 1) * 116 + 2).toFixed(1) + ' ' + (32 - (p[1] - lo) / (hi - lo) * 28).toFixed(1)).join('');
    svg.append(s('path', { d }));
    return svg;
  }

  function metricCell(k, r, L) {
    const v = r ? r[k] : null, j = judge(k, v, L);
    return h('div', { class: 'metric' },
      h('div', { class: 'lbl' }, M[k].name),
      h('div', { class: 'big-num' }, fmt(k, v), v != null && M[k].unit ? h('small', null, M[k].unit) : null),
      j ? h('div', { class: 'lv lv-' + j[0] }, j[1]) : h('div', { class: 'lv muted' }, v == null ? 'No reading' : ''));
  }

  function seenText(b) {
    if (!b.last_seen) return 'No data yet';
    if (b.status === 'offline') return 'Offline since ' + clock(b.last_seen, true);
    return 'Updated ' + ago(b.last_seen);
  }

  // ---------------------------------------------------------------- Overview
  async function pageOverview(v) {
    document.title = 'Overview — Water monitoring buoys';
    if (!v.dataset.page || v.dataset.page !== 'overview') v.replaceChildren(h('p', { class: 'muted' }, 'Loading buoys…'));
    v.dataset.page = 'overview';
    const draw = async () => {
      let d;
      try { d = await api('/api/overview'); } catch (e) { return failBox(v, e.message); }
      if (location.hash.replace(/^#/, '') !== '/' && location.hash !== '' && location.hash !== '#') return;
      const n = d.buoys.length, bad = d.buoys.filter(b => b.status === 'alert').length, off = d.buoys.filter(b => b.status === 'offline').length;
      updateAlertCount(d.buoys);
      let sum;
      if (!n) sum = 'No buoys yet.';
      else if (!bad && !off) sum = n === 1 ? 'The buoy is within its safe ranges.' : `All ${n} buoys are within their safe ranges.`;
      else sum = [bad ? `${bad} of ${n} ${n === 1 ? 'buoy needs' : 'buoys need'} attention.` : '', off ? `${off} ${off === 1 ? 'is' : 'are'} offline.` : ''].join(' ').trim();

      const fleet = h('div', { class: 'panel fleet' });
      if (!n) {
        fleet.append(h('div', { class: 'fleet-empty' }, h('p', null, 'There are no buoys to show.'),
          me.role === 'admin' ? h('a', { class: 'btn primary', href: '#/settings' }, 'Add a buoy') : h('p', null, 'Ask the admin to add one.')));
      }
      for (const b of d.buoys) {
        const r = b.latest, L = b.limits;
        fleet.append(h('a', { class: 'buoy-row', href: '#/buoy/' + encodeURIComponent(b.id) },
          h('div', { class: 'b-id' },
            h('div', { class: 'b-name st-' + b.status }, h('span', { class: 'dot', 'aria-hidden': 'true' }), b.name),
            b.location ? h('div', { class: 'b-sub' }, b.location) : null,
            h('div', { class: 'b-sub' }, seenText(b)),
            b.status !== 'ok' ? h('span', { class: 'visually-hidden' }, STATUS[b.status]) : null),
          h('div', { class: 'b-ph' },
            h('div', { class: 'big-num' }, fmt('ph', r && r.ph)),
            phScale(r ? r.ph : null, L, false)),
          metricCell('temperature', r, L),
          metricCell('turbidity', r, L),
          sparkCell(b)));
      }
      const recent = h('div', { class: 'panel' }, alertList(d.recent_alerts, true, 'No alerts in the last two days.'));
      v.replaceChildren(
        headWithSignout('Overview', sum, d.sim_on ? h('span', { class: 'pill' }, 'Demo buoys on') : null),
        n ? h('div', { class: 'fleet-head', 'aria-hidden': 'true' }, h('span', null, 'Buoy'), h('span', null, 'pH'), h('span', null, 'Temperature'), h('span', null, 'Turbidity'), h('span', null, 'Last 24 h')) : null,
        fleet,
        n ? trends(d.buoys) : null,
        h('section', { class: 'section' }, h('div', { class: 'page-head', style: 'margin-bottom:12px' }, h('h2', null, 'Recent alerts'), h('a', { href: '#/alerts' }, 'See all alerts')), recent));
    };
    await draw();
    every(30000, draw);
  }

  function sparkCell(b) {
    const has = k => b.spark && (b.spark[k] || []).some(p => p[1] != null);
    const k = ['ph', 'temperature', 'turbidity'].find(has);
    if (!k) return h('div', { class: 'spark-cell muted', style: 'font-size:.85rem' }, 'No trend yet');
    return h('div', { class: 'spark-cell', title: M[k].name + ', last 24 hours' }, sparkline(b.spark[k]), h('div', { class: 'spark-lbl' }, M[k].name));
  }

  // Tự co giãn biểu đồ: cao theo màn hình, lề trục theo cỡ chữ gốc; một bộ nghe resize chung
  const rootFs = () => parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const chartH = (min, frac, max) => Math.round(Math.min(max, Math.max(min, innerHeight * frac)));
  let redraw = null, rzT;
  const kick = () => { clearTimeout(rzT); rzT = setTimeout(() => redraw && redraw(), 120); };
  let lastW = 0, lastH = innerHeight;
  // vẽ lại khi bề rộng vùng nội dung đổi (xoay máy, kéo cửa sổ, thanh bên chuyển xuống dưới) hoặc chiều cao màn hình đổi
  new ResizeObserver(es => { const w = Math.round(es[0].contentRect.width); if (w !== lastW) { lastW = w; kick(); } }).observe(document.getElementById('view'));
  window.addEventListener('resize', () => { if (innerHeight !== lastH) { lastH = innerHeight; kick(); } });

  // Đồ thị so sánh: mỗi phao một đường, cùng một trục
  const SERIES = ['#1F6F8B', '#8A6A3D', '#6B4FA0', '#C2410C', '#2E933C', '#B0306A'];
  let trendMetric = null;
  function trends(buoys) {
    const has = k => buoys.some(b => b.spark && (b.spark[k] || []).some(p => p[1] != null));
    if (!trendMetric || !has(trendMetric)) trendMetric = ['ph', 'temperature', 'turbidity'].find(has) || 'ph';
    const box = h('div', { class: 'chart-box' }), legend = h('ul', { class: 'legend' });
    const draw = () => {
      const series = buoys.map((b, i) => ({ name: b.name, color: SERIES[i % SERIES.length], pts: ((b.spark && b.spark[trendMetric]) || []).filter(p => p[1] != null) }));
      chartMulti(box, series, trendMetric, 86400);
      legend.replaceChildren(...series.map(sr => h('li', null, h('span', { class: 'sw', style: 'background:' + sr.color }), sr.name, sr.pts.length ? null : h('span', { class: 'muted' }, ' (no data)'))));
    };
    const sg = seg([['ph', 'pH'], ['temperature', 'Temperature'], ['turbidity', 'Turbidity']], trendMetric, k => { trendMetric = k; draw(); }, 'Measurement');
    const sec = h('section', { class: 'section' },
      h('div', { class: 'page-head', style: 'margin-bottom:12px;align-items:center' }, h('h2', null, 'Trends, last 24 hours'), sg),
      h('div', { class: 'panel' }, box, legend));
    redraw = () => box.isConnected && draw();
    requestAnimationFrame(draw);
    return sec;
  }
  function chartMulti(box, series, k, R) {
    const fs = rootFs(), W = Math.max(240, box.clientWidth ? box.clientWidth - 24 : 720), H = chartH(200, 0.32, 440), L = Math.round(fs * 2.9), Rr = 14, T = 12, B = Math.round(fs * 1.7);
    const now = Date.now() / 1000, t0 = now - R, all = series.flatMap(sr => sr.pts);
    if (!all.length) { box.replaceChildren(h('p', { class: 'chart-empty', style: `min-height:${H}px` }, `No ${M[k].name.toLowerCase()} readings from any buoy in the last 24 hours.`)); return; }
    let lo = Math.min(...all.map(p => p[1])), hi = Math.max(...all.map(p => p[1]));
    const minSpan = { ph: 1, temperature: 4, turbidity: 40 }[k];
    if (hi - lo < minSpan) { const m = (hi + lo) / 2; lo = m - minSpan / 2; hi = m + minSpan / 2; }
    const pad = (hi - lo) * 0.08; lo = Math.max(0, lo - pad); hi += pad;
    const X = t => L + (t - t0) / R * (W - L - Rr), Y = v2 => T + (hi - v2) / (hi - lo) * (H - T - B);
    const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `${M[k].name} of each buoy over the last 24 hours`, style: `height:${H}px` });
    const nice = x => { const p = Math.pow(10, Math.floor(Math.log10(x))), f = x / p; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p; };
    const st = nice((hi - lo) / 4), dec = Math.max(0, -Math.floor(Math.log10(st) + 1e-9));
    for (let y = Math.ceil(lo / st) * st; y <= hi; y += st) {
      svg.append(s('line', { class: 'chart-grid', x1: L, x2: W - Rr, y1: Y(y), y2: Y(y) }));
      svg.append(s('text', { x: L - 8, y: Y(y) + 4, 'text-anchor': 'end' }, y.toFixed(dec)));
    }
    for (let i = 0; i <= 4; i++) { const t = t0 + R * i / 4; svg.append(s('text', { x: X(t), y: H - 8, 'text-anchor': i === 0 ? 'start' : i === 4 ? 'end' : 'middle' }, clock(t))); }
    for (const sr of series) {
      if (!sr.pts.length) continue;
      let d = '';
      sr.pts.forEach((p, i) => { d += (i && p[0] - sr.pts[i - 1][0] <= 3600 ? 'L' : 'M') + X(p[0]).toFixed(1) + ' ' + Y(p[1]).toFixed(1); });
      svg.append(s('path', { d, fill: 'none', stroke: sr.color, 'stroke-width': 2.2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
      const last = sr.pts[sr.pts.length - 1];
      svg.append(s('circle', { cx: X(last[0]), cy: Y(last[1]), r: 4, fill: sr.color }));
    }
    box.replaceChildren(svg);
  }

  function updateAlertCount(buoys) {
    const n = buoys.filter(b => b.status === 'alert' || b.status === 'offline').length, c = $('#nav-alerts');
    c.hidden = !n; c.textContent = n;
  }

  function alertText(a) {
    const ev = EVENT[a.kind] || [a.kind, a.kind];
    let t = a.state === 'started' ? ev[0] : ev[1];
    const k = UNIT_OF[a.kind];
    if (a.state === 'started' && k && a.value != null) t += `: ${fmt(k, a.value)}${M[k].unit ? ' ' + M[k].unit : ''} (limit ${a.limit})`;
    return t;
  }
  function alertList(list, withBuoy, emptyMsg) {
    if (!list.length) return h('p', { class: 'empty-note' }, emptyMsg);
    return h('ul', { class: 'alert-list' }, list.map(a => h('li', { class: 'ev-' + a.state },
      h('span', { class: 'ic', 'aria-hidden': 'true' }),
      h('span', null, withBuoy ? [h('a', { href: '#/buoy/' + encodeURIComponent(a.buoy) }, a.buoy_name), ' ', alertText(a).replace(/^./, c => c.toLowerCase())] : alertText(a)),
      h('span', { class: 'when' }, clock(a.t, true)))));
  }

  // ---------------------------------------------------------------- Buoy detail
  async function pageBuoy(v, id) {
    v.dataset.page = 'buoy';
    v.replaceChildren(h('p', { class: 'muted' }, 'Loading…'));
    const st = { hours: 24 };
    let b, rows = [], alerts = [];
    const KEYS = ['ph', 'temperature', 'turbidity', 'do'];
    const boxes = {}, caps = {};
    for (const k of KEYS) { boxes[k] = h('div', { class: 'chart-box' }); caps[k] = h('p', { class: 'chart-caption' }); }
    const chartGrid = h('div', { class: 'chart-grid' }, KEYS.map(k => h('div', { class: 'panel chart-card' },
      h('h3', { class: 'chart-title' }, M[k].name + (M[k].unit ? ' (' + M[k].unit + ')' : '')), boxes[k], caps[k])));
    const tableBox = h('div', { class: 'table-wrap' }), alertBox = h('div', { class: 'panel' }), top = h('div');
    const csv = h('a', { class: 'btn small', href: '#', download: true }, 'Download CSV');
    csv.addEventListener('click', async e => {
      if (!csv.dataset.path || csv.href.startsWith('blob:')) return;  // phao demo: link blob tạo sẵn
      e.preventDefault();
      try {
        const r = await fetch(API + csv.dataset.path, reqInit({}));
        if (!r.ok) throw new Error();
        const u = URL.createObjectURL(await r.blob());
        const m = /filename="([^"]+)"/.exec(r.headers.get('Content-Disposition') || '');
        const a = h('a', { href: u, download: m ? m[1] : id + '.csv' });
        document.body.append(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(u), 10000);
      } catch (x) { toast('Could not download the CSV. Try again.'); }
    });
    const segRange = seg([[1, '1 hour'], [24, '24 hours'], [72, '3 days'], [168, '7 days']], st.hours, async k => { st.hours = k; await loadRows(); drawChart(); }, 'Time range');

    function drawTop() {
      const r = b.latest, L = b.limits, ph = r ? r.ph : null, j = judge('ph', ph, L);
      top.replaceChildren(h('div', { class: 'panel detail-top' },
        h('div', { class: 'row' },
          h('div', null, h('h1', null, b.name), h('p', { class: 'muted', style: 'margin-top:6px' }, [b.location, seenText(b)].filter(Boolean).join(', '))),
          h('div', { style: 'display:flex;gap:10px;align-items:center;flex-wrap:wrap' },
            b.simulated ? h('span', { class: 'pill' }, 'Simulated') : null,
            h('span', { class: 'pill st-' + b.status }, h('span', { class: 'dot', 'aria-hidden': 'true' }), STATUS[b.status]))),
        h('div', { class: 'row', style: 'margin-bottom:22px;align-items:baseline' },
          h('div', { class: 'ph-readout' }, h('small', null, 'pH'), fmt('ph', ph)),
          j ? h('div', { class: 'lv-' + j[0], style: 'font-weight:700' }, j[1] + `, safe range ${L.ph_min} to ${L.ph_max}`) : h('div', { class: 'muted' }, 'No pH reading yet')),
        phScale(ph, L, true),
        h('div', { class: 'tiles' },
          tile('temperature', r, L, `Safe range ${L.temp_min} to ${L.temp_max} °C`),
          tile('turbidity', r, L, `Safe up to ${L.turb_max} NTU`),
          tile('do', r, L, 'Simulated from temperature: no oxygen sensor yet')),
        me.role === 'admin' && !b.simulated ? h('p', { style: 'margin-top:18px' }, h('a', { href: '#/settings' }, 'Change the safe ranges')) : null));
    }
    function tile(k, r, L, note) {
      const v2 = r ? r[k] : null, j = judge(k, v2, L);
      return h('div', { class: 'tile' }, h('div', { class: 'lbl' }, M[k].name),
        h('div', { class: 'big-num' }, fmt(k, v2), v2 != null ? h('small', null, M[k].unit) : null),
        j ? h('div', { class: 'lv lv-' + j[0] }, j[1]) : null, h('div', { class: 'note' }, note));
    }
    async function loadRows() {
      const d = await api(`/api/buoys/${encodeURIComponent(id)}/readings?hours=${st.hours}`);
      rows = d.rows;
      if (csv.href.startsWith('blob:')) URL.revokeObjectURL(csv.href);
      if (b && b.simulated) { delete csv.dataset.path; csv.href = demoCsv(id, st.hours); csv.download = `${id}-demo.csv`; }
      else { csv.href = '#'; csv.removeAttribute('download'); csv.dataset.path = `/api/buoys/${encodeURIComponent(id)}/export.csv?hours=${st.hours}`; }
    }
    const EMPTY = {
      ph: 'No pH readings yet. Check that the pH probe is plugged in and calibrated.',
      temperature: 'No temperature readings yet. Check the temperature probe wire.',
      turbidity: 'No turbidity readings yet. Check the turbidity sensor wire.',
      do: 'No oxygen values yet.',
    };
    function drawChart() {
      const L = b.limits;
      for (const k of KEYS) {
        const band = k === 'ph' ? [L.ph_min, L.ph_max] : k === 'temperature' ? [L.temp_min, L.temp_max] : k === 'turbidity' ? [0, L.turb_max] : null;
        chart(boxes[k], rows, M[k].col, k, band, st.hours * 3600, { height: chartH(180, 0.26, 340), empty: EMPTY[k] });
        caps[k].textContent = band ? `Green band: safe range (${k === 'turbidity' ? 'up to ' + L.turb_max + ' NTU' : band[0] + ' to ' + band[1] + (M[k].unit ? ' ' + M[k].unit : '')}).` : 'Simulated from temperature, not measured.';
      }
      const last = rows.slice(-12).reverse();
      tableBox.replaceChildren(last.length ? h('table', null,
        h('thead', null, h('tr', null, h('th', null, 'Time'), h('th', null, 'pH'), h('th', null, 'Temperature (°C)'), h('th', null, 'Turbidity (NTU)'), h('th', null, 'Oxygen (mg/L)'))),
        h('tbody', null, last.map(x => h('tr', null, h('td', null, clock(x[0], true)),
          ['ph', 'temperature', 'turbidity', 'do'].map(m => h('td', { class: judge(m, x[M[m].col], L)?.[0] === 'alert' ? 'bad' : null }, fmt(m, x[M[m].col]))))))) :
        h('p', { class: 'empty-note' }, 'No readings in this time range.'));
    }
    async function refresh(first) {
      try {
        b = await api('/api/buoys/' + encodeURIComponent(id));
        await loadRows();
        alerts = (await api('/api/alerts?days=7&buoy=' + encodeURIComponent(id))).alerts;
      } catch (e) { return failBox(v, e.message); }
      document.title = b.name + ' — Water monitoring buoys';
      drawTop();
      alertBox.replaceChildren(alertList(alerts.slice(0, 10), false, 'No alerts for this buoy in the last 7 days.'));
      if (first) {
        v.replaceChildren(
          h('a', { class: 'back', href: '#/' }, 'All buoys'), top,
          h('section', { class: 'section' },
            h('div', { class: 'page-head', style: 'margin-bottom:12px;align-items:center' }, h('h2', null, 'Charts'), h('div', { style: 'display:flex;gap:10px;flex-wrap:wrap' }, segRange, csv)),
            chartGrid),
          h('section', { class: 'section' }, h('h2', null, 'Latest readings'), h('div', { class: 'panel' }, tableBox)),
          h('section', { class: 'section' }, h('h2', null, 'Alerts for this buoy'), alertBox));
      }
      redraw = () => chartGrid.isConnected && drawChart();
      drawChart();
    }
    await refresh(true);
    // phao demo: số liệu tính ngay trong trình duyệt nên vẽ lại mỗi 5 giây cho đồ thị chạy liên tục
    every(b && b.simulated ? 5000 : 30000, () => refresh(false));
  }

  function seg(opts, cur, on, label) {
    const g = h('div', { class: 'seg', role: 'group', 'aria-label': label });
    for (const [k, t] of opts) {
      g.append(h('button', { type: 'button', 'aria-pressed': String(k === cur), onclick: e => {
        g.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', 'false'));
        e.currentTarget.setAttribute('aria-pressed', 'true'); on(k);
      } }, t));
    }
    return g;
  }

  const METRIC_COLOR = { temperature: '#E8590C', turbidity: '#9C6B2F', do: '#2E5EAA', ph: '#2E933C' };
  const PH_COLORS = ['#D7263D', '#E0393A', '#F46036', '#F59A40', '#F2C14E', '#C9C447', '#9BC53D', '#2E933C',
                     '#1B998B', '#2479A0', '#2E5EAA', '#3A4A9E', '#4A3A93', '#5B2A86', '#5B2A86'];
  let chartSeq = 0;

  // biểu đồ đường + dải ngưỡng an toàn
  function chart(box, rows, col, k, band, R, opt = {}) {
    const fs = rootFs(), W = Math.max(240, box.clientWidth ? box.clientWidth - 24 : 720), H = opt.height || chartH(200, 0.3, 380), L = Math.round(fs * 2.9), Rr = 14, T = 12, B = Math.round(fs * 1.7);
    const now = Date.now() / 1000, t0 = now - R;
    const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `${M[k].name} over time`, style: `height:${H}px` });
    const tip = h('div', { class: 'chart-tip', hidden: true });
    box.replaceChildren(svg, tip);
    // gộp điểm để biểu đồ 7 ngày vẫn nhẹ
    const step = Math.max(R <= 3600 ? 10 : 300, R / 360), bins = new Map();
    for (const r of rows) { const v = r[col]; if (v == null) continue; const key = Math.floor(r[0] / step); const b = bins.get(key) || [0, 0, 0]; b[0] += r[0]; b[1] += v; b[2]++; bins.set(key, b); }
    const pts = [...bins.values()].map(b => [b[0] / b[2], b[1] / b[2]]).sort((a, b) => a[0] - b[0]);
    if (!pts.length) { box.replaceChildren(h('p', { class: 'chart-empty', style: `min-height:${H}px` }, opt.empty || 'No readings in this time range.')); return; }
    let lo = Math.min(...pts.map(p => p[1])), hi = Math.max(...pts.map(p => p[1]));
    if (band) { lo = Math.min(lo, band[0]); hi = Math.max(hi, band[1]); }
    const minSpan = { ph: 1, temperature: 4, turbidity: 40, do: 1 }[k];
    if (hi - lo < minSpan) { const m = (hi + lo) / 2; lo = m - minSpan / 2; hi = m + minSpan / 2; }
    const pad = (hi - lo) * 0.08; lo -= pad; hi += pad;
    if (k === 'turbidity' || k === 'ph') lo = Math.max(0, lo);
    if (k === 'ph') hi = Math.min(14, hi);
    const X = t => L + (t - t0) / R * (W - L - Rr), Y = v2 => T + (hi - v2) / (hi - lo) * (H - T - B);
    if (band) {
      svg.append(s('rect', { class: 'chart-band', x: L, width: W - L - Rr, y: Y(Math.min(hi, band[1])), height: Math.max(0, Y(Math.max(lo, band[0])) - Y(Math.min(hi, band[1]))) }));
    }
    const nice = x => { const p = Math.pow(10, Math.floor(Math.log10(x))), f = x / p; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p; };
    const st = nice((hi - lo) / 4), dec = Math.max(0, -Math.floor(Math.log10(st) + 1e-9));
    for (let y = Math.ceil(lo / st) * st; y <= hi; y += st) {
      svg.append(s('line', { class: 'chart-grid', x1: L, x2: W - Rr, y1: Y(y), y2: Y(y) }));
      svg.append(s('text', { x: L - 8, y: Y(y) + 4, 'text-anchor': 'end' }, y.toFixed(dec)));
    }
    for (let i = 0; i <= 4; i++) {
      const t = t0 + R * i / 4;
      svg.append(s('text', { x: X(t), y: H - 8, 'text-anchor': i === 0 ? 'start' : i === 4 ? 'end' : 'middle' }, R > 86400 ? clock(t, true).replace(/, \d\d:\d\d$/, '') : clock(t)));
    }
    // Màu theo thông số: pH tô theo thang màu pH (theo giá trị), các thông số khác mỗi loại một màu.
    const id = 'c' + (++chartSeq), defs = s('defs');
    const color = METRIC_COLOR[k] || '#1F6F8B';
    let stroke = color;
    if (k === 'ph') {
      const g = s('linearGradient', { id: id + 'ph', gradientUnits: 'userSpaceOnUse', x1: 0, x2: 0, y1: Y(14), y2: Y(0) });
      PH_COLORS.forEach((c, i) => g.append(s('stop', { offset: (i / 14).toFixed(3), 'stop-color': PH_COLORS[14 - i] })));
      defs.append(g); stroke = `url(#${id}ph)`;
    }
    const area = s('linearGradient', { id: id + 'a', x1: 0, x2: 0, y1: 0, y2: 1 });
    area.append(s('stop', { offset: 0, 'stop-color': k === 'ph' ? '#2E933C' : color, 'stop-opacity': 0.28 }),
                s('stop', { offset: 1, 'stop-color': k === 'ph' ? '#2E933C' : color, 'stop-opacity': 0 }));
    defs.append(area); svg.append(defs);
    // Đoạn liền: các điểm cách nhau ≤ gap. Chỗ mất dữ liệu nối bằng nét đứt mờ để đồ thị liền mạch
    // mà vẫn cho thấy ở đó không có số đo.
    const gap = Math.max(1800, step * 3), runs = [];
    pts.forEach((p, i) => { if (!i || p[0] - pts[i - 1][0] > gap) runs.push([]); runs[runs.length - 1].push(p); });
    const base = Y(lo).toFixed(1), xy = p => X(p[0]).toFixed(1) + ' ' + Y(p[1]).toFixed(1);
    runs.forEach((run, j) => {
      if (run.length > 1) {
        svg.append(s('path', { d: 'M' + X(run[0][0]).toFixed(1) + ' ' + base + run.map(p => 'L' + xy(p)).join('') +
          'L' + X(run[run.length - 1][0]).toFixed(1) + ' ' + base + 'Z', fill: `url(#${id}a)` }));
        svg.append(s('path', { class: 'chart-line', d: 'M' + run.map(xy).join('L'), style: `stroke:${stroke};stroke-width:3` }));
      } else {
        svg.append(s('circle', { cx: X(run[0][0]), cy: Y(run[0][1]), r: 4, fill: k === 'ph' ? PH_COLORS[Math.round(run[0][1])] : color }));
      }
      if (j) {
        const a = runs[j - 1][runs[j - 1].length - 1];
        svg.append(s('path', { d: 'M' + xy(a) + 'L' + xy(run[0]), fill: 'none', stroke: k === 'ph' ? '#7A8C90' : color,
          'stroke-width': 2, 'stroke-dasharray': '5 6', 'stroke-opacity': 0.55 }));
      }
    });
    const cross = s('line', { x1: 0, x2: 0, y1: T, y2: H - B, stroke: 'currentColor', 'stroke-opacity': '.35', visibility: 'hidden' });
    const dot = s('circle', { r: 5, fill: k === 'ph' ? '#2E933C' : color, stroke: 'var(--surface)', 'stroke-width': 2, visibility: 'hidden' });
    svg.append(cross, dot);
    const move = e => {
      const rect = svg.getBoundingClientRect(), x = (e.clientX - rect.left) * (W / rect.width);
      let best = pts[0]; for (const p of pts) if (Math.abs(X(p[0]) - x) < Math.abs(X(best[0]) - x)) best = p;
      const bx = X(best[0]);
      cross.setAttribute('x1', bx); cross.setAttribute('x2', bx); cross.setAttribute('visibility', 'visible');
      dot.setAttribute('cx', bx); dot.setAttribute('cy', Y(best[1])); dot.setAttribute('visibility', 'visible');
      tip.textContent = `${fmt(k, best[1])}${M[k].unit ? ' ' + M[k].unit : ''}, ${clock(best[0], true)}`;
      tip.hidden = false;
      const px = bx * rect.width / W + 12;
      tip.style.left = Math.min(px, rect.width - tip.offsetWidth) + 'px';
    };
    svg.addEventListener('pointermove', move);
    svg.addEventListener('pointerdown', move);
    svg.addEventListener('pointerleave', () => { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); dot.setAttribute('visibility', 'hidden'); });
  }

  // ---------------------------------------------------------------- Alerts
  async function pageAlerts(v) {
    document.title = 'Alerts — Water monitoring buoys';
    v.dataset.page = 'alerts';
    let days = 7;
    const box = h('div');
    const draw = async () => {
      let d;
      try { d = await api('/api/alerts?days=' + days); } catch (e) { return failBox(v, e.message); }
      if (!d.alerts.length) { box.replaceChildren(h('div', { class: 'panel' }, h('p', { class: 'empty-note' }, `No alerts in the last ${days === 1 ? 'day' : days + ' days'}. Every buoy stayed within its safe ranges.`))); return; }
      const groups = [];
      for (const a of d.alerts) { const n = dayName(a.t); if (!groups.length || groups[groups.length - 1][0] !== n) groups.push([n, []]); groups[groups.length - 1][1].push(a); }
      box.replaceChildren(...groups.map(([n, list]) => h('div', null, h('h2', { class: 'day-label' }, n), h('div', { class: 'panel' }, alertList(list, true, '')))));
    };
    v.replaceChildren(
      headWithSignout('Alerts', 'Each time a reading left its safe range or a buoy stopped sending data.',
        seg([[1, 'Today'], [7, '7 days'], [30, '30 days']], days, k => { days = k; draw(); }, 'Time range')),
      box);
    await draw();
    every(30000, draw);
  }

  // ---------------------------------------------------------------- Settings (admin)
  function limitsGrid(L, idp) {
    const num = (id, val, min, max, step) => h('input', { id: idp + id, type: 'number', inputmode: 'decimal', min, max, step, value: val, required: true });
    return h('div', { class: 'form-grid' },
      h('span'), h('span', { class: 'colh' }, 'Lowest'), h('span', { class: 'colh' }, 'Highest'),
      h('label', { for: idp + 'ph_min' }, 'pH'), num('ph_min', L.ph_min, 0, 14, 0.1), num('ph_max', L.ph_max, 0, 14, 0.1),
      h('label', { for: idp + 'temp_min' }, 'Temperature (°C)'), num('temp_min', L.temp_min, 0, 50, 0.5), num('temp_max', L.temp_max, 0, 50, 0.5),
      h('label', { for: idp + 'turb_max' }, 'Turbidity (NTU)'), h('span', { class: 'muted', style: 'text-align:right' }, '0'), num('turb_max', L.turb_max, 1, 3000, 1),
      h('label', { for: idp + 'interval_min' }, 'Send data every (min)'), h('span'), num('interval_min', L.interval_min, 1, 60, 1),
      h('label', { for: idp + 'alarm_on' }, 'Alarm light'), h('span'),
      h('select', { id: idp + 'alarm_on' }, h('option', { value: '1', selected: L.alarm_on }, 'On'), h('option', { value: '0', selected: !L.alarm_on }, 'Off')));
  }
  function readGrid(root, idp) {
    const g = id => root.querySelector('#' + idp + id).value;
    return { ph_min: +g('ph_min'), ph_max: +g('ph_max'), temp_min: +g('temp_min'), temp_max: +g('temp_max'), turb_max: +g('turb_max'), interval_min: Math.round(+g('interval_min')), alarm_on: g('alarm_on') === '1' };
  }

  function dialog(title, intro, body, actions) {
    const dl = h('dialog', { 'aria-label': title }, h('h2', null, title), intro ? h('p', { class: 'muted' }, intro) : null, body || null,
      h('div', { class: 'form-actions', style: 'padding-top:18px' }, actions(() => dl.close())));
    dl.addEventListener('close', () => dl.remove());
    document.body.append(dl); dl.showModal();
    return dl;
  }

  async function pageSettings(v) {
    document.title = 'Settings — Water monitoring buoys';
    v.dataset.page = 'settings';
    let d;
    try { d = await api('/api/settings'); } catch (e) { return failBox(v, e.message); }

    // ngưỡng chung
    const err1 = h('p', { class: 'form-error', role: 'alert' });
    const defForm = h('form', { class: 'panel', onsubmit: async e => {
      e.preventDefault(); err1.textContent = '';
      try { await api('/api/settings/defaults', { method: 'PUT', body: readGrid(defForm, 'd-') }); toast('Safe ranges saved'); }
      catch (x) { err1.textContent = x.message; }
    } }, limitsGrid(d.defaults, 'd-'), h('div', { class: 'form-actions' }, h('button', { class: 'btn primary', type: 'submit' }, 'Save safe ranges'), err1));

    // danh sách phao
    const tbody = h('tbody');
    for (const b of d.buoys) {
      const tok = h('span', { class: 'token' }, '••••••••');
      tbody.append(h('tr', null,
        h('td', null, h('div', { style: 'font-weight:700' }, b.name), h('div', { class: 'hint' }, b.location || 'No location'), Object.keys(b.overrides || {}).length ? h('div', { class: 'hint' }, 'Has its own safe ranges') : null),
        h('td', null, h('span', { class: 'token' }, b.id)),
        h('td', null, tok, ' ', h('button', { class: 'btn ghost small', type: 'button', onclick: e => { const show = tok.textContent.startsWith('•'); tok.textContent = show ? b.token : '••••••••'; e.currentTarget.textContent = show ? 'Hide' : 'Show'; } }, 'Show')),
        h('td', null, h('span', { class: 'pill st-' + b.status }, h('span', { class: 'dot', 'aria-hidden': 'true' }), STATUS[b.status])),
        h('td', null, h('div', { class: 'acts' },
          h('button', { class: 'btn small', type: 'button', onclick: () => editBuoy(b, d.defaults) }, 'Edit'),
          h('button', { class: 'btn small', type: 'button', onclick: () => newCode(b) }, 'New code'),
          h('button', { class: 'btn small danger', type: 'button', onclick: () => removeBuoy(b) }, 'Remove')))));
    }
    const err2 = h('p', { class: 'form-error', role: 'alert' });
    const addForm = h('form', { class: 'inline-form', onsubmit: async e => {
      e.preventDefault(); err2.textContent = '';
      try {
        const b = await api('/api/buoys', { method: 'POST', body: { name: $('#nb-name').value, location: $('#nb-loc').value } });
        showCode(b, 'Buoy added');
        pageSettings(v);
      } catch (x) { err2.textContent = x.message; }
    } },
      h('div', { class: 'fld' }, h('label', { for: 'nb-name' }, 'Name'), h('input', { id: 'nb-name', maxlength: 40, placeholder: 'Buoy 2', required: true })),
      h('div', { class: 'fld' }, h('label', { for: 'nb-loc' }, 'Location'), h('input', { id: 'nb-loc', maxlength: 60, placeholder: 'Fish pond, east side' })),
      h('button', { class: 'btn primary', type: 'submit' }, 'Add buoy'), err2);
    const buoys = h('div', { class: 'panel' },
      d.buoys.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'buoy-admin' },
        h('thead', null, h('tr', null, h('th', null, 'Buoy'), h('th', null, 'ID'), h('th', null, 'Buoy code'), h('th', null, 'Status'), h('th', null, h('span', { class: 'visually-hidden' }, 'Actions')))), tbody))
        : h('p', { class: 'empty-note' }, 'No buoys yet. Add the first one below.'),
      addForm);

    // phao mô phỏng
    const simBox = h('input', { type: 'checkbox', id: 'sim', checked: d.sim_on, onchange: async e => {
      try { await api('/api/settings/sim', { method: 'PUT', body: { on: e.target.checked } }); toast(e.target.checked ? 'Demo buoys turned on' : 'Demo buoys turned off'); }
      catch (x) { e.target.checked = !e.target.checked; toast(x.message); }
    } });
    const sim = h('div', { class: 'panel switch' }, simBox, h('label', { for: 'sim' }, 'Show two demo buoys', h('div', { class: 'hint' }, 'Shows how the site handles several buoys. Their readings are worked out in the viewer\'s browser, are never saved, and are marked "Simulated".')));
    applyDemoNames(d.sim_names);
    const err4 = h('p', { class: 'form-error', role: 'alert' });
    const simNames = h('form', { class: 'panel', style: 'border-top:0', onsubmit: async e => {
      e.preventDefault(); err4.textContent = '';
      const body = Object.fromEntries(DEMO.map(x => [x.id, { name: $('#dn-' + x.id).value, location: $('#dl-' + x.id).value }]));
      try { const r = await api('/api/settings/sim-names', { method: 'PUT', body }); applyDemoNames(r.sim_names); toast('Demo buoy names saved'); }
      catch (x) { err4.textContent = x.message; }
    } },
      ...DEMO.map((x, i) => h('div', { class: 'inline-form', style: 'margin-bottom:10px' },
        h('div', { class: 'fld' }, h('label', { for: 'dn-' + x.id }, `Demo buoy ${'AB'[i]}: name`), h('input', { id: 'dn-' + x.id, maxlength: 40, required: true, value: x.name })),
        h('div', { class: 'fld' }, h('label', { for: 'dl-' + x.id }, 'Location'), h('input', { id: 'dl-' + x.id, maxlength: 60, value: x.location || '' })))),
      h('div', { class: 'inline-form', style: 'padding-top:0' }, h('button', { class: 'btn primary', type: 'submit' }, 'Save names'), err4));

    // mật khẩu
    const err3 = h('p', { class: 'form-error', role: 'alert' });
    const pwForm = h('form', { class: 'panel inline-form', style: 'border-top:0', onsubmit: async e => {
      e.preventDefault(); err3.textContent = '';
      try { await api('/api/settings/password', { method: 'PUT', body: { user: $('#pw-user').value, password: $('#pw-new').value } }); $('#pw-new').value = ''; toast('Password changed'); }
      catch (x) { err3.textContent = x.message; }
    } },
      h('div', { class: 'fld' }, h('label', { for: 'pw-user' }, 'Account'), h('select', { id: 'pw-user' }, h('option', { value: 'guest' }, 'guest (view only)'), h('option', { value: 'admin' }, 'admin'))),
      h('div', { class: 'fld' }, h('label', { for: 'pw-new' }, 'New password'), h('input', { id: 'pw-new', type: 'password', autocomplete: 'new-password', maxlength: 64, required: true })),
      h('button', { class: 'btn primary', type: 'submit' }, 'Change password'), err3);

    v.replaceChildren(
      headWithSignout('Settings', 'Changes apply to the buoys the next time each one sends data.'),
      h('section', null, h('h2', null, 'Safe ranges and alarm'), h('p', { class: 'muted', style: 'margin:6px 0 12px' }, 'Used by every buoy that has no ranges of its own. A reading outside these ranges is shown as an alert and turns on the buoy\'s alarm light.'), defForm),
      h('section', { class: 'section' }, h('h2', null, 'Buoys'), h('p', { class: 'muted', style: 'margin:6px 0 12px' }, 'Each buoy sends data with its ID and buoy code. Put both in the buoy\'s secrets.h file.'), buoys),
      h('section', { class: 'section' }, h('h2', { style: 'margin-bottom:12px' }, 'Demo buoys'), sim, simNames),
      h('section', { class: 'section' }, h('h2', { style: 'margin-bottom:12px' }, 'Passwords'), pwForm));

    function showCode(b, title) {
      dialog(title, 'Put these two lines in the buoy\'s secrets.h file, then upload the firmware again.',
        h('pre', { class: 'token', style: 'margin:14px 22px 0;padding:12px;white-space:pre-wrap;user-select:all' }, `#define BUOY_ID    "${b.id}"\n#define BUOY_TOKEN "${b.token}"`),
        close => [h('button', { class: 'btn primary', type: 'button', onclick: close }, 'Done')]);
    }
    function newCode(b) {
      dialog('Make a new buoy code?', `${b.name} will stop sending data until its firmware has the new code.`, null, close => [
        h('button', { class: 'btn primary', type: 'button', onclick: async () => {
          close();
          try { const r = await api(`/api/buoys/${b.id}/token`, { method: 'POST', body: {} }); showCode({ id: b.id, token: r.token }, 'New buoy code'); pageSettings(v); }
          catch (x) { toast(x.message); }
        } }, 'Make new code'),
        h('button', { class: 'btn', type: 'button', onclick: close }, 'Cancel')]);
    }
    function removeBuoy(b) {
      dialog(`Remove ${b.name}?`, 'It disappears from the site and can no longer send data. Its saved readings stay in the data folder on the laptop.', null, close => [
        h('button', { class: 'btn primary', style: 'background:var(--alert);border-color:var(--alert)', type: 'button', onclick: async () => {
          close();
          try { await api('/api/buoys/' + b.id, { method: 'DELETE', body: {} }); toast(b.name + ' removed'); pageSettings(v); }
          catch (x) { toast(x.message); }
        } }, 'Remove buoy'),
        h('button', { class: 'btn', type: 'button', onclick: close }, 'Cancel')]);
    }
    function editBuoy(b, defs) {
      const own = Object.keys(b.overrides || {}).length > 0;
      const grid = limitsGrid({ ...defs, ...b.overrides }, 'e-');
      const chk = h('input', { type: 'checkbox', id: 'e-own', checked: own, onchange: () => { grid.hidden = !chk.checked; } });
      grid.hidden = !own;
      const err = h('p', { class: 'form-error', role: 'alert', style: 'padding:0 22px' });
      const body = h('div', null,
        h('div', { class: 'inline-form', style: 'border-top:0' },
          h('div', { class: 'fld' }, h('label', { for: 'e-name' }, 'Name'), h('input', { id: 'e-name', value: b.name, maxlength: 40 })),
          h('div', { class: 'fld' }, h('label', { for: 'e-loc' }, 'Location'), h('input', { id: 'e-loc', value: b.location || '', maxlength: 60 }))),
        h('div', { class: 'switch', style: 'padding-top:4px;padding-bottom:4px' }, chk, h('label', { for: 'e-own' }, 'Use its own safe ranges', h('div', { class: 'hint' }, 'Otherwise it follows the safe ranges above.'))),
        grid, err);
      dialog('Edit ' + b.name, null, body, close => [
        h('button', { class: 'btn primary', type: 'button', onclick: async () => {
          err.textContent = '';
          try {
            await api('/api/buoys/' + b.id, { method: 'PATCH', body: { name: $('#e-name').value, location: $('#e-loc').value, overrides: chk.checked ? readGrid(body, 'e-') : null } });
            close(); toast('Buoy saved'); pageSettings(v);
          } catch (x) { err.textContent = x.message; }
        } }, 'Save buoy'),
        h('button', { class: 'btn', type: 'button', onclick: close }, 'Cancel')]);
    }
  }

  // ---------------------------------------------------------------- khởi động
  const style = document.createElement('style');
  style.textContent = '.visually-hidden{position:absolute!important;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}';
  document.head.append(style);
  function boot() {
    api('/api/me').then(r => { if (r.user) { me = r; enterApp(); } else showLogin(); }).catch(e => { if (e.message !== 'signed-out') { showLogin(); $('#lg-err').textContent = e.message; } });
  }
  if (!REMOTE) boot();
  else (function find() {
    // server.json cho biết máy chủ đang bật ở đâu. Tắt / chưa vào được: báo trên trang và tự thử lại, không cần bấm gì.
    const say = t => { $('#login').hidden = false; $('#login-form').hidden = true; $('#lg-wait').hidden = false; $('#lg-wait').textContent = t; };
    const again = t => { say(t); setTimeout(find, 10000); };
    const tick = ms => { const c = new AbortController(); setTimeout(() => c.abort(), ms); return c.signal; };
    fetch('server.json?t=' + Date.now(), { cache: 'no-store', signal: tick(8000) }).then(r => r.json()).then(d => {
      if (!d || !d.url) return again('The buoy server is off right now. This page connects by itself when it starts.');
      return fetch(d.url + '/api/ping', { cache: 'no-store', signal: tick(8000), headers: { 'ngrok-skip-browser-warning': '1' } })
        .then(r => r.json()).then(p => {
          if (!p || p.name !== 'Water monitoring buoys') throw 0;
          API = d.url.replace(/\/+$/, '');
          $('#lg-wait').hidden = true; $('#login-form').hidden = false;
          boot();
        });
    }).catch(() => again('Connecting to the buoy server… This page keeps trying by itself.'));
  })();
})();

/* 글로벌 주식플래너 — 미장·국장 테마 대시보드
 * 데이터: docs/data/stocks.json (야후 파이낸스, 약 15분 지연·일봉 기준)
 */
(() => {
  'use strict';

  const DEFAULT_WATCH = ['NVDA', 'MSFT', '045970.KQ', '034020.KS', '142210.KQ'];
  const WATCH_KEY = 'gsp_watch_v1';
  const state = {
    market: 'us',
    data: null,
    hist: {},
    patterns: null,
    watch: [],
    view: 'home',
    arg: null,
    screenTab: 'all',
    patFilter: 'all',
    chart: null,
    charts: null,
    colorUp: '#e0342b',
    colorDown: '#1673e6',
  };

  /* ---------------------------------------------------------------- utils */
  const $ = (sel, root = document) => root.querySelector(sel);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  function stocksOf(market) {
    const m = state.data && state.data.markets[market];
    return (m && m.stocks) || {};
  }
  function marketOf(market) {
    return (state.data && state.data.markets[market]) || null;
  }
  function findStock(sym) {
    for (const k of ['us', 'kr']) {
      const s = stocksOf(k)[sym];
      if (s) return s;
    }
    return null;
  }
  function fx() { return (state.data && state.data.meta && state.data.meta.usd_krw) || 1350; }
  function fxItems() { return (state.data && state.data.fx && state.data.fx.items) || {}; }
  function fxList() {
    const it = fxItems();
    return Object.keys(it).map((k) => it[k]);
  }
  function fxItem(code) {
    if (!code) return null;
    return fxItems()[String(code).toUpperCase()] || null;
  }
  function moneyFx(v) {
    if (v == null || Number.isNaN(Number(v))) return '–';
    return group3(fixed(v, 2)) + '원';
  }
  function moneyFxDiff(v) {
    if (v == null || Number.isNaN(Number(v))) return '–';
    return (v > 0 ? '+' : '') + group3(fixed(v, 2)) + '원';
  }
  /* 금 — 기준값이 원/g이라 소수점 없이 보여준다 */
  function isGold(it) { return !!it && it.kind === 'gold'; }
  function num0(v) {
    if (v == null || Number.isNaN(Number(v))) return '–';
    return group3(String(Math.round(Number(v))));
  }
  function goldOz(v) {
    if (v == null || Number.isNaN(Number(v))) return '–';
    return '$' + group3(fixed(v, 2));
  }

  function group3(s) {
    const neg = s.charAt(0) === '-';
    if (neg) s = s.slice(1);
    const parts = s.split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (neg ? '-' : '') + parts.join('.');
  }
  function fixed(v, d) {
    const p = Math.pow(10, d);
    return (Math.round(Number(v) * p) / p).toFixed(d);
  }
  function money(v, cur) {
    if (v == null || Number.isNaN(Number(v))) return '–';
    if (cur === 'KRW') return group3(String(Math.round(Number(v)))) + '원';
    return '$' + group3(fixed(v, 2));
  }
  function axisMoney(v, cur) {
    if (cur === 'KRW') return group3(String(Math.round(Number(v))));
    return group3(fixed(v, 2));
  }
  function krwApprox(v, cur) {
    if (cur === 'KRW' || v == null) return '';
    const won = v * fx();
    const rounded = won >= 100000 ? Math.round(won / 1000) * 1000 :
      (won >= 10000 ? Math.round(won / 100) * 100 : Math.round(won));
    return '약 ' + rounded.toLocaleString('ko-KR') + '원';
  }
  function pct(v, withSign = true) {
    if (v == null || Number.isNaN(v)) return '–';
    const s = Number(v).toFixed(2);
    return (withSign && v > 0 ? '+' : '') + s + '%';
  }
  function pctCls(v) { return v > 0.005 ? 'up' : (v < -0.005 ? 'down' : 'flat'); }
  function compact(v) {
    if (v == null) return '–';
    if (v >= 1e12) return (v / 1e12).toFixed(2) + '조';
    if (v >= 1e8) return (v / 1e8).toFixed(1) + '억';
    if (v >= 1e4) return (v / 1e4).toFixed(1) + '만';
    return String(Math.round(v));
  }
  /* 거래량 축 눈금 (1000.0만 같은 표기를 피한다) */
  function volAxis(v) {
    if (v == null || Number.isNaN(Number(v))) return '';
    if (v >= 1e8) return (v / 1e8).toFixed(1) + '억';
    if (v >= 1e4) return Math.round(v / 1e4).toLocaleString('ko-KR') + '만';
    return String(Math.round(v));
  }
  function mcapText(s) {
    if (!s.market_cap) return '–';
    if (s.currency === 'KRW') return compact(s.market_cap) + '원';
    return '$' + compact(s.market_cap);
  }

  /* ---------------------------------------------------------------- watch */
  function loadWatch() {
    try {
      const raw = localStorage.getItem(WATCH_KEY);
      if (!raw) return DEFAULT_WATCH.slice();
      const arr = JSON.parse(raw);
      return Array.isArray(arr) ? arr : DEFAULT_WATCH.slice();
    } catch (e) { return DEFAULT_WATCH.slice(); }
  }
  function saveWatch() {
    try { localStorage.setItem(WATCH_KEY, JSON.stringify(state.watch)); } catch (e) { /* ignore */ }
  }
  function isWatched(sym) { return state.watch.indexOf(sym) !== -1; }
  function toggleWatch(sym) {
    const i = state.watch.indexOf(sym);
    if (i === -1) { state.watch.push(sym); toast('⭐ 관심종목에 담았습니다'); }
    else { state.watch.splice(i, 1); toast('관심종목에서 뺐습니다'); }
    saveWatch();
  }

  let toastTimer = null;
  function toast(msg) {
    let el = $('#toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'toast';
      el.className = 'toast';
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 1600);
  }

  /* ---------------------------------------------------------------- clock */
  function tzParts(tz, d = new Date()) {
    const fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hour12: false, year: 'numeric', month: '2-digit',
      day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    const p = {};
    fmt.formatToParts(d).forEach((x) => { if (x.type !== 'literal') p[x.type] = x.value; });
    let H = parseInt(p.hour, 10) % 24;
    return { y: +p.year, m: +p.month, d: +p.day, H, M: +p.minute, S: +p.second };
  }
  function tzOffset(tz) {
    const now = new Date();
    const p = tzParts(tz, now);
    const asUTC = Date.UTC(p.y, p.m - 1, p.d, p.H, p.M, p.S);
    return asUTC - Math.floor(now.getTime() / 1000) * 1000;
  }
  function instantAt(tz, dayOffset, h, m) {
    const p = tzParts(tz);
    const off = tzOffset(tz);
    return Date.UTC(p.y, p.m - 1, p.d + dayOffset, h, m, 0) - off;
  }
  function weekdayOf(tz) {
    const p = tzParts(tz);
    return new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay();
  }
  function nextTrading(tz, hour, min) {
    const wd = weekdayOf(tz);
    let d = 1;
    while ([0, 6].indexOf((wd + d) % 7) !== -1) d++;
    return instantAt(tz, d, hour, min);
  }

  function usClock() {
    const tz = 'America/New_York';
    const p = tzParts(tz);
    const mins = p.H * 60 + p.M;
    const wd = weekdayOf(tz);
    const weekend = (wd === 0 || wd === 6);
    if (weekend) {
      return { state: '주말 휴장', cls: 'closed', target: nextTrading(tz, 9, 30), label: '다음 정규장 개장' };
    }
    if (mins < 240) return { state: '프리장 전', cls: 'closed', target: instantAt(tz, 0, 4, 0), label: '프리장 시작' };
    if (mins < 570) return { state: '프리장 진행', cls: 'pre', target: instantAt(tz, 0, 9, 30), label: '정규장 개장' };
    if (mins < 960) return { state: '정규장 진행 중', cls: 'open', target: instantAt(tz, 0, 16, 0), label: '정규장 마감' };
    if (mins < 1200) return { state: '애프터장 진행', cls: 'pre', target: nextTrading(tz, 9, 30), label: '정규장 개장' };
    return { state: '장 마감', cls: 'closed', target: nextTrading(tz, 4, 0), label: '프리장 시작' };
  }
  function krClock() {
    const tz = 'Asia/Seoul';
    const p = tzParts(tz);
    const mins = p.H * 60 + p.M;
    const wd = weekdayOf(tz);
    if (wd === 0 || wd === 6) return { state: '주말 휴장', cls: 'closed', target: nextTrading(tz, 9, 0), label: '다음 정규장 개장' };
    if (mins < 510) return { state: '장 시작 전', cls: 'closed', target: instantAt(tz, 0, 9, 0), label: '정규장 개장' };
    if (mins < 540) return { state: '장전 동시호가', cls: 'pre', target: instantAt(tz, 0, 9, 0), label: '정규장 개장' };
    if (mins < 930) return { state: '정규장 진행 중', cls: 'open', target: instantAt(tz, 0, 15, 30), label: '정규장 마감' };
    return { state: '장 마감', cls: 'closed', target: nextTrading(tz, 9, 0), label: '다음 정규장 개장' };
  }
  function fmtDur(ms) {
    let s = Math.max(0, Math.floor(ms / 1000));
    const d = Math.floor(s / 86400); s -= d * 86400;
    const h = Math.floor(s / 3600); s -= h * 3600;
    const m = Math.floor(s / 60); s -= m * 60;
    const pad = (n) => String(n).padStart(2, '0');
    return (d > 0 ? d + '일 ' : '') + pad(h) + ':' + pad(m) + ':' + pad(s);
  }
  function kstShort(ts) {
    return new Intl.DateTimeFormat('ko-KR', {
      timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric',
      hour: '2-digit', minute: '2-digit', hour12: false,
    }).format(new Date(ts)).replace(' ', ' ');
  }

  function tickClock() {
    const el = $('#clockLine');
    if (!el || !state.data) return;
    if (state.market === 'fx') {
      el.innerHTML = '<span class="dot open"></span><b>💱 환율·금 시장</b>' +
        ' <span>· 주중 24시간 거래</span><span>(' + esc((state.data.meta.generated_at_kst || '').replace(' KST', '')) + ' 갱신)</span>' +
        '<span style="flex-basis:100%;color:#9aa1ad;font-size:10.5px">야후 파이낸스 고시 · 약 15분 지연 · 실제 환전에는 은행 스프레드가 붙습니다</span>';
      return;
    }
    const c = state.market === 'us' ? usClock() : krClock();
    const left = c.target - Date.now();
    const note = state.market === 'us'
      ? '정규장 09:30–16:00 ET (한국 23:30~06:00 겨울 / 22:30~05:00 서머타임)'
      : '정규장 09:00–15:30 KST · 장전 동시호가 08:30';
    el.innerHTML =
      '<span class="dot ' + c.cls + '"></span><b>' + esc((state.market === 'us' ? '🇺🇸 ' : '🇰🇷 ') + c.state) + '</b>' +
      ' <span>· ' + esc(c.label) + '까지</span> <b>' + fmtDur(left) + '</b>' +
      ' <span>(' + esc(kstShort(c.target)) + ' KST)</span>' +
      '<span style="flex-basis:100%;color:#9aa1ad;font-size:10.5px">' + esc(note) + '</span>';
  }

  /* ---------------------------------------------------------------- data */
  async function loadData() {
    if (window.__SNAP__) {           /* 단일 파일(오프라인) 모드 */
      state.data = window.__SNAP__;
      const m0 = state.data.meta || {};
      $('#stamp').textContent = (m0.generated_at_kst || '').replace(' KST', '') + ' 갱신 · 15분 지연';
      return;
    }
    let res = null;
    for (let i = 0; i < 3; i++) {
      try {
        res = await fetch('data/stocks.json?t=' + Date.now(), { cache: 'no-store' });
        if (res.ok) break;
      } catch (e) { res = null; }
      await new Promise((r) => setTimeout(r, 500 * (i + 1)));
    }
    if (!res || !res.ok) throw new Error('데이터 응답 ' + (res ? res.status : '실패'));
    state.data = await res.json();
    const meta = state.data.meta || {};
    $('#stamp').textContent = (meta.generated_at_kst || '').replace(' KST', '') + ' 갱신 · 15분 지연';
  }
  async function loadHist(sym) {
    if (state.hist[sym]) return state.hist[sym];
    if (window.__HIST__ && window.__HIST__[sym]) {
      state.hist[sym] = window.__HIST__[sym];
      return state.hist[sym];
    }
    let lastErr = null;
    const stamp = (state.data && state.data.meta && state.data.meta.generated_at) || '';
    const base = 'data/hist/' + encodeURIComponent(sym) + '.json';
    for (let i = 0; i < 3; i++) {
      try {
        /* 데이터 갱신 시각을 캐시 키에 넣어 오래된 히스토리가 남지 않게 한다 */
        const params = [];
        if (stamp) params.push('v=' + encodeURIComponent(stamp));
        if (i) params.push('r=' + Date.now());
        const url = base + (params.length ? '?' + params.join('&') : '');
        const res = await fetch(url, { cache: 'default' });
        if (!res.ok) throw new Error('차트 응답 ' + res.status);
        const j = await res.json();
        state.hist[sym] = j;
        return j;
      } catch (e) {
        lastErr = e;
        await new Promise((r) => setTimeout(r, 600 * (i + 1)));
      }
    }
    throw lastErr || new Error('차트 데이터 없음');
  }

  /* 🦇 차트 패턴(배트·가틀리·W자 쌍바닥) — scripts/pattern_scan.py 가 만든 patterns.json */
  async function loadPatterns() {
    if (window.__PATTERNS__) { state.patterns = window.__PATTERNS__; return; }
    try {
      const res = await fetch('data/patterns.json?t=' + Date.now(), { cache: 'no-store' });
      if (!res.ok) throw new Error('패턴 응답 ' + res.status);
      state.patterns = await res.json();
    } catch (e) {
      state.patterns = null;
    }
  }

  /* ---------------------------------------------------------------- route */
  function parseHash() {
    const raw = (location.hash || '').replace(/^#\/?/, '');
    const parts = raw.split('/').filter(Boolean);
    const market = (parts[0] === 'us' || parts[0] === 'kr' || parts[0] === 'fx') ? parts[0] : state.market;
    const view = parts[1] || 'home';
    const arg = parts[2] ? decodeURIComponent(parts[2]) : null;
    return { market, view, arg };
  }
  function go(path) {
    if (location.hash === path) { route(); return; }
    location.hash = path;
  }
  function href(market, view, arg) {
    return '#/' + market + '/' + view + (arg ? '/' + encodeURIComponent(arg) : '');
  }

  /* ---------------------------------------------------------------- render */
  function route() {
    const r = parseHash();
    const here = location.hash || '#/' + r.market + '/home';
    state.prevHash = (state.lastHash && state.lastHash !== here) ? state.lastHash : null;
    state.market = r.market;
    state.view = r.view;
    state.arg = r.arg;
    if (state.view === 'pattern' && state.market === 'fx') state.market = 'us';
    if (state.charts) { state.charts.forEach((c) => { try { c.remove(); } catch (e) { /* ignore */ } }); state.charts = null; }
    if (state.chart) { try { state.chart.remove(); } catch (e) {} state.chart = null; }
    if (state.ro) { try { state.ro.disconnect(); } catch (e) {} state.ro = null; }
    /* 차트 탭은 화면을 열 때마다 일봉으로 맞추고, 환율은 볼린저밴드도 켜 둔다 */
    if (state.view === 'stock') chartState.mode = 'day';
    if (state.market === 'fx' && state.view === 'rate') { chartState.mode = 'day'; chartState.bb = true; }
    renderTop();
    const app = $('#app');
    let html = '';
    if (!state.data) {
      html = '<div class="empty">데이터를 불러오는 중…</div>';
    } else if (state.market === 'fx') {
      html = (state.view === 'rate') ? viewFxDetail(r.arg) : viewFxHome();
    } else if (state.view === 'pattern') {
      html = viewPattern();
    } else if (state.view === 'map') {
      html = viewMap();
    } else if (state.view === 'theme') {
      html = viewTheme(r.arg);
    } else if (state.view === 'stock') {
      html = viewStock(r.arg);
    } else if (state.view === 'screen') {
      html = viewScreen();
    } else if (state.view === 'spike') {
      html = viewSpike();
    } else if (state.view === 'watch') {
      html = viewWatch();
    } else if (state.view === 'info') {
      html = viewInfo();
    } else {
      html = viewHome();
    }
    app.innerHTML = html;
    window.scrollTo(0, 0);
    state.lastHash = here;
    if (state.view === 'stock') mountChart(r.arg);
    if (state.view === 'map') mountHeatmap();
    if (state.market === 'fx' && state.view === 'rate') mountChart(r.arg);
    tickClock();
  }

  function renderTop() {
    const isFx = state.market === 'fx';
    $('#tabUs').classList.toggle('on', state.market === 'us');
    $('#tabKr').classList.toggle('on', state.market === 'kr');
    $('#tabFx').classList.toggle('on', isFx);
    $('#tabUs').setAttribute('aria-selected', state.market === 'us');
    $('#tabKr').setAttribute('aria-selected', state.market === 'kr');
    $('#tabFx').setAttribute('aria-selected', isFx);
    document.body.classList.toggle('fx-mode', isFx);
    document.querySelectorAll('.tbtn').forEach((b) => {
      const n = b.dataset.nav;
      b.classList.toggle('on', !isFx && (n === state.view || (n === 'home' && state.view === 'home')));
    });
    const strip = $('#indexStrip');
    if (isFx) {
      const list = fxList();
      strip.innerHTML = list.length ? list.map((it) =>
        '<div class="ix"><div class="ix-name">' + esc(isGold(it) ? (it.emoji + ' ' + it.name + ' ' + it.unit) : (it.emoji + ' ' + it.unit)) + '</div>' +
        '<div class="ix-price">' + esc(isGold(it) ? (num0(it.price) + '원') : moneyFx(it.price)) + '</div>' +
        '<div class="ix-chg ' + pctCls(it.change_pct) + '">' + pct(it.change_pct) + '</div></div>').join('')
        : '';
      return;
    }
    const m = marketOf(state.market);
    if (m && m.indices) {
      strip.innerHTML = m.indices.map((ix) => {
        const isFx = ix.symbol === 'KRW=X';
        const price = isFx ? '₩' + axisMoney(ix.price, 'USD') : axisMoney(ix.price, 'USD');
        return '<div class="ix"><div class="ix-name">' + esc(ix.name) + '</div>' +
          '<div class="ix-price">' + esc(price) + '</div>' +
          '<div class="ix-chg ' + pctCls(ix.change_pct) + '">' + pct(ix.change_pct) + '</div></div>';
      }).join('');
    }
  }

  /* ---------------------------------------------------------------- home */
  function viewHome() {
    const m = marketOf(state.market);
    const stocks = m.stocks || {};
    const themes = m.themes || [];
    const list = Object.keys(stocks).map((k) => stocks[k]);
    const gz = list.filter((s) => s.golden_zone).length;
    const f1n = list.filter((s) => s.f1 && s.f1.key === 'hit').length;
    const f1w = list.filter((s) => s.f1 && s.f1.key === 'wait').length;
    const f2n = list.filter((s) => s.f2 && s.f2.key === 'hit').length;
    const f2w = list.filter((s) => s.f2 && s.f2.key === 'wait').length;
    const f3n = list.filter((s) => s.f3 && s.f3.key === 'hit').length;
    const f3w = list.filter((s) => s.f3 && s.f3.key === 'wait').length;
    const hot = themes[0];
    const watched = state.watch.map(findStock).filter(Boolean)
      .filter((s) => s.market === state.market);

    const upN = list.filter((s) => s.change_pct > 0).length;
    const downN = list.filter((s) => s.change_pct < 0).length;
    const spikes = list.filter((s) => s.vol_spike).length;
    const warns = list.filter((s) => s.fake_rally_warn).length;
    const topS = list.slice().sort((a, b) => b.change_pct - a.change_pct)[0];
    const summary =
      '<div class="card" style="padding:12px 14px">' +
        '<div style="font-size:13.5px;font-weight:700;letter-spacing:-.2px">' +
          (hot ? hot.emoji + ' 오늘 ' + (state.market === 'us' ? '미장' : '국장') + '은 <span class="' + pctCls(hot.avg_change) + '">' + esc(hot.name) + ' ' + pct(hot.avg_change) + '</span>이 이끌었어요' : '테마 데이터 준비 중') +
        '</div>' +
        '<div class="hint" style="margin-top:3px">상승 ' + upN + ' · 하락 ' + downN + ' · 골든존 ' + gz + '개 · 거래량 2배↑ ' + spikes + '개' +
          (topS ? ' · 1위 ' + esc(topS.name) + ' ' + pct(topS.change_pct) : '') + '</div>' +
      '</div>';

    const cards =
      '<div class="cards">' +
        card('🔥 지금 유행 테마', hot ? hot.emoji + ' ' + hot.name : '–',
             hot ? pct(hot.avg_change) + ' · ↑' + hot.up + ' ↓' + hot.down : '',
             href(state.market, 'theme', hot ? hot.id : '')) +
        card('🎯 매수후보 · 3대 공식', '① ' + (f1n + f1w) + ' · ② ' + (f2n + f2w) + ' · ③ ' + (f3n + f3w) + '개',
             '딱 맞음 ①' + f1n + ' · ②' + f2n + ' · ③' + f3n + ' · 골든존 ' + gz + '개', href(state.market, 'screen')) +
        card('🔍 종목 검색', '종목·티커 검색', '한글 이름으로도 찾기', 'SEARCH') +
        card('⭐ 관심종목', watched.length + '개 담김',
             watched.length ? watched[0].name + ' ' + pct(watched[0].change_pct) : '별을 눌러 담아두세요',
             href(state.market, 'watch')) +
        '<button class="alertcard" data-go="' + href(state.market, 'spike') + '">' +
          '<div class="ac-l"><b>🔥 거래량 급증 ' + spikes + '개</b>' +
            '<span>20일 평균 2배 이상 · ' + (warns ? '매물 출회·자금유입 경고 ' + warns + '개' : '경고 없음') + '</span></div>' +
          '<span class="chev">›</span>' +
        '</button>' +
        '<button class="alertcard" data-go="' + href(state.market, 'map') + '" style="background:linear-gradient(135deg,#eef4ff,#fff);border-color:#cddffa">' +
          '<div class="ac-l"><b style="color:#1d4ed8">🗺️ 테마 지도</b>' +
            '<span style="color:#1e3a8a">테마·종목 등락률을 한 장에 — 지금 주도 테마 찾기</span></div>' +
          '<span class="chev">›</span>' +
        '</button>' +
      '</div>';

    const rows = themes.map((t) => {
      const l = t.leader;
      return '<button class="theme-row" data-go="' + href(state.market, 'theme', t.id) + '">' +
        '<span class="emoji">' + t.emoji + '</span>' +
        '<div class="tr-main">' +
          '<div class="tr-name">' + esc(t.name) + ' <span class="cnt">↑' + t.up + ' ↓' + t.down + '</span></div>' +
          '<div class="tr-leader"><span class="badge leader">대장</span>' + esc(l.name) +
            ' <span style="font-family:ui-monospace,Menlo,monospace;font-size:10.5px;color:#9aa1ad">' + esc(l.symbol) + '</span>' +
            ' <span class="pct ' + pctCls(l.change_pct) + '">' + pct(l.change_pct) + '</span></div>' +
        '</div>' +
        '<div class="tr-right"><span class="avg pct ' + pctCls(t.avg_change) + '">' + pct(t.avg_change) + '</span>' +
          '<span class="chev">›</span></div>' +
      '</button>';
    }).join('');

    const meta = state.data.meta;
    return '<div style="display:flex;justify-content:space-between;align-items:center;margin:2px 2px 8px">' +
        '<div class="hint">테마 평균 등락률 순 · ' + (state.market === 'us' ? '미국장' : '국장') + ' ' + list.length + '종목</div>' +
        '<button class="chip" id="btnReload" style="font-size:11px">⟳ 새로고침</button>' +
      '</div>' +
      summary +
      cards +
      '<div class="sec-title"><h2>오늘의 뜨거운 테마</h2><button class="chip" data-go="' + href(state.market, 'map') + '" style="font-size:11px;font-weight:800">🗺️ 지도로 보기</button></div>' +
      rows +
      '<div class="card" style="margin-top:10px">' +
        '<h3>📌 이 화면 쓰는 법</h3>' +
        '<div class="kv"><span class="k">골든존</span><span class="v">200일선 ±3% 또는 RSI 35~45 눌림</span></div>' +
        '<div class="kv"><span class="k">공식 ①·②·③</span><span class="v">200일선 돌파·지지 / 바닥 반등 단타 / 주봉+일봉 과매도</span></div>' +
        '<div class="kv"><span class="k">4중 필터</span><span class="v">추세 · RSI · 거래량/양봉 · 손익비</span></div>' +
        '<div class="kv"><span class="k">볼린저밴드</span><span class="v">20일선 ±2표준편차 (상단 돌파=과열, 하단 근접=반등 자리)</span></div>' +
        '<div class="kv"><span class="k">거래량 배수</span><span class="v">20일 평균 대비 · 2배 이상이면 🔥 급증</span></div>' +
        '<div class="kv"><span class="k">경고</span><span class="v">윗꼬리 + 거래량 = 매물 출회 의심 · CMF 음수 = 자금유입 약함</span></div>' +
        '<div class="kv"><span class="k">데이터</span><span class="v">' + esc(meta.delay_note) + '</span></div>' +
        '<div style="margin-top:10px"><button class="chip" data-go="' + href(state.market, 'info') + '">자세한 안내 · 한계 보기 →</button></div>' +
      '</div>';
  }

  function card(label, value, sub, target) {
    const attr = target === 'SEARCH' ? 'data-search="1"' : 'data-go="' + target + '"';
    return '<button class="scard" ' + attr + '>' +
      '<span class="lbl">' + label + '</span>' +
      '<span class="val">' + esc(value) + '</span>' +
      '<span class="sub2">' + sub + '</span></button>';
  }

  /* ---------------------------------------------------------------- fx */
  function fxSignalOf(it) { return (it && it.signal) || { key: 'hold', label: '⚪ 관망', note: '' }; }
  function fxSignalCls(key) { return key === 'buy' ? 'buy' : (key === 'sell' ? 'sell' : 'hold'); }
  function fxBbTxt(it) { return it.bb_pos || '–'; }

  function fxRangeBar(it) {
    const pos = it.pos52 == null ? 50 : clamp(it.pos52, 0, 100);
    const mv = (v) => (isGold(it) ? num0(v) + '원' : moneyFx(v));
    return '<div class="fx-range">' +
      '<div class="bar"><span class="mark" style="left:' + pos + '%"></span></div>' +
      '<div class="lbl"><span>52주 최저 ' + mv(it.low52) + '</span>' +
        '<span>현재 ' + (it.pos52 == null ? '–' : it.pos52 + '%') + '</span>' +
        '<span>최고 ' + mv(it.high52) + '</span></div>' +
    '</div>';
  }

  /* 금 카드 — 1g 원화를 크게, 한 돈·국제 $/oz를 보조로 */
  function goldCard(it) {
    const sig = fxSignalOf(it);
    const dist = it.ma200_dist_pct == null ? '–' :
      (it.ma200_dist_pct > 0 ? '+' : '') + it.ma200_dist_pct + '%';
    return '<button class="fxcard goldcard" data-go="' + href('fx', 'rate', it.code) + '">' +
      '<div class="fxcard-top">' +
        '<div class="fxcard-l">' +
          '<div class="fxcard-name">' + it.emoji + ' ' + esc(it.name) +
            ' <span class="fxcard-unit">' + esc(it.unit) + ' · 국제 시세</span></div>' +
          '<div class="fxcard-sig"><span class="chip ' + fxSignalCls(sig.key) + '">' + esc(sig.label) + '</span></div>' +
        '</div>' +
        '<div class="fxcard-r">' +
          '<div class="fxcard-px">' + num0(it.price) + '<span class="won">원/g</span></div>' +
          '<div class="pct ' + pctCls(it.change_pct) + '">' + pct(it.change_pct) +
            ' <span class="fxcard-diff">' + (it.change > 0 ? '+' : '') + num0(it.change) + '원</span></div>' +
        '</div>' +
      '</div>' +
      '<div class="gold-sub">' +
        '<span>한 돈(3.75g) <b>' + num0(it.price_don) + '원</b></span>' +
        '<span>국제 <b>' + goldOz(it.price_oz) + '/oz</b></span>' +
      '</div>' +
      '<div class="fxcard-meta">RSI ' + (it.rsi14 == null ? '–' : it.rsi14) +
        ' · 200일선 ' + esc(dist) + ' · ' + esc(fxBbTxt(it)) + '</div>' +
      fxRangeBar(it) +
      '<div class="chev-line">일봉·주봉 차트 · 200일선 · 볼린저 · RSI 보기 <span class="chev">›</span></div>' +
    '</button>';
  }

  function viewFxHome() {
    const list = fxList();
    if (!list.length) {
      return '<div class="empty">환율 데이터를 불러오지 못했습니다.<br>잠시 후 다시 열어주세요.</div>';
    }
    const buyN = list.filter((it) => fxSignalOf(it).key === 'buy').length;
    const sellN = list.filter((it) => fxSignalOf(it).key === 'sell').length;
    const holdN = list.length - buyN - sellN;

    let html = '<div class="card" style="padding:12px 14px">' +
      '<div style="font-size:13.5px;font-weight:700;letter-spacing:-.2px">💱 달러·엔화·유로·금 — 지금 환전·금 사기 좋은 자리인지 한눈에</div>' +
      '<div class="hint" style="margin-top:3px">🟢 매수 관심 <b>' + buyN + '</b> · 🔴 매도 고려 <b>' + sellN +
        '</b> · ⚪ 관망 <b>' + holdN + '</b> · 기준: RSI(14) · 볼린저밴드 · 200일선</div>' +
    '</div>';

    html += '<div class="fxlist">' + list.map((it) => {
      if (isGold(it)) return goldCard(it);
      const sig = fxSignalOf(it);
      const dist = it.ma200_dist_pct == null ? '–' :
        (it.ma200_dist_pct > 0 ? '+' : '') + it.ma200_dist_pct + '%';
      return '<button class="fxcard" data-go="' + href('fx', 'rate', it.code) + '">' +
        '<div class="fxcard-top">' +
          '<div class="fxcard-l">' +
            '<div class="fxcard-name">' + it.emoji + ' ' + esc(it.name) +
              ' <span class="fxcard-unit">' + esc(it.unit) + '</span></div>' +
            '<div class="fxcard-sig"><span class="chip ' + fxSignalCls(sig.key) + '">' + esc(sig.label) + '</span></div>' +
          '</div>' +
          '<div class="fxcard-r">' +
            '<div class="fxcard-px">' + group3(fixed(it.price, 2)) + '<span class="won">원</span></div>' +
            '<div class="pct ' + pctCls(it.change_pct) + '">' + pct(it.change_pct) +
              ' <span class="fxcard-diff">' + moneyFxDiff(it.change) + '</span></div>' +
          '</div>' +
        '</div>' +
        '<div class="fxcard-meta">RSI ' + (it.rsi14 == null ? '–' : it.rsi14) +
          ' · 200일선 ' + esc(dist) + ' · ' + esc(fxBbTxt(it)) + '</div>' +
        fxRangeBar(it) +
        '<div class="chev-line">일봉 차트 · 200일선 · 볼린저 · RSI 보기 <span class="chev">›</span></div>' +
      '</button>';
    }).join('') + '</div>';

    html += '<div class="card"><h3>🧭 환테크 신호 읽는 법</h3>' +
      '<div class="kv"><span class="k">🟢 매수 관심 구간</span><span class="v">RSI 30 이하 · 볼린저 하단 · 200일선 3% 이상 아래</span></div>' +
      '<div class="kv"><span class="k">🔴 매도·환전 고려</span><span class="v">RSI 70 이상 · 볼린저 상단 근접</span></div>' +
      '<div class="kv"><span class="k">⚪ 관망</span><span class="v">그 사이 — 급하지 않으면 기다리기</span></div>' +
      '<div class="hint" style="margin-top:8px;line-height:1.6">환율이 <b>내려가면 원화가 강해진 것</b>이라 달러·엔을 사기 좋은 자리, ' +
      '<b>올라가면 원화가 약해진 것</b>이라 이미 산 달러를 일부 환전할 자리입니다. 주식과 반대로 읽으면 헷갈리니 숫자보다 신호를 보세요.</div>' +
      '<div class="hint" style="margin-top:6px;line-height:1.6">🥇 <b>금</b>도 같은 신호를 씁니다. 다만 국제 금($/oz)을 <b>1g당 원화</b>로 바꿔 보여주고, 카드마다 <b>한 돈(3.75g)</b> 환산가를 같이 적었습니다.</div>' +
    '</div>';

    html += '<div class="card"><h3>💡 토스뱅크 외화통장으로 소액 환테크</h3>' +
      '<div class="hint" style="line-height:1.7">' +
      '· 한 번에 다 바꾸지 말고 <b>3~5번 나눠서</b> 환전하면 평균 단가를 낮출 수 있어요.<br>' +
      '· 신호가 🟢일 때 조금씩 담고, 🔴일 때 일부 환전하는 식으로 씁니다.<br>' +
      '· 앱에 보이는 <b>환전 환율에는 은행 스프레드(수수료)가 붙어</b> 여기 고시 환율과 조금 달라요. 우대율을 꼭 확인하세요.<br>' +
      '· 엔화는 <b>100엔당 원화</b>로 표시합니다 — 지금은 100엔에 ' +
        (fxItem('JPY') ? moneyFx(fxItem('JPY').price) : '–') + '입니다.<br>' +
      '· 환율에는 기업 실적·애널리스트 목표가가 없어서 그 카드는 빼고, 차트와 지표만 보여줍니다.' +
      '</div></div>';

    html += '<div class="card"><div class="hint">' + esc((state.data.meta && state.data.meta.disclaimer) || '') + '</div></div>';
    return html;
  }

  function viewFxDetail(code) {
    const it = fxItem(code);
    if (!it) return '<div class="empty">환율을 찾을 수 없습니다.</div>';
    if (isGold(it)) return viewGoldDetail(it);
    const sig = fxSignalOf(it);
    const cur = 'KRW';
    const dist = it.ma200_dist_pct == null ? null : it.ma200_dist_pct;

    let html = '<div class="pagehead"><button class="backbtn" data-go="' + href('fx', 'home') + '">‹</button>' +
      '<div><h2>' + it.emoji + ' ' + esc(it.name) + '</h2><div class="ph-sub">' + esc(it.unit) + ' 기준 · ' +
      esc(it.symbol) + '</div></div></div>';

    html += '<div class="stock-head">' +
      '<div class="sh-top"><div class="sh-title">' +
        '<div class="sh-name">' + it.emoji + ' ' + esc(it.name) + ' <span style="font-size:12px;font-weight:700;color:#8b93a1">' + esc(it.unit) + '</span></div>' +
        '<div class="sh-tick">' + esc(it.symbol) + ' · 1' + (it.code === 'JPY' ? '00엔' : (it.code === 'USD' ? '달러' : '유로')) + ' 기준</div>' +
      '</div></div>' +
      '<div class="sh-price"><span class="big">' + moneyFx(it.price) + '</span>' +
        '<span class="diff ' + pctCls(it.change_pct) + '">' + pct(it.change_pct) + '</span></div>' +
      '<div class="sh-krw">전일 ' + moneyFx(it.prev_close) + ' · ' + moneyFxDiff(it.change) + ' · ' +
        esc((state.data.meta.generated_at_kst || '').replace(' KST', '')) + ' 갱신</div>' +
      '<div class="sh-tags">' +
        '<span class="chip ' + fxSignalCls(sig.key) + '">' + esc(sig.label) + '</span>' +
        '<span class="tag rsi ' + (it.rsi_state_key || 'na') + '">RSI ' + (it.rsi14 == null ? '–' : it.rsi14) +
          ' · ' + esc(it.rsi_state || '–') + '</span>' +
        (it.bb_pos_key === 'hot' ? '<span class="tag bbhot">📈 ' + esc(it.bb_pos) + '</span>' :
          (it.bb_pos_key === 'cold' ? '<span class="tag bbcold">📉 ' + esc(it.bb_pos) + '</span>' : '')) +
        (dist != null ? '<span class="tag">200일선 ' + (dist > 0 ? '+' : '') + dist + '%</span>' : '') +
      '</div>' +
      '<div class="range52"><div class="lbl"><span>52주 최저 ' + moneyFx(it.low52) + '</span><span>52주 최고 ' + moneyFx(it.high52) + '</span></div>' +
        '<div class="bar"><span class="mark" style="left:' + (it.pos52 == null ? 50 : clamp(it.pos52, 0, 100)) + '%"></span></div>' +
        '<div class="lbl"><span>현재 위치 ' + (it.pos52 == null ? '–' : it.pos52 + '%') + '</span>' +
          '<span>오늘 ' + moneyFx(it.day_low) + ' ~ ' + moneyFx(it.day_high) + '</span></div>' +
      '</div>' +
    '</div>';

    html += '<div class="fxsig ' + fxSignalCls(sig.key) + '">' +
      '<div class="fxsig-t">' + esc(sig.label) + '</div>' +
      '<div class="fxsig-n">' + esc(sig.note || '') + '</div>' +
      '<div class="fxsig-hint">' + (sig.key === 'buy'
        ? '🟢 달러·엔이 싸진 자리 — 한 번에 다 사지 말고 3~5번 나눠 담기'
        : (sig.key === 'sell'
          ? '🔴 비싼 자리 — 이미 갖고 있다면 일부만 환전하고 더 오르는지 보기'
          : '⚪ 중간 — 급한 환전이 아니면 조금 더 기다리기')) + '</div>' +
    '</div>';

    html += '<div class="card"><h3>📊 환율 지표</h3>' +
      '<div class="kv"><span class="k">현재 / 전일</span><span class="v">' + moneyFx(it.price) + ' / ' + moneyFx(it.prev_close) + '</span></div>' +
      '<div class="kv"><span class="k">200일선 (골든선)</span><span class="v">' + moneyFx(it.ma200) +
        (dist != null ? ' (' + (dist > 0 ? '+' : '') + dist + '%)' : '') + '</span></div>' +
      '<div class="kv"><span class="k">60일선 / 20일선</span><span class="v">' + moneyFx(it.ma60) + ' / ' + moneyFx(it.ma20) + '</span></div>' +
      '<div class="kv"><span class="k">RSI(14)</span><span class="v">' + (it.rsi14 == null ? '–' : it.rsi14) +
        ' <span class="chip rsi ' + esc(it.rsi_state_key || 'na') + '">' + esc(it.rsi_state || '–') + '</span></span></div>' +
      '<div class="kv"><span class="k">볼린저 상단 / 중심 / 하단</span><span class="v">' + moneyFx(it.bb_upper) + ' / ' +
        moneyFx(it.bb_mid) + ' / ' + moneyFx(it.bb_lower) + '</span></div>' +
      '<div class="kv"><span class="k">밴드 위치(%B)</span><span class="v">' +
        (it.bb_pct_b == null ? '–' : it.bb_pct_b + ' <span class="hint">(0=하단, 100=상단)</span>') + '</span></div>' +
      '<div class="kv"><span class="k">52주 최저 ~ 최고</span><span class="v">' + moneyFx(it.low52) + ' ~ ' + moneyFx(it.high52) + '</span></div>' +
      '<div class="kv"><span class="k">최근 5일 등락</span><span class="v ' + pctCls(it.chg5) + '">' +
        (it.chg5 == null ? '–' : (it.chg5 > 0 ? '+' : '') + it.chg5 + '%') + '</span></div>' +
      '<div class="hint" style="margin-top:8px;line-height:1.6">달러·엔 환율이 <b>200일선 아래</b>면 최근 추세보다 싸다는 뜻이고, ' +
      '<b>볼린저 상단</b>에 붙으면 단기 과열입니다. 환율은 거래량 데이터가 없어 차트에 거래량은 표시하지 않습니다.</div>' +
    '</div>';

    html += '<div class="card chartcard">' +
      '<div class="chart-toolbar">' +
        '<div class="seg"><button class="chart-tab on" data-chart="day">일봉</button><button class="chart-tab" data-chart="week">주봉</button></div>' +
        '<div class="toggles">' +
          '<button class="tg on" data-tg="ma">200일선</button>' +
          '<button class="tg on" data-tg="zone">±3% 밴드</button>' +
          '<button class="tg bb' + (chartState.bb ? ' on' : '') + '" data-tg="bb">볼린저밴드</button>' +
          '<button class="tg rsi' + (chartState.rsi ? ' on' : '') + '" data-tg="rsi">RSI</button>' +
        '</div>' +
      '</div>' +
      '<div id="chart"></div>' +
      '<div class="legend" id="chartLegend">불러오는 중…</div>' +
      '<div class="legend rsi-legend" id="rsiLegend"' + (chartState.rsi ? '' : ' hidden') + '>RSI(14) 불러오는 중…</div>' +
      '<div class="chart-note">🟠 200일선 · 🟣 볼린저밴드(20일 ±2표준편차) · 아래 RSI 패널의 70은 과열, 30은 과매도 기준선입니다. ' +
        '주봉은 200일선을 40주선·RSI를 주봉 14주 기준으로 환산합니다.</div>' +
    '</div>';

    html += '<div class="card"><h3>📌 이 환율 보는 법</h3><div class="hint" style="line-height:1.7">' +
      esc(it.desc) + '<br><br>' +
      '· <b>숫자가 커지면</b> 원화가 약해진 것 — 달러·엔이 비싸졌다는 뜻입니다.<br>' +
      '· <b>숫자가 작아지면</b> 원화가 강해진 것 — 사기 좋은 자리일 수 있습니다.<br>' +
      '· 신호는 RSI·볼린저·200일선을 함께 본 참고값이고, 실제 환전 환율은 은행 스프레드 때문에 다릅니다.' +
    '</div></div>';

    html += '<div class="card"><div class="hint">' + esc((state.data.meta && state.data.meta.disclaimer) || '') + '</div></div>';
    return html;
  }

  /* 금 상세 — 원/g 기준 + 한 돈·국제 $/oz 보조 */
  function viewGoldDetail(it) {
    const sig = fxSignalOf(it);
    const dist = it.ma200_dist_pct;
    const up = (v) => (v > 0 ? '+' : '') + num0(v) + '원';
    const stamp = (state.data.meta && state.data.meta.generated_at_kst || '').replace(' KST', '');

    let html = '<div class="pagehead"><button class="backbtn" data-go="' + href('fx', 'home') + '">‹</button>' +
      '<div><h2>🥇 금</h2><div class="ph-sub">국제 금 선물(COMEX) ' + esc(it.symbol) + ' → 원화 1g 환산</div></div></div>';

    html += '<div class="stock-head">' +
      '<div class="sh-top"><div class="sh-title">' +
        '<div class="sh-name">🥇 금 <span style="font-size:12px;font-weight:700;color:#8b93a1">1g</span></div>' +
        '<div class="sh-tick">' + esc(it.symbol) + ' · $/oz ÷ 31.1035 × USD/KRW</div>' +
      '</div></div>' +
      '<div class="sh-price"><span class="big">' + num0(it.price) + '원/g</span>' +
        '<span class="diff ' + pctCls(it.change_pct) + '">' + pct(it.change_pct) + '</span></div>' +
      '<div class="sh-krw">전일 ' + num0(it.prev_close) + '원/g · ' + up(it.change) + ' · ' +
        (it.as_of ? '국제 ' + esc(it.as_of) + ' 종가 · ' : '') + esc(stamp) + ' 갱신</div>' +
      '<div class="gold-sub">' +
        '<span>한 돈(3.75g) <b>' + num0(it.price_don) + '원</b></span>' +
        '<span>국제 <b>' + goldOz(it.price_oz) + '/oz</b> ' +
          '<span class="' + pctCls(it.oz_change_pct) + '">' + pct(it.oz_change_pct) + '</span></span>' +
      '</div>' +
      '<div class="sh-tags">' +
        '<span class="chip ' + fxSignalCls(sig.key) + '">' + esc(sig.label) + '</span>' +
        '<span class="tag rsi ' + (it.rsi_state_key || 'na') + '">RSI ' + (it.rsi14 == null ? '–' : it.rsi14) +
          ' · ' + esc(it.rsi_state || '–') + '</span>' +
        (it.bb_pos_key === 'hot' ? '<span class="tag bbhot">📈 ' + esc(it.bb_pos) + '</span>' :
          (it.bb_pos_key === 'cold' ? '<span class="tag bbcold">📉 ' + esc(it.bb_pos) + '</span>' : '')) +
        (dist != null ? '<span class="tag">200일선 ' + (dist > 0 ? '+' : '') + dist + '%</span>' : '') +
      '</div>' +
      '<div class="range52"><div class="lbl"><span>52주 최저 ' + num0(it.low52) + '원</span><span>52주 최고 ' + num0(it.high52) + '원</span></div>' +
        '<div class="bar"><span class="mark" style="left:' + (it.pos52 == null ? 50 : clamp(it.pos52, 0, 100)) + '%"></span></div>' +
        '<div class="lbl"><span>현재 위치 ' + (it.pos52 == null ? '–' : it.pos52 + '%') + '</span>' +
          '<span>오늘 ' + num0(it.day_low) + ' ~ ' + num0(it.day_high) + '원</span></div>' +
      '</div>' +
    '</div>';

    html += '<div class="fxsig ' + fxSignalCls(sig.key) + '">' +
      '<div class="fxsig-t">' + esc(sig.label) + '</div>' +
      '<div class="fxsig-n">' + esc(sig.note || '') + '</div>' +
      '<div class="fxsig-hint">' + (sig.key === 'buy'
        ? '🟢 싸진 자리 — 한 번에 다 사지 말고 3~5번 나눠 담기'
        : (sig.key === 'sell'
          ? '🔴 비싼 자리 — 갖고 있다면 일부만 팔고 더 오르는지 보기'
          : '⚪ 중간 — 급하지 않으면 조금 더 기다리기')) + '</div>' +
    '</div>';

    html += '<div class="card"><h3>📊 금 지표 (1g 원화 기준)</h3>' +
      '<div class="kv"><span class="k">현재 / 전일</span><span class="v">' + num0(it.price) + '원 / ' + num0(it.prev_close) + '원</span></div>' +
      '<div class="kv"><span class="k">한 돈(3.75g)</span><span class="v">' + num0(it.price_don) + '원</span></div>' +
      '<div class="kv"><span class="k">국제 시세</span><span class="v">' + goldOz(it.price_oz) + '/oz ' +
        '<span class="' + pctCls(it.oz_change_pct) + '">' + pct(it.oz_change_pct) + '</span> · 환율 ' + num0(it.usdkrw) + '원</span></div>' +
      '<div class="kv"><span class="k">200일선 (골든선)</span><span class="v">' + num0(it.ma200) +
        (dist != null ? ' (' + (dist > 0 ? '+' : '') + dist + '%)' : '') + '</span></div>' +
      '<div class="kv"><span class="k">60일선 / 20일선</span><span class="v">' + num0(it.ma60) + ' / ' + num0(it.ma20) + '</span></div>' +
      '<div class="kv"><span class="k">RSI(14)</span><span class="v">' + (it.rsi14 == null ? '–' : it.rsi14) +
        ' <span class="chip rsi ' + esc(it.rsi_state_key || 'na') + '">' + esc(it.rsi_state || '–') + '</span></span></div>' +
      '<div class="kv"><span class="k">볼린저 상단 / 중심 / 하단</span><span class="v">' + num0(it.bb_upper) + ' / ' +
        num0(it.bb_mid) + ' / ' + num0(it.bb_lower) + '</span></div>' +
      '<div class="kv"><span class="k">밴드 위치(%B)</span><span class="v">' +
        (it.bb_pct_b == null ? '–' : it.bb_pct_b + ' <span class="hint">(0=하단, 100=상단)</span>') + '</span></div>' +
      '<div class="kv"><span class="k">52주 최저 ~ 최고</span><span class="v">' + num0(it.low52) + ' ~ ' + num0(it.high52) + '원</span></div>' +
      '<div class="kv"><span class="k">최근 5일 등락</span><span class="v ' + pctCls(it.chg5) + '">' +
        (it.chg5 == null ? '–' : (it.chg5 > 0 ? '+' : '') + it.chg5 + '%') + '</span></div>' +
    '</div>';

    html += '<div class="card chartcard">' +
      '<div class="chart-toolbar">' +
        '<div class="seg"><button class="chart-tab on" data-chart="day">일봉</button><button class="chart-tab" data-chart="week">주봉</button></div>' +
        '<div class="toggles">' +
          '<button class="tg on" data-tg="ma">200일선</button>' +
          '<button class="tg on" data-tg="zone">±3% 밴드</button>' +
          '<button class="tg bb' + (chartState.bb ? ' on' : '') + '" data-tg="bb">볼린저밴드</button>' +
          '<button class="tg rsi' + (chartState.rsi ? ' on' : '') + '" data-tg="rsi">RSI</button>' +
        '</div>' +
      '</div>' +
      '<div id="chart"></div>' +
      '<div class="legend" id="chartLegend">불러오는 중…</div>' +
      '<div class="legend rsi-legend" id="rsiLegend"' + (chartState.rsi ? '' : ' hidden') + '>RSI(14) 불러오는 중…</div>' +
      '<div class="chart-note">🟠 200일선 · 🟣 볼린저밴드(20일 ±2표준편차) · 아래 RSI 패널의 70은 과열, 30은 과매도 기준선입니다. ' +
        '세로축 숫자는 모두 <b>1g당 원화(원/g)</b>이고, 주봉은 200일선을 40주선·RSI를 주봉 14주 기준으로 환산합니다.</div>' +
    '</div>';

    html += '<div class="card"><h3>📌 이 금 시세 보는 법</h3><div class="hint" style="line-height:1.7">' +
      esc(it.desc) + '<br><br>' +
      '· <b>1g 원화 = 국제 금($/oz) ÷ 31.1035 × 달러/원</b> — 환율이 오르면 국제 금값이 그대로여도 원화 금값은 올라갑니다.<br>' +
      '· <b>1돈 = 3.75g</b>. 금방 가격에는 부가세·디자인·가공비가 붙어서 여기 숫자와 차이가 있습니다.<br>' +
      '· <b>숫자가 커지면</b> 금이 비싸진 것 — 신호(🟢/⚪/🔴)와 차트 위치를 같이 보세요.<br>' +
      '· 신호는 RSI·볼린저·200일선을 함께 본 참고값이고, 금 선물은 만기 롤이 있어 거래량 패널은 그리지 않습니다.' +
    '</div></div>';

    html += '<div class="card"><div class="hint">' + esc((state.data.meta && state.data.meta.disclaimer) || '') + '</div></div>';
    return html;
  }

  /* ---------------------------------------------------------------- theme */
  /* ---------------------------------------------------------------- map */
  /* 테마 지도: 테마 블록을 거래대금 비중으로 트리맵에 깔고,
     안쪽 종목 타일은 등락률에 따라 코랄(상승)·파랑(하락) 강도를 입힌다. */
  const HEAT_STEPS = [0.4, 1, 2.5, 5];

  function heatOf(p) {
    if (p == null || isNaN(p) || Math.abs(p) < 0.05) return { c: 'h-f', wt: '' };
    const a = Math.abs(p);
    let lv = 0;
    HEAT_STEPS.forEach((t, i) => { if (a >= t) lv = i + 1; });
    return { c: (p > 0 ? 'h-u' : 'h-d') + lv, wt: lv >= 3 ? ' wt' : '' };
  }

  /* squarified treemap — 비율 좋은 타일로 나눈다 */
  function squarify(items, x, y, w, h) {
    const raw = items.map((it) => ({ v: Math.max(it.v || 0, 1e-6), it }));
    let total = 0;
    raw.forEach((o) => { total += o.v; });
    if (!total || w <= 0 || h <= 0) return [];
    const k = (w * h) / total;                 /* 값을 넓이(px²)로 환산 */
    const list = raw.map((o) => ({ v: o.v * k, it: o.it })).sort((a, b) => b.v - a.v);
    const out = [];
    let X = x, Y = y, W = w, H = h, i = 0;
    while (i < list.length && W > 0.5 && H > 0.5) {
      const side = Math.max(W, H);
      let sum = 0, best = Infinity, end = i + 1;
      for (let j = i; j < list.length; j++) {
        const s2 = sum + list[j].v, ratio = stripRatio(list, i, j + 1, s2, side);
        if (j === i || ratio <= best + 1e-9) { best = ratio; sum = s2; end = j + 1; } else break;
      }
      const thick = sum / side;
      if (W >= H) {
        let cx = X;
        for (let k2 = i; k2 < end; k2++) {
          const ww = list[k2].v / thick;
          out.push({ it: list[k2].it, x: cx, y: Y, w: ww, h: thick });
          cx += ww;
        }
        Y += thick; H -= thick;
      } else {
        let cy = Y;
        for (let k3 = i; k3 < end; k3++) {
          const hh = list[k3].v / thick;
          out.push({ it: list[k3].it, x: X, y: cy, w: thick, h: hh });
          cy += hh;
        }
        X += thick; W -= thick;
      }
      i = end;
    }
    return out;
  }
  function stripRatio(list, s, e, sum, side) {
    const t = sum / side;
    let mx = 0;
    for (let i = s; i < e; i++) {
      const L = list[i].v / t, r = L > t ? L / t : t / L;
      if (r > mx) mx = r;
    }
    return mx;
  }
  function shortName(n, maxW) {
    const chars = Math.max(2, Math.floor((maxW - 3) / 9.6));
    const s = String(n == null ? '' : n);
    return s.length <= chars ? s : s.slice(0, chars - 1) + '…';
  }

  /* 테마별 구성 종목과 거래대금 비중. 제곱근으로 압축해 작은 테마도 보이게 둔다 */
  function mapGroups() {
    const m = marketOf(state.market);
    const stocks = (m && m.stocks) || {};
    const by = {}, order = [];
    Object.keys(stocks).forEach((sym) => {
      const s = stocks[sym];
      (s.themes || []).forEach((t) => {
        if (!by[t.id]) { by[t.id] = { id: t.id, name: t.name, emoji: t.emoji || '', members: [], lead: null }; order.push(t.id); }
        by[t.id].members.push(s);
        if (t.role === '대장') by[t.id].lead = s;
      });
    });
    (m && m.themes || []).forEach((t) => {
      const g = by[t.id];
      if (!g) return;
      if (t.emoji) g.emoji = t.emoji;
      g.avg = t.avg_change;
      g.up = t.up;
      g.down = t.down;
    });
    let totW = 0;
    return order.map((id) => {
      const g = by[id];
      let w = 0, sum = 0;
      g.members.forEach((s) => {
        w += Math.max((s.price || 0) * (s.volume || 0), 1);
        sum += (s.change_pct || 0);
      });
      g.turnover = w;
      totW += w;
      /* 시장 안에서의 거래대금 비중, 제곱근으로 압축해 작은 테마도 보이게 */
      g.weight = 0;
      if (g.avg == null) g.avg = g.members.length ? sum / g.members.length : 0;
      if (g.up == null) g.up = g.members.filter((s) => s.change_pct > 0).length;
      if (g.down == null) g.down = g.members.filter((s) => s.change_pct < 0).length;
      if (!g.lead) g.lead = g.members.slice().sort((a, b) => (b.change_pct || 0) - (a.change_pct || 0))[0];
      return g;
    }).map((g) => { g.weight = Math.sqrt((g.turnover || 0) / (totW || 1)); return g; });
  }

  function viewMap() {
    const groups = mapGroups();
    const ranked = groups.slice().sort((a, b) => b.avg - a.avg);
    const hot = ranked[0];
    const mkName = state.market === 'us' ? '미장' : '국장';
    const list = Object.keys((marketOf(state.market) || {}).stocks || {});
    const maxAbs = ranked.reduce((mx, g) => Math.max(mx, Math.abs(g.avg)), 1);

    let html = '<div class="pagehead">' +
      '<button class="backbtn" data-go="' + href(state.market, 'home') + '">‹</button>' +
      '<div><h2>🗺️ 테마 지도</h2>' +
      '<div class="ph-sub">' + (state.market === 'us' ? '미국장' : '국장') + ' ' + list.length + '종목 · ' + groups.length + '개 테마</div></div></div>';

    html += '<div class="card" style="padding:12px 14px">' +
      '<div style="font-size:13.5px;font-weight:700;letter-spacing:-.2px">' +
        (hot ? hot.emoji + ' 오늘 ' + mkName + '은 <span class="' + pctCls(hot.avg) + '">' + esc(hot.name) + ' ' + pct(hot.avg) + '</span>이 이끌었어요'
            : '테마 데이터 준비 중') + '</div>' +
      '<div class="hint" style="margin-top:3px">↑' + (hot ? hot.up : 0) + ' · ↓' + (hot ? hot.down : 0) +
        ' · ' + (hot ? hot.members.length : 0) + '종목 · 대장 ' + esc(hot && hot.lead ? hot.lead.name : '–') +
        (hot && hot.lead ? ' <span class="' + pctCls(hot.lead.change_pct) + '">' + pct(hot.lead.change_pct) + '</span>' : '') + '</div>' +
      '</div>';

    html += '<div class="card" style="padding:12px 12px 12px">' +
      '<div style="display:flex;align-items:baseline;justify-content:space-between;margin:0 2px 8px">' +
        '<h3 style="margin:0">🗺️ 테마 히트맵</h3><span class="hint">크기 = 거래대금 비중</span></div>' +
      '<div class="heat" id="heatHost"></div>' +
      '<div class="legend">' +
        '<span class="lg h-d4"></span><span>-5%</span>' +
        '<span class="lg h-d1"></span><span>-1%</span>' +
        '<span class="lg h-f"></span><span>0</span>' +
        '<span class="lg h-u1"></span><span>+1%</span>' +
        '<span class="lg h-u4"></span><span>+5%</span>' +
        '<span class="sp"></span><span>블록=테마 · 안쪽=종목</span>' +
      '</div>' +
      '<div class="mapnote">테마를 누르면 대장주·관련주, 종목 타일을 누르면 그 종목 상세로 갑니다.</div>' +
      '</div>';

    html += '<div class="sec-title"><h2>주도 테마 순위</h2><small>평균 등락률</small></div>';
    html += '<div class="card" style="padding:0;overflow:hidden">' + ranked.map((g, i) => {
      const w = Math.max(3, Math.round(Math.abs(g.avg) / maxAbs * 100));
      return '<button class="maprow" data-go="' + href(state.market, 'theme', g.id) + '">' +
        '<span class="rk">' + (i + 1) + '</span>' +
        '<span class="tnm">' + g.emoji + ' ' + esc(g.name) + '</span>' +
        '<span class="tav pct ' + pctCls(g.avg) + '">' + pct(g.avg) + '</span>' +
        '<span class="tbar"><span class="track"><i class="' + heatOf(g.avg).c + '" style="width:' + w + '%"></i></span>' +
          '<span class="tcnt">↑' + g.up + ' ↓' + g.down + ' · ' + g.members.length + '종목</span></span>' +
        '</button>';
    }).join('') + '</div>';

    return html;
  }

  function mountHeatmap() {
    const host = $('#heatHost');
    if (!host) return;
    const W = host.clientWidth, H = host.clientHeight;
    if (!W || !H) return;
    const groups = mapGroups();
    const rects = squarify(groups.map((g) => ({ v: g.weight, g })), 0, 0, W, H);
    let html = '';
    rects.forEach((r) => {
      const g = r.it.g;
      const x = Math.round(r.x), y = Math.round(r.y);
      const w = Math.round(r.x + r.w) - x, h = Math.round(r.y + r.h) - y;
      if (w < 3 || h < 3) return;
      const hh = w < 40 ? 0 : (h >= 56 ? 16 : (h >= 40 ? 14 : 0));
      /* 블록 바탕은 테마 평균 색 — 종목 타일이 좁아 못 들어가는 테마도 색으로 읽힌다 */
      html += '<div class="tblock ' + heatOf(g.avg).c + '" data-go="' + href(state.market, 'theme', g.id) + '" style="left:' + x + 'px;top:' + y + 'px;width:' + w + 'px;height:' + h + 'px">';
      const narrow = w < 112;
      if (hh && narrow) {
        /* 좁은 칸은 이름만 — 등락률까지 넣으면 둘 다 잘린다 */
        html += '<div class="th" style="height:' + hh + 'px;font-size:9px"><span class="tn">' + esc((g.emoji ? g.emoji + ' ' : '') + g.name) + '</span></div>';
      } else if (hh) {
        html += '<div class="th" style="height:' + hh + 'px"><span class="tn">' + esc((g.emoji ? g.emoji + ' ' : '') + g.name) +
          '</span><span class="tv ' + pctCls(g.avg) + '">' + pct(g.avg) + '</span></div>';
      } else if (w < 40) {
        /* 좁은 칸은 이름이 잘려 오히려 지저분하다 — 이모지 하나만 남긴다 */
        html += '<div class="th ov" style="justify-content:center;padding:3px 0">' + esc(g.emoji || '') + '</div>';
      } else {
        html += '<div class="th ov"><span class="tn">' + esc(g.name) + '</span><span class="tv ' + pctCls(g.avg) + '">' + pct(g.avg) + '</span></div>';
      }
      const iy = (hh ? hh : 15) + 1, iw = w - 3, ih = h - iy - 1.5;
      if (iw >= 32 && ih >= 24) {
        const tiles = squarify(g.members.map((s) => ({ v: Math.max((s.price || 0) * (s.volume || 0), 1), s })), 1.5, iy, iw, ih);
        tiles.forEach((t) => {
          const s = t.it.s, lv = heatOf(s.change_pct);
          const tx = Math.round(t.x), ty = Math.round(t.y);
          const tw = Math.round(t.x + t.w) - 1 - tx, th = Math.round(t.y + t.h) - 1 - ty;
          if (tw < 3 || th < 3) return;
          let txt = '';
          if (tw >= 44 && th >= 26) {
            txt = '<span class="snm">' + esc(shortName(s.name, tw)) + '</span>';
            if (th >= 40 && tw >= 50) txt += '<span class="spc">' + pct(s.change_pct) + '</span>';
          }
          html += '<div class="tile ' + lv.c + lv.wt + '" data-go="' + href(state.market, 'stock', s.symbol) + '" style="left:' +
            tx + 'px;top:' + ty + 'px;width:' + tw + 'px;height:' + th + 'px">' + txt + '</div>';
        });
      }
      html += '</div>';
    });
    host.innerHTML = html;
  }

  function viewTheme(id) {
    const m = marketOf(state.market);
    const t = (m.themes || []).find((x) => x.id === id);
    if (!t) return '<div class="empty">테마를 찾을 수 없습니다.</div>';
    const lead = m.stocks[t.leader.symbol];
    let html = '<div class="pagehead">' +
      '<button class="backbtn" data-go="' + href(state.market, 'home') + '">‹</button>' +
      '<div><h2>' + t.emoji + ' ' + esc(t.name) + '</h2>' +
      '<div class="ph-sub">평균 <b class="' + pctCls(t.avg_change) + '">' + pct(t.avg_change) + '</b> · ↑' + t.up + ' ↓' + t.down +
      ' · 골든존 ' + t.golden_count + '개</div></div></div>';

    if (lead) {
      html += '<button class="leader-card" style="width:100%;text-align:left" data-go="' + href(state.market, 'stock', lead.symbol) + '">' +
        '<div class="lbl">👑 이 테마의 대장주</div>' +
        '<div class="nm">' + esc(lead.name) + ' <span style="font-size:11px;font-weight:700;opacity:.65">' + esc(lead.symbol) + '</span></div>' +
        '<div class="px">' + money(lead.price, lead.currency) + '</div>' +
        '<div class="ch ' + pctCls(lead.change_pct) + '">' + pct(lead.change_pct) +
          ' <span style="opacity:.6;font-weight:600">(' + money(lead.price - (lead.price / (1 + lead.change_pct / 100)), lead.currency) + ')</span></div>' +
        '<div class="chips">' +
          (lead.golden_zone ? '<span class="chip gz">🟡 골든존</span>' : '') +
          '<span class="chip">' + esc(lead.verdict) + '</span>' +
          '<span class="chip">RSI ' + (lead.rsi14 == null ? '–' : lead.rsi14) + '</span>' +
        '</div>' +
      '</button>';
    }

    html += '<div class="sec-title"><h2>대장주 · 관련주</h2><small>' + t.stocks.length + '종목 · 등락률순</small></div>';
    const sorted = t.stocks.slice().sort((a, b) => b.change_pct - a.change_pct);
    html += '<div class="card">' + sorted.map((r) => {
      const s = m.stocks[r.symbol];
      return rowHtml(s || r, { role: r.role, theme: t });
    }).join('') + '</div>';
    html += '<div class="card"><h3>💡 이 테마 보는 법</h3><div class="hint">' +
      '대장주가 먼저 움직이고 관련주가 따라오는 경우가 많아요. 대장주가 200일선 위에서 눌림(RSI 35~50)을 주는지 먼저 보고, 관련주는 대장주보다 뒤늦게 반응하니 골든존 배지가 뜬 종목을 눈여겨보세요.</div></div>';
    return html;
  }

  /* 종목 상세 상단 태그 */
  function detailTags(s) {
    const out = [];
    if (s.rsi_state && s.rsi_state_key && s.rsi_state_key !== 'na') {
      out.push('<span class="tag rsi ' + s.rsi_state_key + '">RSI ' + (s.rsi14 == null ? '–' : s.rsi14) +
        ' · ' + esc(s.rsi_state) + '</span>');
    }
    if (s.vol_spike && s.vol_ratio != null) {
      out.push('<span class="tag vol">🔥 거래량 ' + s.vol_ratio + '배</span>');
    }
    (s.fake_rally_reasons || []).forEach((r) => {
      out.push('<span class="tag warn">⚠️ ' + esc(r.label) + '</span>');
    });
    if (s.bb_pos_key === 'hot') out.push('<span class="tag bbhot">📈 ' + esc(s.bb_pos) + '</span>');
    else if (s.bb_pos_key === 'cold') out.push('<span class="tag bbcold">📉 ' + esc(s.bb_pos) + '</span>');
    return out.join('');
  }

  /* 종목 상세용 3대 공식 블록 */
  function fxBlock(s, mode) {
    const f = (mode === 'f1' ? s.f1 : (mode === 'f2' ? s.f2 : s.f3)) || null;
    if (!f) return '';
    const title = mode === 'f1' ? '📈 공식 ① 200일선 돌파·지지'
      : (mode === 'f2' ? '🎯 공식 ② 바닥 반등 단타' : '📉 공식 ③ 주봉+일봉 과매도 반등형');
    const cur = s.currency;
    let sellLine;
    if (mode === 'f3') {
      const sl = f.sell || {};
      sellLine = '단기 익절 <b>' + money(sl.t1, cur) + '</b> ~ <b>' + money(sl.t2, cur) + '</b> · 손절 <b>' +
        money(sl.stop, cur) + '</b> (' + esc(sl.note || '짧게 끊기') + ')';
    } else {
      const ma = (f.sell && f.sell.ma200 != null) ? f.sell.ma200 : s.ma200;
      const kw = krwApprox(ma, cur);
      sellLine = mode === 'f2'
        ? '반등 시 200일선 <b>' + money(ma, cur) + '</b>' + (kw ? ' (' + esc(kw) + ')' : '') + ' 근처 매도'
        : '200일선 <b>' + money(ma, cur) + '</b>' + (kw ? ' (' + esc(kw) + ')' : '') + ' 이탈하면 손절';
    }
    return '<div class="fxb"><div class="fxb-h"><b>' + title + '</b>' +
      '<span class="chip ' + (f.key === 'hit' ? 'buy' : (f.key === 'out' ? 'avoid' : 'watch')) + '">' + esc(f.state) + '</span></div>' +
      (f.checks || []).map((c) => '<div class="filter-row"><span class="fmark ' + (c.ok ? 'ok' : 'no') + '">' +
        (c.ok ? '✓' : '·') + '</span><div class="ftext"><b>' + esc(c.label) + '</b>' +
        '<div class="d">' + esc(c.detail) + '</div></div></div>').join('') +
      '<div class="hint" style="margin-top:8px">' + esc(f.note || '') + '</div>' +
      '<div class="cand-sell" style="margin-top:8px">🎯 ' + sellLine + '</div>' +
    '</div>';
  }

  /* 리스트용 배지: RSI 수치+상태 · 거래량 2배↑ · 가짜 상승 경고 · 볼린저 극단 */
  function stockBadges(s) {
    const out = [];
    if (s.rsi_state && s.rsi_state_key && s.rsi_state_key !== 'na') {
      const rsiTxt = (s.rsi14 == null ? '–' : s.rsi14) + ' · ' + esc(s.rsi_state);
      out.push('<span class="chip rsi ' + s.rsi_state_key + '" title="RSI(14) ' + rsiTxt + '">RSI ' + rsiTxt + '</span>');
    }
    if (s.vol_spike && s.vol_ratio != null) {
      out.push('<span class="chip vol" title="오늘 거래량이 20일 평균의 ' + s.vol_ratio + '배">🔥 거래량 ' + s.vol_ratio + '배</span>');
    }
    (s.fake_rally_reasons || []).forEach((r) => {
      out.push('<span class="chip warn" title="' + esc(r.detail) + '">⚠️ ' + esc(r.label) + '</span>');
    });
    if (s.bb_pos_key === 'hot') {
      out.push('<span class="chip bbhot" title="볼린저 상단(' + (s.bb_upper == null ? '–' : s.bb_upper) + ') 위 — 단기 과열">📈 볼린저 상단</span>');
    }
    if (s.f3 && s.f3.key === 'hit') {
      out.push('<span class="chip buy" title="' + esc(s.f3.note || '') + '">📉 공식③ 딱 맞음</span>');
    }
    return out.length ? '<div class="rbadges">' + out.join('') + '</div>' : '';
  }

  function rowHtml(s, opt) {
    const role = opt && opt.role;
    const dots = (s.filters || []).map((f) => '<span class="mdot ' + (f.ok ? 'on' : '') + '"></span>').join('');
    return '<button class="row" style="width:100%;text-align:left" data-go="' + href(state.market, 'stock', s.symbol) + '">' +
      '<div class="rname">' +
        '<div class="n1">' + (role ? '<span class="badge ' + (role === '대장' ? 'leader' : 'member') + '">' + role + '</span>' : '') +
          esc(s.name) + ' <span class="mini-dots">' + dots + '</span></div>' +
        '<div class="n2">' + esc(s.symbol) +
          (s.golden_zone ? ' · <span style="color:#b45309;font-weight:700">골든존</span>' : '') + '</div>' +
        stockBadges(s) +
      '</div>' +
      '<div class="rprice">' +
        '<div class="p1">' + money(s.price, s.currency || (state.market === 'kr' ? 'KRW' : 'USD')) + '</div>' +
        '<div class="p2 ' + pctCls(s.change_pct) + '">' + pct(s.change_pct) + '</div>' +
      '</div></button>';
  }

  /* ---------------------------------------------------------------- screen */
  /* 사용자가 직접 정한 3대 매매 공식으로 거른 매수후보 화면 */
  const FX_TABS = [
    { id: 'all', label: '전체' },
    { id: 'f1', label: '📈 200일선 돌파·지지' },
    { id: 'f2', label: '🎯 바닥 반등 단타' },
    { id: 'f3', label: '📉 주봉+일봉 과매도' },
  ];

  function fxBuckets(list) {
    const b = { f1hit: [], f1wait: [], f1near: [], f1out: [], f2hit: [], f2wait: [], f2near: [],
      f3hit: [], f3wait: [], f3near: [] };
    list.forEach((s) => {
      const k1 = (s.f1 || {}).key;
      const k2 = (s.f2 || {}).key;
      const k3 = (s.f3 || {}).key;
      if (k1 === 'hit') b.f1hit.push(s);
      else if (k1 === 'wait') b.f1wait.push(s);
      else if (k1 === 'near') b.f1near.push(s);
      else if (k1 === 'out') b.f1out.push(s);
      if (k2 === 'hit') b.f2hit.push(s);
      else if (k2 === 'wait') b.f2wait.push(s);
      else if (k2 === 'near') b.f2near.push(s);
      if (k3 === 'hit') b.f3hit.push(s);
      else if (k3 === 'wait') b.f3wait.push(s);
      else if (k3 === 'near') b.f3near.push(s);
    });
    const vmax = (s) => (s.vol_max3 == null ? 0 : s.vol_max3);
    const rsiV = (s) => (s.rsi14 == null ? 99 : s.rsi14);
    const wrV = (s) => (s.f3 && s.f3.weekly_rsi14 != null ? s.f3.weekly_rsi14 : 99);
    b.f1hit.sort((a, c) => vmax(c) - vmax(a));
    b.f1wait.sort((a, c) => vmax(c) - vmax(a));
    b.f1near.sort((a, c) => vmax(c) - vmax(a));
    b.f1out.sort((a, c) => ((a.ma200_break_ago == null ? 9 : a.ma200_break_ago) -
      (c.ma200_break_ago == null ? 9 : c.ma200_break_ago)) || vmax(c) - vmax(a));
    b.f2hit.sort((a, c) => vmax(c) - vmax(a));
    b.f2wait.sort((a, c) => vmax(c) - vmax(a) || rsiV(a) - rsiV(c));
    b.f2near.sort((a, c) => vmax(c) - vmax(a));
    b.f3hit.sort((a, c) => vmax(c) - vmax(a));
    b.f3wait.sort((a, c) => vmax(c) - vmax(a) || wrV(a) - wrV(c));
    b.f3near.sort((a, c) => vmax(c) - vmax(a) || wrV(a) - wrV(c));
    return b;
  }

  function fxPill(ok, txt) {
    return '<span class="chip ' + (ok ? 'buy' : 'wait') + '">' + esc(txt) + '</span>';
  }

  function volDayTxt(s) {
    const days = s.vol_spike_days || [];
    if (!days.length) return '';
    return days[0] === 0 ? '오늘' : days[0] + '거래일 전';
  }

  function candThemeBadge(s) {
    const m = marketOf(s.market || state.market);
    const hits = [];
    (m.themes || []).forEach((t) => {
      const me = (t.stocks || []).find((x) => x.symbol === s.symbol);
      if (!me) return;
      const lead = (t.stocks || []).find((x) => x.role === '대장');
      hits.push({ t, me, lead });
    });
    if (!hits.length) return '';
    hits.sort((a, b) => (a.me.role === '대장' ? 0 : 1) - (b.me.role === '대장' ? 0 : 1));
    const h = hits[0];
    if (h.me.role === '대장') {
      return '<span class="badge leader">👑 ' + esc(h.t.name) + ' 대장주</span>';
    }
    const leadS = h.lead ? (m.stocks[h.lead.symbol] || h.lead) : null;
    const leadTxt = leadS ? (' · 대장 ' + esc(leadS.name) + ' ' + pct(leadS.change_pct)) : '';
    return '<span class="badge member">' + esc(h.t.emoji || '🏷️') + ' ' + esc(h.t.name) + leadTxt + '</span>';
  }

  /* 후보 카드: 조건 충족 여부(200일선·거래량·RSI·볼린저) + 매도 기준(200일선 가격)을 한 카드에 */
  function candCard(s, mode) {
    const cur = s.currency;
    const f = (mode === 'f1' ? s.f1 : (mode === 'f2' ? s.f2 : s.f3)) || {};
    const distTxt = s.ma200_dist_pct == null ? '–' :
      (s.ma200_dist_pct > 0 ? '+' : '') + s.ma200_dist_pct + '%';
    const volTxt = '거래량 ' + (s.vol_max3 != null ? s.vol_max3 + '배' : (s.vol_ratio != null ? s.vol_ratio + '배' : '–'));
    const chips = [];
    if (mode === 'f1') {
      chips.push(fxPill(!!f.above, '200일선 ' + distTxt));
      chips.push(fxPill(!!f.vol_ok, volTxt + (f.vol_ok ? ' (' + volDayTxt(s) + ')' : '')));
      chips.push(fxPill(s.candle === '양봉', s.candle || '–'));
      chips.push(fxPill(!!f.above || !f.break, f.break ? (f.above ? '깼다가 회복' : '200일선 이탈') : '이탈 없음'));
    } else if (mode === 'f2') {
      const bbOk = (s.bb_pct_b != null && s.bb_pct_b <= 20) ||
        (s.bb_lower != null && s.price <= s.bb_lower * 1.03);
      chips.push(fxPill(!!f.below, '200일선 ' + distTxt));
      chips.push(fxPill(s.rsi14 != null && s.rsi14 <= 38, 'RSI ' + (s.rsi14 == null ? '–' : s.rsi14)));
      chips.push(fxPill(bbOk, '볼린저 %B ' + (s.bb_pct_b == null ? '–' : s.bb_pct_b)));
      chips.push(fxPill(!!f.vol_ok, volTxt + (f.vol_ok ? ' (' + volDayTxt(s) + ')' : '')));
      chips.push(fxPill(s.candle === '양봉', s.candle || '–'));
    } else {
      const wr = f.weekly_rsi14 != null ? f.weekly_rsi14 : s.weekly_rsi14;
      const vok = (s.vol_ratio != null && s.vol_ratio >= 2.0) || (s.vol_max3 != null && s.vol_max3 >= 2.0);
      chips.push(fxPill(wr != null && wr <= 40, '주봉 RSI ' + (wr == null ? '–' : wr)));
      chips.push(fxPill(s.rsi14 != null && s.rsi14 <= 40, '일봉 RSI ' + (s.rsi14 == null ? '–' : s.rsi14)));
      chips.push(fxPill(!!f.top2, f.top2_short || 'Top2'));
      chips.push(fxPill(vok, volTxt));
      chips.push(fxPill(s.candle === '양봉', s.candle || '–'));
    }
    const kw = krwApprox(s.ma200, cur);
    let sell = '';
    if (mode === 'f1') {
      sell = '<div class="cand-sell"><span class="cs-l">매도·손절 기준</span> 200일선 <b>' + money(s.ma200, cur) + '</b>' +
        (kw ? ' <span class="cs-k">' + esc(kw) + '</span>' : '') +
        (s.guide ? ' <span class="cs-x">1차 ' + money(s.guide.t1, cur) + ' · 손절 ' + money(s.guide.stop, cur) + '</span>' : '') +
        '</div>';
    } else if (mode === 'f2') {
      const up = s.ma200_dist_pct == null ? null : -s.ma200_dist_pct;
      sell = '<div class="cand-sell"><span class="cs-l">반등 시 매도 목표</span> 200일선 <b>' + money(s.ma200, cur) + '</b>' +
        (kw ? ' <span class="cs-k">' + esc(kw) + '</span>' : '') +
        (up != null && up > 0 ? ' <span class="up">+' + up.toFixed(1) + '% 여력</span>' : '') +
        '</div>';
    } else {
      const sl = f.sell || {};
      sell = '<div class="cand-sell"><span class="cs-l">단기 익절·손절</span> 1차 <b>' + money(sl.t1, cur) + '</b> · 2차 <b>' +
        money(sl.t2, cur) + '</b> · 손절 <b>' + money(sl.stop, cur) + '</b>' +
        (sl.note ? ' <span class="cs-x">' + esc(sl.note) + '</span>' : '') + '</div>';
    }
    return '<button class="cand" data-go="' + href(s.market || state.market, 'stock', s.symbol) + '">' +
      '<div class="cand-top">' +
        '<div class="cand-l">' +
          '<div class="cand-nm">' + esc(s.name) + ' <span class="cand-sym">' + esc(s.symbol) + '</span></div>' +
          '<div class="cand-st"><span class="chip ' + (f.key === 'hit' ? 'buy' : (f.key === 'out' ? 'avoid' : 'watch')) + '">' +
            esc(f.state || '–') + '</span> ' + candThemeBadge(s) + '</div>' +
        '</div>' +
        '<div class="cand-r"><div class="cand-px">' + money(s.price, cur) + '</div>' +
          '<div class="pct ' + pctCls(s.change_pct) + '">' + pct(s.change_pct) + '</div></div>' +
      '</div>' +
      '<div class="cand-chips">' + chips.join('') + '</div>' +
      sell +
      (f.note ? '<div class="cand-note">' + esc(f.note) + '</div>' : '') +
    '</button>';
  }

  function fxSection(title, sub, items, mode, emptyTxt, limit) {
    const shown = limit ? items.slice(0, limit) : items;
    let h = '<div class="sec-title"><h2>' + title + '</h2><small>' + esc(sub || (items.length + '종목')) + '</small></div>';
    if (!items.length) return h + '<div class="empty">' + emptyTxt + '</div>';
    h += '<div class="candlist">' + shown.map((s) => candCard(s, mode)).join('') + '</div>';
    if (limit && items.length > limit) {
      h += '<div class="hint" style="text-align:center;padding:6px 0">' + (items.length - limit) +
        '개 더 있어요 — 위 탭에서 전체 보기</div>';
    }
    return h;
  }

  /* 매수후보 화면 맨 위 요약: 3대 공식 조건·매도 기준 치트시트 */
  function fxCheatSheet() {
    const rows = [
      ['📈 공식 1 · 200일선 위 추세 타기',
       '① 200일선 위 유지 ② 3일 내 거래량 2배↑ ③ 양봉 지지',
       '매도: +4.5% 절반 → +9%, 손절 -3.5%'],
      ['🎯 공식 2 · 200일선 아래 바닥 반등',
       '① 200일선 아래 ② 일봉 RSI 38 이하 ③ 볼린저 하단 ④ 3일 내 거래량 2배↑ ⑤ 당일 양봉 마감',
       '매도: 200일선 근처'],
      ['📉 공식 3 · 주봉+일봉 겹침 반등',
       '① 주봉 RSI 40 이하 ② 일봉 RSI 40 이하 ③ 대장주·Top2 ④ 거래량 2배↑(최근 3거래일) ⑤ 양봉 마감',
       '매도: 200일선 아래면 +5~8% 익절, 손절 -3~4%'],
    ];
    return '<details class="cheat" open><summary>📌 3대 공식 한눈에 — 조건·매도 기준</summary><div class="cheat-b">' +
      rows.map((r) => '<div class="cheat-row"><div class="cheat-t">' + r[0] + '</div>' +
        '<div class="cheat-c">' + r[1] + '</div><div class="cheat-s">' + r[2] + '</div></div>').join('') +
      '</div></details>';
  }

  function fxGuide(kind) {
    if (kind === 'f1') {
      return '<div class="card fxc"><h3>📈 공식 ① 200일선 돌파·지지</h3>' +
        '<div class="kv"><span class="k">① 자리</span><span class="v">200일선 위에서 지지·안착</span></div>' +
        '<div class="kv"><span class="k">② 힘</span><span class="v">최근 3거래일 안에 거래량 2배↑(주황 막대)</span></div>' +
        '<div class="kv"><span class="k">③ 확인</span><span class="v">오늘 양봉으로 막아서면 “딱 맞음”</span></div>' +
        '<div class="hint" style="margin-top:8px">200일선을 <b>음봉으로 깨고 내려간</b> 종목은 후보에서 빼고 아래 “200일선 이탈 · 관망”에 모았습니다. ' +
        '매도·손절 기준은 200일선 가격입니다.</div></div>';
    }
    if (kind === 'f2') {
      return '<div class="card fxc"><h3>🎯 공식 ② 바닥 반등 단타</h3>' +
        '<div class="kv"><span class="k">① 자리</span><span class="v">200일선 아래로 밀린 종목</span></div>' +
        '<div class="kv"><span class="k">② RSI</span><span class="v">RSI(14) 38 이하</span></div>' +
        '<div class="kv"><span class="k">③ 볼린저</span><span class="v">하단 근접 (%B 20 이하 또는 하단 +3% 이내)</span></div>' +
        '<div class="kv"><span class="k">④ 거래량</span><span class="v">오늘 또는 최근 3거래일 2배↑ 주황 막대</span></div>' +
        '<div class="kv"><span class="k">⑤ 확인</span><span class="v">오늘 양봉 마감</span></div>' +
        '<div class="hint" style="margin-top:8px">다섯 개가 같은 날 겹치면 <b>딱 맞음</b>, 하나만 빠지면 <b>거래량·RSI·볼린저·양봉 대기</b>로 구분했습니다. ' +
        '매도 목표는 각 종목의 <b>200일선 가격</b>입니다. 2026-12-24 백테스트(93종목) 결과로 <b>당일 양봉</b> 조건을 더했습니다.</div></div>';
    }
    return '<div class="card fxc"><h3>📉 공식 ③ 주봉+일봉 과매도 반등형</h3>' +
      '<div class="kv"><span class="k">① 주봉 RSI</span><span class="v">주봉 RSI(14) 40 이하</span></div>' +
      '<div class="kv"><span class="k">② 일봉 RSI</span><span class="v">일봉 RSI(14) 40 이하</span></div>' +
      '<div class="kv"><span class="k">③ 대장주·Top2</span><span class="v">테마 대장주 또는 테마 내 시가총액 상위 2위 이내</span></div>' +
      '<div class="kv"><span class="k">④ 거래량</span><span class="v">오늘 또는 최근 3거래일 최대 2배 이상</span></div>' +
      '<div class="kv"><span class="k">⑤ 확인</span><span class="v">오늘 양봉 마감</span></div>' +
      '<div class="hint" style="margin-top:8px">다섯 개가 같은 날 겹치면 <b>딱 맞음</b>, 하나만 빠지면 <b>대기</b>, 주봉·일봉 RSI가 겹치고 셋이면 <b>근접</b>입니다. ' +
      '주봉·일봉이 함께 과매도라도 200일선 아래 종목이 많으니 욕심내지 말고 <b>짧게 익절(+5~8%)·손절(-3.5%)</b>로 끊는 자리입니다.</div></div>';
  }

  function findCatchup(m) {
    const out = [];
    const seen = {};
    (m.themes || []).forEach((t) => {
      const leadRef = (t.stocks || []).find((x) => x.role === '대장');
      if (!leadRef) return;
      const lead = m.stocks[leadRef.symbol] || leadRef;
      if (lead.change_pct == null || lead.change_pct < 1.5) return;
      (t.stocks || []).forEach((x) => {
        if (x.role === '대장' || seen[x.symbol]) return;
        const s = m.stocks[x.symbol];
        if (!s || s.change_pct == null) return;
        const gap = lead.change_pct - s.change_pct;
        if (gap < 1.5) return;
        const okPos = s.golden_zone || (s.ma200_dist_pct != null && s.ma200_dist_pct >= -3) || (s.rsi14 != null && s.rsi14 <= 50);
        if (!okPos) return;
        seen[x.symbol] = true;
        out.push({ s, gap, t, lead });
      });
    });
    out.sort((a, b) => b.gap - a.gap);
    return out;
  }

  function viewScreen() {
    const m = marketOf(state.market);
    const list = Object.keys(m.stocks).map((k) => m.stocks[k]);
    const b = fxBuckets(list);
    const f1c = b.f1hit.length + b.f1wait.length;
    const f2c = b.f2hit.length + b.f2wait.length;
    const f3c = b.f3hit.length + b.f3wait.length;
    const tab = state.screenTab || 'all';
    const tabN = { all: f1c + f2c + f3c, f1: f1c, f2: f2c, f3: f3c };

    let html = '<div class="pagehead"><button class="backbtn" data-go="' + href(state.market, 'home') + '">‹</button>' +
      '<div><h2>🎯 매수후보 · 3대 공식</h2><div class="ph-sub">' + (state.market === 'us' ? '미국장' : '국장') +
      ' · ① 돌파·지지 ' + f1c + ' · ② 바닥 반등 ' + f2c + ' · ③ 과매도 ' + f3c + '종목</div></div></div>';

    html += fxCheatSheet();

    html += '<div class="fx-tabs">' + FX_TABS.map((t) =>
      '<button class="fx-tab' + (tab === t.id ? ' on' : '') + '" data-fx="' + t.id + '">' +
      t.label + ' <b>' + (tabN[t.id] || 0) + '</b></button>').join('') + '</div>';

    if (tab === 'f1') {
      html += fxGuide('f1');
      html += fxSection('📈 딱 맞음 · 거래량 + 양봉 지지', '지금 바로 추세 타기 자리', b.f1hit, 'f1',
        '지금은 200일선 위에서 거래량 2배↑ + 양봉을 동시에 만족한 종목이 없습니다.', 0);
      html += fxSection('⏳ 거래량 · 양봉 대기', '200일선 위에서 지지 중', b.f1wait, 'f1',
        '200일선 위에서 지지 중인 종목이 없습니다.', 0);
      if (b.f1near.length) {
        html += fxSection('↔️ 200일선 바로 아래 · 지지 대기', '3% 이내', b.f1near, 'f1', '', 0);
      }
      html += fxSection('🚫 200일선 이탈 · 관망', '음봉으로 깨고 내려온 종목', b.f1out, 'f1',
        '최근 3거래일 안에 200일선을 음봉으로 깬 종목이 없습니다.', 0);
    } else if (tab === 'f2') {
      html += fxGuide('f2');
      html += fxSection('🎯 딱 맞음 · 5개 동시', 'RSI·볼린저 하단·거래량 2배↑·양봉', b.f2hit, 'f2',
        '지금은 다섯 조건이 같은 날 겹친 종목이 없습니다.', 0);
      html += fxSection('⏳ 거래량 · RSI · 볼린저 · 양봉 대기', '하나만 빠진 근접 후보', b.f2wait, 'f2',
        '근접 후보가 없습니다.', 0);
      if (b.f2near.length) {
        html += fxSection('↔️ 근접 3/5', '조건 셋만 맞은 종목', b.f2near, 'f2', '', 30);
      }
    } else if (tab === 'f3') {
      html += fxGuide('f3');
      html += fxSection('📉 딱 맞음 · 5개 동시', '주봉≤40 · 일봉≤40 · 대장·Top2 · 거래량 2배↑(3일) · 양봉', b.f3hit, 'f3',
        '지금은 다섯 조건이 같은 날 겹친 종목이 없습니다.', 0);
      html += fxSection('⏳ 대기 · 4/5', '하나만 빠진 근접 후보', b.f3wait, 'f3',
        '대기 중인 종목이 없습니다.', 0);
      if (b.f3near.length) {
        html += fxSection('↔️ 근접 3/5', '조건 셋만 맞은 종목', b.f3near, 'f3', '', 30);
      }
    } else {
      html += '<div class="card fxc" style="padding:12px 14px">' +
        '<div style="font-size:13.5px;font-weight:800;letter-spacing:-.2px">오늘의 3대 공식 후보</div>' +
        '<div class="hint" style="margin-top:4px">📈 200일선 돌파·지지 <b>' + f1c + '</b>종목 (딱 맞음 ' + b.f1hit.length + ')' +
        ' · 🎯 바닥 반등 단타 <b>' + f2c + '</b>종목 (딱 맞음 ' + b.f2hit.length + ')' +
        ' · 📉 주봉+일봉 과매도 <b>' + f3c + '</b>종목 (딱 맞음 ' + b.f3hit.length + ')' +
        ' · 🚫 이탈·관망 ' + b.f1out.length + '종목</div></div>';

      const catchup = findCatchup(m);
      if (catchup.length) {
        html += '<div class="sec-title"><h2>🔥 대장주 따라잡기</h2><small>대장 +1.5%↑ · 덜 오른 후발주</small></div>';
        html += '<div class="candlist">' + catchup.slice(0, 5).map((c) => {
          const mode = (c.s.ma200_dist_pct != null && c.s.ma200_dist_pct < 0) ? 'f2' : 'f1';
          return candCard(c.s, mode);
        }).join('') + '</div>';
      }

      const top = 8;
      html += fxSection('🎯 바닥 반등 단타 · 딱 맞음', '200일선 아래 반등 자리', b.f2hit, 'f2',
        '다섯 조건이 겹친 종목은 없습니다.', 0);
      html += fxSection('⏳ 바닥 반등 · 대기', '하나만 빠진 근접 후보', b.f2wait, 'f2',
        '없습니다.', top);
      html += fxSection('📈 200일선 돌파·지지 · 딱 맞음', '거래량 + 양봉 지지', b.f1hit, 'f1',
        '없습니다.', 0);
      html += fxSection('⏳ 돌파·지지 · 대기', '200일선 위 지지 중', b.f1wait, 'f1',
        '없습니다.', top);
      html += fxSection('🚫 200일선 이탈 · 관망', '음봉으로 깨고 내려온 종목', b.f1out, 'f1',
        '없습니다.', top);
      html += fxSection('📉 주봉+일봉 과매도 · 딱 맞음', '주봉 RSI≤40 · 일봉 RSI≤40 · 대장·Top2 · 거래량 2배↑(3일) · 양봉', b.f3hit, 'f3',
        '다섯 조건이 겹친 종목은 없습니다.', 0);
      html += fxSection('⏳ 주봉+일봉 과매도 · 대기', '하나만 빠진 근접 후보', b.f3wait, 'f3',
        '없습니다.', top);

      const cands = list.filter((s) => s.filter_count >= 3)
        .sort((a, c) => (c.filter_count - a.filter_count) || (c.golden_zone - a.golden_zone) || (c.change_pct - a.change_pct));
      const gz = list.filter((s) => s.golden_zone);
      html += '<div class="sec-title"><h2>🎯 기존 4중 필터 통과</h2><small>3개 이상 ' + cands.length + '종목</small></div>';
      html += cands.length
        ? '<div class="card">' + cands.map((s) => rowHtml(s)).join('') + '</div>'
        : '<div class="empty">지금은 3개 이상 통과한 종목이 없습니다.<br>급등장에서는 쉬는 것도 전략입니다.</div>';
      html += '<div class="sec-title"><h2>🟡 골든존 종목</h2><small>' + gz.length + '개</small></div>' +
        (gz.length ? '<div class="card">' + gz.map((s) => rowHtml(s)).join('') + '</div>'
          : '<div class="empty">골든존 종목이 없습니다.</div>');
    }

    html += '<div class="card"><h3>📌 4중 필터 기준 (기존)</h3>' +
      '<div class="kv"><span class="k">① 추세·바닥</span><span class="v">200일선 위 + 20일선 &gt; 60일선</span></div>' +
      '<div class="kv"><span class="k">② RSI</span><span class="v">35~50 눌림 (과열 추격 금지)</span></div>' +
      '<div class="kv"><span class="k">③ 거래량·양봉</span><span class="v">20일 평균 80% 이상 + 양봉</span></div>' +
      '<div class="kv"><span class="k">④ 손익비</span><span class="v">200일선 손절폭 6% 이내 + 52주 고점 여유</span></div>' +
      '<div class="hint" style="margin-top:8px">4개를 모두 통과해야 “매수 후보”. 3대 공식은 이 위에 얹은 진입 타이밍 규칙입니다.</div>' +
    '</div>';
    return html;
  }

  /* ---------------------------------------------------------------- pattern (🟩 저항→지지 + 🦇 배트·가틀리 + W자 쌍바닥) */
  function patLabel(it) {
    if (it.group === 'sr') return '🟩 저항→지지';
    if (it.group === 'w') return '🇼 W자 쌍바닥';
    const nm = it.kind === 'bat' ? '🦇 배트' : '📐 가틀리';
    return nm + (it.grade === 'exact' ? ' · 정확 일치' : ' · 유사 M자');
  }
  function patCls(it) {
    if (it.group === 'sr') return 'sr';
    if (it.group === 'w') return 'w';
    if (it.grade !== 'exact') return 'sim';
    return it.kind === 'bat' ? 'exact' : 'gartley';
  }
  function patRrText(rr) {
    if (rr == null) return '–';
    return '1 : ' + (rr >= 10 ? Math.round(rr) : Number(rr).toFixed(1));
  }

  /* 인라인 SVG — 실제 종가선 + X-A-B-C-D(또는 L1-H1-L2) 파란 삼각형 + 목표·진입·손절 수평선 */
  function patSvg(it) {
    const W = 340, H = 172;
    const padL = 8, padR = 54, padT = 16, padB = 18;
    const pw = W - padL - padR, ph = H - padT - padB;
    const s = it.series || [];
    const pts = it.points || [];
    if (s.length < 2 || pts.length < 3) return '';
    let mn = Infinity, mx = -Infinity;
    s.forEach((v) => { if (v < mn) mn = v; if (v > mx) mx = v; });
    pts.forEach((p) => { if (p.p < mn) mn = p.p; if (p.p > mx) mx = p.p; });
    [it.entry, it.target, it.stop].forEach((v) => {
      if (v == null) return;
      if (v < mn) mn = v;
      if (v > mx) mx = v;
    });
    const d0 = (mx - mn) || 1;
    mn -= d0 * 0.07; mx += d0 * 0.07;
    const xOf = (i) => padL + (i / (s.length - 1)) * pw;
    const yOf = (p) => padT + (1 - (p - mn) / (mx - mn)) * ph;
    const r1 = (v) => Math.round(v * 10) / 10;

    let line = '';
    s.forEach((v, i) => { line += (i ? 'L' : 'M') + r1(xOf(i)) + ' ' + r1(yOf(v)); });
    const baseY = padT + ph;
    const area = line + 'L' + r1(xOf(s.length - 1)) + ' ' + baseY + 'L' + r1(xOf(0)) + ' ' + baseY + 'Z';

    let svg = '<svg class="pat-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(it.symbol) + ' 패턴 차트">';
    svg += '<path d="' + area + '" fill="currentColor" opacity=".07"/>';
    svg += '<path d="' + line + '" fill="none" stroke="currentColor" stroke-opacity=".55" stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round"/>';

    /* 수평선: 목표 · 진입 · 손절 (라벨 겹침 방지) */
    const lv = [];
    if (it.target != null) lv.push({ y: yOf(it.target), c: '#e0342b', t: '목표', d: '5 3' });
    if (it.entry != null) lv.push({ y: yOf(it.entry), c: '#0f9d58', t: '진입', d: '' });
    if (it.stop != null) lv.push({ y: yOf(it.stop), c: '#1673e6', t: '손절', d: '5 3' });
    lv.forEach((l) => { l.ly = clamp(l.y + 3, 10, H - 4); });
    const byY = lv.slice().sort((a, b) => a.ly - b.ly);
    for (let i = 1; i < byY.length; i++) {
      if (byY[i].ly - byY[i - 1].ly < 10.5) byY[i].ly = byY[i - 1].ly + 10.5;
    }
    const over = byY.length ? byY[byY.length - 1].ly - (H - 4) : 0;
    if (over > 0) byY.forEach((l) => { l.ly -= over; });
    lv.forEach((l) => {
      svg += '<line x1="' + padL + '" y1="' + r1(l.y) + '" x2="' + r1(padL + pw) + '" y2="' + r1(l.y) + '" stroke="' + l.c + '" stroke-width="1.1"' +
        (l.d ? ' stroke-dasharray="' + l.d + '"' : '') + '/>';
      svg += '<text x="' + (padL + pw + 4) + '" y="' + r1(l.ly) + '" class="pat-lv" fill="' + l.c + '">' + l.t + '</text>';
    });

    /* 패턴 점 — 파란 삼각형(저점 ▲ / 고점 ▼)과 라벨 */
    let poly = '';
    pts.forEach((p) => { poly += (poly ? 'L' : 'M') + r1(xOf(p.i)) + ' ' + r1(yOf(p.p)); });
    svg += '<path d="' + poly + '" fill="none" stroke="#2563eb" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>';
    pts.forEach((p) => {
      const x = xOf(p.i), y = yOf(p.p);
      const isHigh = (p.k === 'A' || p.k === 'C' || p.k === 'H1');
      const tri = isHigh
        ? r1(x) + ',' + r1(y + 5) + ' ' + r1(x - 4.2) + ',' + r1(y - 3) + ' ' + r1(x + 4.2) + ',' + r1(y - 3)
        : r1(x) + ',' + r1(y - 5) + ' ' + r1(x - 4.2) + ',' + r1(y + 3) + ' ' + r1(x + 4.2) + ',' + r1(y + 3);
      svg += '<polygon points="' + tri + '" fill="#2563eb"/>';
      const ly = isHigh ? clamp(y - 8, 9, H - 2) : clamp(y + 14, 10, H - 2);
      svg += '<text x="' + r1(x) + '" y="' + r1(ly) + '" text-anchor="middle" class="pat-pt" fill="#2563eb">' + esc(p.k) + '</text>';
    });
    svg += '</svg>';
    return svg;
  }

  /* 🟩 저항→지지 SVG — 종가선 + 20일선(분홍) + 초록 매수 구간(기다릴 자리) + 빨간 손절선 + 과거 저항 막힘 점 */
  function patSrSvg(it) {
    const W = 340, H = 176;
    const padL = 8, padR = 42, padT = 17, padB = 18;
    const pw = W - padL - padR, ph = H - padT - padB;
    const all = it.series || [];
    const c0 = it.chart0 || 0;
    const s = all.slice(c0);
    const n = s.length;
    if (n < 2) return '';
    /* 20일선 — 앞 19봉까지 함께 실린 series 로 계산 */
    const ma = [];
    for (let i = 0; i < n; i++) {
      const e = c0 + i;
      if (e >= 19) {
        let sum = 0;
        for (let k = e - 19; k <= e; k++) sum += all[k];
        ma.push(sum / 20);
      } else ma.push(null);
    }
    let mn = Infinity, mx = -Infinity;
    s.forEach((v) => { if (v < mn) mn = v; if (v > mx) mx = v; });
    ma.forEach((v) => { if (v != null) { if (v < mn) mn = v; if (v > mx) mx = v; } });
    [it.zone_low, it.zone_high, it.entry, it.target, it.stop].forEach((v) => {
      if (v == null) return;
      if (v < mn) mn = v;
      if (v > mx) mx = v;
    });
    (it.peaks || []).forEach((p) => { if (p.p < mn) mn = p.p; if (p.p > mx) mx = p.p; });
    const d0 = (mx - mn) || 1;
    mn -= d0 * 0.06; mx += d0 * 0.06;
    const xOf = (i) => padL + (i / (n - 1)) * pw;
    const yOf = (p) => padT + (1 - (p - mn) / (mx - mn)) * ph;
    const r1 = (v) => Math.round(v * 10) / 10;

    let line = '';
    s.forEach((v, i) => { line += (i ? 'L' : 'M') + r1(xOf(i)) + ' ' + r1(yOf(v)); });
    const baseY = padT + ph;
    const area = line + 'L' + r1(xOf(n - 1)) + ' ' + baseY + 'L' + r1(xOf(0)) + ' ' + baseY + 'Z';
    let maLine = '';
    ma.forEach((v, i) => { if (v == null) return; maLine += (maLine ? 'L' : 'M') + r1(xOf(i)) + ' ' + r1(yOf(v)); });

    let svg = '<svg class="pat-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(it.symbol) + ' 저항→지지 차트">';
    /* 초록 구간 = 기다릴 자리 */
    const zy1 = yOf(it.zone_high), zy2 = yOf(it.zone_low);
    const zyt = Math.min(zy1, zy2), zyb = Math.max(zy1, zy2);
    svg += '<rect x="' + padL + '" y="' + r1(zyt) + '" width="' + r1(pw) + '" height="' + r1(Math.max(2, zyb - zyt)) + '" fill="#16a34a" opacity=".15"/>';
    svg += '<line x1="' + padL + '" y1="' + r1(zy1) + '" x2="' + r1(padL + pw) + '" y2="' + r1(zy1) + '" stroke="#16a34a" stroke-opacity=".45" stroke-width=".8"/>';
    svg += '<line x1="' + padL + '" y1="' + r1(zy2) + '" x2="' + r1(padL + pw) + '" y2="' + r1(zy2) + '" stroke="#16a34a" stroke-opacity=".45" stroke-width=".8"/>';
    svg += '<path d="' + area + '" fill="currentColor" opacity=".06"/>';
    /* 20일선 (분홍) */
    if (maLine) svg += '<path d="' + maLine + '" fill="none" stroke="#d9469a" stroke-opacity=".7" stroke-width="1.2" stroke-linejoin="round" stroke-linecap="round"/>';
    /* 종가선 */
    svg += '<path d="' + line + '" fill="none" stroke="currentColor" stroke-opacity=".55" stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round"/>';

    /* 수평선: 목표(녹색 점선) · 손절(빨간 선) */
    const lv = [];
    if (it.target != null) lv.push({ y: yOf(it.target), c: '#0f8a52', t: '목표', d: '5 3' });
    if (it.stop != null) lv.push({ y: yOf(it.stop), c: '#e0342b', t: '손절', d: '' });
    lv.forEach((l) => { l.ly = clamp(l.y + 3, 10, H - 4); });
    const byY = lv.slice().sort((a, b) => a.ly - b.ly);
    for (let i = 1; i < byY.length; i++) {
      if (byY[i].ly - byY[i - 1].ly < 10.5) byY[i].ly = byY[i - 1].ly + 10.5;
    }
    const over = byY.length ? byY[byY.length - 1].ly - (H - 4) : 0;
    if (over > 0) byY.forEach((l) => { l.ly -= over; });
    lv.forEach((l) => {
      svg += '<line x1="' + padL + '" y1="' + r1(l.y) + '" x2="' + r1(padL + pw) + '" y2="' + r1(l.y) + '" stroke="' + l.c + '" stroke-width="1.1"' +
        (l.d ? ' stroke-dasharray="' + l.d + '"' : '') + '/>';
      svg += '<text x="' + (padL + pw + 4) + '" y="' + r1(l.ly) + '" class="pat-lv" fill="' + l.c + '">' + l.t + '</text>';
    });

    /* 초록 구간 라벨 — 박스 오른쪽 위에 초록 꼬리표 */
    const tagW = 52, tagH = 13;
    const tagX = padL + pw - tagW;
    let tagY = zyt - tagH - 2;
    if (tagY < 1) tagY = Math.min(zyb + 2, H - tagH - 1);
    svg += '<rect x="' + r1(tagX) + '" y="' + r1(tagY) + '" width="' + tagW + '" height="' + tagH + '" rx="3" fill="#15803d" opacity=".92"/>';
    svg += '<text x="' + r1(tagX + tagW / 2) + '" y="' + r1(tagY + tagH - 3) + '" text-anchor="middle" class="pat-lv" fill="#fff">기다릴 자리</text>';

    /* 과거 저항 막힘 점 */
    (it.peaks || []).forEach((p, idx) => {
      const x = xOf(p.i), y = yOf(p.p);
      svg += '<circle cx="' + r1(x) + '" cy="' + r1(y) + '" r="3" fill="#b45309" stroke="#fff" stroke-width="1.3"/>';
      if (idx === 0) svg += '<text x="' + r1(x) + '" y="' + r1(clamp(y - 7, 9, H - 2)) + '" text-anchor="middle" class="pat-pt" fill="#b45309">막힘</text>';
    });
    /* 돌파 지점 — 작은 초록 점 */
    if (it.breakout && it.breakout.i != null && it.breakout.i >= 0 && it.breakout.i < n) {
      const bx = xOf(it.breakout.i), by = yOf(it.breakout.c);
      svg += '<circle cx="' + r1(bx) + '" cy="' + r1(by) + '" r="3" fill="#16a34a" stroke="#fff" stroke-width="1.3"/>';
    }
    svg += '</svg>';
    return svg;
  }

  function patCard(it) {
    const cur = it.currency === 'KRW' ? 'KRW' : 'USD';
    const isW = it.group === 'w';
    const isSr = it.group === 'sr';
    const r = it.ratios || {};
    const ratioTxt = isSr
      ? ('저항 ' + (r.touches || 0) + '번 막힘 · 구간 폭 ' + Number(r.width || 0).toFixed(1) + '% · 고점 대비 ' + (r.pullback > 0 ? '+' : '') + Number(r.pullback || 0).toFixed(1) + '%')
      : isW
      ? ('저점 간격 ' + (r.gap > 0 ? '+' : '') + Number(r.gap).toFixed(1) + '% · 현재가 L2의 ' + Number(r.hold).toFixed(2) + '배')
      : ('AB ' + Number(r.ab).toFixed(2) + ' · BC ' + Number(r.bc).toFixed(2) + ' · AD ' + Number(r.ad).toFixed(2));
    const stopName = isSr ? '손절 (구간 아래)' : isW ? ('손절 (' + (it.stop_k || 'L1') + ')') : '손절 (X)';
    const tgtName = isSr ? '목표 (전고점)' : isW ? '목표 (H1)' : '목표 (A)';
    const kw = cur === 'USD' ? krwApprox(it.price, cur) : '';
    const rsi = it.rsi14 == null ? '–' : Number(it.rsi14).toFixed(1);
    const wrsi = it.wrsi == null ? '–' : Number(it.wrsi).toFixed(1);
    const upCls = it.up_pct > 0 ? 'up' : 'flat';
    const dnCls = it.dn_pct < 0 ? 'down' : 'flat';
    const vE = money(it.entry, cur), vT = money(it.target, cur), vS = money(it.stop, cur);
    const sl = (v) => (v.length > 8 ? ' class="sl"' : '');
    const upTxt = it.up_pct == null ? '' : (it.up_pct > 0 ? '+' : '') + Number(it.up_pct).toFixed(1) + '%';
    const dnTxt = it.dn_pct == null ? '' : Number(it.dn_pct).toFixed(1) + '%';
    return '<article class="pcard" data-go="' + href(it.market, 'stock', it.symbol) + '">' +
      '<div class="p-head">' +
        '<div class="p-l">' +
          '<span class="pbadge ' + patCls(it) + '">' + patLabel(it) + '</span>' +
          '<div class="p-nm">' + esc(it.name) + ' <span class="p-sym">' + esc(it.symbol) + ' · ' + (it.market === 'us' ? 'US' : 'KR') + '</span></div>' +
        '</div>' +
        '<div class="p-r">' +
          '<div class="p-px">' + money(it.price, cur) + '</div>' +
          '<div class="p-ch ' + pctCls(it.change_pct) + '">' + pct(it.change_pct) + '</div>' +
          (kw ? '<div class="p-krw">' + esc(kw) + '</div>' : '') +
        '</div>' +
      '</div>' +
      '<div class="p-chart">' + (isSr ? patSrSvg(it) : patSvg(it)) + '</div>' +
      '<div class="p-levels">' +
        '<div><span>진입 (현재가)</span><b' + sl(vE) + '>' + vE + '</b></div>' +
        '<div><span>' + tgtName + '</span><b' + sl(vT) + '>' + vT + '</b><i class="' + upCls + '">' + upTxt + '</i></div>' +
        '<div><span>' + stopName + '</span><b' + sl(vS) + '>' + vS + '</b><i class="' + dnCls + '">' + dnTxt + '</i></div>' +
      '</div>' +
      '<div class="p-meta">' +
        '<span class="pm">' + esc(ratioTxt) + '</span>' +
        '<span class="pm">RSI ' + rsi + ' / 주봉 ' + wrsi + '</span>' +
        '<span class="pm rr">손익비 <b>' + patRrText(it.rr) + '</b></span>' +
        '<span class="pm go">차트·상세 ›</span>' +
      '</div>' +
    '</article>';
  }

  function viewPattern() {
    const pat = state.patterns;
    const f = state.patFilter || 'all';
    const head = '<div class="pagehead"><button class="backbtn" data-go="' + href('us', 'home') + '">‹</button>' +
      '<div><h2>🦇 패턴 스캐너</h2><div class="ph-sub">🟩 저항→지지 눌림목 + 배트·가틀리 하모닉 + W자 쌍바닥 · 최근 180거래일 기준</div></div></div>';
    if (!pat) {
      return head + '<div class="empty">패턴 데이터를 불러오지 못했습니다.<br>잠시 후 다시 열어 주세요.</div>';
    }
    const items = pat.items || [];
    const c = pat.counts || {};
    const fn = pat.sr_funnel || null;
    const cnt = {
      all: items.length,
      sr: items.filter((x) => x.group === 'sr').length,
      harmonic: items.filter((x) => x.group === 'harmonic').length,
      w: items.filter((x) => x.group === 'w').length,
      kr: items.filter((x) => x.market === 'kr').length,
      us: items.filter((x) => x.market === 'us').length,
    };

    let html = head;
    /* 🟩 저항→지지 요약 퍼널 — 93종목 중 오늘 볼 종목이 몇 개인지 한눈에 */
    if (fn && fn.total) {
      html += '<div class="srf">' +
        '<div class="srf-h"><span class="srf-t">🟩 저항→지지</span><span class="srf-s">' + (fn.total || 0) + '종목 중</span></div>' +
        '<div class="srf-row"><span>상승 추세 아님</span><b>' + (fn.not_uptrend || 0) + '개 제외</b></div>' +
        '<div class="srf-row"><span>기다린 가격 안 옴</span><b>' + (fn.no_zone_or_not_at_zone || 0) + '개 제외</b></div>' +
        '<div class="srf-row hit"><span>오늘 볼 건 딱</span><b>' + (fn.hits || 0) + '개</b></div>' +
        '<div class="srf-f">초록 구간(기다릴 자리)까지 내려와 버티는 종목' + (fn.near_zone ? ' · 곧 구간에 닿을 대기 ' + fn.near_zone + '개' : '') + '</div>' +
      '</div>';
    }
    html += '<div class="pat-sum">' +
      '<div class="ps exact"><b>' + (c.harmonic_exact || 0) + '</b><span>정확 일치</span><i>배트 ' + (c.bat_exact || 0) + ' · 가틀리 ' + (c.gartley_exact || 0) + '</i></div>' +
      '<div class="ps sim"><b>' + (c.harmonic_similar || 0) + '</b><span>유사 M자</span><i>배트 ' + (c.bat_similar || 0) + ' · 가틀리 ' + (c.gartley_similar || 0) + '</i></div>' +
      '<div class="ps w"><b>' + (c.w || 0) + '</b><span>W자 쌍바닥</span><i>손익비 1.5↑ · 두 다리 3거래일↑</i></div>' +
    '</div>';

    html += '<div class="pat-note">💡 참고용 차트 패턴 — 실제 매수는 <b>4중 필터·뉴스</b>와 함께 확인하세요. ' +
      '전체 ' + (c.scanned || 0) + '종목 · ' + esc((pat.generated_at_kst || '').replace(' KST', '')) + ' 기준</div>';

    const tabs = [['all', '전체'], ['sr', '🟩 저항→지지'], ['harmonic', '🦇 배트·하모닉'], ['w', '🇼 W자 쌍바닥'], ['kr', '🇰🇷 국장'], ['us', '🇺🇸 미장']];
    html += '<div class="fx-tabs pat-tabs">' + tabs.map((t) =>
      '<button class="fx-tab' + (f === t[0] ? ' on' : '') + '" data-pf="' + t[0] + '">' + t[1] + ' <b>' + (cnt[t[0]] || 0) + '</b></button>').join('') + '</div>';

    const list = items.filter((it) => {
      if (f === 'sr') return it.group === 'sr';
      if (f === 'harmonic') return it.group === 'harmonic';
      if (f === 'w') return it.group === 'w';
      if (f === 'kr') return it.market === 'kr';
      if (f === 'us') return it.market === 'us';
      return true;
    });

    html += list.length
      ? '<div class="pat-list">' + list.map(patCard).join('') + '</div>'
      : '<div class="empty">조건에 맞는 패턴이 없습니다.<br>필터를 바꿔 보세요.</div>';

    html += '<details class="cheat pat-guide"><summary>📐 패턴 판정 기준 · 비율 읽는 법</summary><div class="cheat-b">' +
      '<div class="cheat-row"><div class="cheat-t">🟩 저항→지지 눌림목</div><div class="cheat-c">① 20일선 우상향 + 현재가 ≥ 20일선×0.96 · ② 최근 180거래일(최근 3일 제외) 스윙 고점이 ±2.5% 안에 2번↑(5거래일↑ 간격) = 초록 구간 · ③ 종가 기준 구간 상단 +3%↑ 돌파 뒤 최고가(전고점) 기록, 현재가가 구간 부근(구간 아래 1.5%~위 4%)까지 내려와 버팀 — 돌파일 이후 오늘까지 모든 종가가 손절선 위(한 번도 종가 기준 이탈 없음)</div><div class="cheat-s">초록 구간 = 기다릴 자리 · 빨간 선 = 구간 하단×0.975 (깨지면 손절) · 목표 = 돌파 후 전고점</div></div>' +
      '<div class="cheat-row"><div class="cheat-t">🦇 배트 (0.886)</div><div class="cheat-c">정확: AB 0.30~0.60 · BC 0.38~0.89 · AD 0.80~0.98<br>유사 M자: AB 0.25~0.85 · BC 0.30~1.05 · AD 0.60~1.15</div><div class="cheat-s">D(0.886)에서 반등 → 목표 A · 손절 X</div></div>' +
      '<div class="cheat-row"><div class="cheat-t">📐 가틀리 (0.786)</div><div class="cheat-c">정확: AB 0.55~0.72 · BC 0.38~0.89 · AD 0.70~0.86<br>유사: AB 0.50~0.78 · BC 0.30~1.05 · AD 0.65~0.92</div><div class="cheat-s">D(0.786)에서 반등 → 목표 A · 손절 X</div></div>' +
      '<div class="cheat-row"><div class="cheat-t">🇼 W자 쌍바닥</div><div class="cheat-c">L1 → H1 → L2 (L2는 L1 대비 ±4.5% 이내) · L1→H1·H1→L2 각 3거래일↑ · H1 반등 6%↑ · 현재가 L2의 0.97~1.05배(또는 넥라인까지 35% 이내) · 손익비 1.5↑</div><div class="cheat-s">목표 H1(넥라인) · 손절 L1(더 낮은 바닥이면 L2)</div></div>' +
      '<div class="cheat-row"><div class="cheat-t">🚫 이미 지나간 패턴 제외</div><div class="cheat-c">하모닉·W 공통 — D(또는 L2) 이후 ① 종가가 손절선(X·낮은 바닥) 아래로 마감한 적 있으면 제외 · ② 목표가(A·H1)에 닿았거나 목표까지 80%↑ 올라간 적 있으면 제외</div></div>' +
      '<div class="cheat-row"><div class="cheat-t">비율 읽는 법</div><div class="cheat-c">AB = (A−B)/(A−X) ← B가 XA를 되돌린 비율 · BC = (C−B)/(A−B) · AD = (A−D)/(A−X) ← D가 XA를 되돌린 비율</div></div>' +
    '</div></details>';
    return html;
  }

  /* ---------------------------------------------------------------- spike */
  function viewSpike() {
    const m = marketOf(state.market);
    const list = Object.keys(m.stocks).map((k) => m.stocks[k]);
    const spikes = list.filter((s) => s.vol_spike)
      .sort((a, b) => (b.vol_ratio || 0) - (a.vol_ratio || 0));
    const warns = list.filter((s) => s.fake_rally_warn)
      .sort((a, b) => Math.abs(b.change_pct) - Math.abs(a.change_pct));
    const hotBb = list.filter((s) => s.bb_pos_key === 'hot').length;
    const coldBb = list.filter((s) => s.bb_pos_key === 'cold').length;

    let html = '<div class="pagehead"><button class="backbtn" data-go="' + href(state.market, 'home') + '">‹</button>' +
      '<div><h2>🔥 거래량 · 경고 모아보기</h2><div class="ph-sub">' +
      (state.market === 'us' ? '미국장' : '국장') + ' · 2배↑ ' + spikes.length + '개 · 경고 ' + warns.length + '개</div></div></div>';

    html += '<div class="card"><h3>이 화면 보는 법</h3>' +
      '<div class="hint" style="margin-top:6px">' +
        '<b>🔥 거래량 2배↑</b> — 20일 평균보다 두 배 넘게 터진 날. 뉴스·실적이나 큰 손이 들어왔다는 신호입니다. ' +
        '양봉에 거래량이 붙으면 힘이 실린 것이고, 음봉에 터지면 던지는 물량일 수 있습니다.<br><br>' +
        '<b>⚠️ 매물 출회 의심</b> — 양봉이지만 윗꼬리가 몸통보다 길고 거래량도 많은 모양. 장중에 올랐다가 파는 물량에 밀렸다는 뜻입니다.<br><br>' +
        '<b>⚠️ 자금유입 약함</b> — 가격은 올랐는데 자금흐름(CMF)이 마이너스. 오르는 것처럼 보이지만 실제로는 파는 힘이 더 큰 상태입니다.<br><br>' +
        '<b>📈📉 볼린저</b> — 20일선 ±2표준편차 밴드. 상단을 뚫으면 단기 과열(추격 주의), ' +
        '하단에 붙으면 반등을 노려볼 자리입니다.</div>' +
      '<div class="kv" style="margin-top:8px"><span class="k">볼린저 상단 돌파 과열</span><span class="v">' + hotBb + '개</span></div>' +
      '<div class="kv"><span class="k">볼린저 하단 근접 반등</span><span class="v">' + coldBb + '개</span></div>' +
    '</div>';

    html += '<div class="sec-title"><h2>🔥 거래량 급증</h2><small>' + spikes.length + '종목 · 배수순</small></div>';
    html += spikes.length
      ? '<div class="card">' + spikes.map((s) => rowHtml(s)).join('') + '</div>'
      : '<div class="empty">오늘 20일 평균 2배 이상 터진 종목이 없습니다.</div>';

    html += '<div class="sec-title"><h2>⚠️ 가짜 상승 경고</h2><small>' + warns.length + '종목</small></div>';
    if (warns.length) {
      html += '<div class="card">' + warns.map((s) => {
        return '<button class="row warnrow" style="width:100%;text-align:left" data-go="' + href(state.market, 'stock', s.symbol) + '">' +
          '<div class="rname"><div class="n1">' + esc(s.name) +
            ' <span class="chip ' + s.tone + '">' + s.filter_count + '/4</span></div>' +
            '<div class="n2">' + esc(s.symbol) + ' · RSI ' + (s.rsi14 == null ? '–' : s.rsi14) +
              ' · 5일 ' + (s.chg5 == null ? '–' : (s.chg5 > 0 ? '+' : '') + s.chg5 + '%') + '</div>' +
            (s.fake_rally_reasons || []).map((r) =>
              '<div class="warnline">⚠️ <b>' + esc(r.label) + '</b> — ' + esc(r.detail) + '</div>').join('') +
          '</div>' +
          '<div class="rprice"><div class="p1">' + money(s.price, s.currency) + '</div>' +
          '<div class="p2 ' + pctCls(s.change_pct) + '">' + pct(s.change_pct) + '</div></div></button>';
      }).join('') + '</div>';
    } else {
      html += '<div class="empty">오늘은 가짜 상승 경고에 걸린 종목이 없습니다.</div>';
    }
    return html;
  }

  /* ---------------------------------------------------------------- watch */
  function viewWatch() {
    const items = state.watch.map(findStock).filter(Boolean);
    let html = '<div class="pagehead"><button class="backbtn" data-go="' + href(state.market, 'home') + '">‹</button>' +
      '<div><h2>⭐ 관심종목</h2><div class="ph-sub">' + items.length + '개 · 이 폰에만 저장됩니다</div></div></div>';
    if (!items.length) {
      return html + '<div class="empty">아직 담은 종목이 없어요.<br>종목 화면에서 ☆를 눌러 담아보세요.</div>';
    }
    ['us', 'kr'].forEach((mk) => {
      const list = items.filter((s) => s.market === mk);
      if (!list.length) return;
      html += '<div class="sec-title"><h2>' + (mk === 'us' ? '🇺🇸 미국장' : '🇰🇷 국장') + '</h2><small>' + list.length + '종목</small></div>';
      html += '<div class="card">' + list.map((s) => rowHtml(s)).join('') + '</div>';
    });
    html += '<div class="card"><div class="hint">☆ 다시 누르면 목록에서 빠지고, 다음에 열어도 그대로 남아 있어요.</div></div>';
    return html;
  }

  /* ---------------------------------------------------------------- stock */
  /* 실적 펀더멘털 · 애널리스트 전망 · 다음 실적 카드 (종목 상세) */
  function fundamentalsCard(s) {
    const f = s.fundamentals || {};
    const has = f.available && [f.revenue_growth, f.operating_margins, f.pe_trailing, f.pe_forward]
      .some((v) => v != null);
    let h = '<div class="card"><h3>📊 기업 실적 펀더멘털</h3>';
    if (!has) {
      return h + '<div class="notice" style="margin-top:8px">이 종목은 매출·이익·PER 집계가 없어요. ' +
        '국장 중소형주는 실적 데이터가 비어 있는 경우가 많습니다 — 아래 차트와 4중 필터로만 판단하세요.</div></div>';
    }
    const rg = f.revenue_growth;
    const om = f.operating_margins;
    const rgTxt = rg == null ? '–' : (rg > 0 ? '+' : '') + (rg * 100).toFixed(1) + '%';
    const omTxt = om == null ? '–' : (om * 100).toFixed(1) + '%';
    const peTxt = f.pe_trailing == null ? '–' : f.pe_trailing.toFixed(1) + '배';
    const pfTxt = f.pe_forward == null ? '–' : f.pe_forward.toFixed(1) + '배';
    h += '<div class="fgrid" style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px">' +
      '<div class="ag"><div class="k">매출 성장률 <span style="opacity:.7">(전년 동기)</span></div>' +
        '<div class="v ' + (rg == null ? '' : pctCls(rg)) + '">' + rgTxt + '</div></div>' +
      '<div class="ag"><div class="k">영업이익률</div>' +
        '<div class="v ' + (om != null && om < 0 ? 'down' : '') + '">' + omTxt + '</div></div>' +
      '<div class="ag"><div class="k">PER <span style="opacity:.7">(최근 실적)</span></div>' +
        '<div class="v">' + peTxt + '</div></div>' +
      '<div class="ag"><div class="k">PER <span style="opacity:.7">(올해 예상)</span></div>' +
        '<div class="v">' + pfTxt + '</div></div>' +
    '</div>' +
    '<div class="hint" style="margin-top:9px;line-height:1.6">' +
      '매출 성장률이 <b>플러스</b>면 파는데 늘고 있다는 뜻이고, <b>영업이익률</b>은 번 매출에서 남는 비율이에요. ' +
      'PER은 이익 대비 주가 배수라 <b>같은 업종끼리</b> 비교해야 하고, 예상 PER이 최근 실적 PER보다 낮으면 ' +
      '내년 이익이 늘어날 것으로 본다는 뜻입니다.' +
    '</div></div>';
    return h;
  }

  function analystCard(s) {
    const an = s.analyst || {};
    const cur = s.currency;
    const rec = an.recommendation || '';
    const recCls = /매수/.test(rec) ? 'buy' : (/매도|축소/.test(rec) ? 'avoid' : 'wait');
    let h = '<div class="card"><h3>🏦 애널리스트 전망' +
      (rec ? ' <span class="chip ' + recCls + '">' + esc(rec) + '</span>' : '') + '</h3>';
    if (!an.available) {
      return h + '<div class="notice" style="margin-top:8px"><div style="font-weight:800">' +
        esc(an.note || '목표가 집계 없음') + '</div><div style="margin-top:4px">' +
        '국장 중소형주는 증권사 목표가 집계가 없어요. 아래 차트의 200일선·골든존과 4중 필터로만 판단하세요.</div></div></div>';
    }
    const mean = an.mean;
    const lo = an.low;
    const hi = an.high;
    let bar = '';
    if (lo != null && hi != null && hi > lo) {
      const price = s.price;
      const min = Math.min(lo, price == null ? lo : price);
      const max = Math.max(hi, price == null ? hi : price);
      const pad = (max - min) * 0.08 || 1;
      const a0 = min - pad;
      const b0 = max + pad;
      const at = (v) => (v == null ? null : clamp((v - a0) / (b0 - a0) * 100, 0, 100));
      const pLo = at(lo);
      const pHi = at(hi);
      const pMean = at(mean);
      const pCur = at(price);
      bar = '<div class="trange">' +
        '<div class="tr-bar">' +
          '<span class="tr-fill" style="left:' + pLo + '%;right:' + (100 - pHi) + '%"></span>' +
          (pMean != null ? '<span class="tr-mean" style="left:' + pMean + '%"></span>' : '') +
          (pCur != null ? '<span class="tr-cur" style="left:' + pCur + '%"></span>' : '') +
        '</div>' +
        '<div class="tr-lbl"><span>최저 <b>' + money(lo, cur) + '</b></span>' +
          (mean != null ? '<span>평균 <b>' + money(mean, cur) + '</b></span>' : '') +
          '<span>최고 <b>' + money(hi, cur) + '</b></span></div>' +
        '<div class="tr-key"><span><i class="k-range"></i>최저~최고 범위</span>' +
          '<span><i class="k-mean"></i>평균 목표가</span>' +
          '<span><i class="k-cur"></i>현재가</span></div>' +
      '</div>';
    }
    h += '<div class="an-top">' +
      '<div><div class="k">평균 목표가</div><div class="v">' + money(mean, cur) + '</div></div>' +
      '<div class="an-up"><div class="v ' + pctCls(an.upside_pct) + '">' + pct(an.upside_pct) + '</div>' +
        '<div class="k">현재가 대비 상승여력</div></div>' +
    '</div>' + bar +
    '<div class="an-meta">' +
      (an.analysts ? '<span class="chip">👥 애널리스트 ' + an.analysts + '명</span>' : '') +
      (an.recommendation_mean ? '<span class="chip">평균 점수 ' + an.recommendation_mean + '/5</span>' : '') +
      (an.median != null ? '<span class="chip">중간값 ' + money(an.median, cur) + '</span>' : '') +
    '</div>' +
    '<div class="hint" style="margin-top:8px;line-height:1.6">' +
      '목표가는 증권사 애널리스트가 12개월 뒤로 본 가격의 평균이에요. 점수는 <b>1점에 가까울수록 적극 매수</b>, ' +
      '5점에 가까울수록 매도 의견입니다. 보장된 가격이 아니니 참고만 하세요.' +
    '</div></div>';
    return h;
  }

  function ddayOf(dateStr) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dateStr || ''));
    if (!m) return null;
    const target = Date.UTC(+m[1], +m[2] - 1, +m[3]);
    const n = new Date();
    const today = Date.UTC(n.getFullYear(), n.getMonth(), n.getDate());
    return Math.round((target - today) / 86400000);
  }

  function earningsCard(s) {
    const e = s.earnings || {};
    const cur = s.currency;
    const dd = e.available ? ddayOf(e.date) : null;
    let dTxt = '';
    let dCls = 'wait';
    if (dd != null) {
      if (dd > 0) { dTxt = 'D-' + dd; dCls = dd <= 7 ? 'warn' : 'wait'; }
      else if (dd === 0) { dTxt = '오늘'; dCls = 'warn'; }
      else { dTxt = '발표 지남'; }
    }
    return '<div class="card"><h3>📅 다음 실적 발표 · 52주 범위</h3>' +
      '<div class="kv"><span class="k">다음 실적 발표일</span><span class="v">' +
        (e.available ? esc(e.date) + (dTxt ? ' <span class="chip ' + dCls + '">' + dTxt + '</span>' : '') +
          (e.is_estimate ? ' <span class="hint">예상일</span>' : '') : '정보 없음') + '</span></div>' +
      '<div class="kv"><span class="k">52주 최저 ~ 최고</span><span class="v">' +
        money(s.low52, cur) + ' ~ ' + money(s.high52, cur) + '</span></div>' +
      '<div class="kv"><span class="k">현재 위치</span><span class="v">' +
        (s.pos52 == null ? '–' : s.pos52 + '%') + ' <span class="hint">(0=최저, 100=최고)</span></span></div>' +
      '<div class="hint" style="margin-top:8px;line-height:1.6">' +
        (e.available
          ? '실적 발표일이 다가오면 변동성이 커져요. 발표 전 추격 매수보다 발표 후 반응을 확인하고 들어가는 편이 안전합니다.'
          : '실적 발표일이 집계되지 않은 종목이에요 — 국장 중소형주나 신규 상장주에서 흔합니다.') +
      '</div></div>';
  }

  function viewStock(sym) {
    const s = findStock(sym);
    if (!s) return '<div class="empty">종목을 찾을 수 없습니다.</div>';
    const cur = s.currency;
    const kst = kstShortLong(s);
    const pos = s.pos52 == null ? 50 : clamp(s.pos52, 0, 100);
    let html = '<div class="pagehead"><button class="backbtn" data-go="' + backTarget() + '">‹</button>' +
      '<div><h2>' + esc(s.name) + '</h2><div class="ph-sub">' + esc(s.symbol) + ' · ' + (s.market === 'us' ? '미국' : '한국') +
      (s.sector ? ' · ' + esc(s.sector) : '') + '</div></div></div>';

    html += '<div class="stock-head">' +
      '<div class="sh-top"><div class="sh-title">' +
        '<div class="sh-name">' + esc(s.name) + '</div>' +
        '<div class="sh-tick">' + esc(s.symbol) + ' · ' + esc(s.name_en || '') + '</div>' +
      '</div>' +
      '<button class="starbtn ' + (isWatched(sym) ? 'on' : '') + '" data-star="' + esc(sym) + '" aria-label="관심종목">' +
        (isWatched(sym) ? '★' : '☆') + '</button></div>' +
      '<div class="sh-price"><span class="big">' + money(s.price, cur) + '</span>' +
        '<span class="diff ' + pctCls(s.change_pct) + '">' + pct(s.change_pct) + '</span></div>' +
      '<div class="sh-krw">' + (cur === 'KRW' ? '전일 ' + money(s.prev_close, cur) + ' · ' + kst : krwApprox(s.price, cur) + ' · ' + kst) + '</div>' +
      '<div class="sh-tags">' + (s.themes || []).map((t) =>
        '<span class="tag" data-go="' + href(s.market, 'theme', t.id) + '">' + t.emoji + ' ' + esc(t.name) + ' · ' + esc(t.role) + '</span>').join('') +
        (s.golden_zone ? '<span class="tag" style="background:#fff7e6;color:#b45309">🟡 골든존</span>' : '') +
        detailTags(s) +
      '</div>' +
      '<div class="range52"><div class="lbl"><span>52주 최저 ' + money(s.low52, cur) + '</span><span>52주 최고 ' + money(s.high52, cur) + '</span></div>' +
        '<div class="bar"><span class="mark" style="left:' + pos + '%"></span></div>' +
        '<div class="lbl"><span>현재 위치 ' + (s.pos52 == null ? '–' : s.pos52 + '%') + '</span><span>오늘 ' + money(s.day_low, cur) + ' ~ ' + money(s.day_high, cur) + '</span></div>' +
      '</div>' +
    '</div>';

    if (s.fake_rally_warn) {
      html += '<div class="warnbox">' +
        '<div class="wb-t">⚠️ 가짜 상승 주의 — 지금 모양 그대로 따라 사면 위험할 수 있어요</div>' +
        (s.fake_rally_reasons || []).map((r) =>
          '<div class="wb-r"><b>' + esc(r.label) + '</b> ' + esc(r.detail) + '</div>').join('') +
      '</div>';
    }

    // 회사 설명
    html += '<div class="card"><h3>🏢 뭐 하는 회사인가요?</h3>' +
      '<p style="font-size:13.5px;color:#374151;margin-top:8px;line-height:1.65">' + esc(s.desc) + '</p>' +
      ((s.themes || []).length ? '<div class="hint" style="margin-top:8px">테마: ' +
        s.themes.map((t) => t.emoji + ' ' + esc(t.name) + '(' + esc(t.role) + ')').join(' · ') + '</div>' : '') +
    '</div>';

    // 실적 펀더멘털 · 애널리스트 전망 · 다음 실적일
    html += fundamentalsCard(s);
    html += analystCard(s);
    html += earningsCard(s);

    // 차트
    html += '<div class="card chartcard">' +
      '<div class="chart-toolbar">' +
        '<div class="seg"><button class="chart-tab on" data-chart="day">일봉</button><button class="chart-tab" data-chart="week">주봉</button></div>' +
        '<div class="toggles">' +
          '<button class="tg on" data-tg="ma">200일선</button>' +
          '<button class="tg on" data-tg="zone">골든존</button>' +
          '<button class="tg bb' + (chartState.bb ? ' on' : '') + '" data-tg="bb">볼린저밴드</button>' +
          '<button class="tg rsi' + (chartState.rsi ? ' on' : '') + '" data-tg="rsi">RSI</button>' +
        '</div>' +
      '</div>' +
      '<div id="chart"></div>' +
      '<div class="legend" id="chartLegend">불러오는 중…</div>' +
      '<div class="legend rsi-legend" id="rsiLegend"' + (chartState.rsi ? '' : ' hidden') + '>RSI(14) 불러오는 중…</div>' +
      '<div class="chart-note">🟠 200일선(골든선) · 🟡 골든존 = 200일선 ±3% 밴드 · 🟣 볼린저밴드 = 20일선 ±2표준편차 · ' +
        '아래 거래량 막대는 <b style="color:#f97316">주황색</b>이면 20일 평균 2배 이상 급증한 날입니다. ' +
        '<b style="color:#e0342b">RSI 70</b>은 과열, <b style="color:#1673e6">RSI 30</b>은 과매도 기준선이고, ' +
        '주봉은 200일선을 40주선·RSI는 주봉 14주 기준으로 환산합니다.</div>' +
    '</div>';

    // 4중 필터
    html += '<div class="card">' +
      '<h3>🎯 4중 교차 필터 판정</h3>' +
      '<div class="verdict ' + esc(s.tone) + '"><span class="v1">' + esc(s.verdict) + '</span>' +
        '<span class="v2">' + s.filter_count + '/4 통과</span></div>' +
      (s.filters || []).map((f) =>
        '<div class="filter-row"><span class="fmark ' + (f.ok ? 'ok' : 'no') + '">' + (f.ok ? '✓' : '·') + '</span>' +
        '<div class="ftext"><b>' + esc(f.label) + '</b><div class="d">' + esc(f.detail) + '</div></div></div>').join('') +
      '<div class="hint" style="margin-top:8px">' + esc(s.golden_note || '') + '</div>' +
    '</div>';

    // 3대 매매 공식 (사용자 지정)
    html += '<div class="card"><h3>🎯 3대 매매 공식</h3>' + fxBlock(s, 'f1') + fxBlock(s, 'f2') + fxBlock(s, 'f3') + '</div>';

    // 볼린저밴드 · 거래량 · 자금흐름
    const cmfV = s.cmf20;
    const cmfTxt = cmfV == null ? '–' : (cmfV > 0 ? '+' : '') + cmfV.toFixed(2) +
      (cmfV >= 0.05 ? ' (자금 유입 우위)' : cmfV <= -0.05 ? ' (자금 유출 우위)' : ' (중립)');
    const cmfCls = cmfV == null ? 'flat' : (cmfV >= 0.05 ? 'up' : cmfV <= -0.05 ? 'down' : 'flat');
    html += '<div class="card"><h3>📊 볼린저밴드 · 거래량 · 자금흐름</h3>' +
      '<div class="kv"><span class="k">볼린저밴드 위치</span><span class="v"><span class="chip bb' +
        (s.bb_pos_key || 'na') + '">' + esc(s.bb_pos || '–') + '</span></span></div>' +
      '<div class="kv"><span class="k">상단 / 중심 / 하단</span><span class="v">' +
        money(s.bb_upper, cur) + ' / ' + money(s.bb_mid, cur) + ' / ' + money(s.bb_lower, cur) + '</span></div>' +
      '<div class="kv"><span class="k">밴드 위치(%B)</span><span class="v">' +
        (s.bb_pct_b == null ? '–' : s.bb_pct_b + '<span class="hint"> (0=하단, 100=상단)</span>') + '</span></div>' +
      '<div class="kv"><span class="k">오늘 거래량 / 20일 평균</span><span class="v">' +
        (s.vol_ratio == null ? '–' : s.vol_ratio + '배') + (s.vol_spike ? ' 🔥 급증' : '') + '</span></div>' +
      '<div class="kv"><span class="k">20일 평균 거래량</span><span class="v">' +
        (s.vol_avg20 ? compact(s.vol_avg20) + '주' : '–') + '</span></div>' +
      '<div class="kv"><span class="k">CMF (20일 자금흐름)</span><span class="v ' + cmfCls + '">' + esc(cmfTxt) + '</span></div>' +
      '<div class="kv"><span class="k">최근 5일 등락</span><span class="v ' + pctCls(s.chg5) + '">' +
        (s.chg5 == null ? '–' : (s.chg5 > 0 ? '+' : '') + s.chg5 + '%') + '</span></div>' +
      '<div class="hint" style="margin-top:8px;line-height:1.6">' +
        '볼린저밴드 = 20일선 ±2표준편차. 종가가 <b>상단 위</b>면 단기 과열(추격보다 눌림 대기), ' +
        '<b>하단 근처</b>면 반등을 노려볼 자리이지만 하락 추세면 떨어지는 칼날일 수 있어요. ' +
        'CMF는 -1~+1로, 마이너스면 파는 힘이 더 크다는 뜻입니다.' +
      '</div>' +
    '</div>';

    // 매수 가이드
    const g = s.guide || {};
    html += '<div class="card"><h3>🧭 매수 위치 가이드</h3>' +
      '<div class="guide-grid">' +
        '<div class="gg stop"><div class="k">손절가 (-3.5%)</div><div class="v">' + money(g.stop, cur) + '</div></div>' +
        '<div class="gg t1"><div class="k">1차 목표 (+4.5%)</div><div class="v">' + money(g.t1, cur) + '</div></div>' +
        '<div class="gg t2"><div class="k">2차 목표 (+9%)</div><div class="v">' + money(g.t2, cur) + '</div></div>' +
      '</div>' +
      '<div class="hint" style="margin-top:10px">' + esc(g.note || '') + '</div>' +
      (g.entry_note ? '<div class="hint" style="margin-top:4px">📍 ' + esc(g.entry_note) + '</div>' : '') +
      '<div class="kv" style="margin-top:8px"><span class="k">200일선(골든선)</span><span class="v">' +
        money(s.ma200, cur) + (s.ma200_dist_pct != null ? ' (' + (s.ma200_dist_pct > 0 ? '+' : '') + s.ma200_dist_pct + '%)' : '') + '</span></div>' +
      '<div class="kv"><span class="k">20일선 / 60일선</span><span class="v">' + money(s.ma20, cur) + ' / ' + money(s.ma60, cur) + '</span></div>' +
      '<div class="kv"><span class="k">RSI(14)</span><span class="v">' + (s.rsi14 == null ? '–' : s.rsi14) + '</span></div>' +
      '<div class="kv"><span class="k">주봉 RSI(14)</span><span class="v">' + (s.weekly_rsi14 == null ? '–' : s.weekly_rsi14) + '</span></div>' +
      '<div class="kv"><span class="k">거래량 / 20일 평균</span><span class="v">' + (s.vol_ratio == null ? '–' : s.vol_ratio + '배') + ' · ' + esc(s.candle || '') + '</span></div>' +
      '<div class="kv"><span class="k">시가총액</span><span class="v">' + mcapText(s) + '</span></div>' +
    '</div>';

    html += '<div class="card"><div class="hint">' +
      '💡 이 화면은 매매 판단을 돕는 참고 자료입니다. 가격은 15분 지연·일봉 기준이고, 목표가는 애널리스트 평균이라 보장이 아닙니다.' +
      '</div></div>';
    return html;
  }

  function kstShortLong(s) {
    const t = state.data.meta;
    return '갱신 ' + (t.generated_at_kst || '').replace(' KST', '');
  }
  function backTarget() {
    return state.prevHash || ('#/' + state.market + '/home');
  }

  /* ---------------------------------------------------------------- info */
  function viewInfo() {
    const meta = state.data.meta;
    const m = marketOf(state.market);
    return '<div class="pagehead"><button class="backbtn" data-go="' + href(state.market, 'home') + '">‹</button>' +
      '<div><h2>ℹ️ 안내 · 데이터 한계</h2><div class="ph-sub">정직하게 알고 쓰기</div></div></div>' +
      '<div class="card"><h3>데이터</h3>' +
      '<div class="kv"><span class="k">출처</span><span class="v">' + esc(meta.source) + '</span></div>' +
      '<div class="kv"><span class="k">갱신</span><span class="v">' + esc(meta.generated_at_kst) + '</span></div>' +
      '<div class="kv"><span class="k">지연</span><span class="v">' + esc(meta.delay_note) + '</span></div>' +
      '<div class="kv"><span class="k">환율</span><span class="v">1달러 = ' + money(meta.usd_krw, 'KRW') + '</span></div>' +
      '<div class="kv"><span class="k">종목 수</span><span class="v">미국 ' + Object.keys(state.data.markets.us.stocks).length +
        ' · 국장 ' + Object.keys(state.data.markets.kr.stocks).length + '</span></div>' +
      '</div>' +
      '<div class="card"><h3>계산 방식</h3>' +
      '<div class="kv"><span class="k">200일선</span><span class="v">일봉 종가 200개 단순평균</span></div>' +
      '<div class="kv"><span class="k">골든존</span><span class="v">200일선 ±3% 또는 RSI 35~45 & 200일선 위</span></div>' +
      '<div class="kv"><span class="k">4중 필터</span><span class="v">추세 · RSI · 거래량/양봉 · 손익비</span></div>' +
      '<div class="kv"><span class="k">볼린저밴드</span><span class="v">20일 단순평균 ±2표준편차(모집단)</span></div>' +
      '<div class="kv"><span class="k">거래량 배수</span><span class="v">오늘 거래량 ÷ 직전 20일 평균 · 2배 이상 = 급증</span></div>' +
      '<div class="kv"><span class="k">공식 ①</span><span class="v">200일선 위 + 3일 내 거래량 2배↑ + 양봉 지지</span></div>' +
      '<div class="kv"><span class="k">공식 ②</span><span class="v">200일선 아래 + RSI≤38 + 볼린저 하단 + 거래량 2배↑ + 당일 양봉</span></div>' +
      '<div class="kv"><span class="k">공식 ③</span><span class="v">주봉 RSI≤40 + 일봉 RSI≤40 + 테마 대장·시총 Top2 + 거래량 2배↑(3일) + 양봉</span></div>' +
      '<div class="kv"><span class="k">200일선 이탈</span><span class="v">음봉으로 200일선을 깨고 내려온 종목 = 관망</span></div>' +
      '<div class="kv"><span class="k">CMF(20일)</span><span class="v">자금흐름 합 ÷ 거래량 합 · -1~+1</span></div>' +
      '<div class="kv"><span class="k">목표가</span><span class="v">야후 집계 애널리스트 평균 (없으면 표기 안 함)</span></div>' +
      '<div class="kv"><span class="k">투자의견</span><span class="v">추천키를 한국어로 — 적극 매수·매수·중립·비중 축소·매도</span></div>' +
      '<div class="kv"><span class="k">매출 성장률</span><span class="v">최근 분기 매출의 전년 동기 대비 증가율</span></div>' +
      '<div class="kv"><span class="k">영업이익률</span><span class="v">영업이익 ÷ 매출 (본업에서 남는 비율)</span></div>' +
      '<div class="kv"><span class="k">PER</span><span class="v">최근 실적 이익 대비 주가 · 예상 PER은 향후 12개월 추정</span></div>' +
      '<div class="kv"><span class="k">다음 실적일</span><span class="v">야후 calendarEvents · 추정치면 “예상일” 표시</span></div>' +
      '<div class="kv"><span class="k">손익비 규칙</span><span class="v">손절 -3.5% · 1차 +4.5% · 2차 +9%</span></div>' +
      '</div>' +
      '<div class="card"><h3>한계</h3><div class="hint">' +
      '· 무료 공개 데이터라 <b>약 15분 지연</b>되고, 지표는 <b>일봉 종가</b> 기준이라 장중 흔들림은 반영이 늦습니다.<br>' +
      '· 애널리스트 목표가는 과거 실적·전망이 섞인 값이라 미래 가격을 보장하지 않습니다.<br>' +
      '· 국장 중소형주는 목표가 집계가 없어 차트와 4중 필터로만 판단합니다.<br>' +
      '· 국장 중소형주는 매출 성장률·영업이익률·PER도 비어 “정보 없음”으로 나올 수 있습니다(야후 집계 한계).<br>' +
      '· 적자 기업은 PER이 표기되지 않으며, 예상 PER은 증권사 추정 이익 기준이라 실제와 달라질 수 있습니다.<br>' +
      '· 다음 실적일은 증권사·회사 발표 일정을 모은 값이라 바뀔 수 있고, “예상일”은 아직 확정되지 않은 날짜입니다.<br>' +
      '· 거래량·수급 필터는 기관·외국인 수급 원자료가 아니라 거래량 비율로 대신합니다.<br>' +
      '· CMF는 종가 위치와 거래량만 보는 근사치라 실제 매수·매도 주체를 구분하지 못합니다(무료 데이터 한계).<br>' +
      '· 볼린저밴드는 20일 기준이라 급락·급등 직후에는 밴드가 비정상적으로 벌어질 수 있습니다.<br>' +
      '· 프리장·애프터장 가격은 종목에 따라 비어 있을 수 있습니다.' +
      '</div></div>' +
      '<div class="card"><h3>면책</h3><div class="hint">' + esc(meta.disclaimer) + '</div></div>' +
      ((m.errors && m.errors.length) ? '<div class="card"><h3>수집 실패 종목</h3><div class="hint">' + esc(m.errors.join(' / ')) + '</div></div>' : '');
  }

  /* ---------------------------------------------------------------- chart */
  const chartState = { mode: 'day', ma: true, zone: true, bb: false, rsi: true, sym: null };

  /* 볼린저밴드 (20일 · ±2 표준편차) — 차트용 포인트 */
  function bollingerPoints(candles, n, k) {
    const up = [];
    const mid = [];
    const lo = [];
    let s = 0;
    let s2 = 0;
    for (let i = 0; i < candles.length; i++) {
      const c = candles[i].close;
      s += c;
      s2 += c * c;
      if (i >= n) { const o = candles[i - n].close; s -= o; s2 -= o * o; }
      if (i >= n - 1) {
        const m = s / n;
        const sd = Math.sqrt(Math.max(0, s2 / n - m * m));
        up.push({ time: candles[i].time, value: +(m + k * sd).toFixed(4) });
        mid.push({ time: candles[i].time, value: +m.toFixed(4) });
        lo.push({ time: candles[i].time, value: +(m - k * sd).toFixed(4) });
      }
    }
    return { up, mid, lo };
  }

  /* 거래량 막대 + 20일 평균선 (2배 이상 급증한 날은 강조색) */
  function volumePoints(candles) {
    const bars = [];
    const avgLine = [];
    const ratios = {};
    const byTime = {};
    for (let i = 0; i < candles.length; i++) {
      const v = candles[i].volume || 0;
      const from = Math.max(0, i - 20);
      let sum = 0;
      let cnt = 0;
      for (let j = from; j < i; j++) { sum += candles[j].volume || 0; cnt++; }
      const avg = cnt ? sum / cnt : null;
      const spike = cnt >= 20 && avg > 0 && v / avg >= 2;
      if (cnt >= 20 && avg > 0) ratios[candles[i].time] = +(v / avg).toFixed(1);
      byTime[candles[i].time] = { v: v, r: ratios[candles[i].time] || null };
      bars.push({
        time: candles[i].time,
        value: v,
        color: spike ? '#f97316' : (candles[i].close >= candles[i].open ? 'rgba(224,52,43,.30)' : 'rgba(22,115,230,.26)'),
      });
      if (cnt >= 20 && avg > 0) avgLine.push({ time: candles[i].time, value: +avg.toFixed(0) });
    }
    return { bars, avgLine, ratios, byTime };
  }

  function smaPoints(candles, n) {
    const out = [];
    let sum = 0;
    for (let i = 0; i < candles.length; i++) {
      sum += candles[i].close;
      if (i >= n) sum -= candles[i - n].close;
      if (i >= n - 1) out.push({ time: candles[i].time, value: +(sum / n).toFixed(4) });
    }
    return out;
  }

  /* RSI(14) 전 구간 — 데이터에 저장된 시리즈가 있으면 그대로,
     없으면(옛 캐시·외부 히스토리) 같은 Wilder 공식으로 계산한다. 앞 14개는 값이 없어 건너뛴다. */
  function rsiPoints(candles, period, stored) {
    const n = candles.length;
    let s = (stored && stored.length === n) ? stored : null;
    if (!s) {
      s = new Array(n).fill(null);
      if (n > period) {
        let g = 0;
        let l = 0;
        for (let i = 1; i <= period; i++) {
          const d = candles[i].close - candles[i - 1].close;
          g += Math.max(d, 0);
          l += Math.max(-d, 0);
        }
        let ag = g / period;
        let al = l / period;
        const val = (a, b) => (b === 0 ? 100 : 100 - 100 / (1 + a / b));
        s[period] = +val(ag, al).toFixed(1);
        for (let i = period + 1; i < n; i++) {
          const d = candles[i].close - candles[i - 1].close;
          ag = (ag * (period - 1) + Math.max(d, 0)) / period;
          al = (al * (period - 1) + Math.max(-d, 0)) / period;
          s[i] = +val(ag, al).toFixed(1);
        }
      }
    }
    const points = [];
    const byTime = {};
    for (let i = 0; i < n; i++) {
      const v = s[i];
      if (v == null || Number.isNaN(Number(v))) continue;
      const val = +Number(v).toFixed(1);
      points.push({ time: candles[i].time, value: val });
      byTime[candles[i].time] = val;
    }
    return { points, byTime, last: points.length ? points[points.length - 1].value : null };
  }

  /* RSI 상태 문구·색 키 (목록 배지와 같은 기준: 35↓ 과매도 / 35~45 눌림목 / 70↑ 과열) */
  function rsiStateOf(v) {
    if (v == null) return { text: '–', key: 'na' };
    if (v <= 35) return { text: '과매도', key: 'oversold' };
    if (v <= 45) return { text: '눌림목', key: 'dip' };
    if (v >= 70) return { text: '과열', key: 'hot' };
    return { text: '중립', key: 'neutral' };
  }

  function seriesFor(hist) {
    const key = chartState.mode === 'week' ? 'weekly' : 'daily';
    const h = hist[key];
    if (!h || !h.t || !h.t.length) return null;
    const candles = [];
    for (let i = 0; i < h.t.length; i++) {
      candles.push({ time: h.t[i], open: h.o[i], high: h.h[i], low: h.l[i], close: h.c[i], volume: (h.v || [])[i] || 0 });
    }
    const isWeek = chartState.mode === 'week';
    const n200 = isWeek ? 40 : 200;
    const n20 = isWeek ? 10 : 20;
    const n60 = isWeek ? 30 : 60;
    const bb = bollingerPoints(candles, 20, 2);
    return {
      candles,
      ma200: smaPoints(candles, n200),
      ma20: smaPoints(candles, n20),
      ma60: smaPoints(candles, n60),
      bb,
      vol: volumePoints(candles),
      rsi: rsiPoints(candles, 14, h.rsi14),
      isWeek,
      cur: hist.currency || 'USD',
    };
  }

  async function mountChart(sym) {
    const el = document.getElementById('chart');
    if (!el) return;
    const isFx = state.market === 'fx';
    const item = isFx ? fxItem(sym) : null;
    if (isFx && !item) return;
    const histSym = isFx ? item.hist : sym;
    let hist;
    try {
      hist = await loadHist(histSym);
    } catch (e) {
      el.innerHTML = '<div class="empty">차트 데이터를 불러오지 못했습니다.<br>잠시 후 다시 열어주세요.</div>';
      const lg = document.getElementById('chartLegend');
      if (lg) lg.textContent = '차트 로딩 실패 — 잠시 후 다시';
      return;
    }
    if (isFx) {
      if (state.view !== 'rate' || state.arg !== sym) return;
    } else if (state.view !== 'stock' || state.arg !== sym) return;
    drawChart(el, hist, sym);
  }

  function drawChart(el, hist, sym) {
    if (state.charts) { state.charts.forEach((c) => { try { c.remove(); } catch (e) { /* ignore */ } }); state.charts = null; }
    if (state.chart) { try { state.chart.remove(); } catch (e) { /* ignore */ } state.chart = null; }
    if (state.ro) { try { state.ro.disconnect(); } catch (e) { /* ignore */ } state.ro = null; }
    el.innerHTML = '';
    const S = seriesFor(hist);
    if (!S) { el.innerHTML = '<div class="empty">차트 데이터가 없습니다.</div>'; return; }
    const cur = S.cur;
    const isKR = cur === 'KRW';
    const isFx = hist.kind === 'fx' || hist.kind === 'gold';
    const isGoldHist = hist.kind === 'gold';
    /* 환율·금은 거래량이 없어 거래량 패널을 만들지 않는다 */
    const hasVol = S.vol.bars.some((b) => b.value > 0);
    const pxFmt = (v) => (isGoldHist ? group3(String(Math.round(Number(v))))
      : (isFx ? group3(fixed(v, 2)) : axisMoney(v, cur)));
    const elf = window.LightweightCharts;
    if (!elf) { el.innerHTML = '<div class="empty">차트 라이브러리를 불러오지 못했습니다.</div>'; return; }

    /* 가격·거래량·RSI 패널을 따로 두고 시간축만 동기화한다 (축이 서로를 침범하지 않게) */
    const hostP = document.createElement('div');
    hostP.className = 'chart-pane chart-pane-price';
    el.appendChild(hostP);
    let hostV = null;
    if (hasVol) {
      hostV = document.createElement('div');
      hostV.className = 'chart-pane chart-pane-vol';
      el.appendChild(hostV);
    }
    let hostR = null;
    if (chartState.rsi) {
      hostR = document.createElement('div');
      hostR.className = 'chart-pane chart-pane-rsi';
      el.appendChild(hostR);
    }

    const W = el.clientWidth || 320;
    const base = {
      width: W,
      layout: { background: { type: 'solid', color: '#ffffff' }, textColor: '#8b93a1', fontSize: 10, fontFamily: 'inherit' },
      crosshair: {
        mode: elf.CrosshairMode.Normal,
        vertLine: { color: '#c9ced6', width: 1, style: 2, labelBackgroundColor: '#111827' },
        horzLine: { color: '#c9ced6', width: 1, style: 2, labelBackgroundColor: '#111827' },
      },
    };

    const chart = elf.createChart(hostP, Object.assign({}, base, {
      height: 236,
      grid: { vertLines: { color: '#f4f5f7' }, horzLines: { color: '#f4f5f7' } },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.08, bottom: 0.06 } },
      timeScale: { visible: false, rightOffset: 4, fixLeftEdge: true },
      localization: { priceFormatter: (v) => pxFmt(v) },
    }));
    let volChart = null;
    if (hostV) {
      volChart = elf.createChart(hostV, Object.assign({}, base, {
        height: 86,
        grid: { vertLines: { color: '#f4f5f7' }, horzLines: { visible: false } },
        rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.12, bottom: 0 } },
        /* RSI 패널이 켜지면 날짜축은 맨 아래 RSI 패널 하나만 보여준다 */
        timeScale: { visible: !chartState.rsi, borderVisible: false, rightOffset: 4, fixLeftEdge: true },
        localization: { priceFormatter: (v) => volAxis(v) },
      }));
    }
    let rsiChart = null;
    if (hostR) {
      rsiChart = elf.createChart(hostR, Object.assign({}, base, {
        height: 84,
        grid: { vertLines: { color: '#f4f5f7' }, horzLines: { color: '#f4f5f7' } },
        rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.06, bottom: 0.06 } },
        timeScale: { borderVisible: false, rightOffset: 4, fixLeftEdge: true },
        localization: { priceFormatter: (v) => String(Math.round(v)) },
      }));
    }
    state.chart = chart;
    state.charts = [chart].concat(volChart ? [volChart] : []).concat(rsiChart ? [rsiChart] : []);

    const pf = {
      type: 'price',
      precision: isGoldHist ? 0 : (isFx ? 2 : (isKR ? 0 : 2)),
      minMove: isGoldHist ? 1 : (isFx ? 0.01 : (isKR ? 1 : 0.01)),
    };

    /* 거래량 패널 — 20일 평균 2배 이상 터진 날은 주황색 */
    if (volChart) {
      const volBar = volChart.addHistogramSeries({
        priceFormat: { type: 'volume' }, priceLineVisible: false, lastValueVisible: false,
      });
      volBar.setData(S.vol.bars);
      const volAvg = volChart.addLineSeries({
        color: 'rgba(17,24,39,.35)', lineWidth: 1, lineStyle: 2,
        priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false,
        priceFormat: { type: 'volume' },
      });
      volAvg.setData(S.vol.avgLine);
    }

    /* RSI(14) 패널 — 세로축 0~100 고정, 70(과열)·30(과매도) 점선 기준선 */
    let rsiLine = null;
    if (rsiChart) {
      rsiLine = rsiChart.addLineSeries({
        color: '#4338ca', lineWidth: 2,
        priceLineVisible: false, lastValueVisible: false,
        crosshairMarkerVisible: true, crosshairMarkerRadius: 3,
        priceFormat: { type: 'price', precision: 1, minMove: 0.1 },
        autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 100 } }),
      });
      rsiLine.setData(S.rsi.points);
      rsiLine.createPriceLine({ price: 70, color: 'rgba(224,52,43,.75)', lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title: '' });
      rsiLine.createPriceLine({ price: 30, color: 'rgba(22,115,230,.75)', lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title: '' });
      rsiLine.createPriceLine({ price: 50, color: 'rgba(139,147,161,.30)', lineWidth: 1, lineStyle: 0, axisLabelVisible: false, title: '' });
    }

    /* 가격 패널 */
    const candle = chart.addCandlestickSeries({
      upColor: state.colorUp, downColor: state.colorDown,
      borderUpColor: state.colorUp, borderDownColor: state.colorDown,
      wickUpColor: state.colorUp, wickDownColor: state.colorDown,
      borderVisible: false, priceFormat: pf,
    });
    candle.setData(S.candles);

    if (!chartState.bb) {              /* 볼린저 중심선이 20일선이라 중복 시 생략 */
      const ma20 = chart.addLineSeries({ color: '#b7bec9', lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, priceFormat: pf });
      ma20.setData(S.ma20);
    }
    const ma60 = chart.addLineSeries({ color: '#a78bfa', lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, priceFormat: pf });
    ma60.setData(S.ma60);

    /* 볼린저밴드 토글 */
    if (chartState.bb && S.bb.up.length) {
      const bbUp = chart.addLineSeries({ color: '#a855f7', lineWidth: 1, lineStyle: 2, title: isFx ? '' : '볼린저 상단', priceLineVisible: false, lastValueVisible: !isFx, crosshairMarkerVisible: false, priceFormat: pf });
      bbUp.setData(S.bb.up);
      const bbMid = chart.addLineSeries({ color: '#7c3aed', lineWidth: 1, title: isFx ? '' : '중심(20일선)', priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, priceFormat: pf });
      bbMid.setData(S.bb.mid);
      const bbLo = chart.addLineSeries({ color: '#a855f7', lineWidth: 1, lineStyle: 2, title: isFx ? '' : '볼린저 하단', priceLineVisible: false, lastValueVisible: !isFx, crosshairMarkerVisible: false, priceFormat: pf });
      bbLo.setData(S.bb.lo);
    }

    if (chartState.ma) {
      const ma200 = chart.addLineSeries({
        color: '#f59e0b', lineWidth: 2, priceLineVisible: false, lastValueVisible: !isFx,
        title: isFx ? '' : (S.isWeek ? '40주선' : '200일선'), priceFormat: pf,
      });
      ma200.setData(S.ma200);
      if (chartState.zone && S.ma200.length) {
        const up = S.ma200.map((p) => ({ time: p.time, value: +(p.value * 1.03).toFixed(4) }));
        const dn = S.ma200.map((p) => ({ time: p.time, value: +(p.value * 0.97).toFixed(4) }));
        const zUp = chart.addLineSeries({ color: 'rgba(245,158,11,.55)', lineWidth: 1, lineStyle: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, priceFormat: pf });
        zUp.setData(up);
        const zDn = chart.addLineSeries({ color: 'rgba(245,158,11,.55)', lineWidth: 1, lineStyle: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, priceFormat: pf });
        zDn.setData(dn);
      }
    }
    chart.timeScale().fitContent();
    if (volChart) volChart.timeScale().fitContent();
    if (rsiChart) rsiChart.timeScale().fitContent();

    /* 패널 스크롤·확대 동기화 (가상·거래량·RSI 세 패널) */
    let syncing = false;
    const syncPanels = state.charts;
    syncPanels.forEach((a) => a.timeScale().subscribeVisibleLogicalRangeChange((r) => {
      if (syncing || !r) return;
      syncing = true;
      syncPanels.forEach((b) => {
        if (b === a) return;
        try { b.timeScale().setVisibleLogicalRange(r); } catch (e) { /* ignore */ }
      });
      syncing = false;
    }));

    const legend = document.getElementById('chartLegend');
    const setLegend = (c) => {
      if (!legend) return;
      if (!c) {
        const last = S.candles[S.candles.length - 1];
        const m = S.ma200.length ? S.ma200[S.ma200.length - 1].value : null;
        const bbU = S.bb.up.length ? S.bb.up[S.bb.up.length - 1].value : null;
        const bbL = S.bb.lo.length ? S.bb.lo[S.bb.lo.length - 1].value : null;
        legend.innerHTML = esc(S.isWeek ? '주봉' : '일봉') + ' 종가 <b>' + pxFmt(last.close) + '</b>' +
          (m ? ' · 200일선 <b style="color:#b45309">' + pxFmt(m) + '</b>' : '') +
          (chartState.bb && bbU != null ? ' · 볼린저 <b style="color:#7c3aed">' + pxFmt(bbL) + '~' + pxFmt(bbU) + '</b>' : '');
        return;
      }
      const info = S.vol.byTime[c.time];
      legend.innerHTML = esc(c.time) + '  시 ' + pxFmt(c.open) + ' · 고 ' + pxFmt(c.high) +
        ' · 저 ' + pxFmt(c.low) + ' · 종 <b>' + pxFmt(c.close) + '</b>' +
        (info && info.v ? ' · 거래량 ' + compact(info.v) + (info.r ? ' (' + info.r + '배)' : '') : '');
    };
    const candleByTime = {};
    S.candles.forEach((c) => { candleByTime[c.time] = c; });

    /* RSI 범례 — 현재(또는 커서) RSI(14) 수치 + 상태 */
    const rsiLegend = document.getElementById('rsiLegend');
    const setRsiLegend = (v, timeStr) => {
      if (!rsiLegend) return;
      if (!chartState.rsi) { rsiLegend.hidden = true; return; }
      rsiLegend.hidden = false;
      const st = rsiStateOf(v);
      rsiLegend.innerHTML = (timeStr ? esc(timeStr) + ' · ' : '') +
        '<span class="rsi-tag">RSI(14)</span> ' +
        '<b class="rsi-num ' + st.key + '">' + (v == null ? '–' : v.toFixed(1)) + '</b> ' +
        '<span class="chip rsi ' + st.key + '">' + st.text + '</span>' +
        ' <span class="rsi-scale">과열 70 / 과매도 30 · ' + (S.isWeek ? '주봉' : '일봉') + ' 기준</span>';
    };

    const onMove = (param) => {
      let d = null;
      if (param && param.time && candleByTime[param.time]) d = candleByTime[param.time];
      setLegend(d);
      setRsiLegend(param && param.time ? S.rsi.byTime[param.time] : S.rsi.last, param && param.time ? param.time : null);
    };
    chart.subscribeCrosshairMove(onMove);
    if (rsiChart) rsiChart.subscribeCrosshairMove(onMove);
    setLegend(null);
    setRsiLegend(S.rsi.last, null);

    const ro = new ResizeObserver(() => {
      const w = el.clientWidth;
      if (!w) return;
      chart.applyOptions({ width: w });
      if (volChart) volChart.applyOptions({ width: w });
      if (rsiChart) rsiChart.applyOptions({ width: w });
    });
    ro.observe(el);
    state.ro = ro;
  }

  function currentHist() {
    if (state.market === 'fx') {
      const it = fxItem(state.arg);
      return it ? (state.hist[it.hist] || null) : null;
    }
    return state.hist[state.arg] || null;
  }

  /* ---------------------------------------------------------------- search */
  function openSearch(prefill) {
    const ov = $('#searchOverlay');
    ov.hidden = false;
    const input = $('#searchInput');
    input.value = prefill || '';
    renderSearch(input.value);
    setTimeout(() => input.focus(), 50);
  }
  function closeSearch() { $('#searchOverlay').hidden = true; }

  function renderSearch(q) {
    const box = $('#searchResults');
    const query = q.trim().toLowerCase();
    if (!state.data) { box.innerHTML = ''; return; }
    const all = [];
    ['us', 'kr'].forEach((mk) => {
      const m = marketOf(mk);
      Object.keys(m.stocks).forEach((k) => all.push(m.stocks[k]));
    });
    fxList().forEach((it) => all.push(Object.assign({}, it, { fx: true })));
    const hit = all.filter((s) => {
      if (!query) return true;
      return s.name.toLowerCase().includes(query) ||
        s.symbol.toLowerCase().includes(query) ||
        (s.code || '').toLowerCase().includes(query) ||
        (s.name_en || '').toLowerCase().includes(query);
    }).sort((a, b) => Math.abs(b.change_pct) - Math.abs(a.change_pct));

    if (!hit.length) {
      box.innerHTML = '<div class="empty">"' + esc(q) + '" 검색 결과가 없습니다.</div>';
      return;
    }
    const shown = hit.slice(0, 200);
    let html = '';
    ['us', 'kr', 'fx'].forEach((mk) => {
      const all = hit.filter((s) => (s.market || 'us') === mk);
      const list = shown.filter((s) => (s.market || 'us') === mk);
      if (!list.length) return;
      const label = mk === 'us' ? '🇺🇸 미국장' : (mk === 'kr' ? '🇰🇷 국장' : '💱 환율·금');
      html += '<div class="market-sep">' + label + ' · ' + all.length + '</div>';
      html += list.map((s) => '<button class="row" style="width:100%;text-align:left" data-search-pick="' + esc(s.fx ? s.code : s.symbol) + '">' +
        '<div class="rname"><div class="n1">' + esc(s.name) + (s.golden_zone ? ' <span class="chip gz">골든존</span>' : '') +
          (s.fx ? ' <span class="chip ' + fxSignalCls(fxSignalOf(s).key) + '">' + esc(fxSignalOf(s).label) + '</span>' : '') + '</div>' +
        '<div class="n2">' + esc(s.fx ? (s.unit + ' · ' + s.symbol) : s.symbol) + ' · ' +
          esc(s.fx ? (isGold(s) ? '금' : '환율') : (s.sector || (mk === 'us' ? '미국' : '한국'))) + '</div></div>' +
        '<div class="rprice"><div class="p1">' + (isGold(s) ? (num0(s.price) + '원/g') : (s.fx ? moneyFx(s.price) : money(s.price, s.currency))) + '</div>' +
        '<div class="p2 ' + pctCls(s.change_pct) + '">' + pct(s.change_pct) + '</div></div></button>').join('');
    });
    box.innerHTML = html;
  }

  /* ---------------------------------------------------------------- events */
  function bindEvents() {
    document.addEventListener('click', (e) => {
      const t = e.target.closest('[data-go],[data-star],[data-nav],[data-market],[data-search],[data-search-pick],[data-chart],[data-tg],[data-fx],[data-pf]');
      if (!t) return;

      if (t.dataset.fx) {
        state.screenTab = t.dataset.fx;
        route();
        return;
      }
      if (t.dataset.pf) {
        state.patFilter = t.dataset.pf;
        route();
        return;
      }

      if (t.dataset.star) {
        toggleWatch(t.dataset.star);
        const on = isWatched(t.dataset.star);
        t.classList.toggle('on', on);
        t.textContent = on ? '★' : '☆';
        return;
      }
      if (t.dataset.market) {
        const mk = t.dataset.market;
        closeSearch();
        go(href(mk, 'home'));
        return;
      }
      if (t.dataset.nav) {
        const nav = t.dataset.nav;
        if (nav === 'search') { openSearch(''); return; }
        closeSearch();
        if (nav === 'pattern') { go(href(state.market === 'kr' ? 'kr' : 'us', 'pattern')); return; }
        go(href(state.market, nav));
        return;
      }
      if (t.dataset.search) { openSearch(''); return; }
      if (t.dataset.searchPick) {
        const key = t.dataset.searchPick;
        closeSearch();
        const s = findStock(key);
        if (s) { go(href(s.market, 'stock', s.symbol)); return; }
        const it = fxItem(key);
        if (it) go(href('fx', 'rate', it.code));
        return;
      }
      if (t.dataset.chart) {
        document.querySelectorAll('.chart-tab').forEach((b) => b.classList.toggle('on', b === t));
        chartState.mode = t.dataset.chart === 'week' ? 'week' : 'day';
        const el = document.getElementById('chart');
        const h = currentHist();
        if (el && h) drawChart(el, h, state.arg);
        return;
      }
      if (t.dataset.tg) {
        const k = t.dataset.tg;
        chartState[k] = !chartState[k];
        t.classList.toggle('on', chartState[k]);
        const el = document.getElementById('chart');
        const h = currentHist();
        if (el && h) drawChart(el, h, state.arg);
        return;
      }
      if (t.dataset.go) {
        const target = t.dataset.go;
        if (target.indexOf('#/') === 0) go(target);
        return;
      }
    });

    document.addEventListener('click', (e) => {
      if (e.target.closest('[data-retry]')) {
        boot();
        return;
      }
      if (e.target.closest('#btnReload')) {
        toast('최신 데이터를 다시 불러옵니다');
        loadData().then(() => loadPatterns()).then(() => route()).catch(() => toast('새로고침 실패 — 잠시 후 다시'));
      }
    });

    $('#searchClose').addEventListener('click', closeSearch);
    $('#searchInput').addEventListener('input', (e) => renderSearch(e.target.value));
    $('#searchOverlay').addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSearch(); });

    window.addEventListener('hashchange', () => route());

    let heatT = null;
    window.addEventListener('resize', () => {
      clearTimeout(heatT);
      heatT = setTimeout(() => { if (state.view === 'map') mountHeatmap(); }, 150);
    });
  }

  /* ---------------------------------------------------------------- boot */
  async function boot() {
    state.watch = loadWatch();
    try {
      const qs = new URLSearchParams(location.search);
      const addW = qs.get('add_watch');
      if (addW) {
        addW.split(',').map((s) => s.trim()).filter(Boolean).forEach((sym) => {
          if (state.watch.indexOf(sym) === -1) state.watch.push(sym);
        });
        saveWatch();
        history.replaceState(null, '', location.pathname + (location.hash || '#us/watch'));
      }
    } catch (e) { /* ignore */ }
    const r = parseHash();
    state.market = r.market;
    state.view = r.view;
    state.arg = r.arg;
    if (!state.bound) { bindEvents(); state.bound = true; }
    if (!state.timer) state.timer = setInterval(tickClock, 1000);
    try {
      await loadData();
    } catch (e) {
      $('#app').innerHTML = '<div class="empty">데이터를 불러오지 못했습니다.<br>' + esc(e.message) + '<br><br>' +
        '<button class="chip" data-retry="1" style="margin-top:10px">⟳ 다시 시도</button></div>';
      $('#stamp').textContent = '오프라인';
      return;
    }
    await loadPatterns();
    route();
  }

  document.addEventListener('DOMContentLoaded', boot);
})();

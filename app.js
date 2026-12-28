/* 생필품 한 번에 (daily-picks) — 의존성 없는 정적 앱 */
(function () {
  'use strict';

  var LPTAG = 'AF3372225';
  var SUB_ID = 'dailypicks';   // 쿠팡 파트너스 채널 아이디 — 검색 폴백 URL 에 붙인다
  var APP_VERSION = '11';   // index.html ?v=·version.json 과 같이 올린다
  // 상단 골드박스 배너 링크 — 모바일은 기존 카테고리 배너 링크, PC(데스크톱)는 PC 에서 열리는 간편 링크로 바꾼다.
  // (www.coupang.com/np/goldbox 은 PC 에서 pages.coupang.com/p/121237 로 302 되며 Access Denied 403 — 두 링크 모두 subid=dailypicks)
  var GOLD_BOX_MOBILE_URL = 'https://link.coupang.com/a/jQqY447x7Y';
  var GOLD_BOX_PC_URL = 'https://link.coupang.com/a/jQr4gz0YJo';
  var KEY_PIN = 'daily-picks:pinned:v1';
  var KEY_PIN_ITEMS = 'daily-picks:pinnedItems:v1';  // 실시간 검색에서 고정한 상품 객체
  var KEY_RECENT = 'daily-picks:recent:v1';
  var RECENT_MAX = 6;
  var LIVE_CAT = '실시간 검색';

  var state = {
    all: [],
    categories: [],
    updatedAt: '',
    q: '',
    cat: '전체',
    pinnedOnly: false,
    dropOnly: false,
    pinned: loadSet(KEY_PIN),
    pinnedItems: loadPinnedItems(),
    liveQuery: '',
    liveItems: []
  };

  var $ = function (id) { return document.getElementById(id); };
  var grid = $('grid');
  var input = $('q');
  var emptyBox = $('empty');

  /* ---------- storage ---------- */
  function loadSet(key) {
    try {
      var raw = JSON.parse(localStorage.getItem(key) || '[]');
      if (!Array.isArray(raw)) return {};
      var map = {};
      raw.forEach(function (id) { if (typeof id === 'string') map[id] = true; });
      return map;
    } catch (e) { return {}; }
  }
  function savePinned() {
    try { localStorage.setItem(KEY_PIN, JSON.stringify(Object.keys(state.pinned))); } catch (e) {}
  }
  function loadPinnedItems() {
    try {
      var raw = JSON.parse(localStorage.getItem(KEY_PIN_ITEMS) || '{}');
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
      var out = {};
      Object.keys(raw).forEach(function (id) {
        var it = raw[id];
        if (it && typeof it === 'object' && typeof it.url === 'string' &&
            /^https:\/\/(www\.)?(link\.coupang\.com|www\.coupang\.com)\//.test(it.url)) {
          out[id] = it;
        }
      });
      return out;
    } catch (e) { return {}; }
  }
  function savePinnedItems() {
    try { localStorage.setItem(KEY_PIN_ITEMS, JSON.stringify(state.pinnedItems)); } catch (e) {}
  }
  function pinCount() { return Object.keys(state.pinned).length; }
  // 저장된 고정템 중 지금 목록(60종)에도, 실시간 고정템 객체에도 없는 id는 정리한다
  function reconcilePins() {
    var allIds = {};
    state.all.forEach(function (it) { allIds[it.id] = true; });
    var changed = false, changedItems = false;
    Object.keys(state.pinned).forEach(function (id) {
      if (!allIds[id] && !state.pinnedItems[id]) { delete state.pinned[id]; changed = true; }
    });
    Object.keys(state.pinnedItems).forEach(function (id) {
      if (!state.pinned[id]) { delete state.pinnedItems[id]; changedItems = true; }
    });
    if (changed) savePinned();
    if (changedItems) savePinnedItems();
  }
  function unpinItem(id) {
    delete state.pinned[id];
    if (state.pinnedItems[id]) { delete state.pinnedItems[id]; savePinnedItems(); }
    savePinned();
  }
  function pinnedLiveItems() {
    var list = [];
    Object.keys(state.pinned).forEach(function (id) { if (state.pinnedItems[id]) list.push(state.pinnedItems[id]); });
    return list;
  }
  function loadRecent() {
    try {
      var raw = JSON.parse(localStorage.getItem(KEY_RECENT) || '[]');
      return Array.isArray(raw) ? raw.filter(function (x) { return typeof x === 'string' && x.trim(); }).slice(0, RECENT_MAX) : [];
    } catch (e) { return []; }
  }
  function saveRecent(list) {
    try { localStorage.setItem(KEY_RECENT, JSON.stringify(list.slice(0, RECENT_MAX))); } catch (e) {}
  }

  /* ---------- helpers ---------- */
  function coupangSearchUrl(q) {
    return 'https://www.coupang.com/np/search?q=' + encodeURIComponent(q) + '&lptag=' + LPTAG + '&subid=' + SUB_ID;
  }
  function won(n) {
    var num = Number(n);
    return isNaN(num) ? '-' : num.toLocaleString('ko-KR');
  }
  function norm(s) {
    return String(s || '').toLowerCase().replace(/\s+/g, '');
  }
  // 쿠팡 파트너스 이미지(ads-partners.coupang.com → *.coupangcdn.com 302)는
  // 서버 프록시 /api/img 로 받아 같은 출처에서 그린다(아이폰 홈 화면 웹앱에서도 누락 없이 표시).
  function isProxyableImage(url) {
    try {
      var u = new URL(url, location.href);
      if (u.protocol !== 'https:') return false;
      var h = u.hostname.toLowerCase();
      return h === 'ads-partners.coupang.com' || h === 'coupangcdn.com' || /\.coupangcdn\.com$/.test(h);
    } catch (e) { return false; }
  }
  function proxiedImage(url) {
    if (!url) return '';
    if (!isProxyableImage(url)) return url;
    try {
      var bytes = new TextEncoder().encode(url);
      var bin = '';
      for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      var b64 = btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      return '/api/img?k=' + b64;
    } catch (e) { return url; }
  }
  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (attrs[k] === null || attrs[k] === undefined || attrs[k] === false) return;
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k === 'on') Object.keys(attrs.on).forEach(function (ev) { node.addEventListener(ev, attrs.on[ev]); });
        else if (k === 'dataset') Object.keys(attrs.dataset).forEach(function (d) { node.dataset[d] = attrs.dataset[d]; });
        else node.setAttribute(k, attrs[k] === true ? '' : attrs[k]);
      });
    }
    (children || []).forEach(function (c) {
      if (c === null || c === undefined || c === false) return;
      node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    });
    return node;
  }

  /* ---------- filter ---------- */
  function visibleItems() {
    var q = norm(state.q);
    var pool = state.all.slice();
    // ⭐ 내 고정템만 보기(전체 카테고리)에서는 실시간 검색에서 고정한 상품도 함께 보여 준다
    if (state.pinnedOnly && state.cat === '전체' && !state.dropOnly) pool = pool.concat(pinnedLiveItems());
    return pool.filter(function (it) {
      if (state.cat !== '전체' && it.category !== state.cat) return false;
      if (state.pinnedOnly && !state.pinned[it.id]) return false;
      if (state.dropOnly && !(it.priceDrop > 0)) return false;
      if (!q) return true;
      var hay = norm([it.label, it.name, it.category, it.note, it.keyword].join(' '));
      return hay.indexOf(q) !== -1;
    });
  }
  function hasActiveFilter() {
    return !!state.q.trim() || state.cat !== '전체' || state.pinnedOnly || state.dropOnly;
  }
  function dropCount() {
    return state.all.filter(function (it) { return it.priceDrop > 0; }).length;
  }
  // 가격 하락(priceDrop > 0) 상품을 맨 앞으로 (dropPercent 내림차순), 나머지는 기존 순서 유지
  function sortForDisplay(list) {
    if (state.dropOnly) {
      return list.slice().sort(function (a, b) {
        return (b.dropPercent - a.dropPercent) || (b.priceDrop - a.priceDrop);
      });
    }
    if (state.q.trim()) return list;
    var drops = [], rest = [];
    list.forEach(function (it) { (it.priceDrop > 0 ? drops : rest).push(it); });
    drops.sort(function (a, b) {
      return (b.dropPercent - a.dropPercent) || (b.priceDrop - a.priceDrop);
    });
    return drops.concat(rest);
  }

  /* ---------- render: filters ---------- */
  function renderCatChips() {
    var box = $('catChips');
    box.textContent = '';
    var cats = ['전체'].concat(state.categories);
    cats.forEach(function (c) {
      var b = el('button', {
        type: 'button',
        class: 'catChip',
        'aria-pressed': String(state.cat === c),
        text: c,
        on: { click: function () { state.cat = c; renderCatChips(); renderGrid(); } }
      });
      box.appendChild(b);
    });
  }

  function renderPinFilter() {
    var btn = $('pinFilter');
    var n = pinCount();
    btn.setAttribute('aria-pressed', String(state.pinnedOnly));
    $('pinFilterCount').textContent = String(n);
  }

  function renderDropFilter() {
    var btn = $('dropFilter');
    var n = dropCount();
    btn.setAttribute('aria-pressed', String(state.dropOnly));
    $('dropFilterCount').textContent = String(n);
    $('summaryDate').textContent = state.updatedAt || '-';
    $('summaryDrops').textContent = String(n);
    var sd = document.querySelector('.summaryDrop');
    if (sd) sd.classList.toggle('hasDrop', n > 0);
  }

  /* ---------- render: grid ---------- */
  function badgeFor(it) {
    if (it.isRocket) return el('span', { class: 'badge rocket', text: '🚀 로켓배송' });
    if (it.isFreeShipping) return el('span', { class: 'badge ship', text: '무료배송' });
    return el('span', { class: 'badge ship', text: '판매자배송' });
  }

  // 프록시 이미지가 실패하면(정적 미러 등 /api/img 가 없는 곳) 원본 주소로 한 번 더 시도한다.
  function bindImageFallback(img, rawUrl) {
    var triedDirect = false;
    img.addEventListener('error', function () {
      if (!triedDirect && rawUrl && img.getAttribute('src') !== rawUrl) {
        triedDirect = true;
        img.setAttribute('src', rawUrl);
        return;
      }
      img.parentNode.parentNode.classList.add('noimg');
    });
  }

  function priceText(it) {
    return (it.price === null || it.price === undefined) ? '가격 확인 필요' : won(it.price) + '원';
  }

  function buildCard(it) {
    var isPinned = !!state.pinned[it.id];
    var isLive = !!it.live;
    var img = el('img', {
      src: proxiedImage(it.image) || '',
      alt: it.label || it.name || '',
      referrerpolicy: 'no-referrer'
    });
    bindImageFallback(img, it.image || '');

    var thumbLink = el('a', {
      href: it.url, target: '_blank', rel: 'noopener noreferrer sponsored',
      'aria-label': (it.label || it.name || '') + ' 쿠팡에서 보기'
    }, [img]);
    var thumb = el('div', { class: 'thumbWrap' }, [thumbLink, badgeFor(it)]);

    var pinBtn = el('button', {
      type: 'button',
      class: 'pinBtn',
      'aria-pressed': String(isPinned),
      'aria-label': (it.label || it.name || '') + (isPinned ? ' 고정템에서 빼기' : ' 고정템에 추가'),
      text: (isPinned ? '⭐' : '☆') + ' 고정템',
      dataset: { pin: it.id },
      on: {
        click: function () {
          if (state.pinned[it.id]) unpinItem(it.id);
          else if (isLive) setLivePin(it, true);
          else { state.pinned[it.id] = true; savePinned(); }
          renderPinFilter();
          renderGrid();
          var again = grid.querySelector('button[data-pin="' + cssEscape(it.id) + '"]');
          if (again) again.focus();
        }
      }
    });
    thumb.appendChild(pinBtn);

    var info = el('div', { class: 'info' }, [
      el('p', { class: 'catTag', text: isLive ? '⭐ 실시간 검색 고정' : (it.category || '') }),
      el('h3', { class: 'label', text: it.label || it.name || '' }),
      isLive ? null : el('p', { class: 'pname', text: it.name || '' }),
      (!isLive && it.note) ? el('p', { class: 'note', text: it.note }) : null,
      el('div', { class: 'priceRow' }, [
        el('span', { class: 'price', text: priceText(it) }),
        dropBadgeFor(it)
      ]),
      (it.priceDrop > 0 && it.prevPrice > it.price)
        ? el('p', { class: 'prevPrice', title: '이전 가격' }, ['이전 ', el('s', { text: won(it.prevPrice) + '원' })])
        : null,
      el('a', {
        class: 'buy', href: it.url, target: '_blank', rel: 'noopener noreferrer sponsored',
        text: '쿠팡에서 보기 →'
      })
    ]);

    return el('article', { class: 'card' + (isPinned ? ' isPinned' : '') + (it.priceDrop > 0 ? ' isDrop' : '') + (isLive ? ' livePinnedCard' : ''), dataset: { id: it.id } }, [thumb, info]);
  }

  function dropBadgeFor(it) {
    if (!(it.priceDrop > 0)) return null;
    var label = (it.dropPercent >= 1)
      ? '▼ ' + Math.round(it.dropPercent) + '%'
      : '▼ ' + won(it.priceDrop) + '원';
    return el('span', {
      class: 'dropBadge',
      text: label,
      title: '전일 대비 ' + won(it.priceDrop) + '원 하락'
    });
  }

  function cssEscape(s) {
    return (window.CSS && CSS.escape) ? CSS.escape(s) : String(s).replace(/"/g, '\\"');
  }

  function renderGrid() {
    var list = sortForDisplay(visibleItems());
    grid.textContent = '';
    list.forEach(function (it) { grid.appendChild(buildCard(it)); });

    var total = state.all.length;
    var pinnedN = pinCount();
    var dropN = dropCount();
    var countMsg = hasActiveFilter()
      ? '조건에 맞는 상품 ' + list.length + '개 / 전체 ' + total + '종'
      : '전체 ' + total + '종' + (dropN ? ' · 🔥 가격 하락 ' + dropN + '건' : '') + (pinnedN ? ' · 고정템 ' + pinnedN + '개' : '');
    $('resultCount').textContent = countMsg;
    $('resetAll').hidden = !hasActiveFilter();

    var isEmpty = list.length === 0;
    emptyBox.hidden = !isEmpty;
    grid.hidden = isEmpty;
    if (!isEmpty) return;

    var title = $('emptyTitle'), text = $('emptyText'), searchA = $('emptySearch'), resetB = $('emptyReset');
    searchA.hidden = true;
    resetB.hidden = false;
    resetB.textContent = '필터 초기화';
    if (state.dropOnly && dropN === 0 && !state.q.trim()) {
      title.textContent = '오늘 새로 내려간 상품이 아직 없어요';
      text.textContent = '매일 아침 가격을 자동 비교해 드려요!';
      resetB.textContent = '전체 상품 보기';
    } else if (state.pinnedOnly && pinnedN === 0) {
      title.textContent = '아직 고정템이 없어요';
      text.textContent = '카드 오른쪽 위의 ☆ 고정템을 누르면 내가 매달 사는 것만 여기에 모여요.';
      resetB.textContent = '전체 상품 보기';
    } else if (state.q.trim()) {
      title.textContent = '“' + state.q.trim() + '” 결과가 목록에 없어요';
      text.textContent = '위 검색창에서 쿠팡으로 바로 찾아보거나, 검색어를 짧게 바꿔 보세요.';
      searchA.href = coupangSearchUrl(state.q.trim());
      searchA.textContent = '쿠팡에서 “' + state.q.trim() + '” 검색하기';
      searchA.hidden = false;
    } else {
      title.textContent = '조건에 맞는 상품이 없어요';
      text.textContent = '카테고리나 고정템 필터를 풀어 보세요.';
    }
  }

  /* ---------- render: search / direct / recent ---------- */
  function renderDirect() {
    var q = state.q.trim();
    var row = $('directRow'), link = $('directLink');
    if (!q) { row.hidden = true; return; }
    row.hidden = false;
    link.href = coupangSearchUrl(q);
    link.textContent = '';
    link.appendChild(document.createTextNode('쿠팡에서 '));
    link.appendChild(el('span', { class: 'qpart', text: '“' + q + '”' }));
    link.appendChild(document.createTextNode(' 직접 검색 →'));
    link.setAttribute('aria-label', '쿠팡에서 ' + q + ' 검색 (새 창)');
  }

  function addRecent(q) {
    q = q.trim();
    if (!q) return;
    var list = loadRecent().filter(function (x) { return x !== q; });
    list.unshift(q);
    saveRecent(list);
    renderRecent();
  }

  function renderRecent() {
    var list = loadRecent();
    var row = $('recentRow'), box = $('recentChips');
    box.textContent = '';
    row.hidden = list.length === 0;
    list.forEach(function (q) {
      box.appendChild(el('button', {
        type: 'button', class: 'recentChip', text: q, title: '“' + q + '” 실시간 검색',
        on: {
          click: function () {
            input.value = q;
            state.q = q;
            renderGrid();
            renderDirect();
            addRecent(q);
            liveSearch(q);
          }
        }
      }));
    });
  }

  /* ---------- live search (쿠팡 실시간 검색 결과) ---------- */
  var LIVE_API = '/api/search';
  var LPTAG_PATTERN = 'lptag=' + LPTAG;
  var liveAbort = null;
  var toastTimer = null;

  function showToast(msg) {
    var t = $('pinToast');
    if (!t) return;
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, 1800);
  }

  function vendorItemIdFromUrl(url) {
    try { return new URL(url, location.href).searchParams.get('vendorItemId') || ''; } catch (e) { return ''; }
  }
  function hashString(s) {
    var h = 0, str = String(s || '');
    for (var i = 0; i < str.length; i++) h = ((h << 5) - h + str.charCodeAt(i)) | 0;
    return Math.abs(h).toString(36);
  }
  // 실시간 검색 상품의 고정 id: 같은 상품·옵션(productId+vendorItemId)은 같은 id가 된다
  function liveItemId(it) {
    var pid = it.productId ? String(it.productId) : '';
    var vid = it.vendorItemId || vendorItemIdFromUrl(it.url);
    if (pid || vid) return 'live:' + (pid || 'x') + ':' + (vid || '0');
    return 'live:u:' + hashString(it.url || it.name || '');
  }
  function normalizeLiveItem(it) {
    var vid = it.vendorItemId || vendorItemIdFromUrl(it.url);
    var name = it.name || it.title || it.label || '';
    var price = (typeof it.price === 'number' && isFinite(it.price)) ? it.price : null;
    var norm = {
      id: liveItemId({ productId: it.productId, vendorItemId: vid, url: it.url, name: name }),
      live: true,
      category: LIVE_CAT,
      productId: it.productId ? String(it.productId) : '',
      vendorItemId: vid,
      label: name,
      name: name,
      price: price,
      image: it.image || '',
      url: it.url || '',
      isRocket: !!it.isRocket,
      isFreeShipping: !!it.isFreeShipping
    };
    return norm;
  }
  // 실시간 검색 상품을 고정템으로 저장(이미 있으면 중복 추가 안 함)
  function setLivePin(it, on) {
    var n = normalizeLiveItem(it);
    if (on) {
      if (!state.pinned[n.id]) {
        state.pinned[n.id] = true;
        state.pinnedItems[n.id] = n;
        savePinned();
        savePinnedItems();
      }
    } else {
      unpinItem(n.id);
    }
    return n.id;
  }
  function syncLivePinButton(id, on) {
    var b = document.querySelector('#liveGrid button[data-pin="' + cssEscape(id) + '"]');
    if (!b) return;
    b.setAttribute('aria-pressed', String(on));
    b.textContent = (on ? '⭐' : '☆') + ' 고정템';
    var card = b.closest ? b.closest('.card') : null;
    var name = card ? (card.querySelector('.label') || {}).textContent || '' : '';
    b.setAttribute('aria-label', name + (on ? ' 고정템에서 빼기' : ' 고정템에 추가'));
    if (card) card.classList.toggle('isPinned', on);
  }
  function toggleLivePin(it) {
    var n = normalizeLiveItem(it);
    var willPin = !state.pinned[n.id];
    setLivePin(it, willPin);
    renderPinFilter();
    renderGrid();
    syncLivePinButton(n.id, willPin);
    showToast(willPin ? '⭐ 내 고정템에 담았어요' : '고정템에서 뺐어요');
  }
  // 실시간 검색 결과의 쿠팡 링크/카드를 누르면 자동으로 고정템에 저장(이미 있으면 그대로)
  function autoPinLive(it) {
    var n = normalizeLiveItem(it);
    if (state.pinned[n.id]) return;
    setLivePin(it, true);
    renderPinFilter();
    renderGrid();
    syncLivePinButton(n.id, true);
    showToast('⭐ 내 고정템에 담았어요');
  }

  function liveCard(it) {
    var norm = normalizeLiveItem(it);
    var isPinned = !!state.pinned[norm.id];
    var img = el('img', {
      src: proxiedImage(it.image) || '', alt: it.name || '', referrerpolicy: 'no-referrer'
    });
    bindImageFallback(img, it.image || '');
    var badge = it.isRocket
      ? el('span', { class: 'badge rocket', text: '🚀 로켓배송' })
      : (it.isFreeShipping ? el('span', { class: 'badge ship', text: '무료배송' }) : null);
    var thumb = el('div', { class: 'thumbWrap' }, [
      el('a', {
        href: it.url, target: '_blank', rel: 'noopener noreferrer sponsored',
        'aria-label': (it.name || '') + ' 쿠팡에서 보기',
        on: { click: function () { autoPinLive(it); } }
      }, [img]),
      badge
    ]);
    thumb.appendChild(el('button', {
      type: 'button',
      class: 'pinBtn',
      'aria-pressed': String(isPinned),
      'aria-label': (it.name || '') + (isPinned ? ' 고정템에서 빼기' : ' 고정템에 추가'),
      text: (isPinned ? '⭐' : '☆') + ' 고정템',
      dataset: { pin: norm.id },
      on: { click: function () { toggleLivePin(it); } }
    }));
    var info = el('div', { class: 'info' }, [
      el('p', { class: 'catTag', text: '실시간 검색' }),
      el('h3', { class: 'label', text: it.name || '' }),
      el('div', { class: 'priceRow' }, [
        el('span', { class: 'price', text: priceText(it) })
      ]),
      el('a', {
        class: 'buy', href: it.url, target: '_blank', rel: 'noopener noreferrer sponsored',
        text: '쿠팡에서 보기 →',
        on: { click: function () { autoPinLive(it); } }
      })
    ]);
    return el('article', { class: 'card liveCard' + (isPinned ? ' isPinned' : ''), dataset: { liveId: norm.id } }, [thumb, info]);
  }

  function clearLive() {
    if (liveAbort) { try { liveAbort.abort(); } catch (e) {} liveAbort = null; }
    state.liveQuery = '';
    state.liveItems = [];
    $('liveSection').hidden = true;
    $('liveGrid').textContent = '';
    $('liveGrid').hidden = true;
    $('liveFallback').hidden = true;
    renderSearchCtx();
  }

  function liveFallbackMsg(error) {
    if (error === 'rate_limited' || error === 'upstream_rate_limited') {
      return '지금 검색 요청이 잠시 몰려 있어요. 잠시 뒤 다시 시도하거나 아래 버튼으로 쿠팡에서 바로 검색해 보세요.';
    }
    if (error === 'http_404' || error === 'not_configured' || error === 'method_not_allowed') {
      return '이 주소에서는 실시간 검색을 쓸 수 없어요. 아래 버튼으로 쿠팡에서 바로 검색해 보세요.';
    }
    if (error === 'timeout' || error === 'network' || error === 'upstream_timeout') {
      return '실시간 검색에 연결하지 못했어요. 아래 버튼으로 쿠팡에서 바로 검색해 보세요.';
    }
    if (error === 'empty') {
      return '쿠팡 실시간 검색에서 찾은 상품이 없어요. 아래 버튼으로 쿠팡에서 직접 검색해 보세요.';
    }
    return '실시간 검색 결과를 불러오지 못했어요. 아래 버튼으로 쿠팡에서 바로 검색해 보세요.';
  }

  function showLiveFallback(q, error) {
    var gridEl = $('liveGrid');
    gridEl.textContent = '';
    gridEl.hidden = true;
    $('liveFallbackText').textContent = liveFallbackMsg(error);
    var link = $('liveFallbackLink');
    link.href = coupangSearchUrl(q);
    link.textContent = '쿠팡에서 “' + q + '” 검색하기 →';
    link.hidden = false;
    $('liveFallback').hidden = false;
    $('liveAll').hidden = true;
    $('liveStatus').textContent = error === 'empty' ? '결과 없음' : '실시간 검색을 쓸 수 없어요';
  }

  function renderLive(q, items) {
    var gridEl = $('liveGrid');
    gridEl.textContent = '';
    var valid = items.filter(function (it) {
      return it && typeof it.url === 'string' &&
        /^https:\/\/link\.coupang\.com\//.test(it.url) && it.url.indexOf(LPTAG_PATTERN) !== -1;
    });
    if (!valid.length) { showLiveFallback(q, 'empty'); return; }
    state.liveItems = valid;
    $('liveFallback').hidden = true;
    valid.forEach(function (it) { gridEl.appendChild(liveCard(it)); });
    gridEl.hidden = false;
    $('liveStatus').textContent = '“' + q + '” · ' + valid.length + '건';
    $('liveAll').hidden = false;
    $('liveAll').href = coupangSearchUrl(q);
    renderSearchCtx();
  }

  function liveSearch(q) {
    q = String(q || '').trim();
    if (!q) return;
    state.liveQuery = q;
    state.liveItems = [];
    $('liveSection').hidden = false;
    $('liveFallback').hidden = true;
    $('liveGrid').textContent = '';
    $('liveGrid').hidden = true;
    $('liveStatus').textContent = '쿠팡에서 “' + q + '” 찾는 중…';
    $('liveAll').hidden = false;
    $('liveAll').href = coupangSearchUrl(q);
    renderSearchCtx();
    if (liveAbort) { try { liveAbort.abort(); } catch (e) {} }
    liveAbort = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    var myAbort = liveAbort;
    var timer = setTimeout(function () {
      if (myAbort && state.liveQuery === q) { try { myAbort.abort(); } catch (e) {} }
    }, 12000);
    fetch(LIVE_API + '?q=' + encodeURIComponent(q), {
      signal: myAbort ? myAbort.signal : undefined,
      headers: { 'Accept': 'application/json' },
      cache: 'no-store'
    }).then(function (r) {
      return r.text().then(function (t) {
        var j = null;
        try { j = JSON.parse(t); } catch (e) {}
        return { status: r.status, body: j };
      });
    }).then(function (res) {
      clearTimeout(timer);
      if (state.liveQuery !== q) return;
      var b = res.body;
      if (res.status === 200 && b && b.ok && Array.isArray(b.items)) renderLive(q, b.items);
      else showLiveFallback(q, (b && b.error) ? b.error : ('http_' + res.status));
    }).catch(function (err) {
      clearTimeout(timer);
      if (state.liveQuery !== q) return;
      if (err && err.name === 'AbortError') showLiveFallback(q, 'timeout');
      else showLiveFallback(q, 'network');
    });
  }

  function submitSearch() {
    var q = input.value.trim();
    if (!q) { input.focus(); return; }
    state.q = input.value;
    addRecent(q);
    renderDirect();
    renderGrid();
    liveSearch(q);
  }

  function resetFilters() {
    state.q = '';
    state.cat = '전체';
    state.pinnedOnly = false;
    state.dropOnly = false;
    input.value = '';
    clearLive();
    renderCatChips();
    renderPinFilter();
    renderDropFilter();
    renderDirect();
    renderSearchCtx();
    renderGrid();
  }

  // 검색어나 실시간 검색 결과가 열려 있으면 보여 주는 검색 상태 줄 + ← 홈으로 버튼
  function renderSearchCtx() {
    var row = $('searchCtx');
    if (!row) return;
    var q = state.q.trim();
    var liveOpen = !$('liveSection').hidden;
    var show = !!(q || liveOpen || state.liveQuery);
    row.hidden = !show;
    var hint = $('searchHint');
    if (hint) hint.hidden = show;  // 검색 중에는 안내 문구를 접어 결과가 조금이라도 위에 오게 한다
    if (show) {
      var liveN = liveOpen && state.liveItems.length ? ' · ' + state.liveItems.length + '건' : '';
      $('searchCtxText').textContent = q ? '🔎 “' + q + '” 검색 중' + liveN : '실시간 검색 결과' + liveN;
    }
  }

  // 검색어·실시간 검색 결과·필터를 모두 비우고 기본 홈 화면(전체 60종)으로 돌아간다
  function goHome() {
    resetFilters();
    if (input && input.blur) input.blur();
    try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (e) { try { window.scrollTo(0, 0); } catch (e2) {} }
  }

  /* ---------- SEO JSON-LD ---------- */
  function injectJsonLd() {
    try {
      var prev = document.getElementById('dailyPicksJsonLd');
      if (prev) prev.parentNode.removeChild(prev);
      var ld = {
        '@context': 'https://schema.org',
        '@type': 'ItemList',
        name: '필요한 생필품 쿠팡으로 편하게! — 매달 사는 생필품 체크리스트',
        numberOfItems: state.all.length,
        itemListElement: state.all.map(function (it, i) {
          return {
            '@type': 'ListItem', position: i + 1,
            item: {
              '@type': 'Product', name: it.name || it.label,
              image: it.image, url: it.url,
              offers: { '@type': 'Offer', price: String(it.price), priceCurrency: 'KRW' }
            }
          };
        })
      };
      var s = document.createElement('script');
      s.type = 'application/ld+json';
      s.id = 'dailyPicksJsonLd';
      s.textContent = JSON.stringify(ld);
      document.head.appendChild(s);
    } catch (e) {}
  }

  /* ---------- goldbox link ---------- */
  // 모바일 UA(Mobi·Android·iPhone·iPad·iPod)가 아니면 PC(데스크톱)로 본다.
  function isDesktopBrowser() {
    var ua = navigator.userAgent || '';
    if (navigator.userAgentData && navigator.userAgentData.mobile === true) return false;
    return !/Mobi|Android|iPhone|iPad|iPod/i.test(ua);
  }

  function applyGoldBoxLink() {
    var a = $('goldboxLink');
    if (!a) return;
    a.setAttribute('href', isDesktopBrowser() ? GOLD_BOX_PC_URL : GOLD_BOX_MOBILE_URL);
  }

  /* ---------- boot ---------- */
  function bind() {
    var gold = $('goldboxLink');
    if (gold) {
      applyGoldBoxLink();
      gold.addEventListener('click', applyGoldBoxLink);   // 클릭 시에도 재확인
    }
    $('searchForm').addEventListener('submit', function (e) {
      e.preventDefault();
      submitSearch();
    });
    $('liveClose').addEventListener('click', clearLive);
    if ($('homeBtn')) $('homeBtn').addEventListener('click', goHome);
    if ($('brandHome')) $('brandHome').addEventListener('click', function (e) {
      // 이미 기본 홈이면 맨 위로만, 아니면 페이지 이동 없이 검색·필터를 비우고 홈으로
      e.preventDefault();
      goHome();
    });
    input.addEventListener('input', function () {
      state.q = input.value;
      renderDirect();
      renderSearchCtx();
      renderGrid();
    });
    $('directLink').addEventListener('click', function () {
      var q = input.value.trim();
      if (q) addRecent(q);
    });
    $('emptySearch').addEventListener('click', function () {
      var q = input.value.trim();
      if (q) addRecent(q);
    });
    $('recentClear').addEventListener('click', function () {
      saveRecent([]);
      renderRecent();
    });
    $('pinFilter').addEventListener('click', function () {
      state.pinnedOnly = !state.pinnedOnly;
      renderPinFilter();
      renderGrid();
    });
    $('dropFilter').addEventListener('click', function () {
      state.dropOnly = !state.dropOnly;
      renderDropFilter();
      renderGrid();
    });
    $('resetAll').addEventListener('click', resetFilters);
    $('emptyReset').addEventListener('click', resetFilters);
    if ($('refreshBtn')) $('refreshBtn').addEventListener('click', refreshAll);
  }

  function showLoadError() {
    emptyBox.hidden = false;
    grid.hidden = true;
    $('resultCount').textContent = '목록을 불러오지 못했어요';
    $('emptyTitle').textContent = '목록을 불러오지 못했어요';
    $('emptyText').textContent = '잠시 후 새로고침해 주세요. 계속 문제가 있으면 페이지 주소를 다시 확인해 주세요.';
    $('emptySearch').hidden = true;
    var rb = $('emptyReset');
    rb.hidden = false;
    rb.textContent = '다시 불러오기';
    rb.onclick = function () { location.replace(location.pathname + '?r=' + Date.now()); };
  }

  function applyItemsData(data) {
    state.all = Array.isArray(data.items) ? data.items.filter(function (it) {
      return it && it.id && it.url && (/^https:\/\/(www\.)?(link\.coupang\.com|www\.coupang\.com)\//).test(it.url);
    }).map(function (it) {
      // 가격 하락 필드가 없는 기존 데이터도 기본값 0으로 호환
      var price = Number(it.price) || 0;
      var prevPrice = Number(it.prevPrice) || 0;
      var priceDrop = Number(it.priceDrop) || 0;
      var dropPercent = Number(it.dropPercent) || 0;
      if (priceDrop < 0) priceDrop = 0;
      if (dropPercent < 0) dropPercent = 0;
      var out = {};
      Object.keys(it).forEach(function (k) { out[k] = it[k]; });
      out.price = price;
      out.prevPrice = prevPrice;
      out.priceDrop = priceDrop;
      out.dropPercent = dropPercent;
      return out;
    }) : [];
    state.updatedAt = data.updatedAt || '';
    var cats = [];
    (data.categories || []).forEach(function (c) { if (cats.indexOf(c) === -1) cats.push(c); });
    state.all.forEach(function (it) { if (it.category && cats.indexOf(it.category) === -1) cats.push(it.category); });
    state.categories = cats;
    reconcilePins();

    $('updatedAt').textContent = state.updatedAt || '-';
    $('totalCount').textContent = String(state.all.length);
    renderCatChips();
    renderPinFilter();
    renderDropFilter();
    renderGrid();
    injectJsonLd();
  }

  // data/items.json 을 항상 네트워크에서 새로 받아 온다(아이폰 홈 화면 웹앱 캐시 우회)
  function loadItems() {
    return fetch('data/items.json?t=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(applyItemsData);
  }

  /* ---------- 새로고침 버튼 ---------- */
  var refreshing = false;
  function setRefreshLabel(text) { var l = $('refreshLabel'); if (l) l.textContent = text; }

  function refreshAll() {
    if (refreshing) return;
    refreshing = true;
    var btn = $('refreshBtn');
    if (btn) { btn.disabled = true; btn.classList.add('isBusy'); btn.classList.remove('isDone'); }
    if ($('refreshStatus')) $('refreshStatus').textContent = '';
    var finish = function (msg, ok) {
      refreshing = false;
      if (btn) { btn.disabled = false; btn.classList.remove('isBusy'); if (ok) btn.classList.add('isDone'); }
      if (msg) setRefreshLabel(msg);
      setTimeout(function () {
        if (!refreshing) { setRefreshLabel('새로고침'); if (btn) btn.classList.remove('isDone'); }
      }, 1800);
    };
    // 1) 새 코드가 올라왔으면 캐시를 우회해 새 화면을 연다
    fetch('version.json?t=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .catch(function () { return null; })
      .then(function (v) {
        var latest = (v && v.version !== undefined && v.version !== null) ? String(v.version) : '';
        if (latest && latest !== APP_VERSION) {
          finish('여는 중…', false);
          location.replace(location.pathname + '?r=' + Date.now());
          return null;
        }
        // 2) 최신 가격·상품 데이터 다시 받아서 그리기
        return loadItems().then(function () {
          if (state.liveQuery) liveSearch(state.liveQuery);
          finish('갱신됨 ✓', true);
          if ($('refreshStatus')) $('refreshStatus').textContent = '최신 정보로 갱신했어요.';
        });
      })
      .catch(function () {
        finish('다시 시도', false);
        if ($('refreshStatus')) $('refreshStatus').textContent = '새로고침에 실패했어요. 잠시 뒤 다시 눌러 주세요.';
      });
  }

  function start() {
    bind();
    renderRecent();
    loadItems().catch(function () { showLoadError(); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();

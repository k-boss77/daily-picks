'use strict';
/**
 * daily-picks 실시간 쿠팡 검색 (Vercel Node.js Serverless Function)
 *
 * GET /api/search?q=키워드
 *  - 서버 환경변수 COUPANG_ACCESS_KEY / COUPANG_SECRET_KEY (또는 COUPANG_PARTNERS_ACCESS_KEY / COUPANG_PARTNERS_SECRET_KEY)
 *    로 CEA HMAC-SHA256 서명을 만들어 쿠팡 파트너스 Search API(products/search, limit=10, subId=dailypicks)를 호출한다.
 *  - API 키와 서명 헤더는 어떤 응답에도 담지 않는다.
 *  - CORS 는 자기 도메인(같은 출처)과 로컬 개발(localhost/127.0.0.1)만 허용한다.
 *  - 짧은 메모리 캐시(5분) + IP별/전역 분당 호출 제한으로 쿠팡 분당 50회 한도를 보호한다.
 *  - 실패 시 프론트가 `coupang.com/np/search?q=...&lptag=AF3372225&subid=dailypicks` 폴백으로 안내할 수 있게 error 코드와 fallbackUrl 을 돌려준다.
 */

const crypto = require('crypto');

const DOMAIN = 'https://api-gateway.coupang.com';
const PATH = '/v2/providers/affiliate_open_api/apis/openapi/v1/products/search';
const LPTAG = 'AF3372225';
const LIMIT = 10;
const SUB_ID = 'dailypicks';

const CACHE_TTL_MS = 5 * 60 * 1000;
const CACHE_MAX = 60;
const WINDOW_MS = 60 * 1000;
const IP_LIMIT = 20;      // 같은 IP 분당 최대 요청(캐시 적중 제외)
const GLOBAL_LIMIT = 40;  // 서버(웜 인스턴스) 분당 최대 업스트림 호출 — 쿠팡 분당 50회 한도 아래로
const Q_MAX = 40;

// 웜 인스턴스 안에서만 유지되는 메모리 상태
const cache = new Map();  // q -> { t, payload }
const ipHits = new Map(); // ip -> [timestamps]
let globalHits = [];

function fallbackUrl(q) {
  return 'https://www.coupang.com/np/search?q=' + encodeURIComponent(q) + '&lptag=' + LPTAG + '&subid=' + SUB_ID;
}

function ceaAuth(method, path, query, accessKey, secretKey) {
  const now = new Date();
  const p = function (n) { return String(n).padStart(2, '0'); };
  const signedDate = p(now.getUTCFullYear() % 100) + p(now.getUTCMonth() + 1) + p(now.getUTCDate()) +
    'T' + p(now.getUTCHours()) + p(now.getUTCMinutes()) + p(now.getUTCSeconds()) + 'Z';
  const message = signedDate + method + path + query;
  const signature = crypto.createHmac('sha256', secretKey).update(message).digest('hex');
  return 'CEA algorithm=HmacSHA256, access-key=' + accessKey +
    ', signed-date=' + signedDate + ', signature=' + signature;
}

function cleanQuery(raw) {
  if (typeof raw !== 'string') return '';
  // 제어문자 제거, 연속 공백 정리
  return raw.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, Q_MAX);
}

function allowOrigin(origin) {
  if (!origin) return null;
  // 로컬 개발 주소만 CORS 허용. 같은 출처(vercel 도메인)는 브라우저가 CORS 자체를 요구하지 않는다.
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return origin;
  return null;
}

function applyCors(req, res) {
  const origin = req.headers && req.headers.origin;
  const allowed = allowOrigin(origin);
  if (allowed) {
    res.setHeader('Access-Control-Allow-Origin', allowed);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Accept, Content-Type');
    res.setHeader('Access-Control-Max-Age', '600');
  }
}

function clientIp(req) {
  const xff = req.headers && req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) return xff.split(',')[0].trim();
  const real = req.headers && req.headers['x-real-ip'];
  if (typeof real === 'string' && real.trim()) return real.trim();
  return (req.socket && req.socket.remoteAddress) || 'unknown';
}

function prune(list, now) {
  return list.filter(function (t) { return now - t < WINDOW_MS; });
}

function rateLimit(ip, now) {
  globalHits = prune(globalHits, now);
  const mine = prune(ipHits.get(ip) || [], now);
  if (mine.length >= IP_LIMIT) { ipHits.set(ip, mine); return 'ip'; }
  if (globalHits.length >= GLOBAL_LIMIT) { ipHits.set(ip, mine); return 'global'; }
  mine.push(now);
  globalHits.push(now);
  ipHits.set(ip, mine);
  // 오래된 IP 키 정리
  if (ipHits.size > 500) {
    ipHits.forEach(function (v, k) { if (!prune(v, now).length) ipHits.delete(k); });
  }
  return null;
}

function cacheGet(q, now) {
  const row = cache.get(q);
  if (!row) return null;
  if (now - row.t > CACHE_TTL_MS) { cache.delete(q); return null; }
  return row.payload;
}

function cachePut(q, payload, now) {
  if (cache.size >= CACHE_MAX) {
    const first = cache.keys().next().value;
    if (first !== undefined) cache.delete(first);
  }
  cache.set(q, { t: now, payload: payload });
}

function mapItem(p) {
  if (!p || typeof p !== 'object') return null;
  const url = typeof p.productUrl === 'string' ? p.productUrl : '';
  if (!/^https:\/\/link\.coupang\.com\//.test(url)) return null;   // 공식 제휴 링크만 통과
  if (url.indexOf('lptag=' + LPTAG) === -1) return null;             // 내 파트너 태그가 붙은 링크만
  const price = Number(p.productPrice);
  return {
    productId: p.productId !== undefined && p.productId !== null ? String(p.productId) : '',
    name: typeof p.productName === 'string' ? p.productName : '',
    price: isFinite(price) ? price : null,
    image: typeof p.productImage === 'string' && /^https:\/\//.test(p.productImage) ? p.productImage : '',
    url: url,
    isRocket: !!p.isRocket,
    isFreeShipping: !!p.isFreeShipping
  };
}

function send(res, status, body, cacheable) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (cacheable) res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60, stale-while-revalidate=120');
  else res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

module.exports = async function handler(req, res) {
  applyCors(req, res);

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, OPTIONS');
    return send(res, 405, { ok: false, error: 'method_not_allowed' }, false);
  }

  let q = '';
  try {
    const url = new URL(req.url, 'https://localhost');
    q = cleanQuery(url.searchParams.get('q') || '');
  } catch (e) {
    q = '';
  }
  if (!q) {
    return send(res, 400, { ok: false, error: 'missing_query', message: 'q(검색어)가 필요합니다.' }, false);
  }
  const fb = fallbackUrl(q);

  const now = Date.now();
  const hit = cacheGet(q, now);
  if (hit) {
    res.setHeader('X-DailyPicks-Cache', 'hit');
    return send(res, 200, hit, true);
  }

  const accessKey = process.env.COUPANG_ACCESS_KEY || process.env.COUPANG_PARTNERS_ACCESS_KEY;
  const secretKey = process.env.COUPANG_SECRET_KEY || process.env.COUPANG_PARTNERS_SECRET_KEY;
  if (!accessKey || !secretKey) {
    console.error('[api/search] COUPANG_ACCESS_KEY/COUPANG_SECRET_KEY environment variables are not set');
    return send(res, 503, { ok: false, error: 'not_configured', fallbackUrl: fb }, false);
  }

  const limited = rateLimit(clientIp(req), now);
  if (limited) {
    res.setHeader('Retry-After', '30');
    return send(res, 429, { ok: false, error: 'rate_limited', retryAfter: 30, fallbackUrl: fb }, false);
  }

  const params = new URLSearchParams();
  params.set('keyword', q);
  params.set('limit', String(LIMIT));
  params.set('subId', SUB_ID);
  const query = params.toString();

  let upstream;
  try {
    upstream = await fetch(DOMAIN + PATH + '?' + query, {
      method: 'GET',
      headers: {
        'Authorization': ceaAuth('GET', PATH, query, accessKey, secretKey),
        'Content-Type': 'application/json;charset=UTF-8',
        'Accept': 'application/json'
      },
      signal: AbortSignal.timeout(12000)
    });
  } catch (e) {
    console.error('[api/search] upstream fetch failed:', e && e.name ? e.name : 'error');
    return send(res, 504, { ok: false, error: 'upstream_timeout', fallbackUrl: fb }, false);
  }

  if (upstream.status === 429) {
    return send(res, 429, { ok: false, error: 'upstream_rate_limited', retryAfter: 30, fallbackUrl: fb }, false);
  }
  if (!upstream.ok) {
    console.error('[api/search] upstream HTTP', upstream.status);
    return send(res, 502, { ok: false, error: 'upstream_error', upstreamStatus: upstream.status, fallbackUrl: fb }, false);
  }

  let data;
  try {
    data = await upstream.json();
  } catch (e) {
    return send(res, 502, { ok: false, error: 'upstream_bad_json', fallbackUrl: fb }, false);
  }

  // 쿠팡 Open API 는 rCode "0" 이 정상
  if (data && data.rCode !== undefined && String(data.rCode) !== '0') {
    console.error('[api/search] upstream rCode', String(data.rCode).slice(0, 12));
    return send(res, 502, { ok: false, error: 'upstream_rcode', fallbackUrl: fb }, false);
  }

  const products = (data && data.data && Array.isArray(data.data.productData)) ? data.data.productData : [];
  const items = products.map(mapItem).filter(Boolean).slice(0, LIMIT);

  const payload = {
    ok: true,
    q: q,
    count: items.length,
    items: items,
    fallbackUrl: fb
  };
  if (items.length) cachePut(q, payload, now);
  return send(res, 200, payload, items.length > 0);
};

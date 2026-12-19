'use strict';
/**
 * daily-picks 이미지 프록시 (Vercel Node.js Serverless Function)
 *
 * GET /api/img?k=<base64url(https://ads-partners.coupang.com/... | https://*.coupangcdn.com/...)>
 *
 * 왜 필요한가
 *  - 쿠팡 파트너스 API 가 주는 상품 사진은 `ads-partners.coupang.com/imageN/...` 이고,
 *    이 주소는 302 로 `img*.coupangcdn.com` / `image*.coupangcdn.com` 로 리다이렉트된다.
 *  - 아이폰 홈 화면 웹앱(standalone)에서는 이 제3자 광고 도메인(`ads-partners…`) 요청이
 *    광고 차단·추적 방지 필터에 걸리거나 리다이렉트 체인에서 막혀 상품 사진이 전부 🛒 폴백으로
 *    떴다. 그래서 서버가 대신 받아 와서 우리 도메인(같은 출처)으로 그대로 돌려준다.
 *
 * 안전 장치
 *  - 대상 호스트는 `ads-partners.coupang.com` 과 `*.coupangcdn.com` 만 허용(화이트리스트).
 *  - https 전용, 리다이렉트는 최대 4회까지 화이트리스트 호스트로만 따라간다.
 *  - 응답 Content-Type 이 image/* 인 것만 내보낸다(최대 4MB).
 *  - 우리 도메인 밖의 임의 주소를 대신 받아 주는 오픈 프록시가 되지 않는다.
 */

const MAX_BYTES = 4 * 1024 * 1024;
const MAX_HOPS = 4;
const FETCH_TIMEOUT_MS = 8000;
const ALLOWED_EXACT = ['ads-partners.coupang.com'];
const ALLOWED_SUFFIX = '.coupangcdn.com';
const ALLOWED_TYPE = /^image\/(jpeg|jpg|png|webp|gif|avif|bmp)(\s*;|$)/i;

function allowedHost(hostname) {
  const h = String(hostname || '').toLowerCase();
  if (!h) return false;
  if (ALLOWED_EXACT.indexOf(h) !== -1) return true;
  if (h === ALLOWED_SUFFIX.slice(1)) return true;             // coupangcdn.com
  return h.length > ALLOWED_SUFFIX.length && h.slice(-ALLOWED_SUFFIX.length) === ALLOWED_SUFFIX;
}

function parseTarget(raw) {
  let u;
  try { u = new URL(raw); } catch (e) { return null; }
  if (u.protocol !== 'https:') return null;
  if (u.username || u.password) return null;
  if (u.port) return null;
  if (!allowedHost(u.hostname)) return null;
  return u;
}

function decodeKey(k) {
  if (typeof k !== 'string' || !k || k.length > 1200) return null;
  if (!/^[A-Za-z0-9_-]+$/.test(k)) return null;
  try {
    const b64 = k.replace(/-/g, '+').replace(/_/g, '/');
    const pad = b64.length % 4 ? '='.repeat(4 - (b64.length % 4)) : '';
    return Buffer.from(b64 + pad, 'base64').toString('utf8');
  } catch (e) { return null; }
}

function fail(res, status, error) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.end(JSON.stringify({ ok: false, error: error }));
}

module.exports = async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    return fail(res, 405, 'method_not_allowed');
  }

  let key = '';
  try {
    const url = new URL(req.url, 'https://localhost');
    key = url.searchParams.get('k') || '';
  } catch (e) { key = ''; }

  const raw = decodeKey(key);
  if (!raw) return fail(res, 400, 'bad_key');
  let current = parseTarget(raw);
  if (!current) return fail(res, 403, 'host_not_allowed');

  let upstream = null;
  for (let hop = 0; hop < MAX_HOPS; hop++) {
    try {
      upstream = await fetch(current.href, {
        method: 'GET',
        redirect: 'manual',
        headers: {
          'Accept': 'image/avif,image/webp,image/apng,image/jpeg,image/png,image/*,*/*;q=0.8',
          'Accept-Language': 'ko-KR,ko;q=0.9',
          'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
        },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
      });
    } catch (e) {
      return fail(res, 504, 'upstream_timeout');
    }

    if (upstream.status >= 300 && upstream.status < 400) {
      const loc = upstream.headers.get('location');
      if (upstream.body && typeof upstream.body.cancel === 'function') {
        try { await upstream.body.cancel(); } catch (e) {}
      }
      if (!loc) return fail(res, 502, 'redirect_without_location');
      let next;
      try { next = new URL(loc, current); } catch (e) { return fail(res, 502, 'bad_redirect'); }
      if (next.protocol !== 'https:' || next.username || next.password || next.port || !allowedHost(next.hostname)) {
        return fail(res, 403, 'redirect_not_allowed');
      }
      current = next;
      continue;
    }

    if (upstream.status !== 200) return fail(res, 502, 'upstream_status_' + upstream.status);

    const type = String(upstream.headers.get('content-type') || '').split(',')[0].trim();
    if (!ALLOWED_TYPE.test(type)) {
      if (upstream.body && typeof upstream.body.cancel === 'function') {
        try { await upstream.body.cancel(); } catch (e) {}
      }
      return fail(res, 502, 'not_image');
    }

    const lenHeader = Number(upstream.headers.get('content-length'));
    if (isFinite(lenHeader) && lenHeader > MAX_BYTES) return fail(res, 502, 'too_large');

    let buf;
    try {
      buf = Buffer.from(await upstream.arrayBuffer());
    } catch (e) {
      return fail(res, 502, 'read_failed');
    }
    if (!buf.length) return fail(res, 502, 'empty_body');
    if (buf.length > MAX_BYTES) return fail(res, 502, 'too_large');

    res.statusCode = 200;
    res.setHeader('Content-Type', type);
    res.setHeader('Content-Length', String(buf.length));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400');
    res.end(req.method === 'HEAD' ? undefined : buf);
    return;
  }

  return fail(res, 502, 'too_many_redirects');
};

# 생필품 한 번에 · daily-picks

매달 반복 구매하는 로켓배송 생필품 12종에 **디지털·가전·주방 16종씩**을 더해 총 **60종**을 모아 둔 [개인] 생활 체크리스트 웹앱입니다.
- 라이브 (Vercel, 정본): https://daily-picks-seven.vercel.app/
- GitHub Pages 미러(정적)는 같은 파일을 서빙하며, canonical·og:url·sitemap·robots 주소는 모두 Vercel 정본을 가리킵니다.

- Vercel에서는 화면 안 **쿠팡 실시간 검색**(`/api/search`)까지 동작하고, 정적 GitHub Pages에서는 같은 검색을 누르면 쿠팡 검색으로 자동 폴백합니다.
- 별표(⭐ 고정템)와 최근 검색어는 방문자의 브라우저 `localStorage`에만 저장됩니다. 실시간 검색 결과도 `⭐`로 고정하거나 카드를 눌러 자동 고정할 수 있으며, 고정한 실시간 상품 객체는 `daily-picks:pinnedItems:v1`에 저장돼 `⭐ 내 고정템만 보기`에서 그대로 보입니다.
- 상품 데이터(`data/items.json`)는 쿠팡 파트너스 Search API로 조회한 실상품입니다.

## 파일 구성

| 경로 | 설명 |
| --- | --- |
| `index.html` | 페이지 뼈대, 제휴 고지, 상단 골드박스 배너, 검색바, 필터, PWA head 태그 |
| `styles.css` | 모바일 퍼스트 스타일 |
| `app.js` | 목록 렌더링, 검색 필터, ⭐ 고정템, 🔥 가격 하락 우선 노출, 최근 검색, 실시간 검색 호출·폴백 |
| `api/search.js` | Vercel Serverless Function — 쿠팡 파트너스 실시간 검색 (`GET /api/search?q=`) |
| `api/img.js` | Vercel Serverless Function — 상품 이미지 프록시 (`GET /api/img?k=base64url`) |
| `vercel.json` | 정적 파일 `Cache-Control` (index·app.js·styles.css·items.json·version.json 재검증) |
| `version.json` | 현재 화면 버전(`{"version":"11"}`) — 새로고침 버튼이 새 코드 반영 여부를 확인 |
| `data/items.json` | 수록 상품 데이터 (이 파일만 고치면 화면이 바뀝니다) |
| `fetch_items.py` | 쿠팡 파트너스 Search API로 `data/items.json` 갱신 + 전일 대비 가격 하락 비교 |
| `manifest.json` | PWA 매니페스트 (`데일리픽`, 홈 화면 앱 이름·테마 `#16a34a`) |
| `apple-touch-icon.png` / `icon-192.png` / `icon-512.png` | 홈 화면 아이콘 (180·192·512 정사각 PNG, `apple-touch-icon-raw.png` 1024 원본에서 리사이즈) |
| `robots.txt` / `sitemap.xml` | SEO 기본 |

## data/items.json 구조

```json
{
  "updatedAt": "2026-12-18",
  "source": "coupang partners open api (products/search)",
  "lptag": "AF3372225",
  "categories": ["생수·음료", "휴지·물티슈", "세제·생활", "식품·간식", "건강·기타", "디지털", "가전", "주방"],
  "items": [
    {
      "id": "samdasoo-2l",
      "category": "생수·음료",
      "label": "제주 삼다수 2L",
      "note": "국민 생수 대용량",
      "keyword": "삼다수 2L",
      "name": "제주삼다수 그린 무라벨",
      "price": 47500,
      "prevPrice": 47500,
      "priceDrop": 0,
      "dropPercent": 0,
      "isRocket": false,
      "isFreeShipping": true,
      "image": "https://ads-partners.coupang.com/image1/...",
      "url": "https://link.coupang.com/re/AFFSDP?lptag=AF3372225&subid=dailypicks&...",
      "productId": "9725928327",
      "vendorItemId": "86478559145",
      "updatedAt": "2026-12-24"
    }
  ]
}
```

- `id`: 고정템 저장에 쓰이는 고유 값(바꾸지 말 것). `category`는 `categories`에 있는 값 중 하나.
- 카테고리별 수록: 생수·음료 2 · 휴지·물티슈 2 · 세제·생활 3 · 식품·간식 3 · 건강·기타 2 · 디지털 16 · 가전 16 · 주방 16 = **60종**.
- `url`은 `link.coupang.com/...` 공식 제휴 링크여야 하며 `lptag=AF3372225`가 포함되어야 합니다.
- `vendorItemId`: `url`의 `vendorItemId`(같은 `productId` 안의 옵션·수량·판매처 구분자).
- 가격 하락 필드: `prevPrice`는 직전 조회 가격(없으면 현재 가격), `priceDrop`은 `prevPrice - price`(0보다 클 때만 양수, 아니면 0), `dropPercent`는 `prevPrice > price`일 때 `round((prevPrice - price) / prevPrice * 100)`(아니면 0).
  - `fetch_items.py`가 새 가격을 조회하기 전에 기존 `data/items.json`의 `{id: row}` 맵을 읽어 비교해 채웁니다. 기존 데이터에 이 필드가 없어도 프론트는 0으로 처리합니다.
  - 같은 `productId`라도 `vendorItemId`(옵션)가 바뀌면 다른 상품으로 보고 비교하지 않습니다. 같은 상품의 다른 옵션만 검색되면 기존 행의 가격을 그대로 보존하고 하락 배지를 0으로 정리합니다(예: 제주삼다수 그린 ▼75% 가짜 배지).
  - 같은 상품·옵션인데 직전 가격 대비 ±50% 이상 급락·급등하면 수량/옵션 오선택이나 API 이상값으로 보고 비교 기준을 현재 가격으로 리셋합니다.
  - 상품 선택은 '핵심어 모두 포함 → 가격 이상값 제외(핵심어 일치 후보 가격 중앙값의 2배를 넘는 묶음·대용량 옵션) → 직전과 같은 productId+vendorItemId 옵션 우선 → 로켓배송 우선 → 응답 노출순'입니다.
  - 화면에서는 `priceDrop > 0`인 상품을 기본 목록·카테고리 필터에서 맨 앞(`dropPercent` 내림차순)에 보여주고, `dropPercent >= 1`은 `▼ n%`, 1% 미만 소액 변동은 `▼ n원` 배지 + 이전 가격 취소선으로 표시합니다. 필터 바의 `🔥 가격 하락` 칩으로 하락 상품만 볼 수 있습니다.
  - API 조회에 실패한 키워드는 기존 항목을 그대로 유지해 목록·가격 이력이 사라지지 않게 합니다.
- 지인 리스트 등 항목을 추가·교체할 때는 `fetch_items.py`의 `TARGETS`를 고친 뒤 실행하거나,
  `items` 배열에 같은 형식의 객체를 직접 추가한 뒤 커밋하면 됩니다.

## 실시간 검색 API (`/api/search.js`)

상단 검색창에서 Enter 또는 **실시간 검색**을 누르면 Vercel Serverless Function `/api/search?q=키워드`가 쿠팡 파트너스 Search API(`products/search`, `limit=10`, `subId=dailypicks`)를 서버에서 호출해 상품 사진·가격·로켓 배송 여부·공식 `link.coupang.com` 제휴 링크(`lptag=AF3372225`) 카드(최대 10건)를 화면 안에 보여줍니다.

- 서버 환경변수: `COUPANG_ACCESS_KEY`, `COUPANG_SECRET_KEY` — Vercel 프로젝트 `daily-picks` → Settings → Environment Variables (Production / Preview / Development에 적용)
- 서명: CEA `algorithm=HmacSHA256, access-key=…, signed-date=yyMMdd'T'HHmmss'Z', signature=HMAC-SHA256(secret, signedDate + method + path + query)`
- 응답: `{ ok, q, count, items:[{productId, name, price, image, url, isRocket, isFreeShipping}], fallbackUrl }` — API 키와 서명 헤더는 응답에 담지 않습니다.
- 보호: 5분 메모리 캐시, IP별 분당 20회·웜 인스턴스 분당 40회 제한(쿠팡 분당 50회 한도 아래), 검색어 40자 제한, CORS는 로컬(localhost/127.0.0.1)만 허용(같은 출처는 헤더 불필요).
- 실패(429·시간 초과·키 미설정·정적 GitHub Pages의 404 등)하면 프론트가 자동으로 `https://www.coupang.com/np/search?q=…&lptag=AF3372225&subid=dailypicks` 폴백 버튼을 띄웁니다.

## 이미지 프록시 (`/api/img.js`)

쿠팡 파트너스 API 상품 사진은 `https://ads-partners.coupang.com/imageN/...` 이고, 이 주소는 302 로 `img*.coupangcdn.com` / `image*.coupangcdn.com` 로 넘어갑니다. 아이폰 홈 화면 웹앱(standalone)에서는 이 제3자 광고 도메인 요청이 광고 차단·추적 방지 필터나 리다이렉트 체인에 막혀 상품 사진이 전부 🛒 폴백으로 보이는 일이 있어, 서버가 대신 받아 와 같은 출처(`/api/img?k=…`)로 돌려줍니다.

- 대상은 `https://ads-partners.coupang.com/...` 또는 `https://*.coupangcdn.com/...` 만 허용(그 밖의 주소·`http`·port·userinfo 는 403).
- 리다이렉트는 최대 4회, 화이트리스트 호스트로만 따라갑니다. 응답 Content-Type 이 `image/*` 인 것만 최대 4MB 까지 전달합니다.
- 4MB 를 넘는 초대형 원본(예: 캡슐 커피머신 5000×5000 PNG 11MB)은 `thumbnail.coupangcdn.com/thumbnails/remote/{1000x1000|492x492}ex/{원본경로}` 로 같은 이미지를 작게 받아 옵니다. 그것도 안 되면 원본 `coupangcdn.com` 주소로 302 안내합니다.
- 응답 캐시: `public, max-age=86400, s-maxage=604800` (Vercel 엣지에 7일).
- 프론트(`app.js`)는 쿠팡 이미지 주소를 base64url 로 감싼 `/api/img?k=…` 를 `src` 로 쓰고, `<img referrerpolicy="no-referrer">` 를 유지합니다. 프록시가 없는 정적 미러(GitHub Pages)에서는 이미지 오류 시 원본 주소로 한 번 더 시도합니다.

## 검색·내 고정템 (v9)

- **← 홈으로**: 검색어나 실시간 검색 결과가 열려 있으면 검색창 아래 상태 줄(`🔎 “검색어” 검색 중`)에 `← 홈으로` 버튼을 보여주고, 누르면 검색어·실시간 검색 결과·필터를 비우고 기본 목록(전체 60종) 맨 위로 돌아갑니다. 상단 로고/제목(`#brandHome`)을 눌러도 같은 동작을 합니다.
- **실시간 검색 카드의 ⭐ 고정템**: 실시간 검색 결과 카드에도 `☆ 고정템` 토글을 두고, 고정하면 상품 객체(`id`, `productId`, `vendorItemId`, `name`, `price`, `image`, `url`, `isRocket`, `isFreeShipping`, `live: true`)를 `localStorage` `daily-picks:pinnedItems:v1`에 저장합니다. id는 `live:<productId>:<vendorItemId>` 형태입니다.
- **카드 클릭 시 자동 고정**: 실시간 검색 카드의 사진이나 `쿠팡에서 보기 →`를 누르면 그 상품이 자동으로 `⭐ 내 고정템`에 저장됩니다(이미 있으면 중복 추가 안 함). `⭐` 버튼으로 언제든 해제할 수 있습니다.
- `⭐ 내 고정템만 보기`를 켜면 실시간 검색에서 고정한 상품도 함께 보이고, 검색을 닫거나 홈으로 가거나 새로고침해도 유지됩니다.
- 모바일에서는 검색창과 `실시간 검색` 버튼을 한 줄에 컴팩트하게 두고 안내 문구를 한 줄로 줄였습니다.

## 상단 골드박스 배너 (v10 · PC 링크 분기 v11)

- 제휴 고지 바로 아래·검색 카드 위에 쿠팡 **골드박스** 진입 카드(`.goldBox` > `a#goldboxLink.goldCard`)를 둡니다. 새 탭(`target=\"_blank\" rel=\"noopener noreferrer sponsored\"`)으로 열립니다.
- **링크는 기기에 따라 갈립니다(v11)** — 기본 `href`(모바일)는 쿠팡 파트너스 `링크 생성 > 카테고리 배너 > 골드박스`에서 채널 아이디 `dailypicks`로 발급받은 공식 단축 링크 `https://link.coupang.com/a/jQqY447x7Y`(728×90 기준, 모바일 목적지는 `www.coupang.com/vm/mlp/web/mlp-landing-page?landingId=1778`), PC(데스크톱 UA)에서는 `app.js`가 `https://link.coupang.com/a/jQr4gz0YJo`로 바꿉니다.
- PC 링크 `jQr4gz0YJo`는 쿠팡 PC 홈 헤더 '골드박스'가 쓰는 `www.coupang.com/mlp/web/mlp-landing-page?landingId=3712&sourceType=gm_crm_goldbox&subSourceType=gm_crm_gwsrtcut`을 `간편 링크 만들기`(채널 아이디 `dailypicks`)로 만든 것입니다. `www.coupang.com/np/goldbox`(카테고리 배너 링크·간편 링크 모두)은 PC에서 `pages.coupang.com/p/121237`로 302 되고 그 페이지가 Akamai `Access Denied`(403)를 돌려주어 PC에서 열리지 않습니다(2026-12-28 확인).
- 판별: `isDesktopBrowser()` — `navigator.userAgentData.mobile`이 참이거나 UA에 `Mobi|Android|iPhone|iPad|iPod`가 있으면 모바일(기존 링크), 아니면 PC(`jQr4gz0YJo`). 페이지 로드 뒤 `bind()`에서 한 번, `#goldboxLink` 클릭 때도 다시 확인해 `href`를 세팅합니다.
- 두 링크 모두 `lptag=AF3372225`·`subid=dailypicks`가 들어가 있어 클릭이 `dailypicks` 채널로 집계됩니다(PC 링크는 `ctag=3712`·`pageType=CRMEVENT`·`pageValue=3712`).
- 공식 배너 이미지·로고(BI) 대신 데일리픽 색상 토큰(앰버 계열)로 만든 자체 카드이며, 문구는 `쿠팡 골드박스` / `매일 오전 7시, 오늘의 특가가 열려요` / `구경하기`입니다.
- 쿠팡 파트너스에서 링크를 다시 발급받으면 `index.html`의 `#goldboxLink` `href`(모바일 기본)와 `app.js`의 `GOLD_BOX_MOBILE_URL`·`GOLD_BOX_PC_URL`을 바꾸면 됩니다.

## 업데이트·새로고침

- 아이폰 홈 화면 웹앱에는 주소창·새로고침 버튼이 없어서, **헤더 오른쪽 위의 새로고침 버튼**(인라인 SVG 아이콘 + `새로고침` 글자)이 `data/items.json` 을 `?t=타임스탬프&no-store` 로 다시 받아 그리고, 진행 중인 실시간 검색 결과도 다시 띄웁니다. v7부터 첫 화면 바로 위쪽에 보이도록 요약 줄에서 헤더로 옮겼고, `↻` 글자 대신 글꼴에 상관없는 인라인 SVG를 씁니다.
- 홈 화면 웹앱(standalone)에서 제목이 iOS 상태바에 가리지 않도록 헤더 위쪽 여백에 `padding-top: calc(16px + env(safe-area-inset-top))` 을 둡니다(safe-area-inset-top이 0인 일반 브라우저에서는 16px 그대로). 붙어 있는 필터 바와 아래쪽 여백에도 같은 safe-area 여백을 넣었습니다.
- 버튼을 누를 때 `version.json` 도 새로 받아 앱 버전(`app.js` 의 `APP_VERSION`)과 다르면 캐시를 우회해 새 화면으로 이동(`/?r=…`)합니다.
- **화면 코드를 올릴 때는** `app.js` 의 `APP_VERSION`, `index.html` 의 `styles.css?v=`·`app.js?v=`, `version.json` 의 `version` 을 같이 한 숫자 올립니다. (데이터만 바뀌는 가격 갱신 때는 올리지 않아도 됩니다.)

## 배포 (Vercel)

- Vercel 프로젝트 `daily-picks` (팀 `k-boss77`, GitHub `k-boss77/daily-picks` `main` 연결) — `main`에 커밋·푸시하면 자동 재배포
- 라이브: https://daily-picks-seven.vercel.app/
- GitHub Pages(정적)는 그대로 유지 — `/api/search`가 없는 정적 호스팅에서는 검색 시 쿠팡 검색 폴백으로 동작합니다.

## 데이터 갱신

```bash
COUPANG_PARTNERS_ACCESS_KEY=... COUPANG_PARTNERS_SECRET_KEY=... python3 fetch_items.py
```

키는 저장소에 넣지 않습니다. 키워드별 결과에서 '핵심어 모두 포함 → 가격 이상값(후보 가격 중앙값의 2배를 넘는 묶음·대용량 옵션) 제외 → 직전과 같은 productId+vendorItemId 옵션 우선 → 로켓배송 우선 → 상위 노출순'으로 1개를 고릅니다.
매일 아침 가격 체크를 돌리면 첫 실행일에는 `prevPrice = price`, `priceDrop = 0`, `dropPercent = 0`으로 시작하고, 다음 날부터 직전 가격과 비교한 하락률이 쌓입니다.

## 홈 화면 앱 아이콘 (PWA)

- `manifest.json`: name `데일리픽 — 생필품·생활템 체크리스트`, short_name `데일리픽`, start_url `/`, display `standalone`, background `#f7faf8`, theme `#16a34a`, 아이콘 192·512(`any maskable`).
- `index.html` `<head>`: `apple-touch-icon.png`(180×180), `apple-mobile-web-app-*` 메타 3개, `manifest.json` 링크, `theme-color #16a34a`.
- 아이콘 원본은 `apple-touch-icon-raw.png`(1024×1024)이며 PIL LANCZOS 리사이즈로 3종 PNG를 만듭니다.

## 제휴 고지

이 페이지는 쿠팡 파트너스 활동의 일환으로, 이에 따른 일정액의 수수료를 제공받습니다.
쿠팡 공식 로고·BI는 사용하지 않았습니다.

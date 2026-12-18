# 생필품 한 번에 · daily-picks

매달 반복 구매하는 로켓배송 생필품 12종에 **디지털·가전·주방 16종씩**을 더해 총 **60종**을 모아 둔 [개인] 생활 체크리스트 웹앱입니다.
라이브: https://k-boss77.github.io/daily-picks/

- 정적 페이지(GitHub Pages)만으로 동작하고 서버비가 없습니다.
- 별표(⭐ 고정템)와 최근 검색어는 방문자의 브라우저 `localStorage`에만 저장됩니다.
- 상품 데이터(`data/items.json`)는 쿠팡 파트너스 Search API로 조회한 실상품입니다.

## 파일 구성

| 경로 | 설명 |
| --- | --- |
| `index.html` | 페이지 뼈대, 제휴 고지, 검색바, 필터 |
| `styles.css` | 모바일 퍼스트 스타일 |
| `app.js` | 목록 렌더링, 검색 필터, ⭐ 고정템, 최근 검색 |
| `data/items.json` | 수록 상품 데이터 (이 파일만 고치면 화면이 바뀝니다) |
| `fetch_items.py` | 쿠팡 파트너스 Search API로 `data/items.json` 갱신 |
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
      "isRocket": false,
      "isFreeShipping": true,
      "image": "https://ads-partners.coupang.com/image1/...",
      "url": "https://link.coupang.com/re/AFFSDP?lptag=AF3372225&...",
      "productId": "9725928327",
      "updatedAt": "2026-12-18"
    }
  ]
}
```

- `id`: 고정템 저장에 쓰이는 고유 값(바꾸지 말 것). `category`는 `categories`에 있는 값 중 하나.
- 카테고리별 수록: 생수·음료 2 · 휴지·물티슈 2 · 세제·생활 3 · 식품·간식 3 · 건강·기타 2 · 디지털 16 · 가전 16 · 주방 16 = **60종**.
- `url`은 `link.coupang.com/...` 공식 제휴 링크여야 하며 `lptag=AF3372225`가 포함되어야 합니다.
- 지인 리스트 등 항목을 추가·교체할 때는 `fetch_items.py`의 `TARGETS`를 고친 뒤 실행하거나,
  `items` 배열에 같은 형식의 객체를 직접 추가한 뒤 커밋하면 됩니다.

## 데이터 갱신

```bash
COUPANG_PARTNERS_ACCESS_KEY=... COUPANG_PARTNERS_SECRET_KEY=... python3 fetch_items.py
```

키는 저장소에 넣지 않습니다. 키워드별 결과에서 '핵심어 모두 포함 → 로켓배송 우선 → 상위 노출순'으로 1개를 고릅니다.

## 제휴 고지

이 페이지는 쿠팡 파트너스 활동의 일환으로, 이에 따른 일정액의 수수료를 제공받습니다.
쿠팡 공식 로고·BI는 사용하지 않았습니다.

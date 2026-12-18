#!/usr/bin/env python3
"""daily-picks: 생필품 12종 실상품 조회 (쿠팡 파트너스 Search API).

- 금고의 COUPANG_PARTNERS_ACCESS_KEY / COUPANG_PARTNERS_SECRET_KEY 로 CEA HMAC-SHA256 서명.
- GET /v2/providers/affiliate_open_api/apis/openapi/v1/products/search?keyword=..&limit=10
- 각 키워드 결과에서 '핵심어 포함 + 로켓배송 우선 + 상위 노출순'으로 1개를 고른다.
- 결과: data/items.json (키·서명 헤더는 저장/출력하지 않는다)

지인 리스트 등으로 항목을 바꾸려면 아래 TARGETS만 고치고 다시 실행하면 된다.
"""
import hashlib
import hmac
import json
import os
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone, timedelta
from pathlib import Path

DOMAIN = "https://api-gateway.coupang.com"
PATH = "/v2/providers/affiliate_open_api/apis/openapi/v1/products/search"
BASE = Path(__file__).resolve().parent
OUT = BASE / "data" / "items.json"
KST = timezone(timedelta(hours=9))

# id, 카테고리, 검색 키워드, 짧은 라벨, 핵심어(모두 포함), 제외어, 한 줄 메모
TARGETS = [
    {"id": "samdasoo-2l", "category": "생수·음료", "keyword": "삼다수 2L",
     "label": "제주 삼다수 2L", "must": ["삼다수"], "exclude": [],
     "note": "국민 생수 대용량"},
    {"id": "coke-zero", "category": "생수·음료", "keyword": "코카콜라 제로",
     "label": "코카콜라 제로", "must": ["코카콜라", "제로"], "exclude": [],
     "note": "제로 탄산 반복템"},
    {"id": "kleenex-roll", "category": "휴지·물티슈", "keyword": "크리넥스 3겹 롤휴지",
     "label": "크리넥스 3겹 롤휴지", "must": ["크리넥스"], "exclude": [],
     "note": "화장지 24롤"},
    {"id": "vevesoop-wipes", "category": "휴지·물티슈", "keyword": "베베숲 물티슈",
     "label": "베베숲 물티슈", "must": ["베베숲"], "exclude": [],
     "note": "캡형 물티슈"},
    {"id": "downy-softener", "category": "세제·생활", "keyword": "다우니 섬유유연제",
     "label": "다우니 섬유유연제", "must": ["다우니"], "exclude": [],
     "note": "초고농축 리필"},
    {"id": "persil-detergent", "category": "세제·생활", "keyword": "퍼실 세탁세제",
     "label": "퍼실 액체세탁세제", "must": ["퍼실"], "exclude": [],
     "note": "딥클린 액체세제"},
    {"id": "pongpong-dish", "category": "세제·생활", "keyword": "퐁퐁 주방세제",
     "label": "퐁퐁 주방세제", "must": ["퐁퐁"], "exclude": [],
     "note": "주방세제 스테디"},
    {"id": "hetbahn-white", "category": "식품·간식", "keyword": "햇반 백미 210g",
     "label": "햇반 백미", "must": ["햇반", "백미"], "exclude": [],
     "note": "즉석밥 백미"},
    {"id": "shinramyun-multi", "category": "식품·간식", "keyword": "신라면 멀티팩",
     "label": "신라면 멀티팩", "must": ["신라면"], "exclude": [],
     "note": "봉지라면"},
    {"id": "seoul-milk", "category": "식품·간식", "keyword": "서울우유 1L",
     "label": "서울우유 멸균우유", "must": ["서울우유", "멸균"], "exclude": [],
     "note": "실온 보관 멸균우유"},
    {"id": "lactofit-gold", "category": "건강·기타", "keyword": "락토핏",
     "label": "락토핏 유산균", "must": ["락토핏"], "exclude": ["다이어트"],
     "note": "유산균"},
    {"id": "kitchen-towel", "category": "건강·기타", "keyword": "키친타올 3겹",
     "label": "키친타올 3겹", "must": ["키친타올", "3겹"], "exclude": ["뽑아쓰는"],
     "note": "주방 키친타올"},
]


def auth(method, path, query, access_key, secret_key):
    now = time.gmtime()
    signed_date = time.strftime("%y%m%d", now) + "T" + time.strftime("%H%M%S", now) + "Z"
    msg = signed_date + method + path + query
    sig = hmac.new(secret_key.encode(), msg.encode(), hashlib.sha256).hexdigest()
    return (f"CEA algorithm=HmacSHA256, access-key={access_key}, "
            f"signed-date={signed_date}, signature={sig}")


def get(keyword, limit, access_key, secret_key):
    query = urllib.parse.urlencode({"keyword": keyword, "limit": limit, "subId": "dailypicks"})
    req = urllib.request.Request(
        DOMAIN + PATH + "?" + query, method="GET",
        headers={"Authorization": auth("GET", PATH, query, access_key, secret_key),
                 "Content-Type": "application/json;charset=UTF-8"},
    )
    try:
        with urllib.request.urlopen(req, timeout=25) as r:
            return r.getcode(), r.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode("utf-8", "replace")


def pick(products, must, exclude):
    """핵심어 모두 포함 → 로켓배송 우선 → 응답 노출 순."""
    def matches(p):
        name = (p.get("productName") or "").replace(" ", "")
        return all(m.replace(" ", "") in name for m in must) and \
            not any(x.replace(" ", "") in name for x in exclude)
    cands = [p for p in products if matches(p)]
    if not cands:
        return None
    rocket = [p for p in cands if p.get("isRocket")]
    return (rocket or cands)[0]


def main():
    access_key = os.environ["COUPANG_PARTNERS_ACCESS_KEY"]
    secret_key = os.environ["COUPANG_PARTNERS_SECRET_KEY"]
    today = datetime.now(KST).strftime("%Y-%m-%d")

    items = []
    for t in TARGETS:
        code, text = get(t["keyword"], 10, access_key, secret_key)
        print(f"== {t['id']} '{t['keyword']}' HTTP {code}")
        if code != 200:
            print("   ", text[:300])
            continue
        data = json.loads(text)
        prods = (data.get("data") or {}).get("productData") or []
        p = pick(prods, t["must"], t["exclude"])
        if not p:
            print("    조건에 맞는 결과 없음")
            continue
        row = {
            "id": t["id"],
            "category": t["category"],
            "label": t["label"],
            "note": t["note"],
            "keyword": t["keyword"],
            "name": p.get("productName"),
            "price": p.get("productPrice"),
            "isRocket": bool(p.get("isRocket")),
            "isFreeShipping": bool(p.get("isFreeShipping")),
            "image": p.get("productImage"),
            "url": p.get("productUrl"),
            "productId": str(p.get("productId")),
            "updatedAt": today,
        }
        items.append(row)
        print(f"   -> {row['price']:>8,}원  로켓={row['isRocket']}  {row['name'][:70]}")

    out = {
        "updatedAt": today,
        "source": "coupang partners open api (products/search)",
        "lptag": "AF3372225",
        "categories": ["생수·음료", "휴지·물티슈", "세제·생활", "식품·간식", "건강·기타"],
        "items": items,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"\n저장: {OUT} ({len(items)}종)")


if __name__ == "__main__":
    main()

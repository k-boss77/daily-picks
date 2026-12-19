#!/usr/bin/env python3
"""daily-picks: 생필품·디지털·가전·주방 60종 실상품 조회 (쿠팡 파트너스 Search API).

- 금고의 COUPANG_PARTNERS_ACCESS_KEY / COUPANG_PARTNERS_SECRET_KEY 로 CEA HMAC-SHA256 서명.
- GET /v2/providers/affiliate_open_api/apis/openapi/v1/products/search?keyword=..&limit=10
- 각 키워드 결과에서 '핵심어 포함 + 로켓배송 우선 + 상위 노출순'으로 1개를 고른다.
- 새 가격을 조회하기 전에 기존 data/items.json의 {id: row} 맵을 읽어 두고 비교한다:
    prevPrice(이전 가격, 없으면 현재 가격), priceDrop(양수일 때만, 아니면 0),
    dropPercent(prevPrice > price일 때 round((prevPrice-price)/prevPrice*100), 아니면 0)
- 단, productId가 이전과 다르면 다른 상품으로 교체된 것이므로 비교하지 않는다
    (prevPrice = price, priceDrop = 0, dropPercent = 0).
- 분당 50회 호출 제한을 피하려고 요청 사이에 1.5초씩 쉰다(60건이면 약 90초).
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
SLEEP = 1.5  # 요청 간 최소 간격(초) — 분당 50회 제한 대비

CATEGORIES = [
    "생수·음료", "휴지·물티슈", "세제·생활", "식품·간식", "건강·기타",
    "디지털", "가전", "주방",
]

# id, 카테고리, 검색 키워드, 짧은 라벨, 핵심어(모두 포함), 제외어, 한 줄 메모
TARGETS = [
    # ── 생필품 (기존 12종 유지) ──────────────────────────────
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

    # ── 디지털 16종 ─────────────────────────────────────────
    {"id": "usbc-cable", "category": "디지털", "keyword": "USB C타입 고속충전 케이블",
     "label": "C타입 고속충전 케이블", "must": ["C타입", "케이블"], "exclude": ["변환"],
     "note": "요즘 폰 기본 케이블"},
    {"id": "pd-charger-65w", "category": "디지털", "keyword": "PD 65W 충전기",
     "label": "PD 65W 충전기", "must": ["65W"], "exclude": ["보조배터리"],
     "note": "노트북·폰 겸용"},
    {"id": "powerbank-10000", "category": "디지털", "keyword": "보조배터리 10000mAh",
     "label": "보조배터리 10000mAh", "must": ["보조배터리"], "exclude": [],
     "note": "가방 상비용"},
    {"id": "multi-tap-switch", "category": "디지털", "keyword": "개별스위치 멀티탭",
     "label": "개별스위치 멀티탭", "must": ["멀티탭"], "exclude": ["USB"],
     "note": "콘센트 5구 안팎"},
    {"id": "battery-aa", "category": "디지털", "keyword": "에너자이저 AA 건전지",
     "label": "AA 건전지", "must": ["AA"], "exclude": ["AAA", "충전기"],
     "note": "리모컨·도어락"},
    {"id": "battery-aaa", "category": "디지털", "keyword": "AAA 건전지",
     "label": "AAA 건전지", "must": ["AAA"], "exclude": ["충전기"],
     "note": "무선 마우스·시계"},
    {"id": "logitech-mouse", "category": "디지털", "keyword": "로지텍 무선마우스",
     "label": "로지텍 무선마우스", "must": ["로지텍"], "exclude": ["케이스"],
     "note": "사무실 스테디"},
    {"id": "phone-stand", "category": "디지털", "keyword": "핸드폰 거치대",
     "label": "핸드폰 거치대", "must": ["거치대"], "exclude": ["차량"],
     "note": "책상용"},
    {"id": "usbc-hub", "category": "디지털", "keyword": "USB C 허브",
     "label": "USB-C 허브", "must": ["허브"], "exclude": [],
     "note": "노트북 포트 확장"},
    {"id": "microsd-128", "category": "디지털", "keyword": "마이크로SD 128GB",
     "label": "마이크로SD 128GB", "must": ["128GB"], "exclude": [],
     "note": "블박·스위치 저장"},
    {"id": "hdmi-cable", "category": "디지털", "keyword": "HDMI 2.0 케이블",
     "label": "HDMI 케이블", "must": ["HDMI"], "exclude": ["변환"],
     "note": "TV·모니터 연결"},
    {"id": "usbc-earphone", "category": "디지털", "keyword": "C타입 이어폰",
     "label": "C타입 이어폰", "must": ["C타입", "이어폰"], "exclude": ["무선"],
     "note": "유선 이어폰"},
    {"id": "airpods-case", "category": "디지털", "keyword": "에어팟 케이스",
     "label": "에어팟 케이스", "must": ["에어팟"], "exclude": ["이어폰"],
     "note": "케이스·키링"},
    {"id": "laptop-stand", "category": "디지털", "keyword": "노트북 거치대",
     "label": "노트북 거치대", "must": ["노트북", "거치대"], "exclude": [],
     "note": "자세 교정용"},
    {"id": "wifi-extender", "category": "디지털", "keyword": "와이파이 증폭기",
     "label": "와이파이 증폭기", "must": ["와이파이"], "exclude": [],
     "note": "집 구석 음영 해소"},
    {"id": "usb-memory-64", "category": "디지털", "keyword": "USB 메모리 64GB",
     "label": "USB 메모리 64GB", "must": ["USB", "64GB"], "exclude": [],
     "note": "자료 옮길 때"},

    # ── 가전 16종 ───────────────────────────────────────────
    {"id": "electric-kettle", "category": "가전", "keyword": "전기포트",
     "label": "전기포트", "must": ["전기포트"], "exclude": ["커피"],
     "note": "무선 1.7L 안팎"},
    {"id": "toaster", "category": "가전", "keyword": "토스터기",
     "label": "토스터기", "must": ["토스터"], "exclude": [],
     "note": "식빵 2장"},
    {"id": "hand-steamer", "category": "가전", "keyword": "필립스 핸디형 스팀다리미",
     "label": "핸디형 스팀다리미", "must": ["스팀다리미"], "exclude": [],
     "note": "셔츠·커튼 주름"},
    {"id": "hair-dryer", "category": "가전", "keyword": "헤어드라이어",
     "label": "헤어드라이어", "must": ["헤어드라이어"], "exclude": ["브러시"],
     "note": "가정용"},
    {"id": "humidifier", "category": "가전", "keyword": "초음파 가습기",
     "label": "가습기", "must": ["가습기"], "exclude": ["차량"],
     "note": "겨울 필수"},
    {"id": "circulator", "category": "가전", "keyword": "홈플래닛 서큘레이터",
     "label": "서큘레이터", "must": ["서큘레이터"], "exclude": [],
     "note": "여름·난방 순환"},
    {"id": "hand-vacuum", "category": "가전", "keyword": "무선 핸디청소기",
     "label": "무선 핸디청소기", "must": ["청소기"], "exclude": [],
     "note": "차량·소파 틈새"},
    {"id": "mini-rice-cooker", "category": "가전", "keyword": "미니 밥솥",
     "label": "미니 밥솥", "must": ["밥솥"], "exclude": [],
     "note": "1~2인용"},
    {"id": "capsule-coffee", "category": "가전", "keyword": "캡슐 커피머신",
     "label": "캡슐 커피머신", "must": ["커피머신"], "exclude": [],
     "note": "네스프레소 계열"},
    {"id": "microwave", "category": "가전", "keyword": "홈플래닛 전자레인지",
     "label": "전자레인지", "must": ["전자레인지"], "exclude": ["오븐렌지"],
     "note": "20L 안팎"},
    {"id": "blender", "category": "가전", "keyword": "믹서기",
     "label": "믹서기", "must": ["믹서기"], "exclude": [],
     "note": "과일·이유식"},
    {"id": "electric-blanket", "category": "가전", "keyword": "전기요",
     "label": "전기요", "must": ["전기요"], "exclude": ["매트"],
     "note": "겨울 침대용"},
    {"id": "dehumidifier", "category": "가전", "keyword": "제습기",
     "label": "제습기", "must": ["제습기"], "exclude": [],
     "note": "장마철"},
    {"id": "air-filter", "category": "가전", "keyword": "공기청정기 필터",
     "label": "공기청정기 필터", "must": ["필터"], "exclude": [],
     "note": "소모품 교체"},
    {"id": "air-fryer", "category": "가전", "keyword": "에어프라이어 5L",
     "label": "에어프라이어 5L", "must": ["에어프라이어"], "exclude": [],
     "note": "5L 가정용"},
    {"id": "electric-toothbrush", "category": "가전", "keyword": "오랄비 전동칫솔",
     "label": "전동칫솔", "must": ["전동칫솔"], "exclude": ["iO"],
     "note": "칫솔모 포함"},

    # ── 주방 16종 ───────────────────────────────────────────
    {"id": "frying-pan", "category": "주방", "keyword": "코팅 프라이팬",
     "label": "코팅 프라이팬", "must": ["프라이팬"], "exclude": ["세트"],
     "note": "28cm 안팎"},
    {"id": "pot", "category": "주방", "keyword": "편수 냄비",
     "label": "편수 냄비", "must": ["냄비"], "exclude": ["세트"],
     "note": "라면·국"},
    {"id": "locknlock", "category": "주방", "keyword": "락앤락 밀폐용기",
     "label": "락앤락 밀폐용기", "must": ["락앤락"], "exclude": [],
     "note": "반찬 보관"},
    {"id": "airfryer-paper", "category": "주방", "keyword": "에어프라이어 종이호일",
     "label": "에어프라이어 종이호일", "must": ["종이호일"], "exclude": [],
     "note": "설거지 절약"},
    {"id": "nitrile-gloves", "category": "주방", "keyword": "니트릴 장갑",
     "label": "니트릴 장갑", "must": ["니트릴"], "exclude": [],
     "note": "설거지·요리"},
    {"id": "scrubber", "category": "주방", "keyword": "수세미",
     "label": "수세미", "must": ["수세미"], "exclude": ["거치대"],
     "note": "묶음 소모품"},
    {"id": "dishcloth", "category": "주방", "keyword": "행주",
     "label": "행주", "must": ["행주"], "exclude": [],
     "note": "면 행주 묶음"},
    {"id": "silicone-spatula", "category": "주방", "keyword": "실리콘 주걱",
     "label": "실리콘 주걱", "must": ["실리콘"], "exclude": [],
     "note": "코팅팬용"},
    {"id": "cutting-board", "category": "주방", "keyword": "도마",
     "label": "도마", "must": ["도마"], "exclude": ["거치대"],
     "note": "위생 도마"},
    {"id": "wrap", "category": "주방", "keyword": "주방용 랩",
     "label": "주방 위생랩", "must": ["랩"], "exclude": ["호일"],
     "note": "슬라이드 커팅"},
    {"id": "tumbler", "category": "주방", "keyword": "텀블러",
     "label": "텀블러", "must": ["텀블러"], "exclude": ["빨대"],
     "note": "보온 500ml"},
    {"id": "food-waste-bag", "category": "주방", "keyword": "음식물쓰레기 봉투",
     "label": "음식물쓰레기 봉투", "must": ["음식물"], "exclude": [],
     "note": "주방 소모품"},
    {"id": "sink-strainer", "category": "주방", "keyword": "싱크대 거름망",
     "label": "싱크대 거름망", "must": ["거름망"], "exclude": [],
     "note": "배수구 막힘 방지"},
    {"id": "zipper-bag", "category": "주방", "keyword": "지퍼백",
     "label": "지퍼백", "must": ["지퍼백"], "exclude": [],
     "note": "냉동 보관"},
    {"id": "dish-rack", "category": "주방", "keyword": "식기건조대",
     "label": "식기건조대", "must": ["식기건조대"], "exclude": [],
     "note": "싱크대 위"},
    {"id": "measuring-cup", "category": "주방", "keyword": "계량컵",
     "label": "계량컵", "must": ["계량컵"], "exclude": ["저울"],
     "note": "베이킹 기본"},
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


def load_existing(path):
    """기존 data/items.json에서 {id: row} 맵을 읽는다 (없거나 깨졌으면 빈 맵)."""
    try:
        old = json.loads(path.read_text(encoding="utf-8"))
        return {str(it["id"]): it for it in old.get("items", []) if isinstance(it, dict) and it.get("id")}
    except Exception:
        return {}


def price_fields(item_id, price, existing, product_id=None):
    """전일 대비 가격 비교 필드 계산."""
    old = existing.get(item_id) or {}
    old_pid = old.get("productId")
    if product_id is not None and old_pid is not None and str(old_pid) != str(product_id):
        # 다른 상품으로 교체됨 → 전일 대비 비교하지 않는다
        return {"prevPrice": price, "priceDrop": 0, "dropPercent": 0}
    old_price = old.get("price")
    if isinstance(old_price, bool) or not isinstance(old_price, (int, float)):
        prev_price = price
    else:
        prev_price = old_price
    if price is None:
        prev_price = prev_price if prev_price is not None else price
        return {"prevPrice": prev_price, "priceDrop": 0, "dropPercent": 0}
    if prev_price is None:
        prev_price = price
    diff = prev_price - price
    price_drop = diff if diff > 0 else 0
    drop_percent = round(diff / prev_price * 100) if prev_price > price and prev_price > 0 else 0
    return {"prevPrice": prev_price, "priceDrop": price_drop, "dropPercent": drop_percent}


def main():
    access_key = os.environ["COUPANG_PARTNERS_ACCESS_KEY"]
    secret_key = os.environ["COUPANG_PARTNERS_SECRET_KEY"]
    today = datetime.now(KST).strftime("%Y-%m-%d")
    existing = load_existing(OUT)  # 새 가격 조회 전에 기존 가격 맵을 읽어 둔다

    items, missing = [], []
    for i, t in enumerate(TARGETS):
        if i:
            time.sleep(SLEEP)
        code, text = get(t["keyword"], 10, access_key, secret_key)
        if code == 429:  # 호출 제한 → 조금 더 쉬고 한 번만 재시도
            print(f"== {t['id']} '{t['keyword']}' HTTP 429 → 5초 후 재시도")
            time.sleep(5)
            code, text = get(t["keyword"], 10, access_key, secret_key)
        print(f"== {t['id']} [{t['category']}] '{t['keyword']}' HTTP {code}")
        if code != 200:
            print("   ", text[:300])
            missing.append(t["id"])
            if t["id"] in existing:
                items.append(existing[t["id"]])
                print("    → 실패: 기존 데이터 유지")
            continue
        data = json.loads(text)
        prods = (data.get("data") or {}).get("productData") or []
        p = pick(prods, t["must"], t["exclude"])
        if not p:
            print("    조건에 맞는 결과 없음")
            missing.append(t["id"])
            if t["id"] in existing:
                items.append(existing[t["id"]])
                print("    → 기존 데이터 유지")
            continue
        price = p.get("productPrice")
        pf = price_fields(t["id"], price, existing, p.get("productId"))
        row = {
            "id": t["id"],
            "category": t["category"],
            "label": t["label"],
            "note": t["note"],
            "keyword": t["keyword"],
            "name": p.get("productName"),
            "price": price,
            "prevPrice": pf["prevPrice"],
            "priceDrop": pf["priceDrop"],
            "dropPercent": pf["dropPercent"],
            "isRocket": bool(p.get("isRocket")),
            "isFreeShipping": bool(p.get("isFreeShipping")),
            "image": p.get("productImage"),
            "url": p.get("productUrl"),
            "productId": str(p.get("productId")),
            "updatedAt": today,
        }
        items.append(row)
        drop_txt = f"  ▼ {row['priceDrop']:,}원 ({row['dropPercent']}%)" if row["priceDrop"] else ""
        print(f"   -> {row['price']:>8,}원  로켓={row['isRocket']}  {row['name'][:70]}{drop_txt}")

    # 카테고리 순서대로 정렬 (기존 생필품 → 디지털 → 가전 → 주방)
    order = {c: n for n, c in enumerate(CATEGORIES)}
    items.sort(key=lambda r: order.get(r["category"], 99))

    out = {
        "updatedAt": today,
        "source": "coupang partners open api (products/search)",
        "lptag": "AF3372225",
        "categories": CATEGORIES,
        "items": items,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding="utf-8")
    by_cat = {}
    for r in items:
        by_cat[r["category"]] = by_cat.get(r["category"], 0) + 1
    print(f"\n저장: {OUT} ({len(items)}종)")
    print("카테고리별:", by_cat)
    if missing:
        print("실패 키워드:", missing)


if __name__ == "__main__":
    main()

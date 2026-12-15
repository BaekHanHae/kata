# SHEET-POS-APP-CONNECT-2 — 카타 외부 앱 연결 API

## 배경
POS 팩 격리 적용은 완료됐다. 이제 관계없는 별도 앱이 카타를 데이터베이스로 사용할 수 있는 연결 고리를 만든다. 별도 POS 앱은 다른 작업자가 병렬로 만든다.

## 고정 계약
앱 매니페스트 예:
```json
{
  "appId": "kata-pos-prototype",
  "name": "KATA POS Prototype",
  "pack": { "id": "pos", "version": "1.0.0" },
  "permissions": {
    "pos-store": ["read"],
    "pos-register": ["read"],
    "pos-employee": ["read"],
    "pos-product": ["read", "update"],
    "pos-register-shift": ["read", "create", "update"],
    "pos-receipt": ["read", "create"],
    "pos-receipt-line": ["read", "create"],
    "pos-payment": ["read", "create"],
    "pos-cash-movement": ["read", "create"],
    "pos-activity": ["read", "create"]
  }
}
```
타입 key는 실제 POS 팩 key와 대조해 계약 문서를 확정한다. 다르면 POS 앱 작업자가 읽을 수 있게 최종 key 목록을 문서에 남긴다.

## API
- `GET /api/app/v1/schema`
  - 앱, 팩 설치 여부, 허용 타입 정의, refTargets, 권한 반환.
- `GET /api/app/v1/types/{typeKey}/documents?query=&limit=&after=`
- `GET /api/app/v1/types/{typeKey}/documents/{id}`
- `POST /api/app/v1/types/{typeKey}/documents`
  - `{ "values": {...}, "idempotencyKey": "..." }`
- `PATCH /api/app/v1/types/{typeKey}/documents/{id}`
  - `{ "values": {...}, "expectedUpdatedAt": "..." }` 부분 수정.
- `POST /api/app/v1/transactions`
  - `{ "idempotencyKey": "...", "operations": [...] }`
  - create 연산은 `ref`, `typeKey`, `values`를 가진다.
  - 참조 값은 기존 문서 `doc:{id}` 또는 같은 트랜잭션의 `{ "$ref": "receipt" }`.
  - 전부 성공하거나 전부 실패한다.
  - 같은 앱·같은 멱등 키·같은 요청 재시도는 기존 결과를 반환한다. 다른 요청이면 충돌 오류다.

응답 문서:
```json
{
  "id": "...",
  "typeKey": "pos-product",
  "revision": 1,
  "values": {},
  "lookups": {},
  "createdAt": "...",
  "updatedAt": "..."
}
```

## 보안·검증
- 기존 셀 토큰에 앱 범위(scope)를 추가한다. 범위 없는 기존 토큰은 외부 앱 API를 사용할 수 없다.
- 토큰 원문은 저장하지 않고 기존 해시 방식을 유지한다.
- 허용 타입·행동 밖 접근은 거부한다. 삭제 API는 만들지 않는다.
- 팩이 설치되지 않았거나 버전이 다르면 schema에서 명확히 알리고 데이터 API는 거부한다.
- 값은 설치된 타입 정의로 검증한다. 룩업 칸 입력은 거부한다.
- 참조는 존재뿐 아니라 설치된 팩의 refTargets 대상 타입까지 검증한다.
- 오류는 기계가 읽을 수 있는 code와 field를 포함한다.
- 운영 셀·배포·커밋·푸시는 하지 않는다.

## 로컬 시제품 실행 경로
- 별도 POS 앱이 실제 HTTP로 붙을 수 있는 로컬 카타 앱 API 서버를 제공한다.
- 격리 SQLite 셀에 POS 팩과 샘플을 넣고 범위 제한 토큰을 발급한다.
- 실행 명령, 주소, 토큰 전달 방식, 초기화 방법을 문서화한다.
- 토큰과 로컬 DB는 Git에 넣지 않는다.

## 클라이언트
- 작은 JavaScript 클라이언트 또는 사용 예제를 제공한다.
- POS 앱은 카타 내부 모듈이나 DB를 직접 import하지 않는다.

## 검증
- 인증 없음, 범위 없는 토큰, 허용 밖 타입, 잘못된 참조 타입, 룩업 입력 거부.
- 스키마, 목록·검색, 단건, 생성, 수정.
- 판매 트랜잭션 원자성, 실패 롤백, 멱등 재시도, 충돌.
- POS 팩 샘플을 읽어 상품과 영수증 관계를 확인.
- 전체 테스트와 빌드 통과.

## 보고
- 최종 계약과 타입 key
- 변경 파일
- 로컬 실행 명령
- 테스트 결과
- 보안·동시성·손실 한계

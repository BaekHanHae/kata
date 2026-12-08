# 실사용 초안 격리 재검증

**판정은 3개 시도 중 2개 통과, 1개 실패다.** 수정 커밋 `ea86f98`에서 실제 시딩 견적의 빈 근거집을 재현했다. 전부 체크해도 소계·합계에 독립 근거가 부족해 확정되지 않았다.

## 입력과 실행

- `REAL-USE-COPY-01.json`의 시딩 견적 `loop-1:JP-001-02`를 사용했다. 파일 SHA-256은 `9ee3bce1738726890f02eed5b1be585ddee6b502c5bb1b034b75301508d33efa`다. 파일의 타입과 필드를 그대로 넣고, 후보 미제출 시의 제품 함수 `parseCandidate(undefined, …, false)`로 원래 구조인 `{ evidence: {} }`를 얻었다. 격리 초안에서 타입·필드·후보의 일치를 확인했다. [parseCandidate · proposeDraft](../server/cell-drafts.ts)
- 새 프로필의 헤드리스 Chrome에서 제품 `TradeReviewForm`을 조작했다. 각 시도마다 같은 선택과 추가 근거를 별도의 127.0.0.1 요청으로 보내, 격리 SQLite D1 어댑터에서 실제 `confirmDraft`의 결과를 읽었다. 폼이 제출을 막은 경우에도 서버 판정을 독립적으로 확인할 수 있었다. 3번의 255,751엔 관측은 해당 요청에만 넣은 부정 대조 입력이다. [폼](../src/components/trade-review.tsx) · [confirmDraft](../server/cell-drafts.ts)

## 시도별 실측

| 시도 | Chrome 폼과 서버의 칸별 판정 | 격리 저장 결과 | 기대 대조 |
|---|---|---|---|
| 1. 체크 없이 확정 | 거래처, `항목.0.품목`, `항목.0.수량`, `항목.0.단가`는 `unknown-source`. 소계·합계는 `independent-sources-required`. | 폼 POST 0건, 별도 서버 요청은 `invalid / unconfirmed-fields`. 확정 0건, 초안 1건. | 통과 |
| 2. 모든 칸 체크 후 확정 | 소계·합계에 `independent-sources-required`. 나머지 칸의 차단은 해소됐다. | 폼 POST 0건, 별도 서버 요청은 `invalid / unconfirmed-fields`. 확정 0건, 초안 1건. | **실패**. 후보 소계 232,500엔, 세액 23,250엔, 합계 255,750엔을 대조했다. 확정 합계와 저장된 `validReview` 결과는 문서가 생성되지 않아 미측정이다. |
| 3. 체크 상태에서 합계 255,751엔 관측 추가 | 합계는 `conflicting-values`, 소계는 `independent-sources-required`. | 폼 POST 0건, 별도 서버 요청은 `invalid / unconfirmed-fields`. 확정 0건, 초안 1건. | 통과 |

세 시도 모두 폼과 서버의 차단 칸·이유 코드가 일치했다. 매 시도 뒤 격리 초안의 필드와 빈 후보 근거집을 다시 대조했으며 일치했다.

## 원인과 미확인

- 초기 관측이 0개인 소계·합계에서 체크로 생긴 사람 관측은 첫 번째 원천이다. 계산 기록은 `provenance`의 독립 관측 집계에서 제외된다. 그 결과 시도 2의 두 금액 칸에는 각각 독립 원천이 한 개뿐이었다. [prepareReview · provenance](../src/core/trade-review.ts)
- 사본은 같은 구조의 실사용 시딩 표본이다. 당시 사용자가 59건 중 정확히 어느 초안에서 버튼을 눌렀는지는 사본 설명에도 기록돼 있지 않다. 계정 세션이 포함된 Pages HTTP 경로는 이번 로컬 하니스의 측정 범위 밖이다.

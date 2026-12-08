# 초안함 「검토한 값 확정」 수정

## 변경

- 폼과 서버 초안 확정이 `draftReviewFields`, `mergeEvidence`, `prepareReview`를 공유한다. 추가 근거, 체크한 칸의 사람 관측, 계산 기록을 합쳐 검사한다. 저장될 검토 기록에서 빠진 근거에 의존하는 경우도 차단한다. `validReview`도 저장 근거에 같은 판정을 적용한다. [공통 검사](../src/core/trade-review.ts) · [서버 초안 확정](../server/cell-drafts.ts)
- 소계·합계에서 사용자가 별도로 확인한 금액의 일치를 체크하면, 제출 시 로그인 계정으로 사람 관측을 기록한다. 그 관측과 기존 관측의 값이 일치하고 원천이 독립이면 확정할 수 있다. 같은 원천에서 나온 관측 두 건이나 계산 기록은 독립 원천 두 개의 조건을 충족하지 않는다. 다른 칸의 사람 관측은 기존처럼 제출된 근거가 비어 있는 경우에 추가한다. [근거 합성](../src/core/trade-review.ts) · [금액 확인 문구](../src/components/trade-review.tsx)
- 폼은 막힌 행에 칸 이름과 이유 코드를 표시한다. 서버가 근거·세액을 거절하면 HTTP 422의 `issues`에 칸과 코드를 담고, 초안함은 그 응답을 해당 초안 판본의 행에 표시한다. 오래된 판본·참조·저장 충돌은 기존 서버 검사를 거친다. 작성창과 개정 화면도 공유 폼에 저장소와 동일한 확인자 ID를 전달한다. [폼](../src/components/trade-review.tsx) · [초안함](../src/components/cell-management.tsx) · [API](../server/cell-management-api.ts) · [응답 처리](../src/core/cell-management.ts) · [작성창](../src/App.tsx) · [개정](../src/components/revisions.tsx)

## 검증

| 입력·조작 | 결과 |
|---|---|
| 일반 칸의 근거 없음, 소계·합계는 각 파일 원천 1개, 체크 없음 | `unknown-source`와 `independent-sources-required`가 해당 칸에 표시됐다. Chrome에서 제출 HTTP 요청과 확정 문서는 각각 0건이었다. |
| 같은 초안의 모든 칸을 직접 대조한 것으로 체크 | Chrome의 제품 폼에서 로컬 HTTP로 제출 1건. 격리 SQLite의 D1 어댑터를 사용한 실제 `confirmDraft`에서 **66,000엔 견적 1건 확정**, 대기 초안 0건. 저장된 합계에 파일·사람 관측과 계산 기록이 있었고, 회귀에서 같은 형태의 검토 기록이 `validReview`를 통과했다. |
| 거래 초안의 근거집 전체가 비어 있음 | 체크만으로는 소계·합계에 사람 원천 1개라 차단했다. 두 칸에 별도 원천의 관측을 추가하고 체크하면 확정됐다. |
| 합계가 66,001엔인 외부 관측과 66,000엔 확인이 충돌 | `합계 / conflicting-values`, 확정 0건. |
| 합계의 기존 관측과 체크가 같은 원천을 가리킴 | `합계 / independent-sources-required`, 확정 0건. |
| 거래처 관측값이 후보와 다름 | `거래처 / value-mismatch`, 확정 0건. |
| 폼·서버 근거 판정 | 공유 함수의 폼 판정과 실제 서버 초안 확정 결과가 **7/7 일치**했다. 차단 사례는 칸·코드까지 일치했다. P1-4 기존 회귀의 단일·복제 근거와 세액 오류는 기존 거절에 칸·코드 단언을 추가했다. [T04 회귀](../validation/test-t04.ts) · [P1-4 회귀](../validation/test-p14.ts) |
| 전체 회귀와 클린 빌드 | Node 22.23.5로 `validation/test-*.ts` **92/92**. `tsc -b --force`와 `vite build --emptyOutDir` 통과. Vite 청크 크기 경고가 있었다. |

## 미확인

- **실사용 59건 중 원본 최소 1건 확인은 미측정이다.** 지정된 `~/workspace/structured-doc/REAL-USE-FINDINGS.md`와 실사용 초안의 로컬 격리 사본을 찾지 못했다. Chrome 실측에는 같은 차단 조건의 합성 견적을 사용했다. 원본 검증에는 문제가 난 견적의 후보값과 원천 관계를 보존한 격리 사본이 필요하다.
- Chrome은 제품 폼과 `confirmDraft`를 격리 HTTP 하니스로 연결해 측정했다. 계정 세션이 붙은 Pages HTTP 경로의 새 `issues` 응답 왕복은 코드로 확인했다.

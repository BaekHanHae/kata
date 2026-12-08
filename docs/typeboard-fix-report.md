# TypeBoard 미확정 거래 표시 수정

TypeBoard는 검색 조건 유무와 관계없이 `usableTrade`를 만족하는 문서를 카드 목록에 사용한다. 검색 조건이 있으면 그 목록에 기존 검색을 적용한다. 상태가 승인인 구버전 견적도 확정 근거가 없으면 카드에서 제외된다. 제품 코드 변경은 TypeBoard의 카드 후보 선택에 한정했다. [TypeBoard](../src/components/type-board.tsx) · [usableTrade](../src/core/trade-review.ts)

## 격리 화면 실측

같은 격리 SQLite D1 셀에 v1 아카이브에서 복원한 미확정 견적 1건과 `REAL-USE-COPY-01.json`을 제품 확정 함수로 확정한 v2 견적 1건을 저장했다. 두 문서의 상태는 모두 `승인`이다. 저장된 두 행을 새 Chrome 프로필의 IndexedDB에 넣고 `listVisibleDocuments`가 반환한 두 행을 제품 TypeBoard에 연결했다. 검색 조건은 제품 화면에서 추가해 칩과 카드의 제목·건수를 확인했다.

| 화면 | 적용 조건 | 구버전 미확정 | 확정 | 판정 |
|---|---|---:|---:|---|
| 목록 | 검색 없음 | 0 | 1 | 통과 |
| 목록 | 상태 = 승인 | 0 | 1 | 통과 |
| 보드 | 검색 없음 | 0 | 1 | 통과 |
| 보드 | 상태 = 승인 | 0 | 1 | 통과 |

같은 IndexedDB에서 상세 조회에 쓰이는 `getDocument`는 미확정 견적을 반환했다. 상세 화면의 탐색 동작은 이번 하니스의 측정 범위 밖이다. [상세 조회 함수](../src/core/store.ts)

## 회귀와 빌드

- 기존 93건과 신규 회귀 1건, 총 **94/94 통과**. 신규 회귀는 격리 셀에서 복원·확정한 두 문서를 제품 TypeBoard로 렌더링해 무검색 목록과 보드에 확정 문서만 있는지 단언한다. [회귀 테스트](../validation/test-t04.ts)
- Node 22.23.5에서 `tsc -b --force`와 `vite build --emptyOutDir` 통과. Vite 청크 크기 경고가 있었다.

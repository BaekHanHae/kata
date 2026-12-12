# SHEET-LOG-1 실행 보고서

2026-12-12 JST · 기준 커밋 `ed4011c` · 합성 로컬 데이터로 검증

## N+1 판정

기존 보드와 목록의 `GET /api/documents?lookup=*`는 원본 목록을 한 번 읽고, 고유 참조 ID를 90개씩 잘라 대상 문서를 순차 조회했다. 따라서 전형적인 문서당 N+1 호출은 없었지만, 고유 대상이 U개면 룩업 단계에서 `1 + ⌈U / 90⌉`개의 SQL 문을 실행했다. 사용자 정의 대상이 있으면 타입 조회 1문이 추가됐다.

SQL 내부에는 별도의 행별 비용이 있었다. 기존 `EXPLAIN QUERY PLAN`에서 `CORRELATED SCALAR SUBQUERY`와 `SCAN r`를 확인했다. 원본과 참조 대상의 최신 개정을 찾을 때마다 개정 후보를 다시 스캔하고 정렬했다. 변경 뒤에는 개정을 한 번 순위화하고, 원본에서 참조 ID를 중복 제거한 뒤 같은 SQL 문에서 대상과 결합한다. 새 실행 계획의 `MATERIALIZE revisions`와 `SEARCH head USING AUTOMATIC PARTIAL COVERING INDEX`에서 이 변화를 확인했다. 목록, 상세, 타입별 페이지가 같은 조회를 사용한다. 사용자 정의 대상의 최신 타입 정의는 필요한 경우에만 한 번 더 읽는다. [룩업 SQL](../server/cell-documents.ts)

## 문서 수별 측정

macOS arm64, Node.js 22.23.5, 메모리 SQLite 기반 D1 어댑터에서 같은 합성 데이터와 코드 경로를 사용했다. 총 문서 행의 40%는 청구서, 40%는 서로 다른 견적서, 20%는 견적 개정이다. 각 구간에서 예열 3회 뒤 20회 순차 요청을 측정했다. 시간은 룩업 SQL, 값 해석, JSON 응답 생성, 로그 직렬화를 포함한다. 인증·셀 초기화·네트워크·브라우저 렌더링은 측정 구간 밖이다. 세 구간 모두 전체 조회값의 체크섬이 수정 전후 일치했다. 변경 후 로그의 `db_query_count`는 어댑터가 독립 집계한 실행 문 수와 매회 일치했다.

| 셀 문서 행 | 룩업 청구서 / 고유 대상 | 수정 전 p50 / p95 | 수정 후 p50 / p95 | D1 실행 문 수 전 → 후 |
|---:|---:|---:|---:|---:|
| 100 | 40 / 40 | 3.67 / 4.04 ms | 2.61 / 2.78 ms | 2 → 1 |
| 1,000 | 400 / 400 | 178.72 / 214.95 ms | 21.78 / 23.30 ms | 6 → 1 |
| 10,000 | 4,000 / 4,000 | 16,159.83 / 16,624.91 ms | 247.98 / 258.19 ms | 46 → 1 |

재현에는 저장소 기준 디렉터리와 기준 커밋을 풀어 둔 디렉터리를 각각 인자로 전달한다. 기준 디렉터리에도 저장소의 잠금 파일과 일치하는 `node_modules`가 필요하다. [측정 스크립트](../validation/benchmark-lookups.ts)

```sh
TSX_TSCONFIG_PATH=tsconfig.app.json node --disable-warning=ExperimentalWarning --import tsx validation/benchmark-lookups.ts /path/to/ed4011c-checkout 20
TSX_TSCONFIG_PATH=tsconfig.app.json node --disable-warning=ExperimentalWarning --import tsx validation/benchmark-lookups.ts . 20
```

## 구조화 로그

API 요청당 `console.log`로 JSON 한 줄을 출력한다. `db_query_count`는 계정 DB와 셀 DB에 요청한 SQL 문 수다. 배치에는 문 수를 합산하며 읽기·쓰기·실패한 실행 시도를 포함한다. SQL, 바인딩 값, 원문 URL, 요청 헤더·본문, 셀 식별자와 예외 원문은 출력 대상에서 제외했다. `error_kind`는 오류에만 붙으며, HTTP 200으로 반환된 MCP 코덱 거절도 고정 분류로 기록한다. [요청 로그 구현](../server/request-timing.ts)

```json
{"ts":"2026-12-12T09:55:02.022Z","method":"GET","route":"/api/documents","status":200,"duration_ms":252.479,"db_query_count":1}
```

보관은 Cloudflare 기본 정책을 따른다. 현재 Pages Functions의 기본 로그는 실시간 열람용이며 장기 저장소나 로그 내보내기는 추가하지 않았다. 위 필드 제한은 애플리케이션이 출력하는 JSON 한 줄에 적용된다. 플랫폼의 tail 이벤트 봉투에는 별도의 요청 메타데이터가 포함될 수 있다. [Cloudflare Pages 로그 및 보관 정책](https://developers.cloudflare.com/pages/functions/debugging-and-logging/)

## 검증

- `TSX_TSCONFIG_PATH=tsconfig.app.json node --disable-warning=ExperimentalWarning --import tsx --test validation/test-*.ts` · 119건 통과, 실패 0건.
- `npm run build`, Wrangler 4.173.1의 Pages Functions 번들 빌드, `git diff --check` 통과. 기존 Vite 번들 크기 경고가 표시됐다.
- 로컬 Workerd의 HTTP 스모크는 시작 단계의 `ERR_RUNTIME_FAILURE`로 실행되지 않았다. AsyncLocalStorage와 D1 CTE 한 건만 사용하는 최소 Worker에서도 같은 시작 오류가 발생했다. 로컬 SQLite 어댑터 실행과 Pages Worker 번들 검증까지 확인했다.
- 회귀 테스트에서 겹치는 요청의 DB 카운터 격리, 비공개 입력·예외의 로그 제외, HTTP 200 코덱 거절의 분류, 고유 참조 100개와 공유 참조가 있는 목록의 단일 SQL 실행을 확인했다.
- 운영 셀 접속, 배포, 원격 푸시는 수행하지 않았다.

## 남은 문제점

- 보드 전체 조회는 모든 룩업 원본과 고유 대상을 처리한다. 10,000건에서 SQL은 1문이지만, 문서 크기와 개정 수가 커지면 DB 결과 전송량과 Worker 메모리·CPU도 커질 수 있다.
- 사용자 정의 타입이 대상인 목록은 최신 타입 정의 조회가 1문 추가된다. 표는 청구서와 견적서만 포함한 경우다.
- 개정 순위는 셀 단위로 계산한다. 개정 이력이 많은 셀의 단건 상세 응답과 운영 D1 REST 왕복·실제 CPU 및 메모리는 별도 측정이 필요하다.
- 지시서가 인용한 `~/workspace/structured-doc/KATA-GAPS-DB-INSIGHTS-2026-12-12.md`는 로컬 경로에서 확인할 수 없었다. 실행 범위는 저장소의 지시서 본문을 기준으로 삼았다.

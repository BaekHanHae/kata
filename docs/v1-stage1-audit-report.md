# KATA v1.0 Stage 1 경계 감사

**판정. Codec-first를 유지한다.** Kata에서 값이 확정되는 경계는 사람의 확인을 받은 판본을 본체가 다시 검사하고 셀에 기록하는 지점이다. 텍스트 추출 성공, MCP의 `valid: true`, 파일 수신, PDF 생성은 각각 다른 결과다. v1.0에서 우선 명세할 것은 각 결과로 허용되는 다음 동작과 저장 효과다. 이를 위해 별도 서비스나 공통 네트워크 API를 만들 근거는 확인되지 않았다.

## 1. 검사 범위와 한계

2026-12-08 로컬 `main@06e5a8b`에서 설계·실측 문서, 브라우저 작성·검색·반출 호출부, Pages 진입점, 셀 선택·초안·저장·개정 코드와 관련 테스트 정의를 읽었다. 아래에서 **코드 확인**은 이 체크아웃의 실행 경로, **과거 실측**은 인용한 보고서의 당시 판정, **제안**은 Stage 2 검토 안건, **미확인**은 로컬 근거의 한계를 뜻한다. 이번 감사에서는 테스트·서비스를 실행하거나 운영 상태를 조회하지 않았다.

## 2. 기존 결정과 실측 근거

| 근거 | 입증한 범위 | 적용 한계 |
|---|---|---|
| **설계 결정** | 최초 문서·확정 개정·고정 타입 정의가 원천이다. View와 색인은 파생한다. 텍스트 코덱은 칸 후보를 만들고, 상위 Codec Contract는 변환기의 입출력·손실·권한을 기술한다. D7에서 코덱의 직접 저장과 사람 확정을 분리한다. | 원결정의 저장소 밖 원문은 검사 범위 밖이다. 저장소 안의 결정 인용과 코드로 대조했다. [데이터베이스·입력·View 원칙](../DATA-DESIGN.md) · [계약 §1·§4](codec-contract-design.md) |
| **Phase 0 실증** | 격리 두 셀에서 견적 v2의 같은 개정을 PDF와 전송에 사용했다. 수신 직후 초안 1·확정 0, 독립 근거 확인 뒤 확정 1이었다. 청구 66,000엔과 원 견적 개정 연결이 보존됐다. | 사용자 정의 프로젝트는 PDF에서 `unsupported-type`, 별도 전송 미리보기에서 HTTP 422 `not-confirmed`였다. 둘 다 보존할 호환 기준이다. [최초 차단 및 B안 재실행](phase0-final-report.md) |
| **Phase 1 ①~③** | `295e286`에서 계약 11항목과 단일 결과 3종, `a2ad616`에서 등록 6개 기준과 지원 경계 5/5, `c51eb35`에서 XLSX·텍스트·PDF 각각의 11항목을 대조했다. | 33/33은 감사표에 판정이 있는 칸 수다. 세 경로에서 실제 Loss Report 지원 표시는 0개였다. [① 정본](phase1-1-report.md) · [② 등록](phase1-2-report.md) · [③ 대조](phase1-3-report.md) |
| **Phase 1 ④·⑤와 Phase 2 증거** | 병합된 `5ea548d`의 검사 시점 하니스 9/9, `923e370`의 이전 판본·복원 하니스 4/4. 기존 바이트·확인·미상 출처의 보존 사례가 있다. 손실만 달라진 확인의 무효화는 하니스에서 비교했다. | 현 체크아웃에서 Codec Phase 2 제품 실험의 독립 결과 보고서·테스트는 식별하지 못했다. 두 보고서는 v1 어댑터, v2 협상, 손실 저장·재조회·확인 결합을 후속 제품 검증으로 구분한다. 외부 실험의 존재나 결과는 미확인이다. [④ 보고](phase1-4-report.md) · [⑤ 보고](phase1-5-report.md) · [Phase 2 인계](plan-phase1-codec-contract.md) |
| **CPU와 회귀** | CPU-1 자연 유입 인증 GET 6건 p50 19ms. CPU-2 배포 `0c2b58e`에서 169건 p50 9ms, CPU 초과 0건. CPU-3 두 30분 창의 전체 Pages Metrics 115건 p50 7.379ms, 별도 tail 116건은 모두 인증 GET이었다. CPU-3 격리 체크아웃 `725111e`에서 회귀 78/78과 빌드 통과. | 업무 경로 비용이나 현재 병합 HEAD의 신규 측정값으로 일반화할 수 없다. 현재 기본 테스트 명령에도 ④·⑤ 하니스는 들어 있지 않아 78/78과 별도 집계한다. [CPU-1](cpu-1-report.md) · [CPU-2](cpu-2-report.md) · [CPU-3](cpu-3-report.md) · [테스트 목록](../package.json) |

## 3. 현재 구조와 데이터 흐름 — 코드 확인

| 경로 | 호출·데이터 흐름 | 기록과 소비 경계 |
|---|---|---|
| 브라우저 작성 | `App.submitText`가 `ruleBasedCodec.extract`, `extractEstimate`, `extractInvoice` 중 하나를 호출해 `DraftMessage`를 만든다. 음성은 `useComposerSpeech(locale, setDraft)`를 통해 입력창에만 들어간다. | 화면 검토 후 `saveDraft → saveDocument`가 승인 입력·타입을 검사한다. 거래에는 세액, 칸별 증거·참조 검사도 적용한다. 게스트는 IndexedDB에 저장하고 로그인 상태에서는 계정별 IndexedDB와 셀 동기화 경로가 이어진다. [작성·확인](../src/App.tsx) · [음성](../src/components/composer-speech.ts) · [로컬 저장](../src/core/store.ts) |
| 외부 제안·확정 | Pages `/api/mcp → serveCellMcp → addTools`. 셀 토큰은 지원 타입의 읽기·검사·제안, 등록 XLSX 자격은 `estimate_propose`·`record_import_failure`로 제한한다. `parseCandidate`가 파일 위치·관측값을 대조한다. | `proposeDraft`는 초안과 시도를, 실패는 시도 이력을 기록한다. 세션 사용자의 `confirmDraft`가 초안 판본·추가 근거·세액을 재검사하고 `insertDocument`가 원 초안 조건 아래 문서·관계·색인 기록과 초안 제거를 배치한다. [MCP](../server/cell-mcp.ts) · [자격 검사](../server/cell-plugins.ts) · [사람 확인 입구](../server/cell-management-api.ts) · [초안](../server/cell-drafts.ts) · [D1 쓰기](../server/cell-documents.ts) |
| 셀 선택·동기화 | 브라우저 `useCellSync`가 Pages의 `/api/documents`에 읽기·배치 쓰기를 요청한다. `cellApi`가 세션을 확인하고 `findCell(userId) → openCell(cellDbId)`로 대상을 정한다. MCP도 자격에 묶인 셀을 연다. | 계정 D1은 사용자와 셀의 대응을 가진다. 셀 문서 쿼리는 운영 구성에서 서버의 Cloudflare D1 API 경로, 로컬 구성에서 바인딩과 셀별 테이블 접두사를 사용한다. 브라우저 DB도 게스트와 계정별 이름을 구분한다. [Pages 경로](../public/_routes.json) · [동기화](../src/core/cell-sync.ts) · [세션 입구](../server/cell-api.ts) · [셀 저장 어댑터](../server/cell-storage.ts) |
| 검색·이력 | 브라우저 `writeRecord`는 `usableTrade`를 만족하는 문서의 검색 색인을 갱신하고 대기 개정을 head에 반영하지 않는다. `searchDocuments → searchEntries`는 정규화한 평문·조건을 사용한다. 서버 `readTypedDocuments`는 최신 개정과 사용 가능 여부를 조회한다. | 일반 동기화는 원본·최신 개정을 받고, 과거 개정은 `pullRevisions`로 따로 읽는다. `revisionTransitionIssue`는 부모·차수·병합 대상·중요 변경 사유를 검사한다. 동기화·복원용 읽기와 업무용 확정 조회의 가시 범위가 다르다. [검색](../src/core/document-search.ts) · [개정](../src/core/revision.ts) · [브라우저 색인](../src/core/store.ts) · [서버 조회](../server/cell-documents.ts) |
| 반출·셀 간 교환·팩 | 견적 PDF는 화면에서 선택 개정을 다시 읽고 `prepareQuoteExport`가 공개 칸 복사본을 만든 뒤 브라우저 Typst 엔진을 지연 로드한다. `compareQuotePdf`로 추출한 값을 대조한다. 셀 간 파일은 `documentExchange.seal → receive → decide` 순으로 처리한다. | PDF는 파일 결과다. 전송은 수신 셀의 별도 확인을 요구한다. 라이브러리 팩은 구조 미리보기 뒤 확인값을 대조해 적용한다. 세 연산은 서로 다른 권한·저장 효과를 가진다. [PDF 화면](../src/components/quote-export.tsx) · [반출 검사](../src/export/quote-export.ts) · [전송](../src/core/document-exchange.ts) · [팩 반입](../server/cell-library.ts) |

## 4. 책임 경계 제안

| 경계 | 소유할 결정 | 호출 방식 |
|---|---|---|
| **Core** | 타입 이름·정확 판본, 칸과 도메인 제약, 근거 독립성, 손실 해석, 참조·개정 전이, 확정 가능 여부와 저장 효과. `findBuiltinType`, `validate`, `provenance`, `revisionTransitionIssue`가 출발점이다. | 같은 런타임에서는 함수를 호출한다. 셀 상태가 필요한 판정은 선택된 셀의 저장 어댑터를 통해 쓰기 직전에 다시 확인한다. [타입 정본](../src/core/builtin-types.ts) · [필드 검사](../src/core/validator.ts) · [거래 근거](../src/core/trade-review.ts) |
| **App** | React 화면, 입력·검토·명시적 확인, 세션과 셀 선택, 동기화, 검색·이력 표시, 승인된 파일 다운로드. IndexedDB와 Pages/D1 어댑터는 각 런타임에서 Core의 규칙을 집행한다. | 브라우저 안에서는 직접 호출, 세션·셀 권한이 필요한 서버 작업은 기존 Pages HTTP 경로를 쓴다. 외부 도구용 MCP를 화면 내부 호출에 도입할 이유는 없다. [웹 진입점](../src/main.tsx) · [셀 API](../server/cell-api.ts) |
| **Extensions** | 허용된 입력 복사본으로 후보·산출물·실패를 반환한다. XLSX는 등록된 외부 변환기, PDF는 현재 기기에 내장된 렌더러다. OCR은 설계상 입력 변환 후보로서 제품 실행 경로는 미확인이다. 음성은 교체 가능한 App 입력 채널로 유지한다. | 외부 XLSX CLI에는 이미 범위가 제한된 MCP 제출 경로가 있다. 기기 PDF에는 로컬 엔진 호출이 맞는다. DB 핸들·사람 확인 권한은 두 실행 계약에서 모두 제외한다. [제출 CLI](../scripts/submit-plugin-result.mjs) · [지원 판본](../src/core/plugin-store.ts) · [입력·View·플러그인 결정](../DATA-DESIGN.md) |

**독립 운용.** 검사한 앱 진입점·서버 라우트·패키지 의존성에서 필수 Ordia 호출이나 패키지를 찾지 못했다. Kata의 계정·셀 경로에는 Cloudflare 의존성이 명시돼 있다. 이 결과는 현행 코드의 의존성 판정이며 오프라인 운용 실증을 뜻하지 않는다. v1.0 출시 조건에 Ordia 연동을 추가할 근거는 없다. [앱 진입점](../src/main.tsx) · [의존성](../package.json) · [셀 경계](../server/cell-storage.ts)

## 5. 현행 경로와 제안 경계가 어긋나는 지점

1. **책임과 디렉터리 이름이 일치하지 않는다.** `src/core/cell-sync.ts`는 React·`window`·`fetch`를 쓰고, `DocumentRecord`는 IndexedDB 구현에 선언돼 있다. 지원표는 반출 스킨에서 견적 타입을 가져와 전송 지원표에도 쓴다. Core를 현재 폴더 전체로 정의하면 브라우저와 특정 스킨까지 계약의 일부가 된다. [동기화](../src/core/cell-sync.ts) · [기록형](../src/core/store.ts) · [지원표](../src/core/codec-support.ts)
2. **확인의 단위가 경로마다 다르다.** 거래 초안은 칸별 근거와 확인 판본을 가진다. 사용자 정의 문서는 사람의 폼 저장에서 정의 스냅샷·필드·참조를 검사하며 `saveCustomDocument`는 거래용 `LocalApproval`을 받지 않는다. 개정에서도 게스트 편집은 현재 head를 검사하고 서버 동기화는 유효한 부모의 형제 개정을 보존할 수 있다. 외부 변경 제안의 오래된 확인 거절과 기존 분기 보존을 각각 명세해야 한다. [사용자 정의 폼](../src/components/custom-types.tsx) · [저장](../src/core/store.ts) · [형제 개정 사례 ⑧](../validation/test-p14.ts)
3. **정본에 표현 가능한 손실과 제품이 전달하는 손실에 차이가 있다.** `codecResultSchema`는 `proposal | artifact | failure` 중 하나를 허용한다. `isLossless`는 조사 범위가 있고 미조사·손실 항목이 모두 비어야 참이다. 현행 `kata-mcp-import@1`은 고정 키 밖의 `lossReport`를 거절한다. PDF 추출 텍스트 일치도 모든 페이지의 시각적 보존을 증명하지 않는다. [결과·손실 정본](../src/core/codec-contract.ts) · [v1 및 복원 사례](../validation/test-p15.ts) · [PDF 실측 범위](phase1-3-report.md)

## 6. 구성요소별 판단

| 판단 | 대상과 이유 |
|---|---|
| **KEEP** | 정확 판본의 타입 조회, 셀별 저장, 사람 확인, 독립 근거, 개정 이력, v1 제출의 고정 키와 기존 거절 사례. 같은 검사를 브라우저·서버가 공유할 수 있는 현재 구조를 유지한다. |
| **REFACTOR** | 검토 대상은 `DocumentRecord` 등 런타임 독립형의 소유 위치, React 동기화와 IndexedDB 의존성의 노출, 렌더러 지원표와 전송 지원표의 결합이다. 우선 의존 방향을 명시하고, 물리적 이동은 그 뒤에 판단한다. |
| **DEFER** | 등록판별 v1 어댑터 및 v2 협상 구현, 임의 타입 PDF·전송 허용, OCR·Ordia 연동, 저장소·서비스 분리. 어느 것도 Stage 1 결과를 얻는 데 필요하지 않다. |
| **INVESTIGATE** | 과거 판본 입력에서 서버 `decode → fieldIssues`가 현행 정의를 먼저 검사한 뒤 핀을 확인하는 순서, 그리고 조회별 현재 공개 권한 적용 범위. 구형 표본의 호환 성공과 모든 미래 타입 조합의 호환 보장은 구별해야 한다. [서버 디코더·조회](../server/cell-documents.ts) · [구형 복원 사례](phase1-5-report.md) |

## 7. 명시할 인터페이스

| 경계 | Stage 2에서 합의할 질문 |
|---|---|
| 입력 → 후보 | `Candidates`는 아직 검사 전인 값이다. 어느 타입·판본, 원본 위치·관측값, 시도 ID, 최초 실패 연결을 넘겨야 `validate` 또는 `propose`가 가능한가? |
| 검토 → 확정 | `Candidate`, `Review`, 서버 초안 판본, 기준 문서·개정 및 손실 보고서 식별값 중 무엇을 사람 확인에 묶는가? 재시도·충돌·권한 철회 시 허용되는 쓰기는 무엇인가? |
| Core → 셀 저장·조회 | 게스트와 계정 셀에서 확정·색인·이력의 기록 단위는 무엇인가? 업무 조회·후속 제안·합계와 동기화·복원 각각에 어떤 상태와 판본을 공개하는가? |
| 본체 ↔ 확장 | 실행 자격·정확 릴리스·허용 칸은 누가 고정하며, 결과 검사 전까지 무엇을 보류하는가? v1, 제품이 해석하지 못한 손실, `review`와 `block`의 후속 동작을 어떻게 구별하는가? |

## 8. 주요 위험과 미결

- **최우선은 오래된 확인의 재사용이다.** 값이 같아도 손실이나 편집 기준이 달라질 수 있다. v1에서는 손실만 달라진 상태를 표현할 수 없다. 확인을 무효화하는 조건의 제품 판정, 손실 자료의 저장 위치·열람 대상·보존 기간이 미결이다. [확인 규칙 ⑦·⑧](phase1-4-report.md)
- **권한과 가시성은 연산별로 판단한다.** 타입을 저장할 수 있어도 PDF·전송 자격까지 생기지는 않는다. 동일 파일에서 복제된 근거로 핵심 금액을 확정하거나 출처 미상 백업을 새 확인으로 승격해서도 안 된다. 추가 릴리스 승인 주체와 사용자 정의 타입의 최초 지원 조합이 미결이다. [지원 경계](phase1-2-report.md) · [이전 판본 복원](phase1-5-report.md)
- **성능 판단에는 표본의 한계가 있다.** 인증 외 운영 성공 경로의 CPU 분포와 병합 HEAD의 통합 회귀 수치는 이번 범위에서 미확인이다. 프로세스 분리나 원격 왕복 추가를 정당화할 업무 경로 실측은 확보되지 않았다. [CPU-3 관측 범위](cpu-3-report.md)

## 9. Stage 2 권고 범위

**승인 후 첫 산출물로 연산별 계약표 한 장을 권고한다.** 행은 텍스트 작성, XLSX 제안, 셀 동기화·복원, 고정 개정 PDF, 셀 간 수신으로 잡는다. 각 행에 호출 주체·허용 런타임, 입력 및 기준 판본, 검증·사람 확인 주체, 성공·거절 때의 저장 효과, 조회 가능 시점을 적는다.

검토 완료 기준은 기존 증거만으로 각 행의 정상·거절 사례를 추적하고, 미확인 칸에는 필요한 증거와 결정 주체를 적을 수 있는 것이다. 특히 **확인 전 확정·집계 0건**, **구형 자료의 소급 승격 0건**, **사용자 정의 타입 최초 거절 2건**을 보존한다. Codec Phase 2 제품 실측을 인용하려면 먼저 결과의 커밋·하니스·적용 경로를 확인한다. 이 감사의 판정은 Stage 2 설계 검토 입력까지다.

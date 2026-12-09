# KATA v1.0 Stage 2 · 연산별 계약표

기준은 로컬 `main@06e5a8b`이다. **main에서 사람이 확인하는 대상은 연산마다 다르다.** 텍스트는 저장할 칸값, XLSX는 서버 초안 판본, 전송 수신은 봉투와 수신 측 대조 결과에 확인이 묶인다. 동기화·복원은 기존 확인을 보존하고, PDF는 그 확인을 읽어 파일을 만든다. 아래 본표는 **코드 확인**, 사례는 **과거 실측**이다. **제안**과 **미확인**은 각각 표시했다. [Stage 1 §5·§7·§9](v1-stage1-audit-report.md)

## 연산별 계약 · main

| 연산 | 호출 주체·허용 런타임 | 입력·기준 판본 | 검증 주체·검사 | 사람 확인·결합 식별값 | 성공 시 저장 | 거절 시 저장·시도 이력 | 조회 가능 시점 |
|---|---|---|---|---|---|---|---|
| **[1. 텍스트 작성][app]** | 사람이 브라우저 작성창에서 제출한다. App이 로컬 추출 함수를 호출한다. [작성창][app] | 문장·기준 연도 → 작업지시 v1 또는 견적·청구 v2의 `DraftMessage`. `saveId`는 저장할 문서 ID다. 청구는 선택한 견적 ID와 개정이 있으면 그 ID도 담는다. [후보 구성][app] | 브라우저의 `validate`와 `saveDocument`가 필드·승인을 검사한다. 거래는 세액·칸별 근거·셀 내 참조도 검사한다. [저장][store] | 작성자가 검토한 칸·개별 확인·근거를 제출한다. `saveDraft`는 기존 판본 해시를 보내지 않고, 저장 시점에 `reviewVersion(fields)`를 기록한다. **§5②** 사용자 정의 폼의 `saveCustomDocument`는 고정 정의·값·참조를 검사하며 거래용 `LocalApproval`을 받지 않는다. [호출][app] [저장][store] | 작성 중 후보는 화면 상태에 있다. 확인하면 게스트 또는 계정별 IndexedDB에 문서·검토 기록을 쓰고 사용 가능한 문서를 색인한다. [저장][store] | 필드 오류·근거 부족은 화면 후보로 남는다. 실패한 신규 저장의 문서·색인·반입 시도 행은 0건이다. [호출][app] [거절 사례][p14] | 로컬 검색은 저장·색인 후, 계정의 서버 조회는 동기화 수락 후 가능하다. 화면 초안은 문서 동기화·아카이브에 들어가지 않는다. [색인][store] [동기화][sync] [아카이브][archive] |
| **[2. XLSX 제안][t05]** | 등록 변환기가 기기에서 파일 복사본을 읽고 CLI가 Pages MCP로 제출한다. 활성 자격의 도구는 `estimate_propose`·`record_import_failure`다. [CLI][cli] [MCP][mcp] | `kata-plugin-xlsx@0.3.2`, `kata-mcp-import@1`, 견적 v2. 후보값·칸별 관측·시트/셀·파일 ID와 SHA-256·시도 ID, 재처리 시 최초 실패 연결. **§5③** v1 후보·변환 기록에 `lossReport`를 추가하면 거절한다. [입구][mcp] [원문 사례][p15] | Pages가 셀·릴리스·허용 도구, 필드·참조를 검사한다. `parseCandidate`가 파일 위치·관측값을 대조하고 `proposeDraft`가 쓰기 직전 등록 자격을 재검사한다. [호출][mcp] [초안][draft] | 세션 사용자의 `confirmDraft`가 초안 ID와 `reviewVersion([type, 저장된 초안 본문])`을 대조한다. 선택 칸·개별 확인·추가 근거의 요청 해시와 확인자를 기록하고 세액·독립 근거를 재검사한다. main 확인값에 Loss Report ID는 없다. [확정][draft] | D1에 초안·시도 각각 1건. 확정 성공 시 같은 ID로 문서·관계·색인을 기록하고 초안을 제거한다. 시도는 유지한다. [초안][draft] [쓰기][docs] | 입구의 잘못된 키는 신규 시도·초안 0건. 유효한 실패 제출은 실패 시도만 남긴다. 이미 만든 초안의 확정이 막히면 초안과 원 시도가 남고 문서는 생기지 않는다. [거절·재처리][p15] | 제출 직후 초안함·시도 이력에서만 조회한다. 확정 후 서버 업무 조회·문서 동기화·아카이브에서 문서를 읽고, 브라우저는 동기화 뒤 검색·후속 청구에 사용한다. [화면 사례][t05] [문서 조회][docs] |
| **[3. 셀 동기화·복원][api]** | 브라우저의 `useCellSync`와 로그인 세션의 Pages `/api/documents`. 복원은 사용자가 로컬 파일을 고르고 로컬 검증에 성공하면 계정 셀 복원을 요청한다. **§5①** React·네트워크 호출이 `src/core/cell-sync.ts`에 있다. [동기화][sync] [복원 화면][restoreui] | 문서 ID·타입과 판본·값·시각·기존 검토, 개정의 원본·부모. `kata-cell` 현행 아카이브 v2는 문서·타입·관계를 담고 v1도 읽는다. [동기화 형식][wire] [아카이브][archive] | 브라우저는 의존 순서·정의·참조를, Pages는 세션의 셀과 `decode → insertDocument`에서 필드·판본·거래·부모를 검사한다. 서버 복원은 저장 문서와 관계를 다시 대조한다. [셀 API][api] [복원][docs] | 동기화는 기존 승인값을 운반한다. 복원 파일 선택도 새 칸 확인을 만들지 않는다. **§5②** 게스트 편집의 현재 head 검사와 서버 동기화의 유효한 부모·형제 개정 보존은 구별한다. [개정 사례 ⑧][p14] [구형 복원][p15] | 새 ID는 저장하고 같은 ID·내용은 건너뛴다. 원본·개정·참조·있는 출처를 보존한다. D1 문서 복원 뒤 전송은 체크포인트·매핑 재대조 전까지 잠긴다. [D1][docs] [복원 잠금][lock] | 같은 ID·다른 내용은 기존 행을 보존한다. 거절·충돌은 행별 결과로 반환하고 플러그인 시도는 만들지 않는다. 전체 파일이 원자적이지 않아 앞서 수락한 행은 남을 수 있다. [서버][docs] [브라우저][store] | 일반 pull은 원본·최신 개정, `history`는 이력, `archive`는 전체 문서·개정을 읽는다. 구형 미확인 거래도 복원 읽기는 가능하나 업무 조회·합계는 제외한다. 계정의 대기 개정은 수락 후 로컬 head·색인에 반영한다. [조회][api] [업무 조회][docs] [수락 처리][sync] |
| **[4. 고정 개정 PDF][pdfui]** | 사람이 브라우저의 `QuoteExport`로 미리보기·저장을 요청한다. Typst·PDF.js는 기기에서 실행한다. [화면][pdfui] [엔진 경로][pdfreport] | 확정 견적 v2, 문서 ID·선택 개정(또는 `base`), 저장된 검토값, `quotation-submission@1.0.0`, `kata-typst-quotation@1.0.0`. **§5①** Core 지원표가 반출 스킨에서 타입을 읽는다. [지원표][support] [반출][pdf] | `prepareQuoteExport`가 공개 칸·스킨·확정값을 검사한다. `exportQuotePdf`가 PDF 형식을, `compareQuotePdf`가 추출 텍스트와 저장값을 대조한다. **§5③** 시각 손실 전반의 검사는 미확인이다. 여러 페이지·서식 표본이 필요하다(후속 실측). [검사][pdf] [실측 범위][pdfreport] | 새 문서 승인은 없다. 화면은 선택본의 ID·개정·타입 판본·수정 시각·대기 여부·값·검토 기록을 현재 저장본과 대조한다. 렌더 전후와 다운로드 직전의 불일치는 `document-changed`다. [화면][pdfui] | 검사한 PDF와 문서·개정·스킨·렌더러 식별값을 반환한다. 미리보기 후 사람이 저장하면 파일이 생긴다. 셀 문서 쓰기는 없다. [결과][pdf] [저장][pdfui] | 잘못된 타입·스킨·확인값 또는 추출값 불일치는 미리보기·다운로드를 차단한다. 원 문서·개정은 보존하고 별도 반입 시도도 생성하지 않는다. [차단][pdf] [값 대조][p14] | PDF는 검사 후 미리보기·저장에서만 열린다. 업무 조회·검색·동기화·복원에는 기존 문서와 개정만 보이고 PDF 이력 행은 추가되지 않는다. [화면][pdfui] [아카이브][archive] |
| **[5. 셀 간 수신][exchange]** | 수신자가 파일을 선택한다. 제품 계정 경로는 세션이 있는 Pages 교환 API와 셀 D1이다. 같은 도메인 함수의 게스트 IndexedDB 어댑터도 격리 검증됐다. [계정 경로][exchangeapi] [두 저장소][p06] | `kata-document-transfer@1`, 견적·청구 v2, 전송 ID·내용 해시·초대, 발신/수신 주소, 원 문서·개정·발신 확인 판본, 공개 칸·관측·참조. **§5③** 봉투의 제외·미조사 표기는 전송 범위에 한정된다. [봉투][envelope] [교환][exchange] | 본체의 `receive`가 수신자·서명·해시·키·초대를 검사한다. `decide`가 현재 자격·철회·로컬 참조·독립 근거와 최신 확인값을 재검사한다. [교환][exchange] | 수신 셀 사람이 `inspect`에서 본 내용으로 결정한다. 확인값은 `reviewVersion([entry.hash, resolved, evidence ?? null, actor])`다. 원 개정은 봉투 해시에, 로컬 매핑은 해석 결과에 묶인다. [검토·결정][exchange] | 수신 시 초대 소비와 교환 원장의 `received` 초안·감사를 기록한다. 수신자 확정 시 로컬 문서 1건과 매핑·확인 기록을 함께 쓴다. 서명 영수증을 별도로 반환할 수 있다. [원장][exchange] [원자 기록][exstore] | 근거 부족·오래된 확인은 `received` 유지, 확정 문서 0건. 사람의 명시적 거절은 `rejected`로 남는다. 인증 실패·동일 ID 내용 충돌은 교환 감사에 남고 플러그인 시도는 만들지 않는다. [거절 분기][exchange] [재제출 사례][p06] | 수신 즉시 교환 화면에서만 초안을 본다. 확정 뒤 업무 조회·합계·후속 추천 및 문서 동기화·복원에 들어간다. 초대·거절·매핑의 복구에는 별도 교환 원장 대조가 필요하다. [화면 실측][p06c] [복원 대조][lock] |

## 행별 정상·거절 사례 · main의 과거 실측

1. **텍스트 작성.** 정상은 작업지시 예문 → `ruleBasedCodec.extract` → 승인 입력과 `saveDocument` → 같은 ID를 검색한 사례다. 거절은 견적 끝의 “승인 아님”이 상태를 바꾸지 않고 미해석 품목으로 남아 `항목/type`이 된 사례다. 후자는 추출·검사 하니스에서 관측했으며 UI 저장 차단은 `saveDraft`의 코드 근거다. `c51eb35`. [정상 하니스][t04] · [거절 하니스][p13] · [감사 보고][p13report]
2. **XLSX 제안.** 같은 견적에서 19/19칸의 위치·관측값이 후보와 일치했다. 파일 근거 하나로 확인했을 때 소계·합계는 `independent-sources-required`로 보류됐다. 사람이 품목으로 다시 계산해 추가 근거를 제출하자 같은 ID의 66,000엔 견적이 확정됐다. `0897a08`, `confirmDraft`. [T05 화면 3~4b][t05] · [초안 저장][draft]
3. **셀 동기화·복원.** 정상은 v1 견적·청구·작업지시 원본 및 개정 4건을 두 저장소에 복원하고, 재복원 추가 삽입 0건을 확인한 사례다. 거절은 출처 없는 구형 견적을 복원한 뒤 새 청구의 근거로 동기화하자 `estimate-unconfirmed`가 반환된 사례다. `923e370`, `restoreDocuments / pushDocuments`. [복원 ④][p15] · [구형 견적 거절][t04] · [복원 보고][p15report]
4. **고정 개정 PDF.** 정상은 확정 견적의 실제 PDF에서 소계·세액·합계 60,000·6,000·66,000엔을 재추출한 사례다. 거절은 추출 합계만 66,001엔인 시험 입력에서 `compareQuotePdf`가 `/pdf/text · document-values-mismatch`를 반환해 결과 파일이 0건인 사례다. `3f5e3b7`, `5ea548d`. [실제 PDF][pdfreport] · [거절 ⑨][p14]
5. **셀 간 수신.** 정상은 격리 계정 브라우저 두 개에서 반입 → 수신자 확인 후 검색이 **0건·0엔 → 1건·66,000엔**, 후속 청구 후보가 **0 → 1건**이 된 사례다. 거절은 `inspect` 뒤 초대를 철회하고 `decide`하자 `invite-revoked`, 수신 셀 문서 0건이 된 사례다. `ac15cce`에 포함된 두 경로의 증거다. [화면 3~5][p06c] · [철회 하니스][p06]

## Codec Phase 2 · 미병합 브랜치 근거

다음은 로컬 Git 객체의 커밋·하니스·제품 함수를 대조한 **별도 판본의 과거 실측**이다. 본표의 main 판정에는 합산하지 않았다. 경로는 각 커밋 기준이다.

- **`p2-1@a1c2699`** — `validation/test-t04.ts`가 제품 MCP 처리기를 재생하고 `server/cell-plugins.ts#readPluginAttemptReview`를 호출한다. 원문 세 건의 응답·저장 효과가 보존됐고 v1 관측 19칸을 읽어도 조사 범위는 미확인으로 남았다. 검토 자료의 화면 표시·영속화까지 입증한 실험은 아니다. 근거 `docs/phase2-1-report.md`.
- **`p2-2@520f8f1`** — `validation/test-p22.ts`에서 `serveCellMcp → negotiateCodecSubmission / validateCodecSubmission`을 대조했다. 명시적 협상 모드의 v2 제안·실패·PDF 표본은 검증 응답까지 왕복했고 신규 v2 시도·초안·확정·공개 파일은 각 0건이었다. PDF에는 합성 렌더러 자격을 사용했다. 근거 `server/cell-mcp.ts`, `src/core/codec-submission.ts`, `docs/phase2-2-report.md`.
- **`p2-3@e7bfef6`** — `validation/test-p23.ts`가 서버의 `submitCodecDraft / confirmDraft / confirmCodecRevision`과 게스트의 `submitGuestCodecDraft / confirmGuestCodecDraft`를 호출한다. 격리 SQL·IndexedDB에서 손실만 교체하거나 후보만 교체해도 이전 확인으로 저장된 문서는 0건이었다. 새 변경 제안의 오래된 기준도 거절됐다. 게스트 화면 실측과 서버 경합 실측이 있으며 로그인 계정 브라우저 왕복은 미확인이다(후속 실측). 근거 `server/cell-drafts.ts`, `src/core/store.ts`, `docs/phase2-3-report.md` 사례 ⑦·⑧.
- **`p2-4@45ff57b`** — `validation/p24-recovery.ts`가 `restoreDocuments / importCellArchive`를, `validation/p24-browser.tsx`와 시험 호스트가 제품 `QuoteExport`를 사용했다. 합성 512건 복원과 소스 빌드 리더를 대조했다. 이전 개정이 head인 스냅숏의 52,800엔 PDF와 최신 head의 66,000엔 PDF는 각각 다운로드됐으나, 최신 head에서 이전 개정을 선택하면 `document-changed`로 파일 0건이었다. 같은 origin에서 IndexedDB 7을 6 리더로 열면 `VersionError`였다. 근거 `docs/phase2-4-report.md`.
- **`p2-4@43672d4` 보충 — 미확인.** `docs/phase2-4-prod-report.md`는 승인 백업 복사본의 격리 복원과 이전·새 리더 재조회를 보고한다. 이 커밋의 추가 파일은 보고서 한 개이며, 해당 복사본 전용 읽기 하니스를 로컬 트리에서 식별하지 못했다. 앞의 합성 하니스 결과로 대체하지 않았다. **후속 실측**에서 비식별 하니스의 커밋·진입 함수와 리더 대응표를 확인해야 한다. 운영 배포 바이너리 대응과 표본에 없던 실패·재처리·확정 개정도 미확인이다.

## Stage 1 §7의 답과 미결

- **입력 → 후보.** 행 1은 타입별 칸 후보, 행 2는 릴리스·시도·파일 관측까지 요구한다. 미결은 텍스트 코덱의 표준 ID와 원문 구간을 필수로 할 범위다. **제안 · 뮤즈 검토**에서 텍스트 정상·부정 사례를 대조하고, 원문 보존·열람 정책은 **본인**이 결정한다. [기존 감사표][p13report]
- **검토 → 확정.** 행 1·2·5의 확인값이 다르며, 행 3·4는 새 확정을 만들지 않는다. main은 손실만 달라진 XLSX 확인을 표현할 수 없다. **제안 · 뮤즈 검토**에서 미병합 ③의 확인 무효화 조건을 어느 연산에 적용할지 대조한다. 손실 기록 보존 기간·열람 대상은 **본인**, 채택 후보에서 오래된 확인의 실제 저장 0건 검증은 **후속 실측**이 맡는다. [main 확인 규칙][p14report]
- **Core → 셀 저장·조회.** 문서·개정은 셀에, 초안·반입 시도·교환 감사는 각각의 기록에 둔다. 복원 가능성과 업무 조회 자격은 별도다. **미확인 · 후속 실측**은 구형 타입별 조회 권한과 이전 리더 호환 범위다. 증거로 판본별 허용 칸, 호환 리더 식별값, 복원 전후 업무 조회 대조가 필요하다. [복원 기준][p15report]
- **본체 ↔ 확장.** XLSX 자격은 제안·실패까지, PDF 엔진은 공개 복사본의 파일 산출까지 허용한다. 미병합 ③에서 `info`는 표시, `review`는 독립 대조, `block`은 확정 차단이었다. main v1의 미조사 영역은 무손실로 판정할 근거가 없다. 신규 등록 승인·판본 폐기와 사용자 정의 타입 지원 확대는 **본인**, 승인된 조합의 기존 거절 보존은 **뮤즈 검토** 대상이다. [정본 검사][loss] · [정책 미결][plan]

## 보존 기준 · 다섯 연산 대조

- **확인 전 확정·집계 0건.** ① 화면 후보와 ② D1 초안은 업무 색인 밖에 있다. ③은 이미 있는 확인 상태를 운반하고 ④는 읽기·파일 생성만 한다. ⑤는 교환 원장에 수신한 시점과 업무 문서에 들어가는 시점을 분리했다. ①·②의 격리 표본과 ⑤의 브라우저 전후 건수가 직접 근거이며, ③·④에는 새 확정 단계가 없다. [①·②][p14] · [③][p15] · [④][pdf] · [⑤][p06c]
- **구형 자료의 소급 승격 0건.** ③의 v1 복원에서 직접 대조했다. ①은 새 사람 확인을 요구하고, ②는 구형 시도 재조회·재전송으로 확정을 추가하지 않는다. ④는 기존 확정 개정만 읽고, ⑤도 발신자 확인을 수신자 확인으로 승계하지 않는다. 이 다섯 경로의 근거 범위는 구형 복원·재생 표본과 코드 판정까지다. [①][store] · [②·③][p15] · [④][pdf] · [⑤][exchange]
- **사용자 정의 타입 최초 거절 2건.** ①의 별도 사용자 정의 폼 저장과 ③의 타입·개정 보존은 가능하다. ② XLSX 지원 대상은 내장 견적 v2다. ④ 프로젝트 개정 1의 PDF 요청은 `unsupported-type`, ⑤에 앞선 송신 미리보기는 HTTP 422 `not-confirmed`였다. 따라서 두 번째 거절에서 수신은 미도달이고 수신 초안은 0건이다. [① 폼][custom] · [②·③ 및 두 거절의 최초 기록][baseline] · [④·⑤ 지원 경계 5/5][p12report]

[app]: ../src/App.tsx
[store]: ../src/core/store.ts
[sync]: ../src/core/cell-sync.ts
[archive]: ../src/core/cell-archive.ts
[cli]: ../scripts/submit-plugin-result.mjs
[mcp]: ../server/cell-mcp.ts
[draft]: ../server/cell-drafts.ts
[docs]: ../server/cell-documents.ts
[api]: ../server/cell-api.ts
[wire]: ../src/core/sync-documents.ts
[restoreui]: ../src/components/cell-transfer.tsx
[lock]: ../server/exchange-session.ts
[pdfui]: ../src/components/quote-export.tsx
[pdf]: ../src/export/quote-export.ts
[support]: ../src/core/codec-support.ts
[envelope]: ../src/core/transfer-envelope.ts
[exchange]: ../src/core/document-exchange.ts
[exchangeapi]: ../server/exchange-api.ts
[exstore]: ../server/cell-exchange.ts
[custom]: ../src/components/custom-types.tsx
[loss]: ../src/core/codec-contract.ts
[t04]: ../validation/test-t04.ts
[p06]: ../validation/test-p06.ts
[p13]: ../validation/test-p13.ts
[p14]: ../validation/test-p14.ts
[p15]: ../validation/test-p15.ts
[t05]: prelaunch-t05-screenflow-report.md
[pdfreport]: phase0-4-report.md
[p06c]: phase0-6c-report.md
[p12report]: phase1-2-report.md
[p13report]: phase1-3-report.md
[p14report]: phase1-4-report.md
[p15report]: phase1-5-report.md
[plan]: plan-phase1-codec-contract.md
[baseline]: phase0-final-report.md

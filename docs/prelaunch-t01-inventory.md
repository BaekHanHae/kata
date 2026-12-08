HEAD `b926474d77553f89630e0dfdd547514f0ea1b299`

# T01 카타 본체 경로별 기존 동작

`git pull --ff-only origin main` 성공. pull 결과는 `Already up to date.`였고 HEAD, origin/main, FETCH_HEAD가 위 커밋으로 일치했다. [사업 개시 로드맵](../KATA_Prelaunch_Roadmap.md)의 T01 코드 대조 범위다. 아래 판정은 해당 커밋의 코드 기준이며 실기기·실제 셀 동작은 측정하지 않았다. 기존 동작이 이어지는 경로를 **구현됨**, 그 경로에 명시한 일부 검사 또는 단계만 있는 경우를 **부분 구현**, 전용 경로를 찾지 못한 경우를 **없음**으로 표시했다.

## 1. 입력 경로

| 경로 | 상태 | 근거(파일:함수) | 비고 |
|---|---|---|---|
| 채팅 입력 → 코덱 → 문서 저장 | 구현됨 | `src/App.tsx:Workspace.submitText/saveDraft` · `src/core/codec.ts:ruleBasedCodec.extract` · `src/core/estimate-codec.ts:extractEstimate` · `src/core/invoice-codec.ts:extractInvoice` · `src/core/store.ts:saveDocument` | 작업지시·견적·청구를 선택한 타입의 규칙 기반 코덱으로 파싱한다. 통과하면 게스트 또는 계정별 IndexedDB의 `documents`에 쓴다. 계정에 시작된 셀이 있으면 `useCellSync.run`이 `POST /api/documents`로 동기화한다. 견적·청구 바로가기의 예시 카드는 별도 분기이며 그 카드 자체는 저장되지 않는다. |
| 텍스트 붙여넣기 → 채팅 경로 | 구현됨 | `src/App.tsx:Workspace`의 composer `textarea`, `handleKey/submitText` | 브라우저의 기본 텍스트 붙여넣기가 `onChange`로 입력 상태를 갱신한다. 사용자가 전송하면 채팅과 같은 코덱과 저장을 거친다. |
| 붙여넣기 전용 해석·출처 | 없음 | `src/App.tsx:Workspace`의 composer `textarea` · `src/core/codec.ts:ruleBasedCodec.extract` | 전용 paste 핸들러나 클립보드 파일·표 파싱, 붙여넣기 출처 저장 경로가 없다. |
| MCP propose → D1 초안 | 구현됨 | `server/cell-mcp.ts:serveCellMcp/defineTools/addTools` · `server/cell-drafts.ts:proposeDraft` | 셀 토큰으로 작업지시·견적·청구의 구조화된 `fields`를 제출한다. 스키마·참조 검사 후 매 요청에 새 UUID를 만들어 D1 `drafts`에 넣는다. `validate` 도구는 같은 검사를 하고 저장 없이 반환한다. |
| 셀 가져오기 → IndexedDB → 셀 동기화 | 구현됨 | `src/components/cell-transfer.tsx:CellTransfer.upload` · `src/core/store.ts:importCellArchive/appendImportedDocument` · `src/App.tsx:Workspace`의 `onImported` · `src/core/cell-sync.ts:useCellSync.run` | Kata JSON을 검증해 선택된 로컬 DB의 문서로 추가한다. 계정에 시작된 셀이 있으면 가져온 문서를 일반 문서 동기화로 올린다. 초안함은 거치지 않는다. |
| 작성창 음성 → 텍스트 → 채팅 경로 | 구현됨 | `src/components/composer-speech.ts:useComposerSpeech/start` · `src/App.tsx:Workspace.submitText` | iOS `webkit.messageHandlers.kataSpeech`를 먼저, Android 호환 `KataAndroidSpeech.start`를 다음으로 확인한다. 결과 콜백은 작성창 텍스트를 채운다. 사용자가 전송한 뒤 채팅과 같은 검증·저장으로 이어진다. |
| 일반 브라우저 작성창의 자체 음성 인식 | 없음 | `src/components/composer-speech.ts:useComposerSpeech.start` | 브리지가 없으면 앱 또는 키보드 받아쓰기 안내를 표시한다. |
| 보드 음성 → 상태 변경 제안 → 개정 | 구현됨 | `src/components/board-voice.ts:useBoardVoice.listen` · `src/components/type-board.tsx:TypeBoard.review/move` · `src/core/store.ts:saveRevision` | 지원 브라우저의 기기 내 음성 인식 결과를 명령으로 미리 본다. 사용자가 보드의 확인 버튼을 누르면 개정 저장·동기화 경로로 이어진다. |

## 2. 초안에서 문서로

| 경로 | 상태 | 근거(파일:함수) | 비고 |
|---|---|---|---|
| 게스트의 새 채팅 초안과 확정 | 부분 구현 | `src/App.tsx:Workspace.submitText/updateDraft/saveDraft` · `src/components/work-order.tsx:WorkOrderQuestions` · `src/core/store.ts:openDatabase/saveDocument` | 초안은 React 메시지 상태에만 있다. 검사 실패 시 되묻고 응답마다 다시 검사한다. 마지막 검사 통과 시 별도 전체 확인 없이 게스트 `kata-local`의 IndexedDB `documents`에 저장한다. 영속 초안함, 재시작 후 초안 복원, 별도 승격 기록은 없다. 계정 채팅도 계정별 IndexedDB에서 같은 방식으로 시작한다. |
| D1 MCP 초안의 생성·확인·승격 | 구현됨 | `server/cell-drafts.ts:proposeDraft/listDrafts/confirmDraft/discardDraft` · `src/components/cell-management.tsx:DraftInbox.refresh/act` · `server/cell-management-api.ts:cellManagementApi` · `server/cell-documents.ts:insertDocument` | 로그인한 셀 사용자가 필드와 제출자 이름을 읽고 확인 또는 폐기를 선택한다. 확인 요청은 초안 ID를 보낸다. 서버가 다시 로드해 스키마·참조를 재검사하고 같은 ID로 문서·인덱스·관계를 추가하며 해당 초안을 D1 배치에서 삭제한다. 실패한 초안은 폐기하기 전까지 남고, 성공하면 UI가 일반 동기화를 요청한다. |
| D1 초안의 출처와 확인 이력 | 부분 구현 | `server/cell-mcp.ts:serveCellMcp/addTools` · `server/cell-tokens.ts:authenticateCellToken` · `server/cell-drafts.ts:proposeDraft/parseDraft/confirmDraft` · `server/cell-storage.ts:draftTableStatement/initializeCell` | 초안의 `source`는 제출 때의 **토큰 표시 이름**이며, 초안 행에는 `id/type/fields/source/created_at`이 남는다. 승격 시 문서의 `created_at`으로 제출 시각을 유지하고 `updated_at`에 확인 시각을 쓴다. 이 경로는 토큰 ID·원본 위치·변환기 버전·값별 출처·확인자 ID/확인한 버전을 문서나 별도 이벤트에 기록하지 않는다. |
| 계정의 일반 저장·동기화에서 D1 초안 경유 | 없음 | `src/core/cell-sync.ts:useCellSync.run` · `server/cell-api.ts:cellApi` · `server/cell-documents.ts:pushDocuments/insertDocument` | 채팅·직접 작성·가져오기·개정은 `/api/documents`로 동기화한다. D1 초안 확인은 MCP 제안 경로에 적용된다. |

## 3. 저장·재조회와 검사 범위

| 경로 | 상태 | 근거(파일:함수) | 비고 |
|---|---|---|---|
| 공통 필드 검사 | 구현됨 | `src/core/validator.ts:validate/validateItems/isIsoDate` | 필수 여부, 값의 타입, 날짜 실재성, 상태 허용 목록, 짧은 문구, 품목 구조·단가·수량, `doc:` 문자열 형식을 검사한다. 참조 대상 조회나 거래값의 근거 대조는 각 저장 계층의 몫이다. |
| IndexedDB 기본 문서 저장 | 구현됨 | `src/App.tsx:Workspace.saveDraft` · `src/core/store.ts:saveDocument/writeRecord/seedProjectOverview` | UI와 저장 함수가 각각 `validate()`를 호출한다. 기본 문서는 스키마에 있는 키만 저장한다. 청구서는 같은 DB에 실제 견적서가 있어야 쓴다. 예를 들어 견적의 선택적 `개정원본`은 `saveDocument`에서 형식 검사만 받고 로컬 대상 조회는 없다. 프로젝트 시드도 `validate()`를 통과한 뒤 기록된다. |
| IndexedDB 사용자 정의 문서·개정 저장 | 구현됨 | `src/core/store.ts:saveCustomDefinition/saveCustomDocument/saveRevision` · `src/core/revision.ts:revisionRecordIssues/revisionTransitionIssue` · `src/components/revisions.tsx:RevisionPanel.save` | 정의 자체는 정의 형식과 중복 이름을 검사한다. 사용자 정의 문서는 `validate()`와 정의 스냅샷 일치·참조 대상을 확인한다. 개정 저장은 현재 로컬 헤드, 스냅샷의 `validate()`, 참조의 존재·로컬 시드 제외·청구 근거 타입, 개정 전이를 확인한다. 전이는 원본·부모·합치기 대상·차수, 정의 고정, 변경 여부·사유, 입금완료 청구의 품목 잠금을 검사한다. |
| IndexedDB 재조회·서버 캐시 | 구현됨 | `src/core/store.ts:getDocument/listVisibleDocuments/listRevisionHistory/searchDocuments/cacheDocuments/writeRecord` | 문서는 원본에 최신 개정 스냅샷을 덮어 보여주고, 검색은 별도 로컬 인덱스를 읽는다. 재조회에서 `validate()`를 다시 호출하지 않는다. 서버 내려받기 캐시는 서버가 반환한 레코드를 저장하고 로컬 헤드·인덱스를 갱신한다. |
| D1 일반 저장과 초안 승격의 재검사 | 구현됨 | `server/cell-api.ts:cellApi` · `server/cell-documents.ts:pushDocuments/decode/fieldIssues/insertDocument/sameDocument` · `server/cell-drafts.ts:confirmDraft` | 두 경로가 `decode → fieldIssues → validate`를 거친다. ID, 지원 타입, 로컬 시드 제외, 타임스탬프와 순서, 64 KiB 필드 한도, 미정의 키, 사용자 정의·개정 내부 값도 검사한다. 쓰기 전에는 `referenceIssues()`와 해당하는 개정 전이를 검사한다. 일반 저장에서 같은 ID·내용은 건너뛰고 다른 내용은 기존 D1 문서를 유지하며 충돌을 반환한다. |
| D1 참조 무결성과 거래 의미 | 부분 구현 | `server/cell-documents.ts:referenceIssues/insertDocument` · `src/core/sync-documents.ts:documentRefs` · `src/core/revision.ts:revisionTransitionIssue` | 스키마의 참조와 사용자 정의 값·개정 스냅샷 안 참조를 따라 같은 셀 `documents`의 존재를 검사한다. 특별 타입 제약은 청구의 근거 견적과 사용자 정의의 타입 정의 참조다. 타입 정의는 타입에 더해 저장된 정의와 내장 정의의 정규화 JSON이 정확히 일치해야 한다. 일반 참조는 대상 타입을 제한하지 않는다. 개정 원본·부모 등의 전이 검사는 `insertDocument()`에 별도로 있다. 같은 거래·거래처인지, 참조 문서와 금액·일자·상태가 맞는지, 근거가 독립적인지에 대한 비교는 없다. |
| D1 재조회 | 구현됨 | `server/cell-api.ts:cellApi` · `server/cell-documents.ts:pullDocuments/pullRevisions/readTypedDocuments/indexDocuments` | 기본 동기화 조회는 원본과 문서별 최신 개정을, 이력 조회는 해당 원본의 전체 개정을 내려준다. MCP `read`는 최신 개정값을 원본에 적용한 문서를 반환한다. 재조회에서 필드·참조 재검증은 하지 않는다. |

## 4. 확인 전 값의 소비

| 경로 | 상태 | 근거(파일:함수) | 비고 |
|---|---|---|---|
| MCP 미확인 초안의 일반 조회·참조·검색·집계 유입 | 없음 | `server/cell-drafts.ts:listDrafts/confirmDraft` · `server/cell-documents.ts:readTypedDocuments/pullDocuments/referenceIssues` · `src/core/cell-sync.ts:useCellSync.run` · `src/core/store.ts:searchDocuments` | 미확인 제안은 `drafts`에 있고 초안함에서만 읽는다. 일반 조회·참조는 `documents`를 사용하고 로컬 검색·집계는 그 문서의 캐시와 로컬 저장본에서 계산한다. |
| 미저장 채팅 후보·편집 폼·보드 제안의 유입 | 없음 | `src/App.tsx:Workspace.submitText/updateDraft/saveDraft` · `src/components/revisions.tsx:RevisionPanel.save` · `src/components/type-board.tsx:TypeBoard.review/move` | 저장 호출 전까지 후보는 각 화면 상태에 있다. 저장 성공 후에는 로컬 표시 문서와 인덱스의 입력이 된다. |
| D1 동기화 전 로컬 저장값의 검색·집계·후속 청구 사용 | 구현됨 | `src/core/store.ts:saveDocument/saveRevision/writeRecord/listVisibleDocuments/searchDocuments/matchEstimate` · `src/core/document-search.ts:toSearchEntry/searchEntries` · `src/App.tsx:Workspace.submitText/draftFields` · `src/core/cell-sync.ts:useCellSync.run` | 로컬 저장 직후 검색 인덱스 및 최신 표시값에 들어간다. `pendingRevision`은 업로드 표지이며 읽기·집계 필터가 아니다. 로컬 견적의 건명·거래처에 메시지의 근거 힌트가 유일하게 일치하거나 사용자가 견적을 고르면 후속 청구가 그 항목을 기본값으로 가져온다. 저장된 문서의 상태가 `작성중`이어도 검색 집계와 견적 선택에 이를 일괄 제외하는 조건은 없다. 직접 입력·가져오기의 로컬 저장도 사람 확인 또는 D1 승인 대기 영역으로 분리되지 않는다. |

## 5. 셀 내보내기와 복원

| 경로 | 상태 | 근거(파일:함수) | 비고 |
|---|---|---|---|
| 셀 내보내기 | 구현됨 | `src/components/cell-transfer.tsx:CellTransfer.transfer/download` · `src/core/cell-archive.ts:createCellArchive` · `src/core/cell-sync.ts:useCellSync.run` · `server/cell-api.ts:cellApi` | `kata-cell-YYYY-MM-DD.json`의 `format: "kata-cell", version: 1, types, documents, relations` 형식이다. 연결된 계정의 사전 새로고침은 `/api/documents?archive=1`로 전체 개정을 받아 로컬 캐시를 갱신한다. 다운로드는 이후 로컬 `listDocuments()`를 직렬화하므로 로컬 저장본도 포함할 수 있다. |
| 가져오기와 개정·참조 재연결 | 구현됨 | `src/core/cell-archive.ts:readArchive/prepareArchiveImport` · `src/core/store.ts:importCellArchive/appendImportedDocument` · `src/core/sync-documents.ts:documentRefs/replaceDocumentRef` | 타입 정의·버전, 문서 ID·시간·필드, 참조 의존성을 검사한다. 유효한 원본·개정은 필드와 시각을 유지한다. 필드 안 참조가 기준이고 `relations`는 내보낼 때 파생되며 가져올 때 배열 존재만 검사한다. 대상이 파일에 있어야 하고 의존 순서로 추가한다. ID 충돌이나 로컬 시드 ID는 새 ID를 배정해 일반 참조, 개정 원본·이전·병합 및 스냅샷 내부 참조를 새 ID로 재연결한다. 누락·순환·실패는 행별로 남겨 나머지 유효 행과 분리한다. |
| 전체 상태의 무손실 복원과 쓰기 경로 간 검사 동등성 | 부분 구현 | `src/core/cell-archive.ts:createCellArchive/prepareArchiveImport` · `src/core/store.ts:appendImportedDocument` · `server/cell-documents.ts:referenceIssues/insertDocument` | 아카이브는 현재 지원 스키마 버전과 정의 일치를 요구한다. 토큰·초안함·이벤트·로컬 동기화 표지를 백업하지 않는다. 같은 파일을 다시 읽으면 충돌 ID를 다시 배정할 수 있다. 또 import의 특별 타입 검사 분기는 최상위 청구·사용자 정의 문서에 직접 적용된다. 개정 스냅샷 안 청구 근거는 로컬 import에서 참조 존재·개정 전이를 검사하고 D1 업로드 때 견적 타입까지 검사하므로, 이 경우 로컬 수락과 서버 수락이 달라질 수 있다. 복원 왕복과 운영 데이터 무손실 여부는 코드 대조 범위를 넘어선다. |

## 6. XLSX·기타 첨부 파일

| 경로 | 상태 | 근거(파일:함수) | 비고 |
|---|---|---|---|
| XLSX·PDF·DOCX 등 파일을 문서 후보로 변환 | 없음 | `src/App.tsx:Workspace`의 composer 첨부 버튼 · `src/components/cell-transfer.tsx:CellTransfer.upload` · `src/core/cell-archive.ts:readArchive` · `server/cell-api.ts:cellApi` · `server/cell-mcp.ts:addTools` · `package.json`의 의존성 | 본체의 작성창 첨부 버튼에는 핸들러가 없다. 확인한 파일 선택기는 Kata JSON 백업 가져오기용이며, 문서 API와 MCP는 구조화된 JSON을 받는다. XLSX 시트·셀 읽기, PDF/DOCX 텍스트 변환, OCR, 변환 이력을 문서 후보에 연결하는 진입점이 없다. |

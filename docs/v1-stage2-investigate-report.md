# KATA v1.0 Stage 2 · 구형 판본 입력과 조회 권한 조사

기준은 로컬 `main@06e5a8b`이다. **구형 문서를 일반 동기화로 보낼 때와 백업에서 복원할 때의 첫 검사는 다르다. 같은 구형 거래가 보드에 보이면서도 검색·합계·후속 청구에서는 빠질 수 있다.** 두 결과 모두 문서 저장 여부만으로 설명할 수 없다. 아래 표의 판정은 **코드 확인**이다. **과거 실측**은 기존 하니스와 보고서가 다룬 표본에만 붙였다. 이번 조사에서는 테스트·서비스 실행이나 운영 조회 없이 코드와 기록을 읽었다. [Stage 1 §6~8](v1-stage1-audit-report.md) · [Stage 2 계약표](v1-stage2-contract-table.md)

## 1. 구형 입력은 어느 검사에서 갈리는가

**코드 확인.** 여기서 `typeVersion`은 레코드의 구조를 정하는 타입 판본이다. 백업 봉투의 `kata-cell.version` 및 같은 문서의 편집 순번인 `차수`와 구분한다. `findBuiltinType(name)`은 배포된 내장 정의 중 그 이름의 최고 판본을, `findBuiltinType(name, n)`은 정확히 해당하는 정의를 반환한다. 이 조회는 셀 D1의 타입 행을 읽지 않는다. [내장 정의 조회](../src/core/builtin-types.ts) · [개정 구조](../src/core/revision.ts)

| 순서 | 일반 동기화의 서버 경로와 판정 |
|---|---|
| 1. 입력 모양 | `pushDocuments → decode`. 객체·문서 ID·로컬 전용 씨앗 ID·타입 이름·칸 객체를 먼저 검사한다. [서버 디코더](../server/cell-documents.ts) |
| 2. 현행 타입 | `fieldIssues(type, fields)`는 입력의 핀을 받지 않는다. 현행 타입 유무와 64 KiB 상한을 검사하고, 알 수 없는 칸·소비세 자료형·`validate(현행 칸, 값)`·사용자 정의 기록 검사를 수행한다. `문서 개정`이면 `revisionRecordIssues`도 스냅숏의 대상 타입을 **현행 정의**로 찾는다. 여기서 난 오류가 시각·핀 오류보다 먼저 반환된다. [fieldIssues](../server/cell-documents.ts) · [revisionRecordIssues](../src/core/revision.ts) |
| 3. 시각 → 핀 | 생성·수정 시각의 형식과 순서를 확인한 뒤 `typeVersion ?? 현행 판본`을 선택한다. 숫자로 된 등록 판본이 필요하다. 구형 핀이면 **제출한 모든 칸 이름이 그 판본에도 있는지** 검사한다. 이 단계에는 구형 정의의 필수성·값 종류·상태 열거값에 대한 두 번째 `validate`가 없다. [decode](../server/cell-documents.ts) |
| 4. 검토 기록 → 쓰기 | `review`가 있으면 구조·허용 크기를 검사하고 디코딩을 끝낸다. `pushDocuments`는 통과한 행을 의존 순서로 `insertDocument`에 보낸다. 기존 ID는 동일·충돌로 나뉜다. 신규 행은 검토 해시, 세액·거래 확인, 부모·참조·근거 등 적용 조건을 통과해야 D1에 기록된다. 디코딩 성공만으로는 저장이나 확정을 판정할 수 없다. [decode · insertDocument · pushDocuments](../server/cell-documents.ts) |

**복원에는 앞단 검사가 하나 더 있다.** `restoreDocuments → prepareArchiveImport`는 행에 명시된 숫자 핀, 백업에 동봉한 동일한 정의, 그 핀의 칸 이름과 `validate(고정 판본의 칸, 값)`, 참조·개정 관계를 검사한다. 이 사전검사에서 실패하면 D1에 보낸 행은 0건이다. 성공하면 의존 순서대로 위의 `decode`를 **다시** 거쳐 `insertDocument(…, restoring=true)`로 간다. 이후 거절은 행별이다. 검토가 없는 v1 거래 원본 또는 소비세 칸이 없는 구형 개정 스냅숏은 복원 전용 조건에서 기존 기록으로 보존할 수 있다. 검토 기록을 새로 만들지 않으며, 이미 검토된 원본·부모에 구형 미확인 개정을 붙이는 것도 막는다. [prepareArchiveImport](../src/core/cell-archive.ts) · [restoreDocuments · insertDocument](../server/cell-documents.ts)

| 입력 조건 | 일반 동기화에서의 첫 판정 | 서버 백업 복원에서의 차이 |
|---|---|---|
| 양 판본에서 유효한 칸·값, 알려진 v1 핀 | `decode` 수용. 일반 쓰기는 거래 확인 등 별도 조건을 적용한다. | 정확한 정의와 참조를 갖춘 구형 표본은 사전검사와 디코딩을 거쳐 기존 핀으로 복원됐다. [Phase 1 ⑤ 사례 ④](phase1-5-report.md) |
| 견적 v1에 v2 전용 칸 `소비세`를 유효한 정수로 제출 | 현행 필드 검사를 지나 구형 핀의 칸 이름 검사에서 `Invalid type version`. | 핀에 없는 칸이므로 사전검사에서 `fields / 소비세`. [거래 정의](../src/core/builtin-types.json) · [디코더](../server/cell-documents.ts) · [복원 리더](../src/core/cell-archive.ts) |
| 청구 v1의 공통 칸만 사용하고 `상태=취소`, 나머지 필드·시각은 유효, 검토 없음 | v2에는 이 상태가 있고 v1에도 칸 이름 `상태`가 있어 **디코딩 수용**. 신규 일반 쓰기는 `unconfirmed-fields`로 거절한다. | v1 상태 목록에 `취소`가 없어 사전검사에서 `fields / 상태 (status)`로 거절한다. 이 행은 코드 분기 판독이며 신규 실행 결과가 아니다. [v1 청구 정의](../schema-invoice.json) · [v2 정의](../src/core/builtin-types.json) · [저장](../server/cell-documents.ts) |
| 핀 생략 또는 `null` / 등록되지 않은 숫자 또는 문자열 | 앞선 검사가 모두 성공했을 때 전자는 현행 판본으로 디코딩되고 후자는 `Invalid type version`. | 명시된 숫자와 일치하는 동봉 정의가 필요하다. 없으면 사전검사 `schema`. [decode](../server/cell-documents.ts) · [prepareArchiveImport](../src/core/cell-archive.ts) |
| 향후 판본이 구형 칸·상태를 제거하거나 새 필수 칸을 추가하는 경우 | 구형 정의로는 유효해도 현행 `unknown / status / required`에서 먼저 거절될 수 있다. 반대로 현행이 제약을 완화하면 공통 이름만으로는 구형 제약을 복원할 수 없다. | 고정 판본 검사가 통과해도 후속 서버 `decode`에서 거절될 수 있다. 미래 타입을 실행한 결과는 **미확인**이다. [검사 순서](../server/cell-documents.ts) · [validate](../src/core/validator.ts) |

**과거 실측의 범위.** `923e370`의 Phase 1 ⑤ 사례 ④는 v1 견적(승인)·청구(발행됨)·작업지시 원본·작업지시 개정 **4건**을 IndexedDB와 격리 D1에 복원했다. 핀·시각·참조·부모·검토 출처 부재가 보존됐다. D1 재복원은 4건 모두 `skipped`, IndexedDB 재삽입은 0건이었다. 두 거래의 `usableTrade`는 거짓이고 서버 타입별 단건 조회는 `null`이었다. 이 사례에는 구형에 없는 상태값이나 현행에서 제거된 필드가 없다. [당시 보고서 사례 ④](phase1-5-report.md) · [하니스 04의 입력과 단언](../validation/test-p15.ts)

## 2. 같은 문서를 누가 어느 경로로 읽는가

**코드 확인.** 설계는 구조 검사에 저장된 핀을, 공개 권한에는 **읽는 시점의 현재 타입 버전**을 적용하도록 정했다. 아래에서 ‘셀 인증’은 요청자가 어느 셀에 들어갈 수 있는지, ‘업무 자격’은 문서가 그 연산에 쓰일 수 있는지, ‘칸 권한’은 그 주체에게 돌려줄 필드를 뜻한다. `usableTrade`는 `작성중·취소`를 제외하고 견적·청구의 핵심값이 저장된 칸별 확인값과 일치하는지 검사한다. 호출자의 신원이나 칸별 공개 권한을 인자로 받지 않는다. [DATA-DESIGN의 데이터베이스 원칙](../DATA-DESIGN.md#L868-L869) · [confirmedTrade · usableTrade](../src/core/trade-review.ts)

| 조회 경로 | 공개되는 상태·판본 | 권한 검사 유무와 범위 | 코드 근거 |
|---|---|---|---|
| 브라우저 상세·무검색 타입 보드·지도 | `getDocument / listVisibleDocuments`는 원본에 로컬에서 채택된 최신 개정(head)을 입힌다. 검토 없는 구형 거래도 목록 입력이 된다. 타입 보드는 검색어·조건이 없으면 전달된 레코드를 그대로 쓴다. | 게스트 또는 계정별 IndexedDB 선택은 **있음**. 이 읽기 함수에 세션 재인증·`usableTrade`·사용자별 칸 검사는 **없음**. 지도·보드에는 화면별 타입 선택이 적용된다. | [store](../src/core/store.ts) · [App의 visibleRecords](../src/App.tsx) · [TypeBoard](../src/components/type-board.tsx) · [layoutDocumentMap](../src/core/document-map.ts) |
| 브라우저 업무 검색·합계·후속 청구 | `writeRecord`는 대기 개정을 head·색인에 반영하지 않는다. 사용 가능한 현재 문서만 검색 색인에 넣고 자격을 잃으면 항목을 삭제한다. `searchEntries`는 같은 타입의 후속본이 참조한 이전 항목을 제외하고 결과의 금액을 합산한다. 청구의 견적 선택 및 `matchEstimate`도 `usableTrade`를 요구한다. | 상태·확인값 필터 **있음**, 검색어 없는 보드와 차이가 있다. 이 함수들에 사용자별 칸 검사는 **없음**. | [writeRecord · searchDocuments · matchEstimate](../src/core/store.ts) · [toSearchEntry · searchEntries](../src/core/document-search.ts) · [App의 estimates](../src/App.tsx) |
| MCP 타입별 업무 조회 | 지원 타입의 원본과 최신 개정 하나를 합쳐 읽는다. 개정은 차수·수정 시각·ID 내림차순으로 선택한다. 거래의 head에 검토 객체가 있으면 반환 타입 판본은 2, 그 밖에는 원본의 핀이다. `usableTrade` 실패 시 단건은 `null`, 목록에서는 제외한다. | 셀 토큰 또는 등록 플러그인의 활성 자격·도구 범위 검사 **있음**. XLSX 0.3.2의 도구는 제안·실패 기록까지다. 업무 조회가 허용된 문서는 `fields`와 기존 `review`를 반환하며 별도 현재판 칸 마스크는 **없음**. | [serveCellMcp · addTools](../server/cell-mcp.ts) · [readTypedDocuments · parseRow](../server/cell-documents.ts) · [등록 범위](phase1-2-report.md) |
| 일반 동기화 GET · D1 색인 | `pullDocuments`는 원본 전부와 원본별 최신 개정 행을 따로 돌려준다. 검토 없는 거래·취소된 문서도 대상이다. `indexDocuments`는 **저장 핀**의 정의로 문자열인 타입·상태·날짜·참조를 색인하며 `usableTrade`를 호출하지 않는다. D1 색인 행은 브라우저 검색 결과나 합계에 포함됐다는 증거가 될 수 없다. | `cellApi` 세션 → 사용자 셀 조회 **있음**. 응답에 사용된 `parseRow`는 저장된 필드와 검토 기록을 분리해 돌려주며 현재판 기준 칸별 재인가는 **없음**. | [cellApi의 GET](../server/cell-api.ts) · [pullDocuments · indexDocuments · parseRow](../server/cell-documents.ts) |
| 개정 이력 | D1 `?history=id`는 해당 원본의 저장된 **모든 개정 행**을 반환한다. 원본은 별도다. 브라우저 `listRevisionHistory`는 원본과 로컬 개정 전체를 반환하므로 서버 수락 대기 개정도 이력에 있을 수 있다. | D1 요청은 셀 세션 검사 **있음**. 로컬은 저장소 선택. 두 조회에 업무 자격·현재판 칸 마스크는 **없음**. 대기 개정이 이력에 나타나는 시점과 head·집계에 나타나는 시점이 다르다. | [cellApi](../server/cell-api.ts) · [pullRevisions](../server/cell-documents.ts) · [listRevisionHistory · writeRecord](../src/core/store.ts) · [이력 화면](../src/components/revisions.tsx) |
| 전체 문서 백업·복원 읽기 | D1 `?archive=1`은 일반 pull과 모든 개정을 ID로 합친다. 브라우저의 `createCellArchive`는 저장 타입 핀의 칸, 검토 기록, 사용된 정의와 관계를 보존한다. 초안함·플러그인 시도·교환 원장은 이 문서 백업에 포함되지 않는다. | D1은 셀 세션 검사 **있음**. 브라우저의 칸 선택은 저장판의 구조 투영이며, 현재 주체·현재판의 공개 권한을 재평가하는 검사는 **없음**. | [archive 분기](../server/cell-api.ts) · [createCellArchive](../src/core/cell-archive.ts) · [복원 화면](../src/components/cell-transfer.tsx) |
| 초안·반입 시도·셀 간 수신 검토 | XLSX 제안은 문서 확정 전에도 초안함·시도 이력에서 조회한다. 전송의 `received`는 교환 원장에 있고 수신자가 `inspect`로 검토한다. 체크포인트가 맞으면 별도의 보호된 교환 백업도 가능하다. 수신자 확정 후에 업무 문서가 생긴다. | 관리·교환 API 모두 소유자 세션 검사 **있음**. 교환은 연산 권한과 원장을 검사한다. 관리 조회와 복구 파일 생성은 업무 검색 자격을 부여하지 않는다. | [cellManagementApi](../server/cell-management-api.ts) · [exchangeApi](../server/exchange-api.ts) · [runExchangeSession](../server/exchange-session.ts) · [documentExchange](../src/core/document-exchange.ts) |
| 고정 개정 PDF·송신 미리보기 | PDF는 지원 견적 v2와 등록 스킨의 칸을 대조하고 선택본을 저장본과 재대조한다. 계정 전송의 `disclosure`는 v2의 실제 보유 칸에서 메모를 제외하고, 미리보기는 허용 범위 안에서 선택한 칸과 근거를 사용한다. | **연산별 공개 제한 있음**. PDF의 현행 타입 내 칸 존재 검사·스킨 허용 목록, 전송의 세션·공개 목록은 각각 해당 연산에 적용된다. 일반 상세·이력·백업에 같은 제한을 적용하는 공통 함수는 조사 경로에서 확인되지 않았다. | [prepareQuoteExport](../src/export/quote-export.ts) · [QuoteExport.current](../src/components/quote-export.tsx) · [disclosure](../server/exchange-session.ts) · [documentExchange.preview](../src/core/document-exchange.ts) |

**과거 실측.** 구형 견적은 D1에 복원됐지만 새 청구의 근거로 쓰면 `estimate-unconfirmed`였다. 반면 격리 두 셀의 정상 전송 견적은 사람 확인 전후에 검색·합계가 **0건·0엔 → 1건·66,000엔**, 후속 추천이 **0 → 1건**으로 바뀌었다. 전자는 이미 저장된 미확인 거래, 후자는 아직 업무 문서가 생기지 않은 수신 초안을 다룬다. [T04 구형 백업 사례](../validation/test-t04.ts) · [P0-6C 화면 실측 3번](phase0-6c-report.md)

## Stage 2 계약표와의 대조 및 남은 판단

- **행 3에 범위 어긋남이 있다.** ‘구형 미확인 거래는 업무 조회·합계에서 제외’는 MCP 타입별 조회, 브라우저 검색·합계, 후속 청구의 근거 선택에서 성립한다. 상세·무검색 보드까지 업무 조회에 포함하면 성립하지 않는다. ‘필드·판본을 검사’한다는 설명은 맞지만 일반 동기화의 구형 핀 검사는 칸 이름까지이며 백업 사전검사만 고정 판본으로 값 제약도 확인한다. [계약표 행 3](v1-stage2-contract-table.md) · [TypeBoard](../src/components/type-board.tsx) · [decode](../server/cell-documents.ts)
- **행 1·2·4·5의 확정 경계는 유지된다.** 저장된 구형 레코드를 열 수 있어도 새 확인은 생기지 않는다. 행 2·5의 ‘확정 뒤 업무 조회’에는 거래 상태·확인값이 `usableTrade`를 만족한다는 조건이 붙는다. 행 5의 ‘교환 화면에서만’은 일반 문서 화면을 기준으로 성립한다. 전용 교환 백업도 수신 상태를 보존한다. 행 4의 스킨별 공개 칸은 셀 전체의 읽기 정책으로 일반화할 수 없다. [계약표 행 1·2·4·5](v1-stage2-contract-table.md) · [업무 자격](../src/core/trade-review.ts) · [교환 백업](../server/exchange-session.ts)
- **미확인 · 구형 호환성.** 현행과 구형의 제약이 다른 모든 조합이나 실제 이전 리더의 동작을 보장하는 증거는 없다. 다음 검사 지점은 `validation/test-p15.ts` 사례 ④의 공통 필드 상태값과 개정 스냅숏이다. **제안:** 후속 격리 실측에서 같은 입력의 `decode`, 백업 사전검사, 최종 저장 결과를 각각 기록한다. [기존 하니스](../validation/test-p15.ts)
- **미확인 · 권한 변경 후 과거 값의 실제 공개 범위.** 검사한 일반 읽기 경로에서는 셀 소유권·저장소 범위까지 확인됐지만, ‘과거에 공개한 칸을 현재판에서 비공개로 바꾼’ 역할별 표본은 확인되지 않았다. 따라서 실사용자의 비인가 열람 여부는 판정할 수 없다. **제안:** 본인은 소유자용 원본 백업·이력이 현재판 공개 제한을 어떻게 따를지 명시하고, 뮤즈는 그 범위를 설계 원칙과 대조한다. 후속 실측은 동일한 문서·개정·주체에 대해 상세, 검색, MCP, 이력, 백업, 반출이 실제로 반환한 칸을 비교한다. [Stage 1 §8](v1-stage1-audit-report.md) · [데이터베이스 원칙](../DATA-DESIGN.md#L868-L869)

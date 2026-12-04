# Codec Contract 설계안

## 1. 용어 정의

**텍스트 코덱**은 지금 카타에서 문장을 읽어 타입의 칸 후보를 추출하는 함수다. 예를 들어 `ruleBasedCodec.extract(input, year)`는 작업지시의 후보를 돌려주고, 견적서·청구서는 각자의 추출 함수를 쓴다. **Codec Contract**는 어떤 입력을 읽고 어떤 후보 또는 파일을 만들 수 있는지, 그 과정에서 무엇을 잃었고 누가 확인해야 하는지를 본체와 변환기 사이에 명시하는 상위 계약이다. 텍스트 코덱은 이 계약으로 설명할 수 있는 첫 구현이다. **코어**는 타입 검사·확정·개정·저장을 소유한다. **Workspace**는 정본에서 파생한 작업 화면이며, 표 셀 편집도 코어에 변경을 제안한다. 음성 인식은 입력창에 텍스트를 전하는 입력 채널이다. [텍스트 코덱](../src/core/codec.ts) · [후보 생성과 화면 검토](../src/App.tsx) · [입력·View·플러그인의 분리](../DATA-DESIGN.md#입력view플러그인의-분리-2026-12-01-확정)

2026-12-04 검토 자료 `~/dev/arch-review-2026-12-04/05-decisions-codec-first.md` D2·D7~D9와 정밀화 3~5를 적용한다. 감사 기준은 `3a9afd0`이다. 아래 키·열거값과 실패 처리는 **새 계약 초안**이다. `kata-mcp-import` v1은 지금 지원하는 제출 계약이며, 계약 설명 자료와 실행 요청은 각각 별도 구조로 읽는다.

## 2. 등록할 때 선언하는 항목과 실행할 때 돌려줄 항목

| 표준 항목 | 필수 여부 | 필드와 검사 |
|---|---|---|
| Codec ID | 필수 | `codecId`는 구현을 식별하는 안정된 문자열이다. 스토어 릴리스라면 등록 ID와 같아야 한다. |
| Version | 필수 | `version`은 구현의 정확한 릴리스, `descriptorVersion`은 이 설명 형식의 판본이다. 외부 프로토콜을 쓰면 `transportContract:{id,version}`도 필수다. 세 버전을 독립적으로 대조한다. 범위·최신 자동 치환은 거절한다. |
| Supported Formats | 필수 | `formats.input[]`, `formats.output[]`에 매체 유형과 지원 프로필을 적는다. 파일은 확장자, 시트·양식 등 실제 지원 경계를 명시한다. MIME이나 확장자만 맞아도 내용이 프로필과 어긋나면 차단한다. |
| Supported Types | 필수 | `types[]`는 대상 타입과 정확한 버전, 입출력 방향을 지정한다. 사용자 정의 타입은 안정 키와 정의 개정을 고정한다. 현재 읽기 권한과 고정 타입의 값 해석을 모두 통과해야 한다. |
| Capabilities | 필수 | `capabilities[]`의 `read`는 건넨 입력을 해석, `write`는 사용자에게 돌려줄 출력 파일 작성, `convert`는 표현 사이의 변환이다. 후보 제출은 Permissions에서 별도 부여한다. 어느 값도 셀 DB 쓰기 권한을 뜻하지 않는다. |
| Input Schema | 필수 | `inputSchema`에 판본이 고정된 스키마 또는 로컬 명세 참조를 둔다. 필수 입력·타입·범위·형식별 위치, 사람 제공 값과 파일 관측값을 구분한다. 변경 제안에는 대상 문서와 기준 개정이 조건부 필수다. 반출에는 허용 필드 복사본·대상 타입·스킨 버전이 필수다. |
| Output Schema | 필수 | `outputSchema`에 성공·실패 중 하나만 허용하는 정의를 고정한다. 입력 변환 성공은 타입·필드 후보와 증거, 반출 성공은 파일·MIME·사용 판본, 실패는 실패 지점·사유·시도 식별자를 돌려준다. 실패 결과에서 후보 승격 또는 파일 공개로 진행할 수 없다. |
| Validation | 필수 | `validation[]`에 사전 형식 검사, 코어 타입·거래·참조 검사, 결과 검사를 적용 순서와 차단 사유별로 선언한다. 구현 자체의 성공 표시는 본체의 재검사를 대체하지 않는다. |
| Loss Report | 필수 | 선언 `lossPolicy`에 검사 범위와 미지원 기능을 적고, 실행 결과의 `lossReport`에 §5의 점검 범위와 손실을 남긴다. 기존 v1 호환 자료에는 조사하지 못한 범위를 명시한다. |
| Provenance | 필수 | `provenance`는 실행·입력과 결과 칸의 연결 규약이다. 시도 ID, 구현 버전, 원본 식별자·버전, 위치, 관측 주체·시각을 고정한다. 파일은 SHA-256, 개정은 문서·개정 ID, 계산은 입력 근거를 사용한다. 재시도에는 최초 실패 ID를 조건부로 연결한다. |
| Permissions | 필수 | `permissions`에 읽을 복사본, 허용 도구·출력, 필요한 외부 연결을 열거한다. 기본은 빈 권한이다. 등록·활성화·실행에서 권한 확대를 거절한다. 외부 연결은 사용자 계정에서 명시적으로 허용한 플러그인 연결에 한한다. |

실행 결과의 공통 식별 묶음은 `attemptId`, `codecId`, `version`, 고정된 타입·버전, `outcome`, `provenance`, `lossReport`다. `outcome`은 `proposal`·`artifact`·`failure` 중 하나다. 필수 메타데이터를 얻지 못한 실패는 해당 이유와 미확인 범위를 남긴다. 재전송은 동일 시도 ID·내용으로 한 번만 적용하고, 바이트·구현·후보가 바뀌면 새 시도로 기록한다. [스토어의 정확 버전 검사](../src/core/plugin-store.ts) · [출처·개정 원칙](../DATA-DESIGN.md#데이터베이스-원칙-2026-12-01-확정)

## 3. 현행 경로 대응

| 현행 자산 | 입력 → 결과와 계약상 자리 | 이미 강제하는 것 / 추가 설계 |
|---|---|---|
| 텍스트 코덱 | 문장·기준 연도 → 칸 후보. 프로세스 내부 `read, convert`. | `src/core/codec.ts:ruleBasedCodec.extract`, `estimate-codec.ts`, `invoice-codec.ts`가 추출하고 App이 검토용 초안을 만든다. 표준 ID·판본, 원문 구간별 미해석·부정·양태 보고는 추가 설계다. |
| XLSX 0.3.2 | 사용자가 지정한 파일 복사본 → 견적 후보 또는 변환 실패. 외부 실행 후 `kata-mcp-import` v1으로 제출. | 셀 위치·해시·실패/재시도 계보와 제한된 플러그인 자격이 있다. 전체 통합문서의 손실 조사는 미확인이다. §3.1에 기존 계약을 보존하는 어댑터를 제안한다. |
| 반출 렌더러 | 확정 개정의 허용 필드 복사본 + 검사한 대상 스킨 → 파일. `read, convert, write`. | 기존 계약에 입력 버전, 자리표시자, 출력·실패 경계가 있다. `kind:"export-renderer"`의 실행·활성화는 계획 단계다. 산출물의 잘림·미대입을 결과 검증과 Loss Report에 연결한다. [반출 계약 §1~5](export-renderer-contract.md) |
| MCP propose | 에이전트가 제출한 타입 후보 → 검토용 초안 ID. 여러 코덱이 쓸 수 있는 제출 경로다. | `cell-mcp.ts:addTools`가 타입별 validate/read/propose를 자격별로 제한한다. 일반 에이전트와 등록 플러그인의 자격·가능 도구가 다르다. 공통 전송 경로를 발신 코덱이나 독립 관측 원천으로 계수하지 않는다. [MCP 처리](../server/cell-mcp.ts) |

### 3.1 완성형 선언 예시 · XLSX 견적 가져오기 0.3.2

아래는 **어댑터가 읽는 설명 객체**다. `descriptorVersion:1`은 제안하는 설명 형식의 첫 판본이다. 기존 매니페스트와 MCP 본문은 기존 키 집합을 유지한다. 대입한 릴리스 해시는 스토어의 검토 배포본 식별값이며 입력 엑셀의 해시와 별개다. [0.3.2 카탈로그](../src/core/plugin-store.ts) · [기술 재리뷰 B1~B7](prelaunch-t05-rereview4.md)

```json
{
  "descriptorVersion": 1,
  "codecId": "kata-plugin-xlsx",
  "version": "0.3.2",
  "releaseHash": "b0e6d6e7cfc9d8f1e936a336f7864796cd80918f74ec302adea7ccd12fc00f74",
  "transportContract": {"id": "kata-mcp-import", "version": 1},
  "formats": {
    "input": [{"mediaType": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "extensions": [".xlsx"], "profile": "활성 시트의 지정 일본어 견적 양식"}],
    "output": [{"mediaType": "application/json", "profile": "T04 tool/arguments"}]
  },
  "types": [{"typeName": "견적서", "typeVersion": 2, "direction": "output"}],
  "capabilities": ["read", "convert"],
  "inputSchema": {
    "required": ["workbookCopy", "건명", "담당", "유효기한", "상태"],
    "workbookCopy": "로컬 파일. 거래처·품목 행·소계·소비세·합계의 관측 위치 필요",
    "operatorFields": "건명·담당·유효기한·상태는 사람이 제공. 타입은 견적서 v2로 검사"
  },
  "outputSchema": {
    "proposal": {"tool": "estimate_propose", "input": "plugin", "required": ["fields", "candidate.evidence", "candidate.conversion"]},
    "failure": {"tool": "record_import_failure", "required": ["id", "file", "hash", "converter", "version", "stage", "reason"], "optional": ["firstFailure"]}
  },
  "validation": ["지원 양식과 품목 범위", "빈 셀·수식 캐시·숫자 타입", "정수 엔·행/소계/합계 산술", "본체 타입·참조·칸별 파일 근거", "소계·합계 독립 근거 및 사람 확인"],
  "lossPolicy": {"source": "legacy-adapter", "checked": ["지원 표의 위치·값·산술과 보고된 실패"], "unassessed": ["수식 자체의 보존", "병합 영역 전체", "시각 서식", "이미지와 다른 시트의 의미"]},
  "provenance": {"required": ["attempt", "file", "hash", "converter", "version", "locations", "evidence"], "rootFailure": "firstFailure", "positions": "시트명과 셀 또는 범위", "fileIdentity": "제출 CLI의 논리 파일 ID와 원본 바이트 SHA-256"},
  "permissions": {"read": ["사용자가 준 XLSX 복사본"], "tools": ["estimate_propose", "record_import_failure"], "cellDirectWrite": false, "confirm": false, "requiredConnections": []}
}
```

**기존 정상 표본에 대입.** `見積書!B2`의 거래처, `B6:D10`의 품목 5행, `E11:E13`의 60,000·6,000·66,000엔이 19칸의 근거에 대응한다. v1의 실제 본문은 `{tool, arguments}`이며 성공 시 `arguments.input="plugin"`, `fields`, `candidate.evidence`, `candidate.conversion`을 보낸다. CLI는 경로를 논리 파일 ID로 바꾸고 파일 근거의 원천 표시도 맞춘다. 등록 자격에서 지원 계약을 찾으므로 본문에 계약 이름을 추가하지 않는다. 초안에 파일 근거 하나만 있으면 소계·합계의 확정이 막힌다. 사람의 독립 대조 후 견적이 확정되면 청구는 본체에서 작성한다. 이 표본의 계약상 손실 판정은 ‘19개 값 대조 완료, 시각·수식 표현은 미조사’다. 누락된 이미지 수, 원본 해시·시각 등 보고서에 없는 관측값은 미확인이다. [실제 19칸·66,000엔 화면 기록](prelaunch-t05-screenflow-report.md) · [제출 CLI](../scripts/submit-plugin-result.mjs)

**실패 표본에 대입.** 캐시 없는 합계나 소수 엔이면 초안 0건, 실패 위치·사유를 보낸다. 읽을 수 없는 파일에 대한 64자리 0은 기존 도구의 실패 표지로만 해석한다. 변경 후 재처리는 새 시도 ID를 만들며 같은 셀·파일 ID·제출 자격의 첫 실패와 연결한다. [재리뷰 B2~B6](prelaunch-t05-rereview4.md) · [실패 연결 검사](../server/cell-drafts.ts)

## 4. 변경 제안과 직접 쓰기 권한의 경계

| 시점 | 수행 주체와 현행 근거 | 중단·저장 효과 |
|---|---|---|
| 1. 산출·수신 자격 | 코덱은 복사본에서 후보·증거를 돌려준다. `cell-plugins.ts:authenticatePlugin/readPluginScope`와 `cell-mcp.ts:serveCellMcp/addTools`가 셀·등록·버전을 검사하고 같은 허용 목록을 도구 나열과 실제 호출 양쪽에 적용한다. | 플러그인 자격은 견적 제안·실패 기록만 가능하다. 실제 DB 핸들은 서버 내부에서만 사용한다. 등록 해시는 검토한 릴리스를 식별한다. 외부에서 실제 실행한 바이너리의 동일성은 이 자격 검사로 증명할 수 없다. |
| 2. 입구 검사·초안 | `addTools`가 `fieldIssues/referenceIssues`, `parseCandidate`로 필드·참조·변환 증거를 먼저 검사한다. `proposeDraft`가 `drafts/import_attempts`에 기록하며 같은 쓰기 배치의 `pluginWriteGuard`가 활성 자격을 재확인한다. | 실패는 구조화된 오류 또는 변환 실패 기록으로 끝난다. 정상 수락 응답은 초안 ID다. 미확정값 소비는 검토·미리보기에 한정한다. |
| 3. 초안 검사·사람 확인 | 본체가 원본 관측값·위치·후보, 독립 근거와 손실을 보여준다. `cell-management-api.ts:cellManagementApi('drafts')`의 변경 요청은 Origin·사용자 세션·셀을 검사한다. `confirmDraft`가 초안 판본, 선택한 칸, 추가 증거를 읽고 `buildReview/confirmedTrade`로 확인 가능 여부를 다시 검사한다. 손실 표시는 §5의 추가 설계다. | 판본 만료·근거 부족·독립 근거 충돌이면 초안 유지. 제안 주체와 확정 주체·시각을 구분해 해당 값에 결부한다. |
| 4. 확정·재조회 | 서버 `cell-drafts.ts:confirmDraft → cell-documents.ts:insertDocument`가 남아 있는 동일 초안을 조건으로 문서와 파생 기록을 저장한다. 같은 내용의 확인 재전송은 재사용하고 충돌은 차단한다. | 사람이 검수한 버전만 확정한다. 체크포인트는 초안·확정 동시 잔존 0건, 중복 확정 0건, 권한 없는 확정 0건이다. |

로컬 채팅은 App의 `DraftMessage`가 검토 상태이며 확인 처리 `saveDraft → store.ts:saveDocument`가 IndexedDB에 저장한다. 모든 입력이 D1의 `drafts`를 경유한다고 가정하면 게스트 경로가 빠진다. 내장 추출 함수에는 DB 핸들이 없는 호출 규약이 있지만 동일 앱 코드에 대한 프로세스 격리는 없다. 외부 코덱 실행은 본체 밖에 두고 권한 있는 세션·DB 바인딩을 전달하지 않는다. [게스트 저장](../src/core/store.ts) · [서버의 확정과 저장](../server/cell-documents.ts) · [권한 있는 확인 진입점](../server/cell-management-api.ts)

**기존 문서의 편집 제안.** 새 계약에서 `baseDocumentId`, `baseRevisionId`, 변경 칸·이전값·후보값과 근거를 요구한다. D2의 표형 View에서 셀을 고치면 차이를 먼저 보여준다. 사용자가 확인한 기준 개정이 바뀌면 자동 덮어쓰기를 멈추고 차이와 충돌을 다시 확인한다. 코어가 판본과 참조를 검사하고 부모를 가진 개정을 추가한다. 현재 MCP propose는 새 초안 제안 경로다. 일반 변경 제안의 전송 형식과 초안 승격에서 개정 쓰기로 잇는 어댑터는 후속 구현이다. [개정·변경 제안 결정](../DATA-DESIGN.md#문서-편집--git식-개정-모델-2026-11-24-본인-확정)

## 5. Loss Report와 확인 화면

손실은 ‘어떤 표현을 읽거나 내보낼 때, 어떤 위치의 정보가 어느 대상 칸에서 사라지거나 달라졌는가’로 기록한다. 검사 성공과 별도로 **조사 범위**를 명시해야 일부만 추출한 파일을 무손실로 오인하지 않는다.

| 분류값 | 기록할 관측 | 기본 처리 제안 |
|---|---|---|
| `formula` | 식·참조가 사라지고 캐시 값만 남음, 캐시 부재, 계산값 불일치 | 값만 보존한 경우 식의 손실 표시. 필수 금액의 값 부재·충돌은 차단 |
| `merged-cell` | 병합 범위, 앵커, 라벨과 품목 간 대응 모호 | 대응이 유일하면 영향 표시, 필수 칸의 대응이 모호하면 보류 |
| `formatting` | 숫자 표시 단위·선행 0·취소선·색·서식의 소실 | 단순 장식은 안내. 통화·상태·식별자 해석이 달라지면 보류 |
| `image` | 그림·인영·도면·삽입 객체의 위치와 읽지 못한 내용 | 장식 누락은 안내. 유일한 승인 증빙이나 값이 이미지에 있으면 차단 |
| `unmapped` / `semantic` | 미지원 시트·열·문단, 추출에서 빠진 부정·조건·양태 | 영향 범위와 확인 질문을 남기고 핵심 조건의 누락은 보류 |
| `layout` | PDF 미리보기의 잘림·숨겨진 핵심 칸·미대입 자리표시자 | 해당 파일을 공개하지 않고 스킨·입력 수정 후 재실행 |

실행별 필수 기록은 `{attemptId, coverage:{checked,unassessed}, entries:[]}`다. 항목은 `{kind, sourcePosition, targetField, effect, severity, action}`을 갖는다. `sourcePosition`은 시트·셀 범위, 문장 범위 또는 출력 페이지와 자리표시자다. 칸 대응이 없는 항목은 `targetField:null`, 위치를 특정할 수 없으면 문서 단위 범위와 그 사유를 쓴다. 관측 불가능한 영역은 `unassessed`에만 넣고 추측한 손실 건수를 만들지 않는다. 다음은 설계용 예시다.

```json
{
  "attemptId": "example-run-1",
  "coverage": {"checked": ["활성 시트의 합계 수식과 캐시"], "unassessed": ["이미지"]},
  "entries": [{
    "kind": "formula", "sourcePosition": "見積書!E13", "targetField": "합계",
    "effect": "합계 수식의 캐시가 비어 관측 금액을 읽을 수 없음",
    "severity": "block", "action": "재계산한 파일을 새 시도로 제출"
  }]
}
```

`info`는 원본 위치와 남은 값을 보여준다. `review`는 해당 칸을 미확인으로 두고 원본 대조·추가 근거를 받아 재검사한다. `block`은 필수값·승인·참조 검사 실패로, 확인 버튼만으로 해제할 수 없다. 초안 생성 전의 실패는 실패 목록에 표시한다. 성공 초안의 확인 화면에는 **원본 위치·관측값 → 후보값 → 손실·영향 → 필요한 조치**를 한 행에 놓고, 조사하지 않은 범위를 요약한다. 필수 칸에 영향이 있을 수 있는 미조사 범위는 재검토 대상으로 둔다. 빈 `entries`만으로 무손실을 선언할 수 없다. 다른 칸의 장식 손실은 거래 금액의 독립 근거 수를 바꾸지 않는다.

확인 판본에 보고서의 내용 식별값을 포함하고 확인자·시각·처분을 출처와 연결해 재조회한다. 재처리로 손실이나 후보가 바뀌면 이전 확인을 재사용하지 않는다. 원본 파일은 제공자 기기에 두고 본체에는 필요한 위치·후보·진단만 보관한다. 현재 `parseCandidate`와 `validConversion`은 기존 키만 받으므로 **v1의 candidate나 conversion에 lossReport를 끼워 넣을 수 없다**. 전환안은 등록 판본에 매인 호환 어댑터가 기존 성공·실패를 읽고 별도 검토 메타데이터를 만들도록 하는 것이다. 과거 기록은 ‘범위 미확인’으로 읽는다. 보고서 전송·보존·확인 판본 연계를 지원하는 계약을 양쪽에서 합의하기 전에는 해당 릴리스의 완전 지원을 표시하지 않는다. [기존 후보 검사](../server/cell-drafts.ts) · [변환 기록의 허용 키](../src/core/trade-review.ts)

## 6. 충돌과 미결

| 기존 결정 또는 구현과 만나는 지점 | 검토 결론과 남은 결정 |
|---|---|
| DATA-DESIGN의 파생 View·입력 분리와 D2의 표 편집 | 표에서 바뀐 칸은 제안이다. 정본은 사람 확인 뒤 코어가 만든 개정이다. 원본 .xlsx 임베드 편집은 D5에 따라 보류한다. 폰에서는 전체 화면 레이어가 기준이며 Dockview 데스크톱·태블릿 PoC의 팝아웃 호환성·레이아웃 저장 위치는 미결이다. |
| 본체 밖 복사본·승인된 반출과 D6 인프라 확장 | 현 반출 계약은 기기 로컬에서 실행한다. 원격 PDF 처리에는 데이터 이동과 권한에 대한 별도 결정이 필요하다. 유료 Containers 도입은 보류한다. 메일 렌더러는 초안까지 만들고 사람의 발송 동작을 분리한다. |
| 플러그인 스토어 v1의 고정 키와 D7 필수 Loss Report | 설명 자료와 전송 버전을 분리한다. 확장 버전의 ID·직렬화·호환 협상·구형 입력의 보관 위치는 미결이다. 미지원 버전은 활성화하지 않는다. |
| 문서 라이브러리의 구조 배포와 스킨 실행 | 타입·체인·스킨 팩은 선언 데이터다. 스킨은 팩에서 검사하고 실행 권한은 스토어 렌더러에만 부여한다. 스킨·문서의 고정 타입 버전, 실행 시점 권한, 자리표시자를 함께 대조한다. [라이브러리 반입 설계](document-library-design.md) |
| 손실 기록·원본 최소 보존과 과거 개정 | 옛 문서에 출처나 무손실 판정을 소급하지 않는다. 원본 소재를 드러낼 수 있는 위치 정보의 표시 권한·보존 기간, 포맷별 필수 조사 범위, 렌더러 결과 크기·시간 한도는 미결이다. |

검토 후 구현할 때는 기존 0.3.2 정상·실패·재처리 사례의 판정 변화 0건, 권한 밖 확인·DB 쓰기 0건, 손실 변경 뒤 오래된 확인 수락 0건을 대조한다. 새 규격은 수식·병합·서식·이미지 각 1건 이상과 미조사 1건을 넣어 표시·보류·차단을 확인한다. 이는 계약 수락 기준이며 이번 문서에서 수행한 실행 결과는 없다.

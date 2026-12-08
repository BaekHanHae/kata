# Phase 2 ② v2 계약과 판본 협상

`p2-2`의 시작점은 `a1c2699`다. 기준 회귀는 `main` 병합 후 78/78이다. Sol medium과 Node 22.23.5로 실행했다. [계획 ②](plan-phase2-codec-ecosystem.md) · [① 등록 대조표](phase2-1-report.md)

## 계약과 선택 규칙

| 항목 | 고정한 규칙 |
|---|---|
| 기존 제출 | `kata-mcp-import@1`은 기존 MCP URL, 도구와 JSON-RPC 인자를 사용한다. v1 선택 후 클라이언트는 기존 요청 바이트를 기존 입구로 보낸다. |
| 새 제출 계약 | `kata-mcp-codec-result@2`는 MCP의 같은 URL에서 `Kata-Codec-Negotiation: 1`로 선택한다. JSON-RPC 2.0을 UTF-8 JSON으로 전송한다. 이 모드에서 제공하는 도구는 `negotiate_codec_submission`과 `validate_codec_result_v2`다. |
| 양쪽 판본 | 제안의 `supports`는 코덱 ID·구현 버전·릴리스 SHA-256·설명 판본 1·전송 ID/판본·연산·방향·정확한 내장 타입을 함께 지정한다. 렌더링은 스킨과 MIME도 일치해야 한다. 서버는 활성 자격과 셀 타입을 다시 확인한 뒤 등록과 일치하는 조합만 제시한다. |
| 동률과 재조회 | 같은 조합에서 공통 v2가 있으면 배열 순서와 관계없이 우선한다. `requiresLossReport`가 거짓일 때 공통 v1을 선택할 수 있다. 서로 다른 조합이 동시에 맞으면 `ambiguous-offer`로 거절한다. 같은 제안을 다시 조회하면 현재 자격에 따른 선택을 반환한다. 검증 호출 때도 다시 협상하며, 제출한 `selection`이 현재 선택과 달라지면 거절한다. |
| 결과와 보고서 | v2 인자는 `offer`, `selection`, `reportVersion: 1`, `result`다. 기존 정본 검사기가 제안·파일·실패 중 하나와 시도별 보고서를 검증한다. `v2:<UUID>`로 시도를 식별하고, 보고서 ID는 정확히 일치해야 한다. 셀 간 전송은 독립 계약 `kata-document-transfer@1`을 사용한다. |

서버의 v2 검증 허용 범위는 정확한 XLSX 0.3.2 등록의 견적서 v2 생성 제안과 실패다. 기존 출시 바이너리가 v2를 구현한다는 의미의 등록은 미확인이다. 파일 결과는 별도 스킨·MIME·릴리스 해시를 고정한 합성 렌더러 자격으로 같은 MCP 처리기에서 검증했다. 기존 XLSX 자격이 그 파일 표본을 제출하면 협상에서 거절한다. 결과 왕복은 검증 응답까지다. 보고서 영속화·사람 확인·실제 파일 공개는 ③의 실측 범위다. [서버 입구](../server/cell-mcp.ts) · [협상과 검증](../src/core/codec-submission.ts)

## 협상 표본과 저장 결과

격리 SQLite 셀에서 제품 HTTP 핸들러와 MCP SDK를 실행했다. 파일 표본은 렌더러 자격을 별도로 제공한 격리 SDK 서버에서 왕복했다. 정상 v2 요청 원문은 UTF-8 JSON Lines 세 행으로 고정했다. 각 행을 독립 요청으로 전송했으며 순서는 제안·실패·PDF다. 파일 SHA-256은 `4c33ac9751d0d5e57d7bd49d38cd977109e5914a72ea5bc4ed18d69848d41864`다. [고정 바이트 표본](../validation/fixtures/p22-codec-v2.jsonl) · [검증 하니스](../validation/test-p22.ts)

| 시험 | 단계·판정·사유 | 저장 결과 |
|---|---|---|
| v1 전용끼리 및 양방향 v1·이중 지원 | 공통 v1 선택. 보고서 필수이면 협상에서 `loss-report-required`. 같은 v1 실패 요청 재전송은 기존 ID를 반환하고 도구 2개가 유지됐다. | 기존 v1 실패 시도 1건을 재사용. 해당 거절로 생긴 시도·초안·확정은 각 0건. |
| v2 전용 허용 및 복수 공통 판본 | 제안·실패·고정 PDF가 선택과 보고서를 포함해 3/3 왕복. 양쪽 이중 지원에서는 v2를 재현했다. 보고서 ID 불일치와 혼합 결과는 결과 검사에서 `invalid-codec-result`로 거절하고 각각 `/lossReport/attemptId`, `/failure`를 반환했다. | v2의 시도·초안·확정·공개 파일 각 0건. |
| 불일치와 철회 | v1/v2, 구현 버전·해시·타입·렌더링 조합 불일치를 양방향 `no-common-registration`으로 차단. 설명 판본 위반은 `invalid-offer`, 선택 변조는 `selection-mismatch`, 스킨 불일치는 `result-outside-registration`, 철회 후 제품 호출은 HTTP 401. 지원되지 않는 매니페스트 판본은 등록 단계에서 거절됐다. | 신규 활성화와 시도·초안·확정 각 0건. 철회 후 활성 등록 0건. |
| v2 실패 후 같은 시도로 v1 재제출 | 잘못된 보고서로 v2 검증을 실패시킨 뒤, 보고서를 제거한 같은 ID의 v1 실패·제안은 기존 입구에서 모두 MCP 오류 `-32602`로 거절됐다. 별도 셀의 대조군은 적격한 v1 ID의 제안을 수락했다. | 기존 실험 셀의 신규 시도·초안·확정 각 0건. 새 ID로 제출한 독립 v1 작업은 기존 규칙으로 처리한다. |

## 회귀와 인계

| 게이트 | 결과 |
|---|---|
| 협상 시험 및 바이트 대조 | **PASS** 협상 시험 3/3. ①의 v1 원문·도구·응답·저장 비교 파일과 이번 재생 파일이 바이트 일치했다. SHA-256은 `205d4a1bafab63207033b85dc700f7c5d591c8f5f184257de1a5df8d0d62f9ef`다. |
| v1 추가 키 거절 | **PASS** 기존 매니페스트, 두 도구 인자, `candidate.lossReport`와 `conversion.lossReport` 5/5 거절, 그 요청들로 생성된 초안 0건. |
| 기존 성공·거절 및 활성화 | **PASS** 설명되지 않은 변화 0건, 미지원 조합의 신규 활성화 0건. |
| 공통 회귀와 빌드 | **PASS** `npm test` 78/78, Phase 1 ④ 9/9, ⑤ 4/4, 신규 ② 3/3, `npm run build` 종료 0. Vite 청크 크기 경고가 남았다. |
| 제품 실행과 운영 | **NOT_VERIFIED** 운영 자격과 실제 v2 구현 바이너리의 왕복, 보고서 저장과 사람 확인, 운영 PDF 공개는 후속 검증 대상이다. |

별도 하니스는 `TSX_TSCONFIG_PATH=tsconfig.app.json node --disable-warning=ExperimentalWarning --import tsx --test validation/test-p14.ts validation/test-p15.ts validation/test-p22.ts`로 실행했다. ③에는 고정 표본·선택 재조회·거절 사유를 인계한다.

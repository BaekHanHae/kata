# Phase 0 실행 6C · 브라우저 실측

기준 `f7adaf2` · 2026-12-04 · **⑦ 첫 실증 범위 통과(6/6)**. 후보 빌드를 루프백에서 제공했다. 임시 Miniflare D1의 계정 DB와 셀 DB에 격리 계정 두 개와 시험 견적 한 건을 준비했다. 브라우저의 실제 로그인 폼을 사용했고, 두 루프백 호스트로 쿠키를 분리했다. 로그인 이후 발급·봉인·반입·확정·영수증은 제품 화면에서 조작했다. [P0-6B 판정](phase0-6b-report.md)

| 항목·판정 | 조작 및 기대 | 실제 | 전후 화면 |
|---|---|---|---|
| 1. 파일 선택·저장 · 통과 | 송신 화면에서 공개 칸을 검토·승인해 봉인하고, 수신 화면의 파일 입력으로 그 파일을 선택·반입한다. 올바른 봉투가 초안으로 들어와야 한다. | 브라우저 다운로드 파일의 헤더는 `kata-document-transfer` v1, 암호화 프로필은 `P256-ES256-ECDH-HKDF-SHA256-A256GCM-v1`이었다. 그대로 선택해 반입한 결과 초대는 `consumed`, 견적은 `received`가 됐다. 따라서 제품의 헤더·암호화·서명·해시 검사도 통과했다. | [송신 저장 직전](evidence/phase0-6c/download-before.png) · [수신 선택 후·반입 전](evidence/phase0-6c/receive-before.png) · [반입 후](evidence/phase0-6c/receive-after.png) |
| 2. QR 표시 · 통과 | 초대를 발급하고 QR을 표시한 뒤 그림을 별도 디코더로 읽는다. | 브라우저가 표시한 PNG를 jsQR 1.4.0으로 디코딩한 문자열은 화면 발급 코드와 정확히 일치했다. | [표시 전](evidence/phase0-6c/qr-before.png) · [표시 후](evidence/phase0-6c/qr-after.png) · [디코딩 입력 원본](evidence/phase0-6c/qr.png) |
| 3. 집계·후속 화면 · 통과 | 수신 직후 및 사람이 확정한 후, 같은 검색 집계와 열린 청구 초안의 견적 후보를 비교한다. | 집계는 **0건·¥0 → 1건·¥66,000**이었다. 후속 청구는 저장된 견적 없음에서 **후보 1건**으로 바뀌었고 해당 버튼을 선택했다. 후보 라벨은 이 화면의 기존 표시인 품목 소계 ¥60,000을 보여준다. | [집계 전](evidence/phase0-6c/aggregate-before.png) · [집계 후](evidence/phase0-6c/aggregate-after.png) · [후속 전](evidence/phase0-6c/follow-before.png) · [후속 후](evidence/phase0-6c/follow-after.png) |
| 4. 출처 화면 · 통과 | 양쪽에서 출처 상세를 펼쳐 원 확정자와 개정 판본, 수신 확인자·판본·로컬 ID를 본다. | 발신에서 원 확정자의 교환용 식별자, 원 개정 식별값, 승인 판본과 로컬 `base`가 조회됐다. 수신에서 같은 원본과 별도 로컬 문서 ID, 수신 확인자와 확인 판본을 조회했다. 표시 수정 후 양쪽 상세를 다시 열어 가로 넘침 0건을 확인했다. | [발신 상세 열기 전](evidence/phase0-6c/download-before.png) · [발신 상세](evidence/phase0-6c/sender-origin.png) · [수신 확정 전](evidence/phase0-6c/confirm-before.png) · [수신 상세](evidence/phase0-6c/receiver-origin-after.png) |
| 5. HTTP 쿠키 세션 왕복 · 통과 | 격리 계정으로 로그인해 키 등록 → 초대 발급 → 파일 반입 → 사람 확정, 이어서 확정 영수증을 발신 쪽에 반입한다. | 로컬 HTTP 서버에서 키 등록·초대·반입·확정·영수증 요청이 쿠키를 포함해 각각 200을 반환했다. 수신자가 독립 관측 장부를 대조하고 확인한 뒤 발신 화면이 영수증 반입을 통해 `confirmed`로 바뀌었다. | [발신 키 발급 전](evidence/phase0-6c/p1-key-before.png) · [발신 발급 후](evidence/phase0-6c/p1-key-after.png) · [수신 키 발급 전](evidence/phase0-6c/p2-key-before.png) · [수신 발급 후](evidence/phase0-6c/p2-key-after.png) · [영수증 왕복 후](evidence/phase0-6c/receipt-return.png) |
| 6. 실제 다운로드 동작 · 통과 | 저장 버튼을 누르기 전에 브라우저 다운로드 이벤트를 대기하고, 내려받은 파일을 디스크에 보존한다. | 브라우저가 제안한 이름은 `document.kata-transfer`, 크기는 **8,696바이트**였다. SHA-256은 `f856cb96b5c26bb22fc6bc8b85a2709b634780974402d8ffdd48e8dd680c713c`이다. 이 파일이 1번 반입의 입력이었다. | [버튼 조작 전](evidence/phase0-6c/download-before.png) · [다운로드 이벤트 완료 후](evidence/phase0-6c/download-after.png) · [동일 파일의 수신 화면](evidence/phase0-6c/receive-after.png) |

## 실패·수정과 재검증

- 최초 출처 화면에서 폭이 좁은 설정 패널 오른쪽으로 원 확정자와 판본의 긴 문자열이 잘렸다. 셀 간 전송 영역에만 줄바꿈을 적용했다. 수정 빌드를 두 로그인 세션에서 다시 열고 발신·수신 상세의 내용 너비가 표시 너비 이내임을 확인했다. 기존 회귀 **30/30**과 빌드를 재실행해 통과했다. Vite 청크 크기 경고는 남아 있다. [발신 최초 화면](evidence/phase0-6c/sender-origin-clipped.png) · [수신 최초 화면](evidence/phase0-6c/receiver-origin-clipped.png)
- macOS Vision은 ANE 모델 로드 오류를 냈고 Core Image에서는 QR을 검출하지 못했다. 동일한 브라우저 PNG를 별도 로컬 jsQR 디코더로 읽어 발급 코드와 대조했다.

WKWebView 다운로드, 실제 카타 계정·운영 셀 접근, 운영 배포는 미측정이다. 견적 반입·확정과 영수증 반환이 이번 쿠키 왕복의 범위다. 역방향 청구 문서 전송은 기존 P0-6 회귀에 포함된다. [P0-6 격리 왕복](phase0-6-report.md)

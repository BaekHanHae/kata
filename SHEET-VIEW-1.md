# SHEET-VIEW-1 — 카타(KATA) View 실구현 (React + Vite)

목적: 미리보기로 확정한 카타 View를 실제 React 앱으로 구현한다.
기준 문서는 이 저장소의 `BRAND.md`(로고·색상·폰트·아이콘·버전표)와
`DATA-DESIGN.md`이며, 화면 기준은 Muse 쪽에서 검증 완료한 미리보기
(kata-view)와 동일해야 한다. 배포는 이 시트의 범위가 아니다(별도 지시).

## 0. 필수 선행 단계

1. Node 22.23.5 사용 (nvm). `node -v`로 확인하고 다르면 중단·보고.
2. **Modern Web Guidance 1.0 설치 (필수, 건너뛰지 말 것)**
   ```
   DISABLE_TELEMETRY=1 npx modern-web-guidance@latest install
   ```
   텔레메트리는 반드시 끈다. 이후 모든 웹 구현에서 이 가이드를 적용하고,
   적용한 가이드 ID를 최종 보고에 적는다.
3. 버전은 `BRAND.md` 버전 고정표 그대로. `package.json`에 `^` 없이 정확한
   버전으로 적고 `package-lock.json`을 커밋한다. 임의 업그레이드 금지.

## 1. 스택

- React 19.3.1 + Vite 8.3.8 + TypeScript 5.9.3 (Next.js 금지)
- Tailwind CSS 4.3.5 + shadcn/ui (CLI 4.23.0으로 init, 컴포넌트는 소스 복사)
- lucide-react 1.77.0 (아이콘은 전부 이것만. 다른 세트 혼용 금지)
- 폰트: Pretendard 1.3.9 woff2 **셀프 호스팅** (CDN 금지). 폰트 파일 옆에
  OFL 라이선스 파일을 함께 둔다. 폴백 Noto Sans JP, 데이터 표기는
  JetBrains Mono.

## 2. 구현 범위

1. **index 로그인 화면**: 영문 워드마크 「KATA」 + 태그라인
   「CONCISE. FAST. ACCURATE.」, 6자리 PIN 입력. 6자리가 차면 입장 버튼
   활성화. 정답 PIN·서버 검사 없음 (테스트용 관문 — 본인 확정 사항.
   임의로 인증을 추가하지 말 것).
2. **메인 화면**: 좌측 햄버거 사이드바(새 문서, 문서 타입 4종, 최근 문서,
   하단 설정) + 우측 채팅. 하단 입력창은 좌 `+`, 우 마이크·위쪽 화살표
   전송. Enter=전송, Shift+Enter=줄바꿈, 자동 높이 조절.
3. **문서 카드**: 채팅에 작업지시·견적서·청구서를 던지면 필드가 채워진
   문서 카드로 변환. 「문서로 보기 ↔ 데이터로 보기」 토글. 계산값(합계
   등)은 저장하지 않고 계산해서 표시하고 「계산」 배지를 붙인다.
   필수 칸이 빠지면 칩으로 되묻고, 선택하면 카드가 완성된다.
   예시 데이터는 `DATA-DESIGN.md`의 실제 예시(작업지시 "로그인 실패 코드
   표시", 카페 모모 견적서 합계 ¥220,000, 청구서)를 그대로 쓴다.
4. **아이콘 대응** (lucide-react 이름): 작업지시=ClipboardList,
   견적서=Calculator, 청구서=Receipt, 결재=Stamp, 검사 통과=FileCheck,
   되묻기=MessageCircleQuestion, 문서로 보기=FileText, 데이터로 보기=Braces,
   그 외 Menu, Plus, ArrowUp, Mic, Search, Link, ArrowLeft, Settings.
5. **설정 (Settings)**: 언어 English(기본)/한국어/日本語 전환 — 바뀌는
   것은 UI 표시 문구만, 문서 내용 데이터는 그대로. 테마 Light/System/Dark
   전환 (다크 필수). 언어·테마 선택은 localStorage에 저장한다.
6. **색상**: `BRAND.md` 기준 색상을 shadcn 토큰에 대입. 상태색 의미 고정
   (통과=Pass 초록, 되묻기=Ask 황색, 오류·결재=Vermillion) — 다크에서도
   색 계열을 바꾸지 말고 명도만 조정한다.

## 3. 금지 사항

- Next.js, 다른 아이콘 세트, 폰트 CDN, 임의 버전 업그레이드
- PIN에 실제 인증·서버 검사를 붙이는 것 (테스트 범위 초과)
- 백엔드·D1·계정 기능 (이번 범위 아님)
- 배포 (별도 지시 전까지 금지)

## 4. 완료 조건

- `npm run build` 성공, TypeScript 오류 0
- `npx modern-web-guidance@latest legacy-scan` 실행 결과를 보고에 포함
  (지적 사항이 있으면 고치고 재실행)
- 보고: 적용한 MWG 가이드 ID 목록, 사용한 버전이 고정표와 일치한다는
  확인, 미리보기와 달라진 점이 있으면 그 목록

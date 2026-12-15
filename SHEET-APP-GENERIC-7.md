# SHEET-APP-GENERIC-7 — 외부 앱 연결 범용화

## 목표

POS 전용으로 고정된 외부 앱 연결을 범용화한다. 새 템플릿 앱은 카타 코드 수정 없이
앱 매니페스트 등록만으로 토큰 발급·권한 검사·외부 앱 API를 사용할 수 있어야 한다.
기존 POS 앱, 운영 토큰, API 계약은 그대로 동작해야 한다.

## 현재 상태 (2026-12-15 확인)

- `src/core/app-scope.ts`: `posAppId = 'kata-pos-prototype'` 단일 고정
- `server/cell-tokens.ts`: appId가 POS가 아니면 거부, 토큰 접두사 `kata_app_pos_`
- `server/app-api.ts`: `templates/library/kata-app.json` 단일 매니페스트와
  `templates/library/pos.pack.json`을 직접 import
- `server/cell-management-api.ts`: 토큰 발급 시 appId가 POS인지 검사
- `src/components/cell-management.tsx`: 토큰 범위 선택지가 일반/POS 두 개뿐
- 계정 DB `api_tokens.app_id`는 이미 범용 문자열이다. 마이그레이션 추가 금지.

## 설계 결정 (확정)

1. **앱 레지스트리**: `templates/library/apps.json`에 매니페스트 배열을 둔다.
   기존 `kata-app.json` 내용은 첫 항목으로 옮긴다. 새 앱 추가는 이 파일에
   항목 추가 + 배포로 끝난다. 코드 수정이 필요하면 실패다.
2. **매니페스트 형식**: 기존 kata-app.json과 동일
   `{appId, pack:{id,version}, permissions:{typeKey:[read|create|update]}}`.
   검증 규칙:
   - appId: `^[a-z][a-z0-9-]{2,63}$`, 레지스트리 내 중복 금지
   - permissions의 typeKey는 해당 팩 타입에 존재해야 한다 (팩 파일이 레포에 있는 경우)
   - action은 read/create/update만 허용
   - 잘못된 매니페스트는 테스트에서 실패해야 한다
3. **토큰**:
   - 신규 앱 토큰 접두사: `kata_app_` + 64 hex
   - 기존 `kata_app_pos_` 토큰도 계속 인증된다 (운영 토큰 유지가 필수 조건)
   - 권한 범위는 접두사가 아니라 DB `app_id`로 결정한다
   - 일반 토큰(`kata_`)과 앱 토큰의 경계는 기존대로 유지:
     앱 토큰으로 일반 경로 불가, 일반 토큰으로 앱 API 불가
   - 레지스트리에 없는 appId의 토큰은 앱 API에서 거부한다
4. **앱 API** (`/api/app/v1/*`):
   - 토큰 인증 후 토큰의 appId로 레지스트리에서 매니페스트를 찾는다
   - 팩 설치 확인·타입·권한은 그 매니페스트 기준으로 검사한다
   - POS 응답 형식과 오류 코드는 바꾸지 않는다
   - 다른 앱 토큰으로 POS 타입에 접근하면 거부되어야 한다
5. **토큰 발급 UI/API**:
   - 발급 화면 선택지: 일반 셀 토큰 + 레지스트리의 모든 앱
   - 토큰 목록에 앱 ID를 표시한다 (POS 전용 문구 제거, ko/en/ja 유지)
   - 발급 API는 레지스트리에 있는 appId만 허용한다
6. **범용성 증명**: 테스트에서 POS가 아닌 두 번째 가짜 앱 매니페스트를
   레지스트리에 주입해, 그 앱 토큰으로 자기 타입 읽기/쓰기가 되고
   POS 타입은 거부되는 것을 검증한다. 운영 레지스트리에는 POS만 남긴다.
   레지스트리를 함수 인자로 주입할 수 있게 설계해도 좋다.

## 금지

- 운영 셀·운영 DB 변경, 배포, 커밋, 푸시 (검토 후 별도 지시)
- 기존 미추적 파일 `REAL-USE-COPY-01.json`, `SHEET-HOME-5.md` 수정
- POS 앱(~/dev/kata-pos-app) 수정
- 계정 DB 마이그레이션 추가
- 토큰 원문을 파일·로그·보고서에 기록

## 검증

- `npm test` 전체 통과 (기존 98개 + 신규 범용화 테스트)
- `npm run build` 통과
- `git diff --check` 통과
- 로컬 POS API(`npm run pos:api`)로 기존 POS 흐름이 그대로인지 확인
- 보고: 변경 파일, 매니페스트 추가 방법, 기존 토큰 호환 근거, 남은 한계

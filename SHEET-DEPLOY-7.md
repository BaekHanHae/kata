# SHEET-DEPLOY-7 — 배포: 인증·세션 (SHEET-ACCOUNT-1)

목적: 커밋 80b9edd(인증·세션)를 운영 사이트에 반영한다.
이번 배포는 정적 배포가 아니라 인프라가 딸린다: 원격 D1
생성, 마이그레이션, 시크릿 등록, 운영 바인딩 설정.
앱 코드 수정은 하지 않는다. 운영용 wrangler 설정 파일의
추가·수정은 이 시트 범위 안이다.

## 1. 원격 D1 — kata-accounts

1. `npx wrangler@4 d1 create kata-accounts` 로 원격
   데이터베이스를 만든다. 이미 있으면 만들지 말고 기존 것을
   쓴다. 데이터베이스 ID를 보고에 적는다.
2. 운영용 wrangler 설정에 ACCOUNTS_DB 바인딩(실제 ID)과
   BETTER_AUTH_URL=https://kata-13u.pages.dev 를 넣는다.
   로컬 전용 wrangler.local.jsonc는 건드리지 않는다.
3. `npx wrangler@4 d1 migrations apply kata-accounts
   --remote` 로 계정 마이그레이션을 적용한다.

## 2. 시크릿

1. BETTER_AUTH_SECRET이 없으면 `openssl rand -hex 32`로
   생성해 Pages 프로젝트 kata의 시크릿으로 등록한다.
   값 자체는 보고와 저장소 어디에도 적지 않는다.
2. GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET은 소유자의
   Cloud Console 설정이 끝나기 전에는 등록하지 않는다
   (비어 있으면 Google 버튼이 비활성인 채로 이메일 경로만
   동작하는 것이 정상이다).
3. **배포가 끝난 뒤 `wrangler pages secret list`로 시크릿이
   실제로 남아 있는지 재확인한다.** 배포 과정에서 시크릿이
   사라진 전례가 있다 (다른 프로젝트에서 확인된 패턴).

## 3. 배포

1. Node 22.23.5 확인 (이 Mac의 PATH 접두사):
   `PATH="$HOME/.nvm/versions/node/v22.23.5/bin:$PATH"`
2. `npm run build` 성공 확인.
3. `npx wrangler@4 pages deploy dist --project-name kata`
4. 배포 커밋 해시와 고유 배포 URL을 보고한다.

## 4. 배포 후 확인 (공개 주소 https://kata-13u.pages.dev)

1. PIN 화면 없이 진입한다. 게스트로 작업지시 S1이 저장되고
   가이드 제안과 프로젝트 개요 시드가 보인다.
2. 이메일+비밀번호로 가입하면 바로 작업 공간에 들어가고,
   새로고침 후에도 로그인이 유지된다.
3. 로그아웃하면 게스트로 돌아가고, 다시 로그인된다.
4. 설정의 기기 목록에 현재 세션이 보인다.
5. 작업지시·견적서·청구서 회귀: 견적서 E1 → 청구서 상속
   저장이 기존과 동일하게 동작한다.
6. 기존 Worker 주소 kata.mabbac99.workers.dev 가 여전히
   404인지 확인한다.

## 보고

- D1 데이터베이스 ID, 마이그레이션 적용 결과, 시크릿
  재확인 결과(값이 아니라 존재 여부), 배포 커밋, 고유 배포
  URL, 위 6개 항목의 실제 관찰 결과. Google 로그인은 설정
  대기 상태임을 명시한다.

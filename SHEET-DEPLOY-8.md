# SHEET-DEPLOY-8 — 배포: 셀·이관·동기화 (SHEET-ACCOUNT-2)

목적: 커밋 c9fe98a(셀·이관·동기화)를 운영에 반영한다.
이번 배포의 핵심 검증은 **운영에서 실제 셀(D1)이 계정당
하나씩 만들어지는가**다 — 로컬에서는 바인딩 D1로 대체했기
때문에 운영 경로(Cloudflare API)는 아직 한 번도 돈 적이
없다. 앱 코드 수정은 하지 않는다. 운영용 wrangler.jsonc의
변수 추가는 이 시트 범위 안이다.

## 0. 소유자 선행 작업 — Cloudflare API 토큰

운영 셀 생성에는 D1 편집 권한 토큰이 필요하다. 소유자가
대시보드에서 만든다 (API tokens → Create Token → D1 Edit
수준의 권한, 계정 범위는 이 계정만). 토큰 값은 채팅·보고·
저장소 어디에도 적지 않고, 아래 시크릿 등록으로만 넣는다.

## 1. 운영 설정

운영용 wrangler.jsonc에 다음을 넣는다:

- 변수 CF_ACCOUNT_ID: 이 Cloudflare 계정의 ID.
- 시크릿 CF_API_TOKEN: 위 토큰. `wrangler pages secret
  put`으로 등록한다.
- 배포가 끝난 뒤 `wrangler pages secret list`로
  BETTER_AUTH_SECRET과 CF_API_TOKEN이 둘 다 남아 있는지
  재확인한다 (배포 후 시크릿 증발 전례).

## 2. 배포

1. Node 22.23.5 확인 (이 Mac의 PATH 접두사):
   `PATH="$HOME/.nvm/versions/node/v22.23.5/bin:$PATH"`
2. `npm run build` 성공 확인.
3. `npx wrangler@4 pages deploy dist --project-name kata`
4. 배포 커밋 해시와 고유 배포 URL을 보고한다.

## 3. 배포 후 확인 (공개 주소 https://kata-13u.pages.dev)

1. 게스트 회귀: PIN 없이 진입, 작업지시 S1 저장, 가이드
   제안과 프로젝트 개요 시드 표시.
2. **운영 셀 생성**: 새 계정으로 가입해 게스트 문서 3개
   (견적서 → 청구서 상속 포함)를 이관한다. 이관 카드의
   개수 표시, 확인 후 Cloudflare 대시보드에서 그 계정용
   D1이 새로 생긴 것을 확인하고 데이터베이스 이름을
   보고한다. 프로젝트 시드는 셀에 없어야 한다.
3. **교차 기기**: 다른 브라우저에서 같은 계정으로 로그인
   하면 세 문서가 내려와 보이고, 청구서의 근거 견적이
   건명으로 표시된다.
4. 멱등: 다시 동기화해도 셀 문서 수가 그대로다.
5. 별도 계정으로 가입하면 독립된 빈 셀이 생긴다 (남의
   문서가 보이지 않는다).
6. 기존 Worker 주소 kata.mabbac99.workers.dev 가 여전히
   404인지 확인한다.

## 보고

- 배포 커밋, 고유 배포 URL, 생성된 셀 D1의 이름, 시크릿
  재확인 결과(존재 여부만), 위 6개 항목의 실제 관찰 결과.
  운영 셀 생성이 실패하면 오류의 형태(권한/설정/기타)를
  구분해 보고하고, 코드 수정은 하지 않는다.

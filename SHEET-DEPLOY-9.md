# SHEET-DEPLOY-9 — 배포: 셀 토큰·MCP·초안함 (SHEET-ACCOUNT-3)

목적: 커밋 20360a0(셀 토큰·MCP·초안함)을 운영에 반영한다.
이번 배포의 핵심 검증은 **운영에서 외부 MCP 클라이언트가
토큰으로 붙어 초안을 제출하고, 사람이 앱에서 확정하는
흐름**이다. 앱 코드 수정은 하지 않는다. 운영용
wrangler.jsonc의 변경은 이 시트 범위 안이다.

## 1. 원격 마이그레이션

kata-accounts 원격 D1에 `migrations/accounts/
0002_api_tokens.sql`을 적용한다 (wrangler d1 migrations
또는 execute). 적용 후 api_tokens 표 존재를 확인한다.

## 2. 배포

1. Node 22.23.5 확인 (이 Mac의 PATH 접두사):
   `PATH="$HOME/.nvm/versions/node/v22.23.5/bin:$PATH"`
2. `npm run build` 성공 확인.
3. `npx wrangler@4 pages deploy dist --project-name kata`
4. 배포 후 `wrangler pages secret list`로 BETTER_AUTH_
   SECRET과 CF_API_TOKEN이 남아 있는지 재확인한다.
5. 배포 커밋 해시와 고유 배포 URL을 보고한다.

## 3. 배포 후 확인 (공개 주소 https://kata-13u.pages.dev)

1. 게스트·로그인 회귀: 게스트 진입, 이메일 로그인, 기존
   문서 3종의 동기화 표시, 기기 목록.
2. **토큰 발급**: 설정에서 토큰을 발급한다. 값이 한 번만
   보이는지, 목록에 지문과 마지막 사용 시각이 뜨는지.
   토큰 값은 보고에 적지 않는다.
3. **MCP 실측 (운영)**: curl로 /api/mcp에 initialize와
   tools/list를 보내 도구 9개가 돌아오는지 확인한다.
   토큰 없이 보내면 401인지도 확인한다.
4. **초안 흐름 (운영)**: curl의 propose로 견적서 초안을
   제출하고, 앱 초안함에 제출 토큰 이름과 함께 보이는지,
   확정하면 정식 문서가 되는지 확인한다. 확정 전에 다른
   브라우저 동기화에 초안이 섞이지 않는지도 본다.
5. **폐기**: 토큰을 폐기한 뒤 같은 curl이 401이 되는지.
6. 기존 Worker 주소 kata.mabbac99.workers.dev 가 여전히
   404인지 확인한다.

## 보고

- 배포 커밋, 고유 배포 URL, 마이그레이션 적용 결과,
  시크릿 재확인 결과(존재 여부만), 위 6개 항목의 실제
  관찰 결과. 토큰 값은 어떤 형태로도 보고에 넣지 않는다.

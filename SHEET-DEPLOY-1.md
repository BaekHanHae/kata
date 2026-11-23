# SHEET-DEPLOY-1 — KATA View를 Cloudflare Pages에 배포

목적: kata 레포의 Vite 정적 빌드를 Cloudflare Pages 프로젝트 `kata`에
올려 `kata.pages.dev`에서 접속 가능하게 한다.
기준 문서: 이 저장소의 BRAND.md, SHEET-VIEW-1.md (구현은 완료·검토 통과,
최종 커밋 e0641ca 기준).
이 시트의 범위는 배포까지다. 코드 변경은 하지 않는다.

주의: PIN은 테스트용 화면 관문일 뿐 실제 인증이 아니다. 배포되면 URL을
아는 누구나 화면을 볼 수 있다. 현재는 테스트 데이터만 있으므로 허용된
상태다. 실제 데이터를 넣기 전에 별도 결정이 필요하다.

## 0. 필수 선행 단계

1. Node 22로 실행한다 (이 Mac의 PATH 특성상 접두사 필수):
   `PATH="$HOME/.nvm/versions/node/v22.23.5/bin:$PATH"` 를 명령 앞에 붙인다.
   `node --version`이 v22.23.5인지 확인하고 아니면 중단·보고.
2. 작업 트리가 깨끗하고 HEAD가 origin/main과 같은지 확인한다.
   다르면 중단·보고 (배포 대상은 push된 커밋만).
3. wrangler 로그인 상태를 확인한다: `npx wrangler@4 whoami`
   - 로그인돼 있지 않으면 `npx wrangler@4 login`을 실행하고, 브라우저
     승인은 사용자가 직접 한다. 토큰을 채팅이나 파일에 적지 않는다.
   - 사용한 wrangler 정확한 버전을 최종 보고에 적는다.

## 1. 배포 절차

1. `npm run build` — 성공해야 하며 산출물은 `dist/`.
2. 배포: `npx wrangler@4 pages deploy dist --project-name kata`
   - 프로젝트가 없으면 이 명령이 최초 생성을 겸한다.
   - 환경 변수·시크릿은 이 앱에 필요 없다. 아무것도 등록하지 않는다.
3. 배포 결과 URL(고유 배포 URL과 kata.pages.dev)을 기록한다.

## 2. 배포 후 검증 (실행 결과로 증명)

1. `npx wrangler@4 pages deployment list --project-name kata`로 방금
   배포가 목록 최상단에 있는지 확인한다.
2. 배포 URL에 실제로 접속해 확인한다: PIN 화면이 뜨는가, 6자리 입력 후
   본화면이 열리는가, 폰트(Pretendard)가 깨지지 않는가, 다크 모드 전환이
   되는가. 확인한 방법과 결과를 보고에 적는다.
3. 정적 자산(폰트 woff2)이 404 없이 로드되는지 확인한다.

## 3. 금지 사항

- 코드·설정 파일 변경 금지 (배포만 한다). 문제가 있으면 고치지 말고 보고.
- 커스텀 도메인 연결 금지 (별도 결정 사항).
- Cloudflare Access 등 접근 제어 설정 금지 (별도 결정 사항).
- kata 외의 Pages/Workers 프로젝트를 만들거나 건드리지 않는다.
- 대시보드에서 Git 자동 배포 연동을 켜지 않는다 (배포는 이 지시서
  경로로만 한다).

## 4. 완료 조건

- 배포 URL 2종(고유 URL, kata.pages.dev) 보고
- §2 검증 결과 보고 (접속 확인 방법 포함)
- wrangler 버전, 배포한 커밋 해시 보고
- 배포 중 내린 결정이나 예외가 있으면 레포의 결정 로그가 아닌 이
  시트 결과 보고에 명시한다

# SHEET-DEPLOY-3 — 프로젝트 개요 시드 배포 (Cloudflare Pages)

목적: SHEET-CORE-2(커밋 8d5b060)를 기존 Pages 프로젝트에 배포해,
친구가 라이브 주소에서 카타 문서를 앱 안에서 볼 수 있게 한다.
코드 변경은 없다. 배포만 한다.

## 절차

1. Node 22 PATH 접두사 (이 Mac의 규칙):
   `PATH="$HOME/.nvm/versions/node/v22.23.5/bin:$PATH"`,
   `node --version`이 v22.23.5가 아니면 중단·보고.
2. `git pull`로 최신 main을 받는다. 배포 대상에 CORE-2 구현
   커밋(8d5b060)이 포함돼 있는지 확인한다.
3. wrangler 로그인 확인: `npx wrangler@4 whoami`.
   사용한 wrangler 정확한 버전을 최종 보고에 적는다.
4. 빌드: `npm run build`. 실패하면 중단·보고 (코드 수정 금지).
5. 배포: `npx wrangler@4 pages deploy dist --project-name kata`
   - **프로젝트 이름은 kata다.** 공개 주소가 kata-13u.pages.dev일
     뿐이다 (DEPLOY-2에서 확인됨). 새 프로젝트를 만들지 않는다.
   - 명령이 Workers 배포로 위임되는 낌새가 보이면 중단·보고한다.
6. `npx wrangler@4 pages deployment list --project-name kata`로
   방금 배포가 목록 맨 위에 있는지 확인한다.

## 배포 후 검증 (실제 접속)

https://kata-13u.pages.dev 에서 직접 확인한다:

1. PIN 관문이 뜨고 6자리 입력으로 본화면에 들어간다.
2. 최근 문서에 「카타 (KATA)」 프로젝트 개요 문서가 보인다.
   열면 검사 통과 배지와 함께, 문서로 보기에서 모토·핵심 개념·
   계획이, 데이터로 보기에서 11개 칸 표가 보인다.
3. 핵심 루프 회귀: SHEET-CORE-1의 S1 입력을 넣으면 되묻기 없이
   저장되고, 최근 문서에 두 타입이 함께 표시된다.
4. https://kata.mabbac99.workers.dev 가 여전히 404인지 확인한다.

## 금지 사항

- 코드 수정, 커스텀 도메인, Access 설정, Git 자동 배포 연결 금지.
- Pages 프로젝트 kata 외 다른 프로젝트·Worker 건드리지 않는다.

## 보고

- wrangler 버전, 배포한 커밋 해시, 배포 고유 URL.
- 위 검증 4개의 실제 관찰 결과.

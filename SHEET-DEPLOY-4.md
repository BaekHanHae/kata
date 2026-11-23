# SHEET-DEPLOY-4 — 체험형 가이드 배포 (Cloudflare Pages)

목적: SHEET-GUIDE-1(커밋 5636449)을 기존 Pages 프로젝트에 배포한다.
코드 변경은 없다. 배포만 한다.

## 절차

1. Node 22 PATH 접두사 (이 Mac의 규칙):
   `PATH="$HOME/.nvm/versions/node/v22.23.5/bin:$PATH"`,
   `node --version`이 v22.23.5가 아니면 중단·보고.
2. `git pull`로 최신 main을 받는다. 배포 대상에 가이드 구현
   커밋(5636449)이 포함돼 있는지 확인한다.
3. wrangler 로그인 확인: `npx wrangler@4 whoami`.
   사용한 wrangler 정확한 버전을 최종 보고에 적는다.
4. 빌드: `npm run build`. 실패하면 중단·보고 (코드 수정 금지).
5. 배포: `npx wrangler@4 pages deploy dist --project-name kata`
   - 프로젝트 이름은 kata다 (공개 주소만 kata-13u.pages.dev).
     새 프로젝트를 만들지 않는다.
   - 명령이 Workers 배포로 위임되는 낌새가 보이면 중단·보고한다.
6. `npx wrangler@4 pages deployment list --project-name kata`로
   방금 배포가 목록 맨 위에 있는지 확인한다.

## 배포 후 검증 (실제 접속)

https://kata-13u.pages.dev 에서 직접 확인한다. 가이드 제안은
"처음 온 사람"에게만 자동으로 뜨므로, 검증은 사이트 데이터를
비운 상태(새 프로필 등)에서 한다:

1. PIN 관문이 뜨고 6자리 입력으로 본화면에 들어간다.
2. 저장된 작업지시가 없는 상태라 가이드 제안 카드가 자동으로
   뜨고, 시작 → 예시 문장 넣기 → 전송으로 1단계 실습 문서가
   실제 저장된다.
3. 건너뛰기 또는 완료 후 새로고침하면 제안이 다시 자동으로
   뜨지 않는다.
4. 최근 문서에 「카타 (KATA)」 프로젝트 개요 문서가 여전히
   보이고 열린다 (회귀 확인).
5. https://kata.mabbac99.workers.dev 가 여전히 404인지 확인한다.

## 금지 사항

- 코드 수정, 커스텀 도메인, Access 설정, Git 자동 배포 연결 금지.
- Pages 프로젝트 kata 외 다른 프로젝트·Worker 건드리지 않는다.

## 보고

- wrangler 버전, 배포한 커밋 해시, 배포 고유 URL.
- 위 검증 5개의 실제 관찰 결과.

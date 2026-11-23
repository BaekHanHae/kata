# SHEET-DEPLOY-2 — 핵심 루프 배포 (Cloudflare Pages)

목적: SHEET-CORE-1로 완성된 핵심 루프(커밋 7bca1bd)를 기존 Pages
프로젝트 **kata-13u**에 배포한다. 코드 변경은 없다. 배포만 한다.
기준: SHEET-DEPLOY-1과 같은 절차, 프로젝트 이름만 kata-13u로 확정.

## 절차

1. Node 22 PATH 접두사 (이 Mac의 규칙):
   `PATH="$HOME/.nvm/versions/node/v22.23.5/bin:$PATH"`,
   `node --version`이 v22.23.5가 아니면 중단·보고.
2. `git pull`로 최신 main을 받는다. 배포 대상 커밋이 핵심 루프
   구현 커밋(7bca1bd) 또는 그 이후인지 확인한다.
3. wrangler 로그인 확인: `npx wrangler@4 whoami`.
   사용한 wrangler 정확한 버전을 최종 보고에 적는다.
4. 빌드: `npm run build`. 실패하면 중단·보고 (코드 수정 금지).
5. 배포: `npx wrangler@4 pages deploy dist --project-name kata-13u`
   - 프로젝트를 새로 만들지 않는다. 기존 kata-13u에 올린다.
   - 명령이 Workers 배포로 위임되는 낌새가 보이면 중단·보고한다.
6. `npx wrangler@4 pages deployment list --project-name kata-13u`로
   방금 배포가 목록 맨 위에 있는지 확인한다.

## 배포 후 검증 (실제 접속)

https://kata-13u.pages.dev 에서 직접 확인한다:

1. PIN 관문이 뜨고 6자리 입력으로 본화면에 들어간다.
2. 핵심 루프 실측: 「로그인 실패 코드 표시 작업을 만들어줘. 담당은
   opencode, 기한은 2026-11-20, 할일: 실패 코드 표시, 테스트 통과
   확인, push까지만」 입력 → 되묻기 없이 검사 통과 카드가 뜨고
   저장된다.
3. 새로고침 후 최근 문서에 그 문서가 남아 있고, 이중 보기
   (문서로 보기 산문 / 데이터로 보기 칸 표)가 동작한다.
4. https://kata.mabbac99.workers.dev 가 여전히 404인지 확인한다
   (Workers 중복 배포가 되살아나지 않았는가).

## 금지 사항

- 코드 수정, 커스텀 도메인, Access 설정, Git 자동 배포 연결 금지.
- Pages 프로젝트 kata-13u 외 다른 프로젝트·Worker 건드리지 않는다.

## 보고

- wrangler 버전, 배포한 커밋 해시, 배포 고유 URL.
- 위 검증 4개의 실제 관찰 결과.

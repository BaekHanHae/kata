# SHEET-DEPLOY-5 — 견적서 루프 배포 (Cloudflare Pages)

목적: SHEET-CORE-3(커밋 e52388b)를 기존 Pages 프로젝트에 배포한다.
코드 변경은 없다. 배포만 한다.

## 절차

1. Node 22 PATH 접두사 (이 Mac의 규칙):
   `PATH="$HOME/.nvm/versions/node/v22.23.5/bin:$PATH"`,
   `node --version`이 v22.23.5가 아니면 중단·보고.
2. `git pull`로 최신 main을 받는다. 배포 대상에 견적서 구현
   커밋(e52388b)이 포함돼 있는지 확인한다.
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

https://kata-13u.pages.dev 에서 직접 확인한다:

1. PIN 관문이 뜨고 6자리 입력으로 본화면에 들어간다.
2. 견적서 실측: 타입 칩에서 견적서를 고르고 「카페 모모
   홈페이지 제작 견적을 만들어줘. 거래처는 카페 모모, 담당은
   hanhae, 유효기한은 2026-11-30, 항목: 디자인 1식 120000원,
   코딩 1식 80000원, 검수 1식 20000원」 → 되묻기 없이 검사
   통과, 합계 ¥220,000이 계산으로 표시되고 저장된다.
3. 새로고침 후 최근 문서에 그 견적서가 견적서 타입으로 남아
   있고, 이중 보기(소계·합계 산문 / 계산값 행)가 동작한다.
4. 회귀: 작업지시 S1 입력이 기존과 동일하게 저장되고, 「카타
   (KATA)」 프로젝트 개요 문서가 여전히 열린다.
5. https://kata.mabbac99.workers.dev 가 여전히 404인지 확인한다.

## 금지 사항

- 코드 수정, 커스텀 도메인, Access 설정, Git 자동 배포 연결 금지.
- Pages 프로젝트 kata 외 다른 프로젝트·Worker 건드리지 않는다.

## 보고

- wrangler 버전, 배포한 커밋 해시, 배포 고유 URL.
- 위 검증 5개의 실제 관찰 결과.

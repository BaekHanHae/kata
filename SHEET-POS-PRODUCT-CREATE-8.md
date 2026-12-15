# SHEET-POS-PRODUCT-CREATE-8 — POS 상품 생성 권한

## 목표
외부 앱 매니페스트에서 POS 앱이 상품을 생성할 수 있게 한다.

## 작업
- `templates/library/apps.json`: `pos-product` 권한에 `create` 추가 (read, create, update)
- 관련 테스트(`validation/test-app.ts`)와 문서(`docs/pos-app-api.md`)를 맞춘다
- 상품 생성 성공, 다른 앱의 상품 생성 거부, 삭제 거부가 테스트로 확인되어야 한다

## 금지
- 운영 배포·커밋·푸시 (Muse가 검토 후 실행)
- 기존 미추적 파일 `REAL-USE-COPY-01.json`, `SHEET-HOME-5.md` 수정
- POS 앱 레포 수정

## 검증
- `npm test` 전체 통과, `npm run build` 통과, `git diff --check` 통과
- 보고: 변경 파일과 테스트 결과

# SHEET-POS-TEMPLATE-1 — POS 템플릿 첫 카타 적용

## 결정
- 템플릿 추가 제작은 중단한다.
- POS/판매 기록을 첫 적용 템플릿으로 확정한다.
- 한 템플릿이 카타에 완전히 적용되는 것을 확인한 뒤 나머지 템플릿 추가·변환 방향을 다시 판단한다.

## 원본
- `~/dev/kata-templates/pos/template.json`
- `~/dev/kata-templates/pos/README.md`
- `~/dev/kata-templates/pos/sample.json`
- 원본은 수정하지 않는다. 변환 결과와 손실 항목을 별도로 기록한다.

## 목표
POS 템플릿을 현재 카타 라이브러리 팩 형식으로 변환하고, 격리된 시험 셀에 미리보기→적용해 실제 사용 가능성을 검증한다.

## 완료 기준
1. `templates/library/pos.pack.json`이 존재하고 `parseLibraryPack`와 `inspectLibraryPack`를 통과한다.
2. POS의 타입·칸·참조·룩업 관계가 변환 과정에서 임의로 사라지지 않는다.
3. 변환할 수 없는 항목은 숨기지 않고 손실 보고서에 항목별로 기록한다.
4. 격리된 시험 셀에서 preview와 apply가 성공하고, 재적용은 already-applied가 된다.
5. 샘플 문서로 매장→계산대→직원→상품→계산대근무→영수증→영수증명세→결제→현금입출금 흐름을 만들 수 있다.
6. 참조 선택, 룩업 표시, 검색, 수정이 실제 카타 코드 경로에서 동작한다.
7. 기존 전체 테스트와 빌드가 통과한다.
8. 운영 셀 적용과 배포는 하지 않는다. 결과 보고 후 별도 승인받는다.

## 변환 규칙 초안
- 타입마다 안정적인 영문 key를 부여하고 revision은 1로 시작한다.
- `select + options` → `status + values`.
- `reference + target` → `ref + refTargets`의 local 타입 참조.
- `lookup + ref_field/target_field` → 카타 `lookup { ref_field, target_type, target_field }`.
  - local 타입의 `target_type`은 현재 검사 코드 기준으로 타입 key를 사용한다.
- `text`는 값의 성격에 따라 `word`와 `text`를 구분한다. 코드·번호·짧은 이름은 word, 주소·사유·비고 등 긴 값은 text를 우선 검토한다.
- `number`, `date`, required는 보존한다.
- 샘플은 팩의 synthetic examples로 변환하되 실제 문서로 자동 투입하지 않는다.
- 출처는 POS README의 공개 출처를 pack sources/claims 형식에 맞게 기록한다. 확인하지 않은 주장은 verified로 표시하지 않는다.

## 반드시 판단할 손실·확장 항목
- 활동기록의 다형 참조 `targets`: 현재 refTargets는 칸마다 대상 타입 하나만 허용한다.
- 활동기록의 appendOnly, autoRecordOnStateChange, defaultVisible: 현재 팩 형식에 없다.
- duplicateCriteria: 현재 팩 형식과 셀 적용 경로에 없다.
- 개시일시·마감일시·거래일시·결제일시·발생일시: 현재 date는 날짜만 허용하므로 시각이 손실된다.
- 금액·세율·수량 계산 규칙과 대사 규칙: 타입 정의만으로 강제되지 않는다.
- 위 항목을 조용히 버리지 말 것. 이번 단계에서 엔진 확장이 필요한지, POS 1차 적용 범위에서 제외할지 근거와 비용을 보고할 것.

## 구현 범위
- 변환을 재현할 수 있는 스크립트 또는 테스트 픽스처를 남긴다.
- 생성된 POS 팩을 카타 레포에 둔다.
- POS 팩 전용 검증 테스트를 추가한다.
- 기존 미추적 파일 `REAL-USE-COPY-01.json`, `SHEET-HOME-5.md`는 건드리지 않는다.
- 커밋·푸시·배포·운영 셀 적용은 하지 않는다.

## 보고 형식
- 변경 파일
- 변환된 타입·칸·참조·룩업 수
- 손실 항목과 판단
- 실행한 테스트와 결과
- 격리 셀 적용 결과
- 남은 결정

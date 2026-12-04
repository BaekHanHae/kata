# Phase 0 실행 1호 · 배포 구성과 회귀 기준선

2026-12-04 맥 로컬. 앱 기준 `a5e27a6`, 복구 대상 `3a9afd0`. 두 체크아웃과 복구본은 각 커밋의 `git archive`로 독립 디렉터리에 풀었다. 두 후보에 이번 구성 파일을 추가했고 복구본에는 작업 전에 보관한 구 운영 구성을 넣었다. 기존 잠금 파일을 사용했다. [Phase 0 계획 ①·⑧](plan-phase0-stabilization.md)

## 운영 구성과 사전 검사

운영용 [wrangler.jsonc](../wrangler.jsonc)에 Pages 프로젝트·출력 경로·호환 날짜와 플래그·계정 D1 연결·마이그레이션 경로를 기록했다. 기존 로컬 파일의 바이트를 유지했다. 추적한 계정 ID·D1 ID는 리소스 식별자다. 런타임 비밀은 별도 주입한다. 운영 대시보드와 실제 구성의 일치는 **미확인**이다. 기존 preview 선언은 계정 D1과 일반 변수를 비워 둔다. Pages 설정 파일은 배포 시 설정의 기준이 되므로 운영 반영 전에 대시보드와 대조한다. [Pages 설정 문서](https://developers.cloudflare.com/pages/functions/wrangler-configuration/)

| 비밀 바인딩 | 주입 | 복구 담당 |
|---|---|---|
| `BETTER_AUTH_SECRET` | Pages 운영 환경의 암호화된 Secret | 카타 운영 담당자. 복구 시 기존 승인 값을 재주입 |
| `GOOGLE_CLIENT_SECRET` | Google 로그인을 운영할 때 Pages 운영 환경의 암호화된 Secret | 카타 운영 담당자. 등록된 Google OAuth 프로젝트와 대조 |
| `CF_API_TOKEN` | Pages 운영 환경의 암호화된 Secret | Cloudflare 계정과 토큰을 관리하는 카타 운영 담당자. 셀 프로비저닝 권한 확인 |

`GOOGLE_CLIENT_ID`는 Google 로그인 설정 시 운영 환경에서 주입하는 클라이언트 식별자다. 검사 범위는 현재 추적 파일과 새 구성·스크립트의 알려진 로컬 비밀값 대조, 운영 구성의 변수 이름·값 형식 확인이다. 일치 파일 **0건**, 새 운영 구성의 비밀 바인딩 값 **0건**이었다.

```sh
node scripts/check-pages-config.mjs production wrangler.jsonc
node scripts/check-pages-config.mjs local wrangler.local.jsonc
```

운영 검사는 운영 블록에 `ACCOUNTS_DB`를 요구하며 로컬 바인딩과 로컬 fixture ID를 모든 선언 환경에서 거절한다. 로컬 검사는 두 fixture D1 ID만 받는다. 정상 구성 2/2 허용, 로컬을 운영으로 선택·운영을 로컬로 선택·운영 필수 D1 누락의 부정 사례 3/3 차단을 확인했다. 이 스크립트는 명시적으로 실행하는 사전 검사다.

## 회귀 기준선과 복구 연습

Node `22.23.5`, Vite는 잠금 파일의 버전, Pages CLI는 기존 로컬 캐시의 Wrangler `4.171.0`을 사용했다. 세 디렉터리에서 `npm ci --offline`으로 잠금 파일의 의존성을 설치하고 `npm run build`와 `npm test`를 실행했다. 처음 비어 있던 npm 캐시에서 `ENOTCACHED`가 나와 기존 npm 패키지 캐시를 복사한 뒤 재실행했다. Pages CLI가 커스텀 설정 경로를 거절하므로 각 격리 디렉터리에서만 `wrangler.local.jsonc`를 표준 이름으로 복사했다. 앱 비밀 파일을 두지 않고 Pages를 `127.0.0.1`에 기동했다. 종료 후 해당 디렉터리의 운영 구성 파일을 원위치했다. [Pages 로컬 기동](https://developers.cloudflare.com/pages/functions/local-development/)

| 실측 | 체크아웃 A · 5831 | 체크아웃 B · 5832 | 이전 조합 · 5833 |
|---|---|---|---|
| 잠금 설치 / 빌드 | 성공 / 성공 | 성공 / 성공 | 성공 / 성공 |
| 기존 테스트 | 12/12 | 12/12 | 12/12 |
| 로컬 Pages `GET /` | 200 | 200 | 200 |
| `GET /api/cell/status` | 503 · Authentication unavailable | 503 · 동일 | 503 · 동일 |
| 실제 기동 D1 바인딩 | `ACCOUNTS_DB`, `LOCAL_CELLS_DB`, 둘 다 local | 동일 | 동일 |

세 결과의 산출 파일 목록 134개·함수 파일 목록 8개·로컬 필수 D1 목록에서 차이 **0건**. `dist/index.html` SHA-256은 세 곳 모두 `f5bdb90d928f4f5dc22853347fa59f6558f874bf1bddfac4c6eeef7736616569`였다. 503은 인증을 주입하지 않은 상태에서 Functions 응답까지 도달한 증거다. 인증된 쓰기 동작은 아래 모의 회귀 시험에 한한다.

| 회귀 묶음 | 통과 | 확인한 정상과 차단 |
|---|---:|---|
| T04 R1~R3 | 3/3 | 견적·청구 저장과 출처 재조회, 독립 근거, 동일 거래 청구. 필수 출처 누락·사본·근거 충돌·타 거래 청구 차단 |
| T04 R4~R6 | 3/3 | 실패와 재처리 연결, 값 확인 갱신, 백업 왕복. 오래된 확인·부정확한 후보 차단, 쓰기 중단 후 D1 배치 롤백과 초안 유지 |
| MCP와 기존 입력·조회 | 3/3 | 에이전트 초안 격리·플러그인 전용 도구 거절, 규칙 기반 입력과 IndexedDB 검색, 출처 표시 |
| 구백업·등록 제약·플러그인 자격 | 3/3 | v1 복원과 근거 사용 차단, 매니페스트 거절, 실패 이력 연계와 비활성화 후 제출 차단 |

회귀의 저장 환경은 테스트용 IndexedDB와 실제 메모리 SQLite를 사용하는 D1 배치 어댑터다. R3의 같은 거래 통과·다른 거래 거절을 두 저장 경로에서 대조한다. [테스트 원본](../validation/test-t04.ts) · [T04 실측과 제한](prelaunch-t04-report.md)

**복구 1회.** `3a9afd0` 소스와 당시 잠금 파일을 다시 설치하고 작업 전 백업한 구 운영 구성의 SHA-256을 후보와 대조했다. 운영 구성은 `f9db1bf09a58e4703db44719c135887201924beb960dead41b1888d8668806e6`, 로컬 구성은 `a931559a663d4d92a592f90805d31ca987ce9ebf3adffd6c514bb05ba7ad4b4e`로 일치했다. 복구본은 로컬 구성으로 빌드·기동해 위 표의 결과를 재현했다. 이 절차는 코드·설정 조합의 복구 실측이다. 운영 데이터 복구는 이번 측정 범위 밖이다.

## D1 한도와 프로비저닝 호출량

Cloudflare 공개 한도는 계정당 Free **10개**, Workers Paid **1,000,000개**다. Paid는 최초 100,000개를 포함한다. Client API 공개 요청 한도는 사용자·계정 토큰 기준 5분당 1,200회다. **카타 운영 계정 적용 한도·플랜·사용량과 실제 한도 도달 동작은 미검증**이다. [D1 공개 한도](https://developers.cloudflare.com/d1/platform/limits/) · [Client API 요청 한도](https://developers.cloudflare.com/fundamentals/api/reference/limits/)

`server/cell-storage.ts:startCell`을 격리 체크아웃에서 실행했다. `fetch`를 모의 응답으로 바꿔 생성·조회·초기화 호출을 계수했고 중앙 레지스트리의 D1 바인딩은 별도로 모의했다. 각 경로 1회, 예상 호출 순서 4/4 일치였다. [셀 프로비저닝 코드](../server/cell-storage.ts)

| 경로 | Cloudflare REST 호출 순서 | REST 총계 | 중앙 계정 D1 바인딩 |
|---|---|---:|---:|
| 신규 | DB 조회 → 생성 → 초기화 배치 | 3 | 2 |
| DB만 이미 존재 | DB 조회 → 초기화 배치 | 2 | 2 |
| 생성 응답 유실 후 재조회 성공 | DB 조회 → 생성 시도 → DB 재조회 → 초기화 배치 | 4 | 2 |
| 셀 레지스트리에 이미 존재 | 없음 | 0 | 1 |

초기화는 각 실행에서 SQL 11문장을 REST 배치 1회로 보냈다. 실제 REST 네트워크 호출은 0회였다. 따라서 이 수치는 코드 경로당 요청량이며 운영 응답 시간·429 발생점·처리량은 미측정이다.

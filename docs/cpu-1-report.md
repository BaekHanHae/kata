# 카타 Pages Functions CPU 계측 1차

계측 후보 `ecd38e1bee0ee667cb6102dc9f32c2930976ace3`을 Pages `kata`의 운영 `main`으로 배포했다. 배포 ID는 `7fc7b51b-faf2-41ee-ad72-d9cbf89b267c`, Cloudflare 생성 시각은 **2026-12-05 14:58:55 UTC**다. 프로젝트 API의 현재 운영 배포가 이 커밋을 가리키며 상태는 `success`이고 Functions 사용이 확인됐다. 운영 별칭, 배포 URL, 격리 클린 빌드의 `index.html` SHA-256이 일치했다. Wrangler 4.171.0의 배포 전·후 `pages secret list --project-name kata --env production`에서 기존 시크릿 이름 4개가 모두 일치했다. 공개 GET과 수동 대시보드 확인 이외의 운영 시험 입력은 보내지 않았다.

## 계측 지점과 데이터 범위

- Pages의 `functions/api/_middleware.ts`에서 `next()`를 한 번 호출한다. 기존 자동 생성 경로 11개를 `_routes.json`에 고정해 빈 API 경로나 정적 자산에 Functions가 추가 호출되지 않게 했다. 반환한 응답 객체와 던진 오류는 그대로 전달한다. [미들웨어](../functions/api/_middleware.ts) · [라우팅](../public/_routes.json)
- 응답 또는 예외로 돌아오는 호출마다 이벤트 이름과 허용 목록의 라우트 패턴·메서드, 상태와 경과 시간만 한 줄에 남긴다. 예외의 응답 상태는 null이다. URL, 쿼리, 헤더, 본문, 오류 메시지를 기록하지 않는다. CPU에 의해 실행이 중단되면 완료 로그까지 도달하지 않을 수 있다. 수집 필터는 그 경우에도 플랫폼 이벤트의 라우트를 허용 목록으로 치환한 뒤 수치만 남길 수 있다. [계측 코드](../server/request-timing.ts) · [수집 필터](../scripts/filter-pages-tail.ts)
- Wrangler 4.171.0의 Pages 구성 허용 목록에 `observability`가 없다. 운영 설정은 직전 커밋 전의 바이트와 동일하며 배포별 실시간 Pages tail을 사용했다. 애플리케이션의 `performance.now()` 차이는 응답까지의 시간이며, 클라우드 런타임에서는 I/O 사이에 시계가 갱신되지 않아 0이 나올 수 있다. 운영 CPU·플랫폼 전체 경과 시간은 tail 이벤트가 보낸 값이다. [Pages 실시간 로그](https://developers.cloudflare.com/pages/functions/debugging-and-logging/) · [Workers 시계](https://developers.cloudflare.com/workers/runtime-apis/performance/)
- 로컬 Node 22.23.5에서 완료 응답을 반환하는 모의 핸들러를 50,000회씩 호출했다. `/dev/null`로 한 줄을 보내는 계측 포함 호출의 프로세스 CPU는 약 **3.535µs/회**, 기본 호출은 **0.107µs/회**였다. 차이는 약 **3.43µs/회**다. Cloudflare의 수집 인프라 비용을 실측한 값은 아니다.
- 격리 체크아웃에서 `npm ci --offline`, `npm test` **74/74**, `npm run build`, Wrangler Functions 번들 빌드 및 배포 라우트 대조가 통과했다. 신규 회귀 2건은 응답 객체·상태·본문·예외 전달과 로그 필드 제한, 기존 API 범위를 검증한다. [신규 회귀](../validation/test-cpu-timing.ts)

## 로컬 프로파일

`node scripts/profile-pages-cpu.mjs 12`로 반복한다. 각 반복은 성공 경로를 같은 격리 fixture에서 새로 실행하며, TCP·운영 D1의 비용은 들어가지 않는다. 인증·셀 동기화는 SQLite D1 어댑터, 검색은 fake IndexedDB, MCP는 SDK 인메모리 연결, 라이브러리와 교환은 기존 격리 셀 서비스 시험을 쓴다. Node 프로세스 CPU에는 호스트 네이티브 스레드 작업이 포함될 수 있다. 인증은 새 auth 객체의 첫 세션 조회이며 동기화는 그 뒤 요청이다. [측정 명령](../scripts/profile-pages-cpu.mjs)

| Local operation | n | elapsed p50 ms | elapsed p95 ms | process CPU p50 ms | process CPU p95 ms |
|---|---:|---:|---:|---:|---:|
| library preview | 12 | 6.865 | 7.191 | 7.070 | 7.582 |
| library apply | 12 | 3.334 | 3.430 | 3.354 | 3.448 |
| auth session | 12 | 15.905 | 20.519 | 19.677 | 26.908 |
| GET /api/documents | 12 | 4.462 | 4.649 | 4.452 | 4.641 |
| exchange seal | 12 | 7.930 | 9.705 | 9.666 | 13.725 |
| exchange receive | 12 | 5.720 | 7.308 | 14.509 | 19.111 |
| local search | 12 | 0.314 | 0.358 | 0.278 | 0.317 |
| MCP estimate_propose | 12 | 1.040 | 1.160 | 1.030 | 1.152 |
| MCP estimate_read | 12 | 0.395 | 0.452 | 0.391 | 0.445 |
| MCP estimate_validate | 12 | 0.316 | 0.392 | 0.312 | 0.388 |

## 운영 집계와 배포 후 확인

배포에 지정한 Pages tail에서 받은 호출만 집계한다. 운영 공개 확인에는 계정 없이 GET만 사용했다. 문서 동기화·플러그인의 401은 세션 확인 후 조기 종료, MCP·라이브러리·교환의 405는 지원 메서드 검사까지의 수치다. 인증된 작업의 비용을 나타내지 않는다. `GET /api/auth/*`의 200에는 자연 유입과 공개 세션 확인을 함께 담았다. CPU p50은 정렬한 관측값의 최근접 순위다. 표본이 적어 최댓값을 함께 표기한다.

관측 창은 UTC `2026-12-05T15:00:47Z` tail 시작부터 `2026-12-05T15:10:22Z` 종료 확인까지 약 9분이다. 호출 **39건** 중 플랫폼 CPU가 있는 호출 **39건**, 구조화 완료 로그가 정확히 한 줄인 호출 **39건**, 플랫폼 `exceededCpu` **0건**이었다. 공개 GET 점검은 15:02:15~15:02:25 UTC에 세 번씩 실행했다.

| 순위 | 운영 경로 | HTTP 또는 결과 | n | CPU p50 ms | CPU 최대 ms | 플랫폼 경과 p50 ms | 앱 경과 p50 ms |
|---:|---|---:|---:|---:|---:|---:|---:|
| 1 | `GET /api/cell/plugins` | 401 | 3 | 36 | 47 | 47 | 0 |
| 2 | `GET /api/auth/*` | 200 | 21 | 21 | 42 | 185 | 144 |
| 3 | `GET /api/cell/status` | 401 | 3 | 16 | 40 | 20 | 0 |
| 4 | `GET /api/documents` | 401 | 3 | 6 | 22 | 6 | 0 |
| 5 | `GET /api/cell/library` | 405 | 3 | 4 | 8 | 4 | 0 |
| 6 | `GET /api/cell/exchange` | 405 | 3 | 2 | 4 | 5 | 0 |
| 7 | `GET /api/mcp` | 405 | 3 | 1 | 5 | 1 | 0 |

Cloudflare 프로젝트 API의 `production_script_name`과 Pages Metrics GraphQL 집계의 스크립트 이름이 일치했다. 배포 뒤 14:59:00~15:07:10 UTC의 플랫폼 집계는 성공 36건, 오류 0건, CPU p50 **18.888ms**, p99 **79.595ms**였다. tail의 관측 창·집계 방식이 다르므로 두 수치를 병합하지 않았다. 본인 결정으로 화면 직접 확인을 뮤즈의 Chrome Metrics 확인(최근 24시간 CPU 초과 906건, CPU p50 약 14.9ms)과 Pages Metrics API 집계의 방향 일치로 대체했다. 요청별 로그 유입은 배포에 연결한 Wrangler tail에서 확인했다. [Pages Metrics와 CPU 시간](https://developers.cloudflare.com/pages/functions/metrics/)

## 다음 최적화 후보

운영에서 정상 상태까지 표본이 모인 `GET /api/auth/*`를 먼저 조사한다. `/api/cell/plugins`와 `/api/cell/status`는 인증 전후 경계를 나누어 재검증할 후보이며, 이번 수치는 공개 401 요청의 작은 표본이다. 인증된 문서 동기화, 라이브러리 반입, 전송, MCP 실행은 운영 순위에 넣을 표본이 부족하다. 로컬에서 큰 비용이 나온 라이브러리 미리보기와 교환 처리는 운영 성공 표본을 확보할 때 대조한다. 검색은 현재 클라이언트의 IndexedDB 경로다.

## 공개 점검 요청 없이 추가 관측

같은 운영 배포를 UTC 15:13:19~15:16:29에 다시 관측했다. 점검 요청을 보내지 않은 이 구간의 호출 6건은 모두 `GET /api/auth/*`의 HTTP 200이었다. 6건 모두 한 줄의 실행 로그와 플랫폼 CPU가 있었다.

| 운영 경로 | n | CPU 최저 ms | CPU p50 ms | CPU 최대 ms |
|---|---:|---:|---:|---:|
| `GET /api/auth/*` | 6 | 16 | 19 | 26 |

배포 직후부터 15:14:24까지의 Pages Metrics 집계는 성공 49건, 오류 0건, CPU p50 21.535ms, p99 79.595ms였다. 플랫폼 집계와 추가 tail은 관측 창이 다르다. 이 두 구간은 인증 경로의 조사 우선순위를 뒷받침한다. 인증된 다른 업무 경로의 성공 CPU 표본은 추가로 들어오지 않았다.

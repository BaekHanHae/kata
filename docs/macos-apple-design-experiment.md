# KATA macOS 디자인 실험 — Maru 독립 검토

2026-12-12 · 구현 및 자체 검증 완료 · 독립 검토 대기

## 실행 환경과 범위

Codex Local에서 사용자 Mac의 `/Users/hanhaebaek/dev/kata`가 `BaekHanHae/kata` 체크아웃임을 확인했다. 로컬 브랜치와 등록된 두 작업 공간, 가져온 원격 브랜치의 트리에서 Swift 소스나 Xcode 프로젝트를 찾지 못했다. `main`의 `20f4f0d`에서 별도 작업 공간과 `experiment/macos-apple-design` 브랜치를 만들었다. 원래 체크아웃의 미추적 파일 두 개와 `p2-4` 작업 공간은 그대로였다.

실험은 React 작업 공간에서 `?presentation=macos`를 명시한 Mac 브라우저에 적용한다. 860px 이하에서는 기존 메뉴와 화면 배치를 사용한다. Chrome의 플랫폼 정보 또는 Safari의 플랫폼·터치 정보로 활성화를 판단한다. 브라우저가 플랫폼을 숨기거나 다른 값으로 보고하면 기본 화면이 표시된다. 모바일의 데스크톱 모드를 걸러내기 위한 터치점 조건 때문에 향후 터치 지원 Mac에서는 Safari 분류를 다시 검증해야 한다.

`BRAND.md`의 Pretendard, Lucide, 라이트·다크 색상과 상태 토큰을 사용했다. `DATA-DESIGN.md`의 핀 중심 탐색, 단일 실행창, 입력과 View의 역할을 유지했다. 로드맵과 기존 작업 공간, 런처, 보드, 지도, 문서 검토 흐름을 확인한 뒤 변경 범위를 데스크톱 작업 공간의 바깥 틀로 제한했다.

## 변경

| 파일 | 내용 |
| --- | --- |
| `src/App.tsx` | 플랫폼과 URL 조건으로 실험을 켠다. 기존 사이드바 버튼에 Lucide 아이콘, 한·영·일 이름, 펼침 상태와 제어 대상을 제공한다. 사이드바가 접히면 내부 컨트롤은 포커스 순서에서 빠진다. 기존 실행창 버튼에 ⌘K를 표시한다. |
| `src/mac-desktop.css` | 사이드바 폭과 상단 바 높이, 탐색 여백과 토글 상태를 조정한다. KATA의 기존 화면·상태 토큰을 쓴다. |
| `src/styles.css` | 실험 스타일시트를 불러온다. |
| `docs/evidence/macos-apple-design/` | 상류 버전, 브라우저 측정과 Safari 결과, 전후 캡처를 보관한다. |

구현 커밋은 `63eb502181f2d754d24533a45719c17f9edd9f6d`다. 코덱, 데이터 스키마, 저장·동기화, 후보/확정 판정, 확인·내보내기 처리, 앱 의존성 및 배포 설정은 소스 차이에서 변경이 없다.

## 설계 근거와 프로젝트 로컬 고정

Apple의 macOS 디자인, Toolbars, Sidebars, Layout, Dark Mode에서 좁아진 창의 기능 유지, 접을 수 있는 탐색 영역, 자주 쓰는 명령과 단축키의 가시성을 참고했다. 적용은 KATA의 웹 컨트롤과 브랜드 토큰 안에서 이루어졌다. [macOS 디자인](https://developer.apple.com/design/human-interface-guidelines/designing-for-macos) · [Toolbars](https://developer.apple.com/design/human-interface-guidelines/toolbars) · [Sidebars](https://developer.apple.com/design/human-interface-guidelines/sidebars) · [Layout](https://developer.apple.com/design/human-interface-guidelines/layout) · [Dark Mode](https://developer.apple.com/design/human-interface-guidelines/dark-mode)

`dickwu/apple-design-skill`의 [고정 리비전](https://github.com/dickwu/apple-design-skill/tree/244c4464ceac61de5aedbf5e406fe4734bade999)에서 `SKILL.md`, MIT 라이선스와 NOTICE, 웹·크로스플랫폼 참고 파일, 스크립트의 의존성을 검사했다. 공식 HIG 원문을 포함하지 않는 상류의 경량 플러그인 배포본과 MIT 라이선스를 이 작업 공간의 `.agents/skills/apple-design`에만 설치했다. [고정 기록](evidence/macos-apple-design/skill-lock.json)에 원본 저장소, 커밋, 파일 트리와 설치 경로를 남겼다. 상류 스크립트 실행은 Node 내장 모듈만 쓰는 대비 계산으로 제한했다. npm 앱 의존성은 추가하지 않았다.

별도 체크아웃에서도 고정 파일의 커밋과 트리를 확인한 뒤 `git archive <commit> plugin/skills/apple-design`을 `.agents/skills/apple-design/`에 경로 앞 세 부분을 제거해 풀고, 같은 커밋의 `LICENSE`를 복사하면 된다. 기존 프로젝트 스킬 저장 방식에 따라 설치된 복사본은 Git에서 제외된다.

## 검증 및 측정

실제 Mac, Apple Silicon, macOS 27.2.1 (26B131), 저장소 지정 Node 22.23.5와 npm 10.9.9를 사용했다.

| 항목 | 기준선 | 실험 |
| --- | ---: | ---: |
| `npm run build` | 통과 | 통과 |
| `npm test` | 81/81 | 81/81 |
| 사이드바 너비 | 280px | 232px |
| 상단 바 높이 | 66px | 57px |
| 대화 영역 | 1000 × 659.3px | 1048 × 668.3px |
| 문서 카드 너비 | 860px | 860px |
| 전체 화면 가로 넘침 | 0px | 0px |
| gzip 기준 진입 CSS + JS | 220.75kB | 221.28kB |

치수는 1280 × 900 CSS px에서 기본 영문 샘플 견적서로 측정했다. 대화 영역이 48px 넓어지고 9px 높아졌다. CSS + JS 증가는 0.53kB다. 두 빌드 모두 기존 500kB 청크 경고가 나왔다. 이 수치는 렌더링 속도나 업무 처리 시간을 측정한 결과와 구분한다.

새 ⌘K 표식은 기존 배경 대비 라이트·다크에서 각각 5.77:1, 8.37:1이다. 열린 사이드바 버튼 아이콘은 9.46:1, 9.91:1이다. 사이드바 보조 텍스트는 5.24:1, 7.77:1이다. 브라우저 전체 접근성 심사를 대신하는 수치로 사용하지 않는다.

### Chrome과 WebKit

실제 Google Chrome 158.0.8127.108과 Playwright 1.66.0의 WebKit 27.2에서 라이트·다크 화면을 캡처했다. 모션 중간 프레임을 피하도록 실험과 기준선에 같은 초기 스크롤 위치를 사용했다.

| 브라우저 | 라이트 | 다크 |
| --- | --- | --- |
| Chrome | [전](evidence/macos-apple-design/chrome-light-before.png) · [후](evidence/macos-apple-design/chrome-light-after.png) | [전](evidence/macos-apple-design/chrome-dark-before.png) · [후](evidence/macos-apple-design/chrome-dark-after.png) |
| WebKit | [전](evidence/macos-apple-design/webkit-light-before.png) · [후](evidence/macos-apple-design/webkit-light-after.png) | [전](evidence/macos-apple-design/webkit-dark-before.png) · [후](evidence/macos-apple-design/webkit-dark-after.png) |

두 엔진에서 URL 미지정과 잘못된 옵션, Windows·Linux·iPadOS 플랫폼 모의, 390px·860px의 기존 메뉴, 861px에서 영·한·일 도구 모음의 가로 넘침, 접힌 사이드바의 `inert`, ⌘K 입력 포커스와 빈 검색창에서 Escape 닫기를 확인했다. 기본 화면과 390px·860px 화면의 같은 스크롤 위치에서 얻은 PNG는 대응하는 기준선 캡처와 바이트 단위로 일치했다.

기준선과 실험에서 게스트가 필수 필드 질문을 받고, Shift+Enter로 줄바꿈하고 Enter로 제출하는 흐름을 반복했다. 확정 전에는 작업지시가 검색에 나타나지 않았고, 확정 후에는 저장, 문서/데이터 보기, 검색, 핀 고정과 새로고침 후 재열기가 동작했다. 보드, 관계 지도, 빈 초안함 진입도 확인했다. [전 측정 JSON](evidence/macos-apple-design/before-metrics.json) · [후 측정 JSON](evidence/macos-apple-design/after-metrics.json) · [브라우저 검증 기록](evidence/macos-apple-design/browser-regression.log)

### 설치된 Safari

Safari 27.2 WebDriver는 Remote Automation 설정이 꺼져 있어 세션을 열 수 없었다. 브라우저 설정 변경 없이, Mac에 설치된 Safari에서 로컬 페이지를 열고 같은 출처에 제공한 빌드로 게스트 확인을 실행했다. 기존 화면과 실험 전환, 사이드바 접기와 포커스 제외, 합성 ⌘K 입력과 검색 포커스, 좁은 창 메뉴 열기를 통과했다. Chrome과 WebKit에서 물리 키에 대응하는 브라우저 자동화 입력을 별도로 사용했다. [Safari 결과 JSON](evidence/macos-apple-design/safari-result.json)

### 미검증 범위

브라우저 확인은 운영 데이터와 분리된 로컬 게스트 및 샘플 문서에서 수행했다. 계정 로그인, 원격 동기화, 실제 마이크, 스크린 리더, 실물 Windows·Linux·iPad 및 Safari 전후 캡처는 이번 결과의 범위 밖이다. 기존 개발 서버가 기준선에서 세션 처리 중 브라우저 오류를 냈으므로 검증은 `npm run build`로 만든 정적 산출물로 진행했다. 사용성의 독립 평가와 제품 채택 여부는 별도다.

## Maru 검토 경로

Maru의 읽기 전용 검토 지점은 이 보고서와 실험 브랜치의 `20f4f0d…63eb502` 구현 차이다. 기본 경로와 Mac 활성화 조건, 후보/확정 경계, 화면 증거와 한계를 독립적으로 확인할 수 있다. 로컬 재현은 Node 22.23.5에서 `npm ci`, `npm test`, `npm run build` 실행 후 `dist`를 로컬에 제공하고 Mac에서 `/`와 `/?presentation=macos`의 게스트 작업 공간을 비교하면 된다.

확인된 Maru 전용 수신 경로가 없어 GitHub 실험 브랜치에 증거를 게시했다. 직접 전달과 독립 검토 결과는 대기 상태다. `main` 병합, PR 생성, 운영 배포는 수행하지 않았다.

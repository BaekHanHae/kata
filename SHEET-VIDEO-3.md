# SHEET-VIDEO-3 — 설명 영상에 배경음악 + 나레이션 추가

작성: Muse (2026-11-26). 실행: Codex.
대상: `video/explainer/kata-explainer.mp4` (37초, 현재 무음). 영상 스트림은 재인코딩하지 않고 오디오만 합성한다.

## 나레이션 (Muse가 생성 완료 — 장면별 MP3)

영상 화면 문구가 영어이므로 나레이션도 영어다. 아래 URL에서 내려받아 `video/explainer/assets/`에 같은 이름으로 저장하고 커밋하라. 링크 만료: 2026-11-28 14:15 JST — 만료됐으면 중단하고 보고하라.

| 파일 | 시작 | 길이 | 대본 |
|---|---|---|---|
| scene1.mp3 | 0초 | 3.2초 | "It starts as one loose sentence, just as you'd say it." |
| scene2.mp3 | 5초 | 5.4초 | "Kata reads it as a work order: assignee, due date, and tasks, each in its place." |
| scene3.mp3 | 12초 | 5.4초 | "If something is missing, it asks. Nothing is guessed, and nothing incomplete is saved." |
| scene4.mp3 | 19초 | 4.3초 | "One document, two views: prose to read, fields to check." |
| scene5.mp3 | 25초 | 4.4초 | "An approved estimate becomes the invoice, with the same items and the same amount." |

- scene1: https://muse.ai/files/1358227540712926/2343805196409732/npjwenkg1o87tiyxms520wsf/scene1.mp3
- scene2: https://muse.ai/files/1358227540712926/1175017098819734/gmsh5irqhuz91jla2vq3tb7j/scene2.mp3
- scene3: https://muse.ai/files/1358227540712926/2533869373808317/8xima1rcz2nzd7g00vy1tybh/scene3.mp3
- scene4: https://muse.ai/files/1358227540712926/1863086031393638/se5me57hhw9ppvsygkgf6uk9/scene4.mp3
- scene5: https://muse.ai/files/1358227540712926/2188114615131105/3b382t0ca42de7u2bhb787yb/scene5.mp3

마지막 장면(32–37초, 워드마크+모토)은 가독성을 위해 나레이션 없이 음악만 남긴다.

## 배경음악

- 로열티프리/CC0 기악곡, 보컬 없음, 차분한 기업용 톤, 37초 이상 또는 자연스럽게 이어 붙일 수 있는 곡. 파일도 `video/explainer/assets/`에 커밋한다.
- 나레이션이 있는 구간에서는 음악을 나레이션보다 충분히 낮게(약 −20dB) 깔고, 마지막 2초는 페이드아웃한다.
- 출처와 라이선스를 `video/explainer/REVIEW.md`에 기록한다.

## 합성과 교체

- FFmpeg로 기존 MP4의 영상 스트림을 복사(copy)한 채 오디오 트랙만 합성해 `video/explainer/kata-explainer.mp4`를 교체한다 (무음 원본은 git 이력에 남는다).
- 홈페이지 임베드는 같은 파일명을 쓰므로 마크업 변경은 없어야 한다. 다르면 그 사실도 보고하라.

## 완료 조건

- 완성 파일에 오디오 스트림이 있고 전체 길이가 37.0초 ±0.3초다.
- 나레이션 5개가 각 장면 구간 안에 들어간다 (다음 장면으로 넘어가지 않는다).
- `kata-home`만 재배포한다 (앱 `kata`는 건드리지 않는다). 라이브 페이지에서 클릭 재생 시 소리가 나고, 재생 전 MP4 요청이 없는 기존 동작(preload=none)도 유지된다.
- REVIEW.md에 나레이션 대본·배경음악 출처/라이선스·합성 방식을 기록한다.

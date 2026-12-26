# 개발 및 운영 가이드

[프로젝트 소개](../README.md) · [이용 가이드](guide.md)

[로컬 실행](#로컬-실행) · [동작 방식](#동작-방식) · [API](#http-api와-websocket) · [관리자 설정](#관리자-설정) · [배포 및 운영](#배포-및-운영)

## 로컬 실행

Node.js 24 권장(최소 22.18). 커스텀 서버가 Next.js와 기존 API·WebSocket을 같은 포트에서 실행합니다. 별도 DB 설치는 필요 없습니다.

```sh
npm ci
npm run dev
```

- 개발: [키오스크](http://127.0.0.1:5173/) · [스트리머](http://127.0.0.1:5173/live) · [좌석표](http://127.0.0.1:5173/live/seats) · [개인 타이머](http://127.0.0.1:5173/pomodoro) · [타이머 제어 팝업](http://127.0.0.1:5173/live/pomodoro) · [상태 확인](http://127.0.0.1:5173/healthz)
- 기존 수동 검증용 DB로 이어서 실행하려면 `DATABASE_PATH=./data/manual.sqlite npm run dev`를 사용합니다. DB 기본값은 `./data/room.sqlite`입니다.
- 프론트 변경은 Fast Refresh로 반영됩니다. Node.js 서버 코드 변경 시 개발 서버를 재시작합니다. `next dev`나 `next start`만 실행하면 기존 API와 실시간 통신을 사용할 수 없습니다.
- 기본 호스트는 `127.0.0.1`, 포트는 개발 5173, 빌드 실행 시 13500입니다. `HOST`, `PORT`, `DATABASE_PATH`로 조정할 수 있습니다. 운영에서는 `PUBLIC_ORIGIN`을 외부 HTTPS 주소로 지정해 Secure 쿠키와 Origin 검사를 적용합니다.

### 검증 및 빌드 실행

전체 검증에는 Docker Compose CLI가 필요합니다.

```sh
npx playwright install chromium --only-shell
npm run check
npm start
```

`npm run check`는 서버 테스트, Next.js 타입 검사·빌드, 독립된 메모리 DB를 쓰는 Chromium 통합 테스트, Compose 설정 검사를 순서대로 실행합니다. 테스트용 포트는 14679이며 운영 기록을 사용하지 않습니다. 통합 테스트는 자바스크립트 없이 받는 초기 HTML과 이후 브라우저 상호작용을 모두 확인합니다.

입실 경쟁 실험은 `node docs/bench/seat-race.mjs`로 따로 실행합니다. [회차별 측정 결과](bench/results.json)를 참고하세요.

## 동작 방식

[App Router](../app/)가 키오스크, 스트리머, 좌석표, 기기 연결, 스터디 티켓 인증 경로를 담당합니다. [Node.js 진입점](../server/index.ts)은 [기존 HTTP 서버](../server/http.ts)에서 API·WebSocket과 OBS 이전 주소를 먼저 처리하고 페이지와 정적 리소스 요청을 Next.js에 전달합니다. 하나의 프로세스와 Docker 컨테이너를 유지합니다.

좌석표와 인증 페이지는 처음부터 공개 데이터가 포함된 HTML을 반환합니다. [서버 렌더링용 조회](../app/public-data.ts)는 내부 HTTP 주소만 사용하고, 사용자 쿠키를 전달하거나 응답을 캐시하지 않습니다. 개인 스터디 티켓, 사용자 정보, 응원 메시지는 브라우저에서만 요청합니다. 기기 연결 토큰은 URL 해시에서만 읽습니다.

서버는 내장 SQLite와 WAL을 사용합니다. 만료된 좌석 해제와 새 스터디 티켓 발급을 한 트랜잭션에서 처리합니다. 열린 스터디 티켓에 좌석별·사용자별 유일 인덱스를 두어 동시 입실을 방지합니다.

서버가 요청을 받기 시작할 때 Next.js 빌드 ID(개발 모드는 `development`)와 적용 시각을 SQLite `app_versions`에 기록합니다. 같은 빌드 재시작은 건너뛰고 롤백도 새 이력으로 남깁니다. [업데이트 안내](../src/update-notice.tsx)는 처음 화면을 열 때, 1분마다, 탭 표시 상태가 바뀔 때와 네트워크 복구 시 현재 빌드와 DB의 최신 빌드를 비교합니다. 알림 하단에 남은 초를 표시하고 30초 뒤에 퇴실 없이 자동으로 새로고침합니다. **다시 시작**은 즉시 새로고침하며 **나중에**·닫기·Esc는 자동 새로고침을 취소하고 같은 버전의 알림을 30분 미룹니다. 일회용 QR 정보가 사라질 수 있는 기기 연결 화면과 읽기 전용 OBS 타이머는 제외합니다.

쿠키에는 임의의 256비트 토큰을 사용하고 DB에는 토큰 해시만 저장합니다. WebSocket 연결과 만료 알림은 한 프로세스에서 관리하므로 **단일 인스턴스**로 실행합니다. 연결이 끊기면 재접속과 주기적 조회를 병행합니다. 좌석 메뉴는 [동작 목록](../src/seat-actions.tsx)에 아이콘·제목·패널을 추가해 확장합니다.

## HTTP API와 WebSocket

| 요청 | 역할 |
| --- | --- |
| `GET /api/room` | 익명 쿠키 발급, 서버 시각·오늘 이용자 수·점유 좌석·내 좌석 조회 |
| `POST /api/room` | 입실: `{"seat":8,"minutes":90}`, 충돌 시 409 |
| `PATCH /api/room` | 모드 변경. `id`, `mode`(study 또는 rest), `expectedRevision`(현재 modeRevision). 서버 시각으로만 집계하며 만료·중복·이전 버전 요청은 409 |
| `PATCH /api/room` | 내 좌석 연장. `id`(스터디 티켓), `minutes`(30·60·120), `expectedEndsAt`(확인한 퇴실 예정 시각, Unix 밀리초). 중복·만료·한도 초과는 409 |
| `DELETE /api/room` | 내 현재 스터디 티켓의 `{"id":"…"}`로 조기 퇴실 |
| `GET /api/history?offset=0` | 내 스터디 티켓 20개와 전체 장수·누적 순공시간 |
| `POST /api/nickname/check` · `POST /api/nickname` | `{"nickname":"열공_01"}`으로 사용 가능 여부 확인·저장. 규칙 위반 시 400, 중복 시 409 |
| `GET /api/rankings?period=weekly` | 일간·주간·월간(`daily`·`weekly`·`monthly`) 순공시간 랭킹과 내 기록 |
| `GET /api/version` | 사용자 쿠키 발급 없이 현재 적용된 빌드 ID 조회 (캐시 안 함) |
| `GET /api/seats` | 사용자 쿠키 없이 오늘 이용자 수(`todayUsers`)·좌석·퇴실 시각·공개 공부 상태 조회 |
| `GET /api/timer` · `POST /api/timer` | 제어 키(Bearer)로 방송 타이머 조회·생성·변경. DB에는 키의 해시만 저장하며, 이전 버전의 중복 변경은 409로 거절 |
| `GET /api/timer?source=…` · `WS /api/ws?timer=…` | 송출용 읽기 전용 주소로 현재 타이머와 서버 시각 조회·구독. 좌석·개인 이벤트와 분리 |
| `WS /api/ws` | 접속·입실·연장·퇴실·만료·상태 변경 및 한국 시간 자정에 좌석표와 오늘 이용자 수 전송. 방송은 `?public=1`로 개인 신호 제외 |
| `POST /api/status` | 내 현재 스터디 티켓의 `{"id":"…","message":"집중 중"}`으로 상태 설정. 빈 문자열로 삭제, 입실당 10초에 10회까지 |
| `POST /api/cheers` | 좌석·방문 식별값·메시지 전송. 한 발신자는 5초 간격, 같은 방문에는 1분 간격 |
| `GET /api/verify/:id` | 무작위 UUID로 스터디 티켓 한 장만 조회 |
| `POST /api/devices/issue`, `redeem`, `revoke` | 일회성 기기 연결·복구 토큰 발급, 사용, 미사용 토큰 폐기 |
| `/api/inquiries` | 내 문의 목록과 답변 조회, 작성, 답변 전 수정, 삭제 |
| `GET /api/admin/session` · `POST /api/admin/login`, `password`, `logout` | 관리자 인증, 비밀번호 변경과 로그아웃 |
| `GET /api/admin/overview` | 사용자·좌석·문의 통계와 최근 활동 |
| `/api/admin/users` · `/api/admin/inquiries` · `/api/admin/notices` | 관리자 전용 조회·추가·수정·삭제. 문의 수정은 관리자 답변 등록 |

## 관리자 설정

- 관리자 페이지는 `/admin`입니다. 첫 실행에만 `admin` / `password`를 생성합니다. 로그인 후 8~128자의 새 비밀번호로 변경해야 관리 기능이 열립니다. 변경 시 다른 관리자 세션이 종료되며 세션 유효 시간은 8시간입니다.
- 로컬에서 직접 접속할 때를 제외하고 최초 설정에는 서버에서만 확인할 수 있는 코드가 추가로 필요합니다. 서버의 Compose 디렉터리에서 `docker compose exec web node server/setup-code.ts`를 실행합니다. Node로 구동한다면 서버와 같은 환경 및 DB 경로에서 `node server/setup-code.ts`를 실행합니다. 첫 비밀번호 변경 시 코드는 폐기됩니다.
- 사용자 관리는 표시 번호가 아닌 DB의 고유 ID를 기준으로 합니다. 추가 시 5분간 한 번만 쓸 수 있는 기기 연결 링크가 발급됩니다. 입실 중에는 삭제할 수 없으며 삭제하면 관련 티켓·문의·닉네임·기기 연결도 제거됩니다.
- 상단 메뉴의 **문의하기**에서 내 문의와 관리자 답변을 확인합니다. 문의는 사용자당 시간당 10건까지 작성할 수 있고 답변 전에는 수정할 수 있습니다. 연결한 다른 기기에서도 같은 문의 내역이 보입니다.
- 공지는 공개 상태인 최근 5건을 표시합니다. 게시·수정·비공개 전환·삭제가 WebSocket으로 반영되고, 재접속 시 서버에서 최신 목록을 받습니다. 문의 내용은 공개 채널로 보내지 않습니다.
- 기존 운영 서버에서는 앱 배포와 별도로 [Nginx 설정](../deploy/nginx.conf)의 요청 본문 제한(16k) 및 PATCH 제한을 반영하고 설정 검사 후 다시 로드합니다. 이전 1k 제한에서는 긴 한글 문의나 공지가 거절될 수 있습니다.

## 배포 및 운영

로컬에서 `npm run check`를 실행한 뒤 사용자가 직접 테스트하고 승인한 경우에만 main에 푸시합니다. [GitHub Actions](../.github/workflows/image.yml)는 PR에서는 검증만 수행하고, main에서는 Chromium 통합 테스트 → 서버 테스트 및 Linux amd64 이미지 빌드 → GHCR 게시 → SSH를 통한 [Compose](../compose.yaml) 배포 → 외부 HTTPS·WebSocket 점검을 진행합니다. 서버는 최신 태그 대신 커밋 SHA를 사용하며 컨테이너 상태 또는 내부 좌석 API 확인 실패 시 이전 이미지로 되돌립니다.

서버 최초 구성 시 [배포 스크립트](../deploy/release.sh)는 `/usr/local/bin/wildstudyroom-release`에 root 소유로 설치합니다. 전용 공개키는 `restrict,command="/usr/local/bin/wildstudyroom-release"`로 제한하고, 개인키와 별도 검증한 호스트 키 행을 각각 Actions secrets `STUDY_DEPLOY_KEY`, `STUDY_KNOWN_HOSTS`에 등록합니다. 서버의 `~/wildstudyroom`에 Compose 파일과 현재 SHA를 적은 .env가 필요합니다. 인프라 설정 변경은 앱 이미지와 별도로 반영합니다.

`README.md`와 `docs/`만 바뀐 main 푸시는 빌드와 배포를 시작하지 않습니다. 이미 진행 중인 코드 배포는 이후 문서 변경만으로 취소되지 않습니다. 경로를 바꿀 때는 워크플로의 `paths-ignore`와 `release_tree`를 함께 수정합니다. 수동 실행과 PR 검증에는 이 필터를 적용하지 않습니다.

운영 컨테이너는 메모리 상한 320 MiB, 소프트 예약 128 MiB로 설정합니다. cgroup v2의 systemd 드라이버에서는 상위 슬라이스도 `sudo systemctl set-property system.slice MemoryLow=128M`으로 설정해야 메모리 압박 시 보호가 적용됩니다. 예약량만큼 메모리를 미리 점유하지 않으며, 메모리 부족에 따른 강제 종료를 완전히 막지는 못합니다. 상태 검사는 Node.js를 매번 실행하지 않고 Alpine의 wget으로 `/healthz`를 시작 중 3초, 정상 시 60초 간격으로 확인합니다.

최초 실행 또는 수동 롤백:

```sh
# compose.yaml이 있는 서버 디렉터리에서 실행
echo "IMAGE_TAG=<배포할 전체 커밋 SHA>" > .env
docker compose pull
docker compose up -d --wait
curl -f http://127.0.0.1:13500/healthz
```

- 외부에는 Nginx만 노출합니다. [인증서 발급용 설정](../deploy/acme.conf)으로 HTTP-01을 진행한 뒤 [HTTPS 설정](../deploy/nginx.conf)과 [인증서 갱신 훅](../deploy/renew-nginx)을 적용합니다. 다른 도메인을 쓰면 설정의 도메인·인증서 경로와 `PUBLIC_ORIGIN`도 함께 바꿉니다.
- `wildstudyroom_records` 볼륨에 기록이 유지됩니다. 볼륨 삭제 옵션을 사용하지 마세요. 백업은 SQLite의 온라인 백업 API를 사용하거나 쓰기 중지 후 WAL을 포함한 볼륨 단위로 진행합니다.
- 롤백 시 기존 DB 스키마와 호환되는 이전 SHA로 `IMAGE_TAG`를 변경한 뒤 다시 배포합니다.

폰트: [Galmuri](../public/fonts/Galmuri-LICENSE.txt) · [Pretendard](../public/fonts/Pretendard-LICENSE.txt), SIL Open Font License 1.1.

# 야생 스터디룸

라이브 방송을 켜고 같은 공간에서 공부하는 **24석 온라인 독서실**입니다. 회원가입이나 카메라·마이크 권한 없이 참여할 수 있습니다.

[시청자 입실](https://study.seungjuh.com/) · [입장 QR 방송 화면](https://study.seungjuh.com/live) · [좌석표 전용](https://study.seungjuh.com/live/seats)

![야생 스터디룸 좌석 키오스크](docs/kiosk.png)

## 방송에서 사용하기

일반 입실 화면에는 방송 메뉴가 없습니다. 방송자는 `/live`로 직접 접속하거나 아래 주소를 OBS 브라우저 소스에 넣습니다. 기존 OBS 주소 `/streamer`는 `/live`로, `/streamer/seats`와 `/seats`는 `/live/seats`로 이동합니다. 별도 로그인 없이 주소로 접근할 수 있는 읽기 전용 화면입니다. 방송 화면에는 이름, 게스트 번호, 개인 영수증, 응원 메시지가 나오지 않습니다.

| 화면 | 주소 | 용도 |
| --- | --- | --- |
| 입실 키오스크 | https://study.seungjuh.com/ | 시청자 참여, 응원, 내 기록 |
| 방송 화면 | https://study.seungjuh.com/live | 시계와 QR 코드로 참여 안내 |
| 좌석표만 | https://study.seungjuh.com/live/seats | 1920×1080·1280×720 가로 방송 또는 세로 방송. Esc로 방송 화면 복귀 |

![좌석표 전용 화면 예시](docs/seats.png)

1. 시청자는 빈자리를 고르고 30분, 1시간, 90분, 2시간, 3시간, 4시간 중 하나를 선택합니다. 자리에 표시되는 것은 한국 시간 기준 **퇴실 예정 시각**입니다. 다음 날이면 +1이 붙습니다.
2. 키오스크에서 다른 사람의 자리를 누르면 **응원 메시지 보내기**가 열립니다. 60자까지 직접 적거나 추천 문구를 선택하세요. 받는 사람만 **받은 응원**에서 현재 입실의 최근 20개를 볼 수 있습니다. 발신자가 입실 중이면 좌석 번호가 표시됩니다. 새 자리 주인에게 잘못 전달되지 않으며 퇴실·만료 시 삭제됩니다.
3. 브라우저를 닫아도 시간은 흐릅니다. 일찍 끝내면 **퇴실하기**를 눌러 주세요. **내 영수증**에서 이전 기록과 누적 시간을 보고 PNG를 저장할 수 있습니다.

## QR 코드 구분

- **영수증 인증**: 화면과 PNG의 QR은 같은 읽기 전용 주소입니다. 링크를 아는 사람은 해당 회차만 볼 수 있습니다. 공부 중에는 입실 후 경과 시간이, 퇴실 후에는 서버에 기록된 실제 이용 시간이 표시됩니다. 집중도를 측정하는 기능은 아닙니다.
- **게스트 → 다른 기기 연결**: 5분 동안 한 번 사용할 수 있습니다. 새 기기에서 승인하면 같은 게스트의 좌석과 기록을 공유합니다.
- **게스트 → 복구 QR 만들기**: 쿠키를 지우기 전에 PNG로 보관합니다. 1년 내 한 번만 사용할 수 있으며 새로 발급하면 이전 QR은 무효입니다. 이미 기록이 있는 브라우저의 정보는 덮어쓰지 않습니다.

**개인 연결·복구 QR은 방송에 띄우거나 공유하지 마세요.** 기록을 열람하고 퇴실할 수 있는 권한입니다. 게스트 번호만으로는 복구할 수 없습니다.

## 로컬 실행

Node.js 24 권장(최소 22.18). 커스텀 서버가 Next.js와 기존 API·WebSocket을 같은 포트에서 실행합니다. 별도 DB 설치는 필요 없습니다.

```sh
npm ci
npm run dev
```

- 개발: [키오스크](http://127.0.0.1:5173/) · [스트리머](http://127.0.0.1:5173/live) · [좌석표](http://127.0.0.1:5173/live/seats) · [상태 확인](http://127.0.0.1:5173/healthz)
- 기존 수동 검증용 DB로 이어서 실행하려면 `DATABASE_PATH=./data/manual.sqlite npm run dev`를 사용합니다. DB 기본값은 `./data/room.sqlite`입니다.
- 프론트 변경은 Fast Refresh로 반영됩니다. Node.js 서버 코드 변경 시 개발 서버를 재시작합니다. `next dev`나 `next start`만 실행하면 기존 API와 실시간 통신을 사용할 수 없습니다.
- 기본 호스트는 `127.0.0.1`, 포트는 개발 5173, 빌드 실행 시 13500입니다. `HOST`, `PORT`, `DATABASE_PATH`로 조정할 수 있습니다. 운영에서는 `PUBLIC_ORIGIN`을 외부 HTTPS 주소로 지정해 Secure 쿠키와 Origin 검사를 적용합니다.

### 검증 및 빌드 실행

```sh
npx playwright install chromium --only-shell
npm run check
npm start
```

`npm run check`는 서버 테스트, Next.js 타입 검사·빌드, 독립된 메모리 DB를 쓰는 Chromium 통합 테스트, Compose 설정 검사를 순서대로 실행합니다. 테스트용 포트는 14679이며 운영 기록을 사용하지 않습니다. 통합 테스트는 자바스크립트 없이 받는 초기 HTML과 이후 브라우저 상호작용을 모두 확인합니다.

## 동작 방식

[App Router](app/)가 키오스크, 스트리머, 좌석표, 기기 연결, 영수증 인증 경로를 담당합니다. [Node.js 진입점](server/index.ts)은 [기존 HTTP 서버](server/http.ts)에서 API·WebSocket과 OBS 이전 주소를 먼저 처리하고 페이지와 정적 리소스 요청을 Next.js에 전달합니다. 하나의 프로세스와 Docker 컨테이너를 유지합니다.

좌석표와 인증 페이지는 처음부터 공개 데이터가 포함된 HTML을 반환합니다. [서버 렌더링용 조회](app/public-data.ts)는 내부 HTTP 주소만 사용하고, 사용자 쿠키를 전달하거나 응답을 캐시하지 않습니다. 개인 영수증, 게스트 정보, 응원 메시지는 브라우저에서만 요청합니다. 기기 연결 토큰은 URL 해시에서만 읽습니다.

서버는 내장 SQLite와 WAL을 사용합니다. 만료된 좌석 해제와 새 영수증 발급을 한 트랜잭션에서 처리합니다. 열린 영수증에 좌석별·게스트별 유일 인덱스를 두어 동시 입실을 방지합니다.

서버가 요청을 받기 시작할 때 Next.js 빌드 ID(개발 모드는 `development`)와 적용 시각을 SQLite `app_versions`에 기록합니다. 같은 빌드 재시작은 건너뛰고 롤백도 새 이력으로 남깁니다. [업데이트 안내](src/update-notice.tsx)는 처음 화면을 열 때, 1분마다, 탭 표시 상태가 바뀔 때와 네트워크 복구 시 현재 빌드와 DB의 최신 빌드를 비교합니다. **다시 시작**은 퇴실 없이 새로고침하며 **나중에**는 같은 버전의 알림을 30분 미룹니다. 일회용 QR 정보가 사라질 수 있는 기기 연결 화면은 제외합니다.

| 요청 | 역할 |
| --- | --- |
| `GET /api/room` | 익명 쿠키 발급, 서버 시각·점유 좌석·내 좌석 조회 |
| `POST /api/room` | 입실: `{"seat":8,"minutes":90}`, 충돌 시 409 |
| `DELETE /api/room` | 내 현재 영수증의 `{"id":"…"}`로 조기 퇴실 |
| `GET /api/history?offset=0` | 내 영수증 20개와 전체 장수·누적 시간 |
| `GET /api/version` | 게스트 쿠키 발급 없이 현재 적용된 빌드 ID 조회 (캐시 안 함) |
| `GET /api/seats` | 게스트 쿠키 없이 좌석·퇴실 시각 조회 |
| `WS /api/ws` | 접속·입실·퇴실·만료 시 좌석표를 직접 전송. 방송은 `?public=1`로 개인 신호 제외 |
| `POST /api/cheers` | 좌석·방문 식별값·메시지 전송. 한 발신자는 5초 간격, 같은 방문에는 1분 간격 |
| `GET /api/verify/:id` | 무작위 UUID로 영수증 한 장만 조회 |
| `POST /api/devices/issue`, `redeem`, `revoke` | 일회성 기기 연결·복구 토큰 발급, 사용, 미사용 토큰 폐기 |

쿠키에는 임의의 256비트 토큰을 사용하고 DB에는 토큰 해시만 저장합니다. WebSocket 연결과 만료 알림은 한 프로세스에서 관리하므로 **단일 인스턴스**로 실행합니다. 연결이 끊기면 재접속과 주기적 조회를 병행합니다. 좌석 메뉴는 [동작 목록](src/seat-actions.tsx)에 아이콘·제목·패널을 추가해 확장합니다.

## 배포 및 운영

로컬에서 `npm run check`를 실행한 뒤 사용자가 직접 테스트하고 승인한 경우에만 main에 푸시합니다. [GitHub Actions](.github/workflows/image.yml)는 PR에서는 검증만 수행하고, main에서는 Chromium 통합 테스트 → 서버 테스트 및 Linux amd64 이미지 빌드 → GHCR 게시 → SSH를 통한 [Compose](compose.yaml) 배포 → 외부 HTTPS·WebSocket 점검을 진행합니다. 서버는 최신 태그 대신 커밋 SHA를 사용하며 컨테이너 상태 또는 내부 좌석 API 확인 실패 시 이전 이미지로 되돌립니다.

서버 최초 구성 시 [배포 스크립트](deploy/release.sh)는 `/usr/local/bin/wildstudyroom-release`에 root 소유로 설치합니다. 전용 공개키는 `restrict,command="/usr/local/bin/wildstudyroom-release"`로 제한하고, 개인키와 별도 검증한 호스트 키 행을 각각 Actions secrets `STUDY_DEPLOY_KEY`, `STUDY_KNOWN_HOSTS`에 등록합니다. 서버의 `~/wildstudyroom`에 Compose 파일과 현재 SHA를 적은 .env가 필요합니다. 인프라 설정 변경은 앱 이미지와 별도로 반영합니다.

최초 실행 또는 수동 롤백:

```sh
# compose.yaml이 있는 서버 디렉터리에서 실행
echo "IMAGE_TAG=<배포할 전체 커밋 SHA>" > .env
docker compose pull
docker compose up -d --wait
curl -f http://127.0.0.1:13500/healthz
```

- 외부에는 Nginx만 노출합니다. [인증서 발급용 설정](deploy/acme.conf)으로 HTTP-01을 진행한 뒤 [HTTPS 설정](deploy/nginx.conf)과 [인증서 갱신 훅](deploy/renew-nginx)을 적용합니다. 다른 도메인을 쓰면 설정의 도메인·인증서 경로와 `PUBLIC_ORIGIN`도 함께 바꿉니다.
- `wildstudyroom_records` 볼륨에 기록이 유지됩니다. 볼륨 삭제 옵션을 사용하지 마세요. 백업은 SQLite의 온라인 백업 API를 사용하거나 쓰기 중지 후 WAL을 포함한 볼륨 단위로 진행합니다.
- 롤백 시 기존 DB 스키마와 호환되는 이전 SHA로 `IMAGE_TAG`를 변경한 뒤 다시 배포합니다.

폰트: [Galmuri](public/fonts/Galmuri-LICENSE.txt) · [Pretendard](public/fonts/Pretendard-LICENSE.txt), SIL Open Font License 1.1.

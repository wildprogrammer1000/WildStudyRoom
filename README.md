# 야생 스터디룸

라이브 방송을 켜고 같은 공간에서 공부하는 **24석 온라인 독서실**입니다. 회원가입이나 카메라·마이크 권한 없이 참여할 수 있습니다.

[시청자 입실](https://study.seungjuh.com/) · [방송 화면](https://study.seungjuh.com/live)

![야생 스터디룸 좌석 키오스크](docs/kiosk.png)

## 방송에서 사용하기

1. 방송자는 OBS 브라우저 소스에 `https://study.seungjuh.com/live`를 입력합니다. 1920×1080 또는 1280×720을 권장합니다. 방송 화면에는 개인 영수증과 게스트 번호 대신 입장 QR 코드가 표시됩니다.
2. 시청자는 QR 코드 또는 일반 입실 링크로 들어와 빈자리와 30분, 1시간, 90분, 2시간, 3시간, 4시간 중 하나를 선택합니다.
3. 입실 시 날짜와 좌석, 이용권, 입실·퇴실 예정 시간을 담은 영수증이 발급됩니다. 퇴실하거나 시간이 다 되면 실제 이용 시간으로 기록됩니다. 시간 표기는 한국 시간(KST)입니다.
4. **내 영수증**에서 지난 기록과 누적 시간을 확인하고 PNG로 저장할 수 있습니다.

브라우저를 닫아도 이용 시간은 흐릅니다. 남은 시간 전에 자리를 비우려면 **퇴실하기**를 눌러 주세요. 게스트 기록은 서버에 보관되지만 해당 브라우저의 쿠키가 있어야 열 수 있습니다. 쿠키 삭제·만료, 시크릿 창 종료나 기기 변경 시 표시용 네 자리 번호로는 복구할 수 없습니다.

## 로컬 실행

Node.js 24 권장(최소 22.18). 별도 DB 설치나 환경변수 없이 시작합니다.

```sh
npm ci
npm test
npm run build
npm start
```

- [키오스크](http://127.0.0.1:13500) · [방송 모드](http://127.0.0.1:13500/live) · [서버 상태](http://127.0.0.1:13500/healthz)
- 프론트 개발 시 API 서버를 켜 둔 상태로 별도 터미널에서 `npm run dev`를 실행합니다. Vite가 `/api`를 13500번 포트로 프록시합니다.
- `HOST`, `PORT`, `DATABASE_PATH` 기본값은 각각 `127.0.0.1`, `13500`, `./data/room.sqlite`입니다. 배포 시 `PUBLIC_ORIGIN`에 외부 HTTPS 주소를 지정하면 Secure 호스트 전용 쿠키와 쓰기 요청의 Origin 검사가 적용됩니다.

## 동작 방식

React·TypeScript 프론트와 Node.js HTTP 서버를 하나의 컨테이너로 실행합니다. 서버는 내장 SQLite와 WAL을 사용합니다. 만료된 좌석 해제와 새 영수증 발급을 한 트랜잭션에서 처리합니다. 열린 영수증에 좌석별·게스트별 유일 인덱스를 두어 동시 입실을 방지합니다.

| 요청 | 역할 |
| --- | --- |
| `GET /api/room` | 익명 쿠키 발급, 서버 시각·점유 좌석·내 좌석 조회 |
| `POST /api/room` | 입실: `{"seat":8,"minutes":90}`, 충돌 시 409 |
| `DELETE /api/room` | 내 현재 영수증의 `{"id":"…"}`로 조기 퇴실 |
| `GET /api/history?offset=0` | 내 영수증 20개와 전체 장수·누적 시간 |
| `GET /api/events` | SSE로 변경 신호만 전달, 수신 시 각자 현재 상태 조회 |

쿠키에는 임의의 256비트 토큰을 사용하고 DB에는 토큰 해시만 저장합니다. SSE 연결과 만료 알림은 한 프로세스에서 관리하므로 **단일 인스턴스**로 실행합니다. 연결이 끊기면 주기적 조회로 전환합니다.

## 배포 및 운영

[GitHub Actions](.github/workflows/image.yml)가 테스트와 타입 검사, 프론트 빌드를 거쳐 main의 Linux amd64 이미지를 `ghcr.io/wildprogrammer1000/wildstudyroom`에 전체 커밋 SHA와 `latest` 태그로 게시합니다. 실제 배포는 [Compose](compose.yaml)에서 검증한 SHA로 고정합니다. 비공개 패키지라면 읽기 권한으로 GHCR에 먼저 로그인합니다.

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

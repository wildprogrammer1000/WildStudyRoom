# <img src="public/favicon.svg" width="36" alt=""> WildStudyCafe

회원가입 없이 자유롭게 이용할 수 있는 온라인 스터디카페입니다.

[서비스](https://study.seungjuh.com/) · **[실시간 좌석표 보기](https://study.seungjuh.com/live/seats)** · [방송 화면](https://study.seungjuh.com/live) · [개인 뽀모도로](https://study.seungjuh.com/pomodoro) · [이용 가이드](docs/guide.md)

![Next.js 16](https://img.shields.io/badge/Next.js-16-171717?logo=nextdotjs)
![React 19](https://img.shields.io/badge/React-19-20232A?logo=react)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-339933?logo=nodedotjs&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-003B57?logo=sqlite)
![WebSocket](https://img.shields.io/badge/WebSocket-6554E8)

![왼쪽에서 11번을 선택한 사이 다른 사용자가 먼저 입실합니다. 이용 시간 2시간을 유지한 채 09번에 입실하면 오른쪽 방송 좌석표에도 고양이가 나타납니다.](docs/seat-sync.gif)

[주요 화면](#주요-화면) · [기술 스택](#기술-스택) · [핵심 기능](#핵심-기능) · [화면 흐름](#화면-흐름) · [아키텍처](#아키텍처) · [ERD](#데이터베이스-구조) · [설계 결정](#설계-결정) · [로컬 실행](#로컬-실행)

## 주요 화면

| 입실 키오스크 · 빈자리와 이용자 수 | 내 좌석 · 공부와 휴식 전환 |
|:---:|:---:|
| ![키오스크 홈](docs/kiosk.png) | ![입실 중인 VIP석과 남은 시간](docs/study.png) |
| **스터디 티켓 · 순공시간과 휴식 비율** | **관리자 · 일별 이용자와 좌석 현황** |
| ![VIP 스터디 티켓](docs/ticket.png) | ![관리자 대시보드](docs/admin.png) |

[방송용 좌석표](docs/seats.png) · [뽀모도로 타이머](docs/timer.png) · [OBS 송출 설정](docs/guide.md#방송에서-사용하기)

## 기술 스택

| 영역 | 기술 | 역할 |
|---|---|---|
| 웹 | Next.js 16, React 19, TypeScript | 공개 좌석표 서버 렌더링, 반응형 키오스크와 관리자 화면 |
| 서버 | Node.js, HTTP, WebSocket(ws) | 입실·퇴실 처리, 좌석 현황과 방송 타이머 동기화 |
| 데이터 | SQLite, WAL | 입실 제약 조건, 이용 이력과 기간별 순공시간 집계 |
| 브라우저 | Web Audio API, Canvas | 구간 알림음 예약, 스터디 티켓 PNG 생성 |
| 검증·배포 | Node.js Test Runner, Playwright, GitHub Actions, Docker Compose, Nginx | API·브라우저 테스트, 이미지 배포와 상태 확인 |

## 핵심 기능

- **좌석 이용** — 원하는 이용 시간과 좌석을 선택할 수 있습니다.
- **공부 기록** — 공부 모드와 휴식 모드를 지원하며 이용 통계를 확인할 수 있습니다.
- **상호작용** — 상태메시지 설정, 응원하기 등을 통해 다른 이용자와 상호작용할 수 있습니다.
- **운영** — 공지사항, 문의 등의 관리자 기능을 사용할 수 있습니다.

## 화면 흐름

<p align="center">
  <img src="docs/diagrams/admission.png" width="456" alt="시간이나 좌석을 먼저 고르고, 입실 확인 중 자리가 차면 좌석만 다시 선택합니다. 퇴실 후에는 스터디 티켓이 이용내역에 남습니다.">
</p>

## 아키텍처

<p align="center">
  <img src="docs/diagrams/architecture.png" width="416" alt="Nginx가 이용자와 방송 화면을 Next.js, Node.js API, WebSocket에 연결합니다. API는 SQLite에 변경을 저장한 뒤 WebSocket으로 알립니다.">
</p>

## 데이터베이스 구조

<p align="center">
  <img src="docs/diagrams/data-model.png" width="669" alt="사용자는 프로필, 연결 기기, 입실 기록, 문의를 가지며 각 입실 기록에 상태메시지와 응원이 연결됩니다.">
</p>

## 설계 결정

| 문제 | 구현 방식 |
|---|---|
| 같은 좌석에 동시에 입실하면? | [한 트랜잭션](server/store.ts#L295)에서 만료된 자리를 해제하고 티켓을 발급합니다. [좌석별·사용자별 부분 유일 인덱스](server/store.ts#L114)로 중복 입실을 막고 충돌 시 HTTP 409를 반환합니다. |
| 응원을 쓰는 동안 자리 주인이 바뀌면? | [좌석 번호와 입실 식별값](server/cheers.ts#L49)을 함께 대조합니다. 일치할 때만 저장하고 수신자의 기기에만 새 응원이 있다는 신호를 보냅니다. |
| 자정을 넘겨 휴식하면 어느 날 기록일까? | 한 번에 최대 12시간만 이용할 수 있어 자정은 한 번만 지납니다. 전체 휴식과 자정 이후 휴식을 나눠 저장해 [한국 시간 기준 순공시간](server/rankings.ts)을 계산합니다. |
| 백그라운드에서 화면 갱신이 늦어지면? | 화면의 카운트다운과 별도로 [다음 두 구간의 알림음을 예약](src/use-timer-bell.ts#L131)합니다. 시작·건너뛰기는 타이머 상태의 변경 번호로 중복 재생을 막습니다. |

## 프로젝트 구조

| 경로 | 내용 |
|---|---|
| [app](app/) · [src](src/) | 페이지 라우팅, 화면 컴포넌트와 실시간 구독 |
| [server](server/) · [lib](lib/) | HTTP·WebSocket 서버, SQLite 저장소와 공통 규칙 |
| [tests](tests/) · [e2e](e2e/) | 서버·도메인 테스트와 브라우저 시나리오 |
| [deploy](deploy/) · [workflows](.github/workflows/) | Nginx 설정, 배포·롤백 스크립트와 CI/CD |

## 로컬 실행

Node.js 24 권장(최소 22.18). 별도 데이터베이스 설치 없이 저장소 루트에서 실행합니다.

```sh
npm ci
npm run dev
```

[키오스크](http://127.0.0.1:5173/) · [방송용 좌석표](http://127.0.0.1:5173/live/seats) · [관리자](http://127.0.0.1:5173/admin) · [초기 설정](docs/development.md#관리자-설정)

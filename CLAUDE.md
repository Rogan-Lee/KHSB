# Study Room Manager (스터디룸 매니저)

관리형 독서실 전용 올인원 운영 솔루션. 현재 1개 시설(KHSB) 프로덕션 운영 중.

## Tech Stack

- **Framework:** Next.js 16 (App Router), React 19, TypeScript 5
- **Styling:** TailwindCSS v4, shadcn/ui
- **ORM:** Prisma v7 + Supabase PostgreSQL (aws-1-ap-northeast-2, pgbouncer pooler)
- **Auth:** better-auth (아이디/이메일 + 비밀번호, 초대 기반 가입, Expo 앱 세션)
- **AI:** Groq SDK (LLaMA 3.3 70B)
- **Deploy:** Vercel (icn1 Seoul)

## Project Structure

```
src/
├── actions/          # Server Actions ("use server")
├── app/
│   ├── (dashboard)/  # 인증된 페이지 (layout에서 auth 체크)
│   └── api/
│       ├── cron/     # 에이전트용 Cron API (CRON_SECRET 인증)
│       ├── google-calendar/
│       ├── kakao/
│       └── upload/
├── components/       # React 컴포넌트 (페이지별 하위 디렉토리)
├── generated/prisma/ # Prisma 생성 코드 (직접 수정 금지)
└── lib/              # 유틸리티, 인증, Prisma 클라이언트
access-agent/         # 시설 장비(사용 통제) 설치 안내. 장비에서 도는 스크립트(agent.mjs·install.sh·install.ps1)는 public/access-agent/ — 대시보드가 직접 내려 줌
landing/              # 강한선배 정적 랜딩 (www.kanghanseonbae.com)
                      # 별도 Vercel 프로젝트 khsb-landing(Root Directory=landing), landing/ 변경 시에만 배포
```

## Key Patterns

- **Server Actions:** `src/actions/*.ts`에 `"use server"` 선언. 모든 mutation은 Server Action으로 처리.
- **Auth:** `import { auth } from "@/lib/auth"` → `{ user: { id, role, name } }` 반환
- **Authorization:**
  - `requireFullAccess(role)` — ADMIN/DIRECTOR만 허용
  - `requireStaff(role)` — ADMIN/DIRECTOR/MENTOR/STAFF 허용
  - `requireOwnerOrFullAccess(ownerId, userId, role)` — 소유자 또는 관리자
- **Prisma:** `import { prisma } from "@/lib/prisma"` (PrismaPg 어댑터, Supabase pooler URL)
  - `DATABASE_URL`: Supabase pooler(pgbouncer, port 6543) — 일반 쿼리용
  - `DIRECT_URL` (선택): non-pooler 직결 URL — `npm run db:push` 등 DDL 작업 시 사용. 미설정 시 DATABASE_URL로 폴백(pooler 제약 주의)
- **시간 처리:** `todayKST()`, `nowKSTTimeString()`, `toKSTDateTime()` from `@/lib/utils`
- **Slack:** `import { notifySlack } from "@/lib/slack"` — fire-and-forget, 실패해도 비즈니스 로직 미차단
- **Cron API:** `/api/cron/*` routes는 `Authorization: Bearer ${CRON_SECRET}` 필수
- **사용 통제(앱·사이트 차단):** 정책 계산·AdGuard 규칙 변환은 `src/lib/access-control/`(순수 함수). 시설 장비는 `/api/access-agent/*` 로 정책을 받아 가며 `Authorization: Bearer <장비 토큰>` 으로 인증. 정책에 영향을 주는 변경 뒤에는 `bumpAccessRev()` 호출
- **revalidatePath:** mutation 후 반드시 호출
- **UI 검증:** UI 수정 후엔 `ui-check` 스킬 실행. `.claude/state/ui-check.json` 기록이 없으면 완료 아님 (SEED 컴포넌트·토큰이 최우선, 규칙은 `.claude/rules/mobile-ui.md`)

## Language

- 모든 사용자 대면 텍스트는 **한국어**
- 에러 메시지: `"학생을 찾을 수 없습니다"` 패턴
- 코드 주석/변수명은 영어 가능

## 환경 (운영 · 스테이징 · 로컬)

| | 웹·API | DB | 앱 빌드 프로필 |
|---|---|---|---|
| 운영 | `khsb.vercel.app` (main) | Supabase 운영 | `production` (스토어·TestFlight) |
| 스테이징 | `khsb-git-staging-rogan-lees-projects.vercel.app` (`staging` 브랜치, Vercel Preview) | Supabase 개발 (`DATABASE_URL_DEV`) | `preview` · `development` |
| 로컬 | `next dev` | Docker `khsb-dev-pg` | `expo start` (localhost) |

- 시험은 스테이징·로컬에서만. 운영에 시험용 학생·계정·글을 만들지 않는다 (예외: 스토어 심사용 `review-demo-` 계정)
- 스테이징에 올리기: `git push origin HEAD:staging --force` — 스키마가 바뀌었으면 먼저 `npm run db:push`
- 스테이징(Vercel Preview)은 Slack·문자·결제·주차 연동이 꺼져 있고 크론도 돌지 않는다 (크론은 `CRON_SECRET` 으로 직접 호출)
- 개발 DB 는 무료 플랜이라 1주일 안 쓰면 멈춘다 → Supabase 대시보드에서 Restore

## Git Workflow

- `tmp-main`: 고객사 개발 브랜치 (주로 여기서 작업)
- `main`: 프로덕션 (tmp-main → main PR로 배포)
- 에이전트는 feature branch → PR만 허용. main 직접 push 금지.

## Do NOT

- `prisma/schema.prisma` 직접 수정 (승인 없이)
- `main` 브랜치에 직접 push
- 프로덕션 데이터 삭제/수정
- `generated/prisma/` 내 파일 직접 수정
- 환경변수(DATABASE_URL, CRON_SECRET 등)를 클라이언트 코드에 노출
- **공개 저장소**: 비밀값(DB URL·키·비밀번호·초대 코드), 실명·연락처 등 개인정보, 운영 데이터·리포트를 커밋 (스크립트는 환경변수로 받기)
- `"use server"` 파일에 인증 없는 export 두기 (모든 export 는 공개 엔드포인트) · (dashboard) page 에서 layout 권한 검사에만 의존하기 (`requireDashboardSession` 사용)

## Skill routing

When the user's request matches an available skill, invoke it via the Skill tool. Route only to skills in the session's available-skills list; answer directly for quick questions or small scoped edits.

Key routing rules:
- Product ideas/brainstorming → invoke /office-hours
- Strategy/scope → invoke /plan-ceo-review
- Architecture → invoke /plan-eng-review
- Design system/plan review → invoke /design-consultation or /plan-design-review
- Full review pipeline → invoke /autoplan
- Bugs/errors → invoke /investigate, unless one read-only check confirms the cause and a narrow fix (then fix it and run the focused test)
- QA/testing site behavior → invoke /qa or /qa-only
- Code review/diff check → invoke /review
- Visual polish → invoke /design-review
- Ship/deploy/PR → invoke /ship or /land-and-deploy
- Save progress → invoke /context-save
- Resume context → invoke /context-restore
- Author a backlog-ready spec/issue → invoke /spec

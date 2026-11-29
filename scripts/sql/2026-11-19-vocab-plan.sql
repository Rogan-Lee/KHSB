-- 영단어 진도 관리 — 반·휴무일·사유 연기 테이블 3개 + 기존 영단어 테이블 칸 추가 (additive)
-- 여러 번 실행해도 안전하다. Supabase SQL 편집기에서 통째로 실행.

BEGIN;

DO $$ BEGIN
  CREATE TYPE "VocabExamKind" AS ENUM ('DAILY', 'WEEKLY', 'EXTRA');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE "VocabTestEnrollment"
  ADD COLUMN IF NOT EXISTS "courseId" TEXT,
  ADD COLUMN IF NOT EXISTS "dailyPassScore" INTEGER,
  ADD COLUMN IF NOT EXISTS "startDate" DATE,
  ADD COLUMN IF NOT EXISTS "startDay" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "weekdayRules" JSONB,
  ADD COLUMN IF NOT EXISTS "weeklyPassScore" INTEGER;

-- 기존 시험은 전부 EXTRA(선생님 출제)로 남는다
ALTER TABLE "VocabExam"
  ADD COLUMN IF NOT EXISTS "courseId" TEXT,
  ADD COLUMN IF NOT EXISTS "dayFrom" INTEGER,
  ADD COLUMN IF NOT EXISTS "dayTo" INTEGER,
  ADD COLUMN IF NOT EXISTS "dueDate" DATE,
  ADD COLUMN IF NOT EXISTS "kind" "VocabExamKind" NOT NULL DEFAULT 'EXTRA',
  ADD COLUMN IF NOT EXISTS "passScore" INTEGER,
  ADD COLUMN IF NOT EXISTS "retakeOnFail" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "VocabAttempt"
  ADD COLUMN IF NOT EXISTS "dueDate" DATE,
  ADD COLUMN IF NOT EXISTS "retakeOfAttemptId" TEXT,
  ADD COLUMN IF NOT EXISTS "reviewedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "round" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS "VocabCourse" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "weekdayRules" JSONB NOT NULL DEFAULT '[{"from":"2000-01-01","days":[1,2,3,4,5]}]',
    "dailyPassScore" INTEGER NOT NULL DEFAULT 90,
    "weeklyPassScore" INTEGER NOT NULL DEFAULT 85,
    "dailyQuestions" INTEGER,
    "weeklyQuestions" INTEGER NOT NULL DEFAULT 50,
    "direction" "VocabExamDirection" NOT NULL DEFAULT 'EN_TO_KO',
    "perQuestionSeconds" INTEGER NOT NULL DEFAULT 10,
    "isArchived" BOOLEAN NOT NULL DEFAULT false,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VocabCourse_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "VocabClosedDay" (
    "date" DATE NOT NULL,
    "label" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VocabClosedDay_pkey" PRIMARY KEY ("date")
);

CREATE TABLE IF NOT EXISTS "VocabDeferral" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "fromDate" DATE NOT NULL,
    "toDate" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "NapStatus" NOT NULL DEFAULT 'PENDING',
    "requestedBy" TEXT NOT NULL,
    "requesterName" TEXT,
    "decidedById" TEXT,
    "decidedByName" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VocabDeferral_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "VocabDeferral_studentId_status_idx" ON "VocabDeferral"("studentId", "status");
CREATE INDEX IF NOT EXISTS "VocabDeferral_status_createdAt_idx" ON "VocabDeferral"("status", "createdAt");
CREATE INDEX IF NOT EXISTS "VocabTestEnrollment_courseId_idx" ON "VocabTestEnrollment"("courseId");
CREATE UNIQUE INDEX IF NOT EXISTS "VocabExam_courseId_kind_dayFrom_key" ON "VocabExam"("courseId", "kind", "dayFrom");
CREATE INDEX IF NOT EXISTS "VocabAttempt_retakeOfAttemptId_idx" ON "VocabAttempt"("retakeOfAttemptId");

DO $$ BEGIN
  ALTER TABLE "VocabTestEnrollment" ADD CONSTRAINT "VocabTestEnrollment_courseId_fkey"
    FOREIGN KEY ("courseId") REFERENCES "VocabCourse"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "VocabCourse" ADD CONSTRAINT "VocabCourse_bookId_fkey"
    FOREIGN KEY ("bookId") REFERENCES "VocabBook"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "VocabDeferral" ADD CONSTRAINT "VocabDeferral_studentId_fkey"
    FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- RLS: 정책 없이 켜 둔다 — 서버(Prisma, postgres 역할)만 접근하고 PostgREST(anon·authenticated)로는 못 읽는다.
ALTER TABLE "VocabCourse" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "VocabClosedDay" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "VocabDeferral" ENABLE ROW LEVEL SECURITY;

COMMIT;

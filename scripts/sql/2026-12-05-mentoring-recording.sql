-- 멘토링 녹음 — 새 테이블 1개 (additive)
-- 여러 번 실행해도 안전하다. Supabase SQL 편집기에서 통째로 실행.

BEGIN;

CREATE TABLE IF NOT EXISTS "MentoringRecordingSegment" (
    "id" TEXT NOT NULL,
    "mentoringId" TEXT NOT NULL,
    "takeId" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "url" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "durationSec" INTEGER NOT NULL,
    "transcript" TEXT,
    "recordedById" TEXT NOT NULL,
    "recordedByName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MentoringRecordingSegment_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "MentoringRecordingSegment_createdAt_idx" ON "MentoringRecordingSegment"("createdAt");
CREATE UNIQUE INDEX IF NOT EXISTS "MentoringRecordingSegment_mentoringId_takeId_seq_key" ON "MentoringRecordingSegment"("mentoringId", "takeId", "seq");

DO $$ BEGIN
  ALTER TABLE "MentoringRecordingSegment" ADD CONSTRAINT "MentoringRecordingSegment_mentoringId_fkey"
    FOREIGN KEY ("mentoringId") REFERENCES "Mentoring"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- RLS: 정책 없이 켜 둔다 — 서버(Prisma, postgres 역할)만 접근하고 PostgREST(anon·authenticated)로는 못 읽는다.
ALTER TABLE "MentoringRecordingSegment" ENABLE ROW LEVEL SECURITY;

COMMIT;

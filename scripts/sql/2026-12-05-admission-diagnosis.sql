-- 입시 진단: 입시 자료(AdmissionMaterial·AdmissionRow) + 상담 전 입력·진단서(AdmissionDiagnosis)
-- 운영 Supabase SQL 편집기에서 실행. 여러 번 실행해도 안전하다 (기존 표·행을 지우거나 고치지 않는다).
-- 코드 머지 전에 실행해야 한다 (안 하면 면담 상세·입시 진단 화면이 P2021 로 깨진다).

BEGIN;

CREATE TABLE IF NOT EXISTS "AdmissionMaterial" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "year" INTEGER,
    "columns" JSONB,
    "body" TEXT,
    "alwaysUse" BOOLEAN NOT NULL DEFAULT false,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AdmissionMaterial_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "AdmissionRow" (
    "id" TEXT NOT NULL,
    "materialId" TEXT NOT NULL,
    "univKey" TEXT NOT NULL,
    "department" TEXT,
    "track" TEXT,
    "cells" JSONB NOT NULL,

    CONSTRAINT "AdmissionRow_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "AdmissionDiagnosis" (
    "id" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "consultationId" TEXT,
    "name" TEXT NOT NULL,
    "grade" TEXT,
    "answers" JSONB,
    "consentAt" TIMESTAMP(3),
    "submittedAt" TIMESTAMP(3),
    "evidence" JSONB,
    "report" JSONB,
    "generatedAt" TIMESTAMP(3),
    "confirmedAt" TIMESTAMP(3),
    "shareToken" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AdmissionDiagnosis_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "AdmissionRow_univKey_idx" ON "AdmissionRow"("univKey");
CREATE INDEX IF NOT EXISTS "AdmissionRow_materialId_idx" ON "AdmissionRow"("materialId");
CREATE UNIQUE INDEX IF NOT EXISTS "AdmissionDiagnosis_token_key" ON "AdmissionDiagnosis"("token");
CREATE UNIQUE INDEX IF NOT EXISTS "AdmissionDiagnosis_consultationId_key" ON "AdmissionDiagnosis"("consultationId");
CREATE UNIQUE INDEX IF NOT EXISTS "AdmissionDiagnosis_shareToken_key" ON "AdmissionDiagnosis"("shareToken");
CREATE INDEX IF NOT EXISTS "AdmissionDiagnosis_createdAt_idx" ON "AdmissionDiagnosis"("createdAt");

DO $$ BEGIN
  ALTER TABLE "AdmissionRow" ADD CONSTRAINT "AdmissionRow_materialId_fkey"
    FOREIGN KEY ("materialId") REFERENCES "AdmissionMaterial"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "AdmissionDiagnosis" ADD CONSTRAINT "AdmissionDiagnosis_consultationId_fkey"
    FOREIGN KEY ("consultationId") REFERENCES "DirectorConsultation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 앱은 서버(Prisma)로만 읽고 쓴다. Supabase 공개 API(anon)로는 못 보게 닫는다
ALTER TABLE "AdmissionMaterial" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AdmissionRow" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AdmissionDiagnosis" ENABLE ROW LEVEL SECURITY;

COMMIT;

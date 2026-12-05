-- 전달 사항(StudentInstruction) 이행 확인 칸 — 학생이 확인한 뒤 실제로 지켰는지 운영진이 남긴다.
-- 멱등(여러 번 실행해도 같음). 기존 표에 칸만 더하므로 RLS·기존 행은 그대로다.
-- 순서: 이 SQL 을 먼저 실행한 뒤 배포한다 (칸이 없으면 전달 사항을 읽는 화면이 P2022 로 깨진다).

ALTER TABLE "StudentInstruction"
  ADD COLUMN IF NOT EXISTS "doneAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "doneByName" TEXT,
  ADD COLUMN IF NOT EXISTS "doneNote" TEXT;

-- 확인: 세 줄이 나오면 된다
-- SELECT column_name, data_type FROM information_schema.columns
--  WHERE table_name = 'StudentInstruction' AND column_name IN ('doneAt', 'doneByName', 'doneNote');

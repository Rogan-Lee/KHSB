-- 지도 요청 — 기존 표 2개에 칸만 더한다 (additive)
--  · Communication: 운영진이 카카오톡·문자·전화로 받은 학부모 요청을 대신 적을 때 요청한 학부모와 받은 경로
--  · StudentInstruction: 지시한 뒤의 결과 (요청한 학부모에게 전달), 운영진이 학부모에게 직접 보낸 답장 기록
-- 여러 번 실행해도 안전하다. Supabase SQL 편집기에서 통째로 실행.
-- 순서: 이 SQL 을 먼저 실행한 뒤 배포한다 (칸이 없으면 두 표를 읽는 화면이 P2022 로 깨진다).

BEGIN;

ALTER TABLE "Communication"
  ADD COLUMN IF NOT EXISTS "requesterId" TEXT,
  ADD COLUMN IF NOT EXISTS "channel" TEXT;

ALTER TABLE "StudentInstruction"
  ADD COLUMN IF NOT EXISTS "resultNote" TEXT,
  ADD COLUMN IF NOT EXISTS "resultAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "resultByName" TEXT,
  ADD COLUMN IF NOT EXISTS "replySentText" TEXT,
  ADD COLUMN IF NOT EXISTS "replySentAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "replySentByName" TEXT;

COMMIT;

-- 확인: 여덟 줄이 나오면 된다
-- SELECT table_name, column_name, data_type FROM information_schema.columns
--  WHERE (table_name = 'Communication' AND column_name IN ('requesterId', 'channel'))
--     OR (table_name = 'StudentInstruction' AND column_name IN
--         ('resultNote', 'resultAt', 'resultByName', 'replySentText', 'replySentAt', 'replySentByName'))
--  ORDER BY 1, 2;

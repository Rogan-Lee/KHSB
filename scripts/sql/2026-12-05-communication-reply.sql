-- 학부모 문의(Communication, PARENT_REQUEST) 답장 칸 — 운영진·AI 안내가 남긴 답을 학부모 앱 문의 목록에 보여 준다.
-- 멱등(여러 번 실행해도 같음). 기존 표에 칸만 더하므로 RLS·기존 행은 그대로다.
-- 순서: 이 SQL 을 먼저 실행한 뒤 배포한다 (칸이 없으면 Communication 을 읽는 화면이 P2022 로 깨진다).

ALTER TABLE "Communication"
  ADD COLUMN IF NOT EXISTS "reply" TEXT,
  ADD COLUMN IF NOT EXISTS "repliedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "repliedByName" TEXT;

-- 확인: 세 칸이 보이면 된다
-- SELECT column_name, data_type FROM information_schema.columns
--  WHERE table_name = 'Communication' AND column_name IN ('reply', 'repliedAt', 'repliedByName');

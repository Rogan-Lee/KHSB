-- 도시락 중식·석식 구분 — LunchMenu 에 meal 열 추가, 유니크를 (date) → (date, meal) 로
-- 여러 번 실행해도 안전하다. Supabase SQL 편집기에서 통째로 실행.
-- 이미 등록된 메뉴는 모두 중식(LUNCH)이 된다. 신청 내역(LunchOrder·LunchOrderItem)은 건드리지 않는다.
-- 실행은 머지 직전에: 배포 전 코드는 "날짜당 메뉴 하나"를 전제로 저장하므로, 실행과 배포 사이에는 어드민의 메뉴 저장이 실패할 수 있다.

BEGIN;

DO $$ BEGIN
  CREATE TYPE "LunchMeal" AS ENUM ('LUNCH', 'DINNER');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE "LunchMenu" ADD COLUMN IF NOT EXISTS "meal" "LunchMeal" NOT NULL DEFAULT 'LUNCH';

DROP INDEX IF EXISTS "LunchMenu_date_key";
CREATE UNIQUE INDEX IF NOT EXISTS "LunchMenu_date_meal_key" ON "LunchMenu"("date", "meal");

COMMIT;

-- 확인 (meal 열 1줄, 인덱스 목록에 LunchMenu_date_meal_key 가 있고 LunchMenu_date_key 가 없으면 된다)
-- SELECT column_name, udt_name, column_default FROM information_schema.columns WHERE table_name = 'LunchMenu' AND column_name = 'meal';
-- SELECT indexname FROM pg_indexes WHERE tablename = 'LunchMenu' ORDER BY indexname;

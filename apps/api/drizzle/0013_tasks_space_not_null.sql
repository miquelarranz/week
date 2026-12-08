-- Only when every task has a space. Tasks of a database from before ownership have no user yet, so
-- no space; `backfillOwner` (run right after the migrations) gives them one and sets NOT NULL then.
DO $$
BEGIN
	IF NOT EXISTS (SELECT 1 FROM "tasks" WHERE "space_id" IS NULL) THEN
		ALTER TABLE "tasks" ALTER COLUMN "space_id" SET NOT NULL;
	END IF;
END $$;

CREATE TYPE "public"."task_event" AS ENUM('planned', 'unplanned', 'rolled_over', 'completed', 'reopened', 'deleted');--> statement-breakpoint
CREATE TABLE "task_history" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "task_history_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"user_id" uuid NOT NULL,
	"task_id" uuid NOT NULL,
	"event" "task_event" NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"planned_date" date
);
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "restored_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "task_history" ADD CONSTRAINT "task_history_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "task_history_user_occurred_idx" ON "task_history" USING btree ("user_id","occurred_at");--> statement-breakpoint
-- Starting entries: the live tasks that have a planned day now.
INSERT INTO "task_history" ("user_id", "task_id", "event", "planned_date")
SELECT "user_id", "id", 'planned', "planned_date" FROM "tasks"
WHERE "planned_date" IS NOT NULL AND "archived_at" IS NULL AND "user_id" IS NOT NULL;

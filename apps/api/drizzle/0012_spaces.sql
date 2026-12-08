CREATE TABLE "spaces" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"emoji" text,
	"accent" text,
	"position" double precision NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "space_id" uuid;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "default_space_id" uuid;--> statement-breakpoint
ALTER TABLE "spaces" ADD CONSTRAINT "spaces_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "spaces_user_name_idx" ON "spaces" USING btree ("user_id","name");--> statement-breakpoint
CREATE UNIQUE INDEX "spaces_id_user_idx" ON "spaces" USING btree ("id","user_id");--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_space_owner_fk" FOREIGN KEY ("space_id","user_id") REFERENCES "public"."spaces"("id","user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "tasks_space_id_idx" ON "tasks" USING btree ("space_id");--> statement-breakpoint
-- Backfill: every existing user gets Personal (first) and Work, and their tasks go to Personal.
INSERT INTO "spaces" ("id", "user_id", "name", "position")
SELECT gen_random_uuid(), "id", 'Personal', 1 FROM "users"
ON CONFLICT DO NOTHING;--> statement-breakpoint
INSERT INTO "spaces" ("id", "user_id", "name", "position")
SELECT gen_random_uuid(), "id", 'Work', 2 FROM "users"
ON CONFLICT DO NOTHING;--> statement-breakpoint
UPDATE "tasks" SET "space_id" = "spaces"."id"
FROM "spaces"
WHERE "spaces"."user_id" = "tasks"."user_id" AND "spaces"."name" = 'Personal' AND "tasks"."space_id" IS NULL;

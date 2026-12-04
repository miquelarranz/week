ALTER TABLE "tasks" ADD COLUMN "idempotency_key" uuid;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "idempotency_hash" text;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "idempotency_at" timestamp with time zone;--> statement-breakpoint
CREATE UNIQUE INDEX "tasks_user_idempotency_key_idx" ON "tasks" USING btree ("user_id","idempotency_key");
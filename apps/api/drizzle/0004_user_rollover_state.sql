CREATE TABLE "user_rollover_state" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"week_start" date NOT NULL,
	"pending_moved" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "user_rollover_state" ADD CONSTRAINT "user_rollover_state_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
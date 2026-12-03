CREATE TABLE "rollover_state" (
	"id" smallint PRIMARY KEY DEFAULT 1 NOT NULL,
	"week_start" date NOT NULL,
	"pending_moved" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "rollover_state_single_row" CHECK ("rollover_state"."id" = 1)
);

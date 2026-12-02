CREATE TYPE "public"."quadrant" AS ENUM('do', 'schedule', 'delegate', 'eliminate');--> statement-breakpoint
CREATE TYPE "public"."task_status" AS ENUM('todo', 'in_progress', 'done');--> statement-breakpoint
CREATE TABLE "tasks" (
	"id" uuid PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"quadrant" "quadrant" DEFAULT 'do' NOT NULL,
	"planned_date" date,
	"status" "task_status" DEFAULT 'todo' NOT NULL,
	"position" double precision NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

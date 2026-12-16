ALTER TABLE "bots" ADD COLUMN "deleted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN "deleted_at" timestamp with time zone;--> statement-breakpoint
-- Until now archived_at meant "deleted" for both tables.
UPDATE "bots" SET "deleted_at" = "archived_at" WHERE "archived_at" IS NOT NULL;--> statement-breakpoint
UPDATE "conversations" SET "deleted_at" = "archived_at", "archived_at" = NULL WHERE "archived_at" IS NOT NULL;

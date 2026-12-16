ALTER TABLE "villages" ADD COLUMN "troops" jsonb;--> statement-breakpoint
ALTER TABLE "villages" ADD COLUMN "troops_read_at" timestamp with time zone;
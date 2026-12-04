ALTER TABLE "villages" ADD COLUMN "incoming_attacks" smallint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "villages" ADD COLUMN "attacks_read_at" timestamp with time zone;
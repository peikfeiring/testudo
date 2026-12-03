ALTER TABLE "def_calls" ALTER COLUMN "status" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "def_calls" ALTER COLUMN "status" SET DEFAULT 'draft'::text;--> statement-breakpoint
DROP TYPE "public"."def_call_status";--> statement-breakpoint
CREATE TYPE "public"."def_call_status" AS ENUM('draft', 'open', 'landed', 'cancelled');--> statement-breakpoint
ALTER TABLE "def_calls" ALTER COLUMN "status" SET DEFAULT 'draft'::"public"."def_call_status";--> statement-breakpoint
ALTER TABLE "def_calls" ALTER COLUMN "status" SET DATA TYPE "public"."def_call_status" USING "status"::"public"."def_call_status";
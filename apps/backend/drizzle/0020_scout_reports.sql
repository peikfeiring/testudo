ALTER TYPE "public"."scout_request_status" ADD VALUE 'scouted';--> statement-breakpoint
ALTER TABLE "groups" ADD COLUMN "scout_channel_id" text;
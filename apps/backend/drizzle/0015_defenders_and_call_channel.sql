ALTER TABLE "def_calls" ADD COLUMN "discord_channel_id" text;--> statement-breakpoint
ALTER TABLE "groups" ADD COLUMN "ping_distance" smallint DEFAULT 30 NOT NULL;--> statement-breakpoint
ALTER TABLE "memberships" ADD COLUMN "defender" boolean DEFAULT false NOT NULL;--> statement-breakpoint
UPDATE "def_calls" SET "discord_channel_id" = "groups"."def_channel_id" FROM "groups" WHERE "groups"."id" = "def_calls"."group_id" AND "def_calls"."discord_message_id" IS NOT NULL;

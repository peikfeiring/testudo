-- Until now a group without a channel for scout reports had them posted in its
-- channel for def calls, so that is the channel such a group gets.
UPDATE "groups" SET "scout_channel_id" = "def_channel_id" WHERE "scout_channel_id" IS NULL;--> statement-breakpoint
ALTER TABLE "groups" ALTER COLUMN "scout_channel_id" SET NOT NULL;
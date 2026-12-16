CREATE TYPE "public"."scout_kind" AS ENUM('resources', 'defenses');--> statement-breakpoint
DROP INDEX "scout_requests_one_open_per_target";--> statement-breakpoint
-- Until now the only report that could answer a request was one of resources.
ALTER TABLE "scout_requests" ADD COLUMN "kind" "scout_kind" DEFAULT 'resources' NOT NULL;--> statement-breakpoint
ALTER TABLE "scout_requests" ALTER COLUMN "kind" DROP DEFAULT;--> statement-breakpoint
CREATE UNIQUE INDEX "scout_requests_one_open_per_target_and_kind" ON "scout_requests" USING btree ("group_id","target_x","target_y","kind") WHERE "scout_requests"."status" = 'open';
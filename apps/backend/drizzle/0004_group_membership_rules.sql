ALTER TABLE "memberships" DROP CONSTRAINT "memberships_group_id_groups_id_fk";
--> statement-breakpoint
ALTER TABLE "groups" ALTER COLUMN "def_channel_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "groups" ALTER COLUMN "def_leader_role_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "memberships" ADD COLUMN "gameworld_id" bigint NOT NULL;--> statement-breakpoint
ALTER TABLE "groups" ADD CONSTRAINT "groups_id_gameworld" UNIQUE("id","gameworld_id");--> statement-breakpoint
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_group" FOREIGN KEY ("group_id","gameworld_id") REFERENCES "public"."groups"("id","gameworld_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_one_group_per_gameworld" UNIQUE("user_id","gameworld_id");
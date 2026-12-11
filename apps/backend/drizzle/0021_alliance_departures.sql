CREATE TABLE "alliance_departures" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "alliance_departures_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"group_id" bigint NOT NULL,
	"travian_player_id" integer NOT NULL,
	"player_name" text NOT NULL,
	"joined_alliance_tag" text,
	"gone_from_map" boolean NOT NULL,
	"seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"handled_by_user_id" bigint,
	"handled_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "alliance_departures" ADD CONSTRAINT "alliance_departures_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "alliance_departures" ADD CONSTRAINT "alliance_departures_handled_by_user_id_users_id_fk" FOREIGN KEY ("handled_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "alliance_departures_one_unhandled_per_player" ON "alliance_departures" USING btree ("group_id","travian_player_id") WHERE "alliance_departures"."handled_at" is null;
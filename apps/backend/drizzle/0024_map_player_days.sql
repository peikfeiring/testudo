CREATE TABLE "map_player_days" (
	"gameworld_id" bigint NOT NULL,
	"travian_player_id" integer NOT NULL,
	"day" date NOT NULL,
	"travian_alliance_id" integer,
	"alliance_tag" text,
	"population" integer NOT NULL,
	"villages" smallint NOT NULL,
	CONSTRAINT "map_player_days_gameworld_id_travian_player_id_day_pk" PRIMARY KEY("gameworld_id","travian_player_id","day")
);
--> statement-breakpoint
ALTER TABLE "map_player_days" ADD CONSTRAINT "map_player_days_gameworld_id_gameworlds_id_fk" FOREIGN KEY ("gameworld_id") REFERENCES "public"."gameworlds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- The maps already stored are the first night kept, under the day they were imported.
INSERT INTO "map_player_days" ("gameworld_id", "travian_player_id", "day", "travian_alliance_id", "alliance_tag", "population", "villages")
SELECT v."gameworld_id", v."travian_player_id", (g."map_imported_at" AT TIME ZONE 'utc')::date, max(v."travian_alliance_id"), max(v."alliance_tag"), sum(v."population"), count(*)
FROM "map_villages" v JOIN "gameworlds" g ON g."id" = v."gameworld_id"
WHERE g."map_imported_at" IS NOT NULL
GROUP BY v."gameworld_id", v."travian_player_id", g."map_imported_at";

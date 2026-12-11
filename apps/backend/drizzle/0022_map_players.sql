CREATE TABLE "map_players" (
	"gameworld_id" bigint NOT NULL,
	"travian_player_id" integer NOT NULL,
	"population" integer NOT NULL,
	"grew_at" timestamp with time zone DEFAULT now() NOT NULL,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "map_players_gameworld_id_travian_player_id_pk" PRIMARY KEY("gameworld_id","travian_player_id")
);
--> statement-breakpoint
ALTER TABLE "map_players" ADD CONSTRAINT "map_players_gameworld_id_gameworlds_id_fk" FOREIGN KEY ("gameworld_id") REFERENCES "public"."gameworlds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- Following the players starts with the maps already stored, and not a night later.
INSERT INTO "map_players" ("gameworld_id", "travian_player_id", "population")
SELECT "gameworld_id", "travian_player_id", sum("population") FROM "map_villages" GROUP BY "gameworld_id", "travian_player_id";

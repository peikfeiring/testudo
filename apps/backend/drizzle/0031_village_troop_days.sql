CREATE TABLE "village_troop_days" (
	"group_id" bigint NOT NULL,
	"village_id" bigint NOT NULL,
	"day" date NOT NULL,
	"troops" jsonb NOT NULL,
	"partial" boolean NOT NULL,
	CONSTRAINT "village_troop_days_village_id_day_pk" PRIMARY KEY("village_id","day")
);
--> statement-breakpoint
ALTER TABLE "village_troop_days" ADD CONSTRAINT "village_troop_days_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "village_troop_days" ADD CONSTRAINT "village_troop_days_village_id_villages_id_fk" FOREIGN KEY ("village_id") REFERENCES "public"."villages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
INSERT INTO "village_troop_days" ("group_id", "village_id", "day", "troops", "partial")
SELECT "group_id", "id", ("troops_read_at" AT TIME ZONE 'utc')::date, "troops", "troops_partial" FROM "villages" WHERE "troops" IS NOT NULL AND "troops_read_at" IS NOT NULL;

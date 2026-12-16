ALTER TABLE "villages" ADD COLUMN "attack_list_read_at" timestamp with time zone;--> statement-breakpoint
-- Villages whose attacks were read before this was kept are taken to have had them
-- read with their mark, so that they are listed as they were until now.
UPDATE "villages" SET "attack_list_read_at" = "attacks_read_at" WHERE EXISTS (
	SELECT 1 FROM "incoming_attacks"
	WHERE "incoming_attacks"."group_id" = "villages"."group_id"
		AND "incoming_attacks"."target_x" = "villages"."x"
		AND "incoming_attacks"."target_y" = "villages"."y"
);

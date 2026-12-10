CREATE TYPE "public"."scout_request_status" AS ENUM('open', 'cancelled');--> statement-breakpoint
CREATE TABLE "scout_requests" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "scout_requests_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"group_id" bigint NOT NULL,
	"target_x" smallint NOT NULL,
	"target_y" smallint NOT NULL,
	"note" text,
	"status" "scout_request_status" DEFAULT 'open' NOT NULL,
	"requested_by_user_id" bigint NOT NULL,
	"scout_user_id" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "scout_requests" ADD CONSTRAINT "scout_requests_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scout_requests" ADD CONSTRAINT "scout_requests_requested_by_user_id_users_id_fk" FOREIGN KEY ("requested_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scout_requests" ADD CONSTRAINT "scout_requests_scout_user_id_users_id_fk" FOREIGN KEY ("scout_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "scout_requests_one_open_per_target" ON "scout_requests" USING btree ("group_id","target_x","target_y") WHERE "scout_requests"."status" = 'open';
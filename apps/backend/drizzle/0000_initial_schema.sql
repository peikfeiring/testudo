CREATE TYPE "public"."def_call_status" AS ENUM('draft', 'open', 'filled', 'landed', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."membership_role" AS ENUM('member', 'def_leader', 'admin');--> statement-breakpoint
CREATE TYPE "public"."pledge_response" AS ENUM('sending', 'cant_help');--> statement-breakpoint
CREATE TABLE "account_users" (
	"group_id" bigint NOT NULL,
	"account_id" bigint NOT NULL,
	"user_id" bigint NOT NULL,
	CONSTRAINT "account_users_account_id_user_id_pk" PRIMARY KEY("account_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "accounts" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "accounts_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"group_id" bigint NOT NULL,
	"travian_player_id" integer NOT NULL,
	"name" text NOT NULL,
	CONSTRAINT "accounts_groupId_travianPlayerId_unique" UNIQUE("group_id","travian_player_id")
);
--> statement-breakpoint
CREATE TABLE "captures" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "captures_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"group_id" bigint NOT NULL,
	"account_id" bigint NOT NULL,
	"user_id" bigint NOT NULL,
	"page_type" text NOT NULL,
	"parser_version" text NOT NULL,
	"payload" jsonb NOT NULL,
	"captured_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "def_calls" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "def_calls_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"group_id" bigint NOT NULL,
	"target_x" smallint NOT NULL,
	"target_y" smallint NOT NULL,
	"landing_at" timestamp with time zone NOT NULL,
	"upkeep_needed" integer,
	"note" text,
	"status" "def_call_status" DEFAULT 'draft' NOT NULL,
	"discord_message_id" text,
	"created_by_user_id" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "gameworlds" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "gameworlds_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"host" text NOT NULL,
	"speed" smallint NOT NULL,
	"started_on" date,
	CONSTRAINT "gameworlds_host_unique" UNIQUE("host")
);
--> statement-breakpoint
CREATE TABLE "groups" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "groups_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"gameworld_id" bigint NOT NULL,
	"name" text NOT NULL,
	"discord_guild_id" text NOT NULL,
	"def_channel_id" text,
	"def_leader_role_id" text,
	CONSTRAINT "groups_discordGuildId_gameworldId_unique" UNIQUE("discord_guild_id","gameworld_id")
);
--> statement-breakpoint
CREATE TABLE "incoming_attacks" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "incoming_attacks_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"group_id" bigint NOT NULL,
	"def_call_id" bigint NOT NULL,
	"target_x" smallint NOT NULL,
	"target_y" smallint NOT NULL,
	"origin_x" smallint NOT NULL,
	"origin_y" smallint NOT NULL,
	"landing_at" timestamp with time zone NOT NULL,
	"wave" smallint NOT NULL,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "incoming_attacks_dedup" UNIQUE("group_id","target_x","target_y","origin_x","origin_y","landing_at","wave")
);
--> statement-breakpoint
CREATE TABLE "map_villages" (
	"gameworld_id" bigint NOT NULL,
	"x" smallint NOT NULL,
	"y" smallint NOT NULL,
	"name" text NOT NULL,
	"travian_player_id" integer NOT NULL,
	"player_name" text NOT NULL,
	"travian_alliance_id" integer,
	"alliance_tag" text,
	"population" integer NOT NULL,
	CONSTRAINT "map_villages_gameworld_id_x_y_pk" PRIMARY KEY("gameworld_id","x","y")
);
--> statement-breakpoint
CREATE TABLE "memberships" (
	"group_id" bigint NOT NULL,
	"user_id" bigint NOT NULL,
	"role" "membership_role" NOT NULL,
	CONSTRAINT "memberships_group_id_user_id_pk" PRIMARY KEY("group_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "pledges" (
	"group_id" bigint NOT NULL,
	"def_call_id" bigint NOT NULL,
	"user_id" bigint NOT NULL,
	"response" "pledge_response" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pledges_def_call_id_user_id_pk" PRIMARY KEY("def_call_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "reinforcements" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "reinforcements_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"group_id" bigint NOT NULL,
	"def_call_id" bigint,
	"user_id" bigint NOT NULL,
	"account_id" bigint,
	"origin_x" smallint,
	"origin_y" smallint,
	"destination_x" smallint NOT NULL,
	"destination_y" smallint NOT NULL,
	"arrival_at" timestamp with time zone,
	"units" jsonb NOT NULL,
	"upkeep" integer NOT NULL,
	"verified" boolean NOT NULL,
	"wave" smallint DEFAULT 0 NOT NULL,
	CONSTRAINT "verified_is_complete" CHECK (not "reinforcements"."verified" or ("reinforcements"."account_id" is not null and "reinforcements"."origin_x" is not null and "reinforcements"."origin_y" is not null and "reinforcements"."arrival_at" is not null))
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "users_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"discord_user_id" text NOT NULL,
	"discord_username" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_discordUserId_unique" UNIQUE("discord_user_id")
);
--> statement-breakpoint
CREATE TABLE "villages" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "villages_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"group_id" bigint NOT NULL,
	"account_id" bigint NOT NULL,
	"travian_village_id" integer NOT NULL,
	"name" text NOT NULL,
	"x" smallint NOT NULL,
	"y" smallint NOT NULL,
	CONSTRAINT "villages_accountId_travianVillageId_unique" UNIQUE("account_id","travian_village_id")
);
--> statement-breakpoint
ALTER TABLE "account_users" ADD CONSTRAINT "account_users_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_users" ADD CONSTRAINT "account_users_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_users" ADD CONSTRAINT "account_users_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "captures" ADD CONSTRAINT "captures_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "captures" ADD CONSTRAINT "captures_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "captures" ADD CONSTRAINT "captures_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "def_calls" ADD CONSTRAINT "def_calls_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "def_calls" ADD CONSTRAINT "def_calls_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "groups" ADD CONSTRAINT "groups_gameworld_id_gameworlds_id_fk" FOREIGN KEY ("gameworld_id") REFERENCES "public"."gameworlds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "incoming_attacks" ADD CONSTRAINT "incoming_attacks_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "incoming_attacks" ADD CONSTRAINT "incoming_attacks_def_call_id_def_calls_id_fk" FOREIGN KEY ("def_call_id") REFERENCES "public"."def_calls"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "map_villages" ADD CONSTRAINT "map_villages_gameworld_id_gameworlds_id_fk" FOREIGN KEY ("gameworld_id") REFERENCES "public"."gameworlds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pledges" ADD CONSTRAINT "pledges_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pledges" ADD CONSTRAINT "pledges_def_call_id_def_calls_id_fk" FOREIGN KEY ("def_call_id") REFERENCES "public"."def_calls"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pledges" ADD CONSTRAINT "pledges_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reinforcements" ADD CONSTRAINT "reinforcements_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reinforcements" ADD CONSTRAINT "reinforcements_def_call_id_def_calls_id_fk" FOREIGN KEY ("def_call_id") REFERENCES "public"."def_calls"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reinforcements" ADD CONSTRAINT "reinforcements_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reinforcements" ADD CONSTRAINT "reinforcements_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "villages" ADD CONSTRAINT "villages_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "villages" ADD CONSTRAINT "villages_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "reinforcements_dedup" ON "reinforcements" USING btree ("group_id","origin_x","origin_y","destination_x","destination_y","arrival_at","wave") WHERE "reinforcements"."verified";
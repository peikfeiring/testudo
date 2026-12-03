CREATE TABLE "parser_failures" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "parser_failures_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"gameworld" text NOT NULL,
	"parser" text NOT NULL,
	"page" text NOT NULL,
	"error" text NOT NULL,
	"version" text NOT NULL,
	"count" integer DEFAULT 1 NOT NULL,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "parser_failures_distinct" UNIQUE("gameworld","parser","page","error","version")
);

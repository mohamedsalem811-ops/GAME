CREATE TYPE "public"."collection_status" AS ENUM('notices', 'plan', 'ready', 'lawyer', 'settled');--> statement-breakpoint
CREATE TABLE "collection_cases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" serial NOT NULL,
	"driver_id" uuid NOT NULL,
	"status" "collection_status" DEFAULT 'notices' NOT NULL,
	"opened_at" timestamp with time zone NOT NULL,
	"amount_at_open" integer NOT NULL,
	"next_at" timestamp with time zone,
	"plan_note" text,
	"plan_by" uuid,
	"plan_at" timestamp with time zone,
	"ready_at" timestamp with time zone,
	"lawyer_at" timestamp with time zone,
	"lawyer_by" uuid,
	"lawyer_note" text,
	"settled_at" timestamp with time zone,
	"settled_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "collection_cases_number_unique" UNIQUE("number")
);
--> statement-breakpoint
CREATE TABLE "collection_notices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"case_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"sent_at" timestamp with time zone NOT NULL,
	"amount" integer NOT NULL,
	"deadline" timestamp with time zone,
	"text" text NOT NULL,
	"sms_sent" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
ALTER TABLE "collection_cases" ADD CONSTRAINT "collection_cases_driver_id_users_id_fk" FOREIGN KEY ("driver_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collection_cases" ADD CONSTRAINT "collection_cases_plan_by_users_id_fk" FOREIGN KEY ("plan_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collection_cases" ADD CONSTRAINT "collection_cases_lawyer_by_users_id_fk" FOREIGN KEY ("lawyer_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collection_notices" ADD CONSTRAINT "collection_notices_case_id_collection_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "public"."collection_cases"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "collection_cases_open_idx" ON "collection_cases" USING btree ("driver_id") WHERE status <> 'settled';--> statement-breakpoint
CREATE UNIQUE INDEX "collection_notices_case_number_idx" ON "collection_notices" USING btree ("case_id","number");
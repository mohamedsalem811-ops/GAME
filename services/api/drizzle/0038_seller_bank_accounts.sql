CREATE TYPE "public"."bank_account_status" AS ENUM('name_check', 'on_hold', 'verified', 'rejected');--> statement-breakpoint
CREATE TABLE "seller_bank_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"seller_id" uuid NOT NULL,
	"iban" text NOT NULL,
	"holder_name" text NOT NULL,
	"status" "bank_account_status" DEFAULT 'name_check' NOT NULL,
	"hold_until" timestamp with time zone NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"reviewed_at" timestamp with time zone,
	"reviewed_by" uuid,
	"replaced_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "seller_bank_accounts" ADD CONSTRAINT "seller_bank_accounts_seller_id_users_id_fk" FOREIGN KEY ("seller_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seller_bank_accounts" ADD CONSTRAINT "seller_bank_accounts_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seller_bank_accounts" ADD CONSTRAINT "seller_bank_accounts_reviewed_by_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "seller_bank_accounts_current_idx" ON "seller_bank_accounts" USING btree ("seller_id") WHERE replaced_at is null;--> statement-breakpoint
CREATE INDEX "seller_bank_accounts_seller_idx" ON "seller_bank_accounts" USING btree ("seller_id","created_at");
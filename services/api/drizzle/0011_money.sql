CREATE TYPE "public"."ledger_account" AS ENUM('driver', 'seller_cash', 'seller_bank', 'revenue', 'cash_desk', 'bank', 'transfers');--> statement-breakpoint
CREATE TYPE "public"."ledger_kind" AS ENUM('delivery', 'transfer_received', 'transfer_refund', 'cancellation_fee', 'return_fee', 'waiting_fee', 'settlement', 'payout', 'deposit', 'adjustment');--> statement-breakpoint
CREATE TABLE "ledger_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tx_id" uuid NOT NULL,
	"kind" "ledger_kind" NOT NULL,
	"account" "ledger_account" NOT NULL,
	"party_id" uuid,
	"order_id" uuid,
	"amount" integer NOT NULL,
	"actor_id" uuid,
	"ref" text,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "driver_profiles" ADD COLUMN "cash_owed" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "driver_profiles" ADD COLUMN "cash_owed_since" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "transfer_confirmed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "transfer_confirmed_by" uuid;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "transfer_ref" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "transfer_refunded_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "seller_profiles" ADD COLUMN "payout_bank_name" text;--> statement-breakpoint
ALTER TABLE "seller_profiles" ADD COLUMN "payout_account_name" text;--> statement-breakpoint
ALTER TABLE "seller_profiles" ADD COLUMN "payout_account_number" text;--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_party_id_users_id_fk" FOREIGN KEY ("party_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ledger_party_idx" ON "ledger_entries" USING btree ("account","party_id","created_at");--> statement-breakpoint
CREATE INDEX "ledger_order_idx" ON "ledger_entries" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "ledger_tx_idx" ON "ledger_entries" USING btree ("tx_id");--> statement-breakpoint
CREATE UNIQUE INDEX "ledger_order_once" ON "ledger_entries" USING btree ("order_id","kind","account") WHERE "ledger_entries"."order_id" is not null and "ledger_entries"."kind" <> 'adjustment';--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_transfer_confirmed_by_users_id_fk" FOREIGN KEY ("transfer_confirmed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
-- Orders delivered before the books started have no entries; the balance check skips them.
INSERT INTO "app_settings" ("key", "value") VALUES ('ledger_start', to_jsonb(now())) ON CONFLICT ("key") DO NOTHING;

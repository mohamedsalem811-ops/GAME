ALTER TYPE "public"."withdrawal_status" ADD VALUE 'approved';--> statement-breakpoint
ALTER TYPE "public"."withdrawal_status" ADD VALUE 'in_batch';--> statement-breakpoint
ALTER TYPE "public"."withdrawal_status" ADD VALUE 'sent';--> statement-breakpoint
ALTER TYPE "public"."withdrawal_status" ADD VALUE 'rejected';--> statement-breakpoint
ALTER TYPE "public"."withdrawal_status" ADD VALUE 'returned';--> statement-breakpoint
DROP INDEX "withdrawals_open_idx";--> statement-breakpoint
ALTER TABLE "withdrawals" ADD COLUMN "channel" text DEFAULT 'cash' NOT NULL;--> statement-breakpoint
ALTER TABLE "withdrawals" ADD COLUMN "bank_account_id" uuid;--> statement-breakpoint
ALTER TABLE "withdrawals" ADD COLUMN "fee" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "withdrawals" ADD COLUMN "from_cash" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "withdrawals" ADD COLUMN "from_bank" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "withdrawals" ADD COLUMN "prepared_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "withdrawals" ADD COLUMN "prepared_by" uuid;--> statement-breakpoint
ALTER TABLE "withdrawals" ADD COLUMN "approved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "withdrawals" ADD COLUMN "approved_by" uuid;--> statement-breakpoint
ALTER TABLE "withdrawals" ADD COLUMN "super_approved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "withdrawals" ADD COLUMN "super_approved_by" uuid;--> statement-breakpoint
ALTER TABLE "withdrawals" ADD COLUMN "batch_id" uuid;--> statement-breakpoint
ALTER TABLE "withdrawals" ADD COLUMN "sent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "withdrawals" ADD COLUMN "returned_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "withdrawals" ADD COLUMN "flags" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "withdrawals" ADD COLUMN "auto" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "withdrawals" ADD CONSTRAINT "withdrawals_prepared_by_users_id_fk" FOREIGN KEY ("prepared_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "withdrawals" ADD CONSTRAINT "withdrawals_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "withdrawals" ADD CONSTRAINT "withdrawals_super_approved_by_users_id_fk" FOREIGN KEY ("super_approved_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "withdrawals_bank_open_idx" ON "withdrawals" USING btree ("status") WHERE channel = 'bank';--> statement-breakpoint
CREATE UNIQUE INDEX "withdrawals_open_idx" ON "withdrawals" USING btree ("seller_id") WHERE status in ('requested', 'ready') and channel = 'cash';
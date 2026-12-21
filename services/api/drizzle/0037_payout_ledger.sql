ALTER TYPE "public"."ledger_account" ADD VALUE 'payouts_pending';--> statement-breakpoint
ALTER TYPE "public"."ledger_kind" ADD VALUE 'payout_requested';--> statement-breakpoint
ALTER TYPE "public"."ledger_kind" ADD VALUE 'payout_sent';--> statement-breakpoint
ALTER TYPE "public"."ledger_kind" ADD VALUE 'payout_returned';--> statement-breakpoint
ALTER TYPE "public"."ledger_kind" ADD VALUE 'payout_fee';
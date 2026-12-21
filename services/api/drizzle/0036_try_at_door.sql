ALTER TYPE "public"."ledger_kind" ADD VALUE 'try_fee';--> statement-breakpoint
ALTER TYPE "public"."order_event" ADD VALUE 'try_started';--> statement-breakpoint
ALTER TYPE "public"."order_event" ADD VALUE 'try_outcome';--> statement-breakpoint
ALTER TYPE "public"."order_event" ADD VALUE 'kept_some_answer';--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "try_minutes" integer;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "try_fee" integer;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "try_started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "try_outcome" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "try_pieces_back" integer;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "kept_some_answer" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "kept_some_answered_at" timestamp with time zone;
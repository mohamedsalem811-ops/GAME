ALTER TYPE "public"."order_event" ADD VALUE 'held';--> statement-breakpoint
ALTER TYPE "public"."order_event" ADD VALUE 'released_hold';--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "ready_from" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "handling" text[] DEFAULT '{}'::text[] NOT NULL;
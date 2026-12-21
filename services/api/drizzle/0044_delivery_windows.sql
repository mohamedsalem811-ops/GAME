ALTER TYPE "public"."order_event" ADD VALUE 'window';--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "window_kind" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "window_start" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "window_end" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "window_by" text;
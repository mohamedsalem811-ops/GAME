ALTER TYPE "public"."order_event" ADD VALUE 'edited';--> statement-breakpoint
ALTER TYPE "public"."order_event" ADD VALUE 'code_reset';--> statement-breakpoint
ALTER TYPE "public"."order_event" ADD VALUE 'return_confirmed';--> statement-breakpoint
ALTER TYPE "public"."order_event" ADD VALUE 'return_disputed';--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "return_confirmed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "return_disputed_at" timestamp with time zone;
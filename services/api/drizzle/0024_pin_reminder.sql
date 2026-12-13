ALTER TYPE "public"."order_event" ADD VALUE 'pin_reminder';--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "pin_reminder_at" timestamp with time zone;
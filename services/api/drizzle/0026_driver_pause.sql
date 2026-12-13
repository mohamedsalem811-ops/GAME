ALTER TABLE "driver_profiles" ADD COLUMN "paused_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "driver_profiles" ADD COLUMN "paused_at" timestamp with time zone;
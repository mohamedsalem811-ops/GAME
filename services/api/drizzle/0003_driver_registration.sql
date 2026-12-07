ALTER TYPE "public"."photo_kind" ADD VALUE 'id_card';--> statement-breakpoint
ALTER TYPE "public"."photo_kind" ADD VALUE 'licence';--> statement-breakpoint
ALTER TYPE "public"."photo_kind" ADD VALUE 'vehicle';--> statement-breakpoint
ALTER TYPE "public"."photo_kind" ADD VALUE 'vehicle_papers';--> statement-breakpoint
ALTER TYPE "public"."photo_kind" ADD VALUE 'driver_face';--> statement-breakpoint
DROP INDEX "photos_unattached_idx";--> statement-breakpoint
ALTER TABLE "driver_profiles" ADD COLUMN "plate" text;--> statement-breakpoint
ALTER TABLE "driver_profiles" ADD COLUMN "vehicle_model" text;--> statement-breakpoint
ALTER TABLE "driver_profiles" ADD COLUMN "national_id" text;--> statement-breakpoint
ALTER TABLE "driver_profiles" ADD COLUMN "licence_number" text;--> statement-breakpoint
ALTER TABLE "driver_profiles" ADD COLUMN "notes" text;--> statement-breakpoint
ALTER TABLE "driver_profiles" ADD COLUMN "join_requested_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "driver_profiles" ADD COLUMN "suspended_reason" text;--> statement-breakpoint
ALTER TABLE "photos" ADD COLUMN "driver_id" uuid;--> statement-breakpoint
ALTER TABLE "photos" ADD CONSTRAINT "photos_driver_id_users_id_fk" FOREIGN KEY ("driver_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "photos_driver_idx" ON "photos" USING btree ("driver_id");--> statement-breakpoint
CREATE INDEX "photos_unattached_idx" ON "photos" USING btree ("created_at") WHERE "photos"."order_id" is null and "photos"."driver_id" is null;
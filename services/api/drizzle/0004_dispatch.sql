CREATE TYPE "public"."offer_status" AS ENUM('open', 'accepted', 'rejected', 'expired', 'taken', 'withdrawn');--> statement-breakpoint
CREATE TABLE "order_offers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_id" uuid NOT NULL,
	"driver_id" uuid NOT NULL,
	"round" integer NOT NULL,
	"distance_meters" integer NOT NULL,
	"status" "offer_status" DEFAULT 'open' NOT NULL,
	"sent_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"responded_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "driver_profiles" ADD COLUMN "online" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "driver_profiles" ADD COLUMN "online_since" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "driver_profiles" ADD COLUMN "last_lat" double precision;--> statement-breakpoint
ALTER TABLE "driver_profiles" ADD COLUMN "last_lng" double precision;--> statement-breakpoint
ALTER TABLE "driver_profiles" ADD COLUMN "last_accuracy" real;--> statement-breakpoint
ALTER TABLE "driver_profiles" ADD COLUMN "last_location_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "driver_id" uuid;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "assigned_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "dispatch_started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "dispatch_round" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "no_driver_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "order_offers" ADD CONSTRAINT "order_offers_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_offers" ADD CONSTRAINT "order_offers_driver_id_users_id_fk" FOREIGN KEY ("driver_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "order_offers_order_driver_idx" ON "order_offers" USING btree ("order_id","driver_id");--> statement-breakpoint
CREATE INDEX "order_offers_driver_status_idx" ON "order_offers" USING btree ("driver_id","status");--> statement-breakpoint
CREATE INDEX "order_offers_open_idx" ON "order_offers" USING btree ("status","expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "order_offers_one_open_per_driver" ON "order_offers" USING btree ("driver_id") WHERE status = 'open';--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_driver_id_users_id_fk" FOREIGN KEY ("driver_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "orders_driver_idx" ON "orders" USING btree ("driver_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "orders_one_job_per_driver" ON "orders" USING btree ("driver_id") WHERE status in ('assigned', 'picked_up');
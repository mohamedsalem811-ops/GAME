CREATE TYPE "public"."fee_payer" AS ENUM('recipient', 'seller');--> statement-breakpoint
CREATE TYPE "public"."order_status" AS ENUM('awaiting_location', 'pending', 'assigned', 'picked_up', 'delivered', 'failed', 'returned', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."parcel_size" AS ENUM('envelope', 'shoebox', 'suitcase', 'fridge', 'pallet');--> statement-breakpoint
CREATE TYPE "public"."payment_method" AS ENUM('cash', 'transfer', 'prepaid');--> statement-breakpoint
CREATE TABLE "app_settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" serial NOT NULL,
	"seller_id" uuid NOT NULL,
	"status" "order_status" NOT NULL,
	"pickup_lat" double precision NOT NULL,
	"pickup_lng" double precision NOT NULL,
	"pickup_zone_id" uuid NOT NULL,
	"pickup_details" text,
	"recipient_name" text NOT NULL,
	"recipient_phone" text NOT NULL,
	"drop_lat" double precision,
	"drop_lng" double precision,
	"drop_zone_id" uuid,
	"drop_landmark" text,
	"drop_area" text,
	"drop_details" text,
	"location_token" text,
	"location_shared_at" timestamp with time zone,
	"parcel_size" "parcel_size" NOT NULL,
	"pieces" integer DEFAULT 1 NOT NULL,
	"weight_kg" real DEFAULT 0 NOT NULL,
	"description" text,
	"notes" text,
	"vehicle" "vehicle_type" NOT NULL,
	"payment_method" "payment_method" NOT NULL,
	"fee_payer" "fee_payer" NOT NULL,
	"goods_amount" integer DEFAULT 0 NOT NULL,
	"quote" jsonb,
	"cancelled_at" timestamp with time zone,
	"cancel_reason" text,
	"cancellation_fee" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "orders_number_unique" UNIQUE("number"),
	CONSTRAINT "orders_location_token_unique" UNIQUE("location_token")
);
--> statement-breakpoint
CREATE TABLE "pickup_addresses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"seller_id" uuid NOT NULL,
	"label" text NOT NULL,
	"lat" double precision NOT NULL,
	"lng" double precision NOT NULL,
	"details" text,
	"is_default" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "zone_prices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"from_zone_id" uuid NOT NULL,
	"to_zone_id" uuid NOT NULL,
	"vehicle" "vehicle_type" NOT NULL,
	"price" integer NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "zones" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name_ar" text NOT NULL,
	"name_en" text NOT NULL,
	"color" text DEFAULT '#14B8A6' NOT NULL,
	"polygon" jsonb NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 100 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "seller_profiles" ADD COLUMN "deal" jsonb;--> statement-breakpoint
ALTER TABLE "app_settings" ADD CONSTRAINT "app_settings_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_seller_id_users_id_fk" FOREIGN KEY ("seller_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_pickup_zone_id_zones_id_fk" FOREIGN KEY ("pickup_zone_id") REFERENCES "public"."zones"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_drop_zone_id_zones_id_fk" FOREIGN KEY ("drop_zone_id") REFERENCES "public"."zones"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pickup_addresses" ADD CONSTRAINT "pickup_addresses_seller_id_users_id_fk" FOREIGN KEY ("seller_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "zone_prices" ADD CONSTRAINT "zone_prices_from_zone_id_zones_id_fk" FOREIGN KEY ("from_zone_id") REFERENCES "public"."zones"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "zone_prices" ADD CONSTRAINT "zone_prices_to_zone_id_zones_id_fk" FOREIGN KEY ("to_zone_id") REFERENCES "public"."zones"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "zone_prices" ADD CONSTRAINT "zone_prices_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "orders_seller_idx" ON "orders" USING btree ("seller_id","created_at");--> statement-breakpoint
CREATE INDEX "orders_status_idx" ON "orders" USING btree ("status");--> statement-breakpoint
CREATE INDEX "pickup_addresses_seller_idx" ON "pickup_addresses" USING btree ("seller_id");--> statement-breakpoint
CREATE UNIQUE INDEX "zone_prices_pair_idx" ON "zone_prices" USING btree ("from_zone_id","to_zone_id","vehicle");--> statement-breakpoint
ALTER SEQUENCE "orders_number_seq" RESTART WITH 1001;

ALTER TYPE "public"."photo_kind" ADD VALUE 'storefront';--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "pickup_address_id" uuid;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "pickup_label" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "pickup_note" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "pickup_phone" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "picked_up_lat" double precision;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "picked_up_lng" double precision;--> statement-breakpoint
ALTER TABLE "photos" ADD COLUMN "address_id" uuid;--> statement-breakpoint
ALTER TABLE "pickup_addresses" ADD COLUMN "building" text;--> statement-breakpoint
ALTER TABLE "pickup_addresses" ADD COLUMN "note" text;--> statement-breakpoint
ALTER TABLE "pickup_addresses" ADD COLUMN "phone" text;--> statement-breakpoint
ALTER TABLE "pickup_addresses" ADD COLUMN "hours" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "pickup_addresses" ADD COLUMN "storefront_photo_id" uuid;--> statement-breakpoint
ALTER TABLE "pickup_addresses" ADD COLUMN "handling" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_pickup_address_id_pickup_addresses_id_fk" FOREIGN KEY ("pickup_address_id") REFERENCES "public"."pickup_addresses"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "photos" ADD CONSTRAINT "photos_address_id_pickup_addresses_id_fk" FOREIGN KEY ("address_id") REFERENCES "public"."pickup_addresses"("id") ON DELETE set null ON UPDATE no action;
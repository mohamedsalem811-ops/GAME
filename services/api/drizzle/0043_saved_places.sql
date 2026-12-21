CREATE TABLE "door_tips" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"place_id" uuid NOT NULL,
	"driver_id" uuid,
	"order_id" uuid,
	"text" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "phone_shops" (
	"phone" text NOT NULL,
	"seller_id" uuid NOT NULL,
	"first_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "phone_shops_phone_seller_id_pk" PRIMARY KEY("phone","seller_id")
);
--> statement-breakpoint
CREATE TABLE "saved_places" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"phone" text NOT NULL,
	"name" text NOT NULL,
	"lat" double precision NOT NULL,
	"lng" double precision NOT NULL,
	"zone_id" uuid,
	"area" text,
	"details" text,
	"consent_at" timestamp with time zone DEFAULT now() NOT NULL,
	"verified_at" timestamp with time zone,
	"last_used_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "drop_place_id" uuid;--> statement-breakpoint
ALTER TABLE "door_tips" ADD CONSTRAINT "door_tips_place_id_saved_places_id_fk" FOREIGN KEY ("place_id") REFERENCES "public"."saved_places"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "door_tips" ADD CONSTRAINT "door_tips_driver_id_users_id_fk" FOREIGN KEY ("driver_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "phone_shops" ADD CONSTRAINT "phone_shops_seller_id_users_id_fk" FOREIGN KEY ("seller_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "door_tips_place_idx" ON "door_tips" USING btree ("place_id","created_at");--> statement-breakpoint
CREATE INDEX "saved_places_phone_idx" ON "saved_places" USING btree ("phone");--> statement-breakpoint
CREATE UNIQUE INDEX "saved_places_phone_name_idx" ON "saved_places" USING btree ("phone","name");--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_drop_place_id_saved_places_id_fk" FOREIGN KEY ("drop_place_id") REFERENCES "public"."saved_places"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- Shops that already delivered to a phone count as known to it.
INSERT INTO "phone_shops" ("phone", "seller_id", "first_at")
SELECT "recipient_phone", "seller_id", min("delivered_at") FROM "orders"
WHERE "status" = 'delivered' AND "recipient_phone" <> 'erased' AND "delivered_at" IS NOT NULL
GROUP BY "recipient_phone", "seller_id"
ON CONFLICT DO NOTHING;

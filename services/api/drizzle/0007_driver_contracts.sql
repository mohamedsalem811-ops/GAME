ALTER TYPE "public"."photo_kind" ADD VALUE 'signature';--> statement-breakpoint
CREATE TABLE "driver_contracts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"driver_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"text_ar" text NOT NULL,
	"text_en" text DEFAULT '' NOT NULL,
	"signature_photo_id" uuid NOT NULL,
	"witnessed_by" uuid,
	"signed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "driver_contracts" ADD CONSTRAINT "driver_contracts_driver_id_users_id_fk" FOREIGN KEY ("driver_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "driver_contracts" ADD CONSTRAINT "driver_contracts_signature_photo_id_photos_id_fk" FOREIGN KEY ("signature_photo_id") REFERENCES "public"."photos"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "driver_contracts" ADD CONSTRAINT "driver_contracts_witnessed_by_users_id_fk" FOREIGN KEY ("witnessed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "driver_contracts_driver_idx" ON "driver_contracts" USING btree ("driver_id","signed_at");
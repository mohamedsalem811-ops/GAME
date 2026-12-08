ALTER TABLE "orders" ADD COLUMN "track_token" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "track_sms_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "rating_stars" integer;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "rating_comment" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "rated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_track_token_unique" UNIQUE("track_token");--> statement-breakpoint
-- Orders made before tracking links existed get one too.
UPDATE "orders" SET "track_token" = substr(md5(random()::text || "id"::text), 1, 24) WHERE "track_token" IS NULL;

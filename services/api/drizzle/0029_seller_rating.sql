ALTER TABLE "orders" ADD COLUMN "seller_rating_stars" integer;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "seller_rating_tags" jsonb;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "seller_rating_comment" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "seller_rated_at" timestamp with time zone;
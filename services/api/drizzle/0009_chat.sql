CREATE TYPE "public"."chat_kind" AS ENUM('text', 'photo', 'location');--> statement-breakpoint
CREATE TYPE "public"."chat_role" AS ENUM('seller', 'driver', 'recipient', 'staff');--> statement-breakpoint
CREATE TYPE "public"."chat_thread" AS ENUM('seller_driver', 'driver_recipient');--> statement-breakpoint
ALTER TYPE "public"."photo_kind" ADD VALUE 'chat';--> statement-breakpoint
CREATE TABLE "chat_reads" (
	"order_id" uuid NOT NULL,
	"thread" "chat_thread" NOT NULL,
	"role" "chat_role" NOT NULL,
	"read_at" timestamp with time zone NOT NULL,
	CONSTRAINT "chat_reads_order_id_thread_role_pk" PRIMARY KEY("order_id","thread","role")
);
--> statement-breakpoint
CREATE TABLE "messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_id" uuid NOT NULL,
	"thread" "chat_thread" NOT NULL,
	"from_role" "chat_role" NOT NULL,
	"from_user_id" uuid,
	"kind" "chat_kind" NOT NULL,
	"text" text,
	"photo_id" uuid,
	"lat" double precision,
	"lng" double precision,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "chat_reads" ADD CONSTRAINT "chat_reads_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_from_user_id_users_id_fk" FOREIGN KEY ("from_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_photo_id_photos_id_fk" FOREIGN KEY ("photo_id") REFERENCES "public"."photos"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "messages_order_thread_idx" ON "messages" USING btree ("order_id","thread","created_at");
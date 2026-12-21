CREATE TABLE "share_cards" (
	"token" text PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"period" text NOT NULL,
	"month" jsonb,
	"earned_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "driver_profiles" ADD COLUMN "card_full_name" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "share_cards" ADD CONSTRAINT "share_cards_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "share_cards_once_idx" ON "share_cards" USING btree ("user_id","kind","period");--> statement-breakpoint
CREATE INDEX "share_cards_earned_idx" ON "share_cards" USING btree ("earned_at");
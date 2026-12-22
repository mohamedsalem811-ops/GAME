ALTER TYPE "public"."ledger_account" ADD VALUE 'seller_credit';--> statement-breakpoint
ALTER TYPE "public"."ledger_kind" ADD VALUE 'invite_reward';--> statement-breakpoint
ALTER TYPE "public"."ledger_kind" ADD VALUE 'credit_used';--> statement-breakpoint
CREATE TABLE "invites" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"inviter_id" uuid NOT NULL,
	"invitee_id" uuid NOT NULL,
	"kind" "lead_kind" NOT NULL,
	"reward_inviter" integer NOT NULL,
	"reward_invitee" integer NOT NULL,
	"deliveries" integer NOT NULL,
	"days" integer NOT NULL,
	"monthly_max" integer NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"paid_inviter" integer,
	"paid_invitee" integer,
	"done_at" timestamp with time zone,
	"reason" text,
	"decided_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invites_invitee_id_unique" UNIQUE("invitee_id")
);
--> statement-breakpoint
ALTER TABLE "driver_profiles" ADD COLUMN "practice_done_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "invite_code" text;--> statement-breakpoint
ALTER TABLE "push_tokens" ADD COLUMN "order_card" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "invite_code" text;--> statement-breakpoint
ALTER TABLE "invites" ADD CONSTRAINT "invites_inviter_id_users_id_fk" FOREIGN KEY ("inviter_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invites" ADD CONSTRAINT "invites_invitee_id_users_id_fk" FOREIGN KEY ("invitee_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invites" ADD CONSTRAINT "invites_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "invites_inviter_idx" ON "invites" USING btree ("inviter_id","created_at");--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_invite_code_unique" UNIQUE("invite_code");
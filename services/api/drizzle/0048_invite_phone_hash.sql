ALTER TABLE "invites" ADD COLUMN "phone_hash" text;--> statement-breakpoint
CREATE INDEX "invites_phone_hash_idx" ON "invites" USING btree ("phone_hash");
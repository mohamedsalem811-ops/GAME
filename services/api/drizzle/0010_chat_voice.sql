ALTER TYPE "public"."chat_kind" ADD VALUE 'voice';--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "voice_key" text;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "voice_seconds" double precision;
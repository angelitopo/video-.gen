CREATE TABLE IF NOT EXISTS "campaign_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"campaign_id" uuid NOT NULL,
	"service" text NOT NULL,
	"action" text NOT NULL,
	"status" text NOT NULL,
	"meta" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "campaign_events" DROP CONSTRAINT IF EXISTS "campaign_events_campaign_id_campaigns_id_fk";
--> statement-breakpoint
ALTER TABLE "campaign_events" ADD CONSTRAINT "campaign_events_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "campaign_events_campaign_created_idx" ON "campaign_events" USING btree ("campaign_id","created_at");

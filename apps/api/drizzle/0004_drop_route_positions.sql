ALTER TABLE "position_pings" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE "position_pings" CASCADE;--> statement-breakpoint
ALTER TABLE "one_time_links" DROP CONSTRAINT "one_time_links_complete";--> statement-breakpoint
ALTER TABLE "one_time_links" ADD CONSTRAINT "one_time_links_complete" CHECK (("one_time_links"."purpose" = 'invite' AND "one_time_links"."org_id" IS NOT NULL AND "one_time_links"."role" IS NOT NULL)
        OR ("one_time_links"."purpose" = 'reset' AND "one_time_links"."user_id" IS NOT NULL)
        OR ("one_time_links"."purpose" = 'device' AND "one_time_links"."org_id" IS NOT NULL AND "one_time_links"."user_id" IS NOT NULL));
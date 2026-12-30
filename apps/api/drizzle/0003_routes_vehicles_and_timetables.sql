CREATE TABLE "departures" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"route_id" uuid NOT NULL,
	"weekdays" integer[] NOT NULL,
	"local_time" time NOT NULL
);
--> statement-breakpoint
CREATE TABLE "route_access" (
	"org_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"line_id" uuid NOT NULL,
	CONSTRAINT "route_access_org_id_user_id_line_id_pk" PRIMARY KEY("org_id","user_id","line_id")
);
--> statement-breakpoint
CREATE TABLE "vehicles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"label" text NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "route_stops" ALTER COLUMN "distance_m" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "routes" ALTER COLUMN "path" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "routes" ALTER COLUMN "length_m" SET DEFAULT 0;--> statement-breakpoint
ALTER TABLE "one_time_links" ADD COLUMN "line_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL;--> statement-breakpoint
ALTER TABLE "route_stops" ADD COLUMN "planned_offset_s" integer;--> statement-breakpoint
ALTER TABLE "routes" ADD COLUMN "line_id" uuid DEFAULT gen_random_uuid() NOT NULL;--> statement-breakpoint
ALTER TABLE "routes" ADD COLUMN "status" text DEFAULT 'draft' NOT NULL;--> statement-breakpoint
-- Routes from before versions existed were already visible to riders.
UPDATE "routes" SET "status" = 'published';--> statement-breakpoint
ALTER TABLE "departures" ADD CONSTRAINT "departures_route_id_routes_id_fk" FOREIGN KEY ("route_id") REFERENCES "public"."routes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "route_access" ADD CONSTRAINT "route_access_org_id_user_id_memberships_org_id_user_id_fk" FOREIGN KEY ("org_id","user_id") REFERENCES "public"."memberships"("org_id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "departures_route_idx" ON "departures" USING btree ("route_id");--> statement-breakpoint
CREATE UNIQUE INDEX "vehicles_label_in_use" ON "vehicles" USING btree ("org_id",lower("label")) WHERE archived_at IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "routes_one_published" ON "routes" USING btree ("line_id") WHERE status = 'published';--> statement-breakpoint
CREATE UNIQUE INDEX "routes_one_draft" ON "routes" USING btree ("line_id") WHERE status = 'draft';--> statement-breakpoint
ALTER TABLE "routes" ADD CONSTRAINT "routes_status" CHECK ("routes"."status" IN ('draft', 'published', 'retired'));--> statement-breakpoint
ALTER TABLE "routes" ADD CONSTRAINT "routes_published_have_path" CHECK ("routes"."status" = 'draft' OR "routes"."path" IS NOT NULL);
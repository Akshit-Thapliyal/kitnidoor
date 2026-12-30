CREATE TABLE "borrowed_speeds" (
	"route_id" uuid PRIMARY KEY NOT NULL,
	"city" text,
	"speeds" jsonb NOT NULL,
	"fetched_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "borrowed_speeds" ADD CONSTRAINT "borrowed_speeds_route_id_routes_id_fk" FOREIGN KEY ("route_id") REFERENCES "public"."routes"("id") ON DELETE cascade ON UPDATE no action;
CREATE TABLE "driver_devices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"label" text NOT NULL,
	"last_seen_at" timestamp with time zone,
	CONSTRAINT "driver_devices_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "position_pings" (
	"id" uuid PRIMARY KEY NOT NULL,
	"trip_id" uuid NOT NULL,
	"location" geometry(Point,4326) NOT NULL,
	"accuracy_m" double precision NOT NULL,
	"recorded_at" timestamp with time zone NOT NULL,
	"received_at" timestamp with time zone NOT NULL,
	"distance_m" double precision,
	"rejected_reason" text
);
--> statement-breakpoint
CREATE TABLE "stop_events" (
	"trip_id" uuid NOT NULL,
	"seq" integer NOT NULL,
	"kind" text NOT NULL,
	"at" timestamp with time zone NOT NULL,
	"gap_s" double precision NOT NULL,
	CONSTRAINT "stop_events_trip_id_seq_kind_pk" PRIMARY KEY("trip_id","seq","kind")
);
--> statement-breakpoint
CREATE TABLE "trips" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"route_id" uuid NOT NULL,
	"vehicle_id" uuid NOT NULL,
	"driver_id" uuid NOT NULL,
	"planned_start_at" timestamp with time zone,
	"service_date" date NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone,
	"end_reason" text,
	"last_heard_at" timestamp with time zone NOT NULL,
	"progress" jsonb NOT NULL,
	CONSTRAINT "trips_end" CHECK (("trips"."ended_at" IS NULL) = ("trips"."end_reason" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "driver_devices" ADD CONSTRAINT "driver_devices_org_id_user_id_memberships_org_id_user_id_fk" FOREIGN KEY ("org_id","user_id") REFERENCES "public"."memberships"("org_id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "position_pings" ADD CONSTRAINT "position_pings_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stop_events" ADD CONSTRAINT "stop_events_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trips" ADD CONSTRAINT "trips_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trips" ADD CONSTRAINT "trips_route_id_routes_id_fk" FOREIGN KEY ("route_id") REFERENCES "public"."routes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trips" ADD CONSTRAINT "trips_vehicle_id_vehicles_id_fk" FOREIGN KEY ("vehicle_id") REFERENCES "public"."vehicles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trips" ADD CONSTRAINT "trips_driver_id_users_id_fk" FOREIGN KEY ("driver_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "position_pings_trip_time_idx" ON "position_pings" USING btree ("trip_id","recorded_at");--> statement-breakpoint
CREATE INDEX "trips_org_started_idx" ON "trips" USING btree ("org_id","started_at");--> statement-breakpoint
CREATE INDEX "trips_route_idx" ON "trips" USING btree ("route_id");--> statement-breakpoint
CREATE UNIQUE INDEX "trips_one_per_vehicle" ON "trips" USING btree ("vehicle_id") WHERE ended_at IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "trips_one_per_driver" ON "trips" USING btree ("org_id","driver_id") WHERE ended_at IS NULL;
CREATE TABLE "city_rides" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"line" text NOT NULL,
	"day" date NOT NULL,
	"start_s" integer NOT NULL,
	"points" jsonb NOT NULL,
	"length_m" integer NOT NULL,
	"seconds" integer NOT NULL,
	"delete_code_hash" text NOT NULL,
	CONSTRAINT "city_rides_kind" CHECK ("city_rides"."kind" IN ('bus', 'vikram')),
	CONSTRAINT "city_rides_start" CHECK ("city_rides"."start_s" BETWEEN 0 AND 86399)
);
--> statement-breakpoint
CREATE INDEX "city_rides_day_idx" ON "city_rides" USING btree ("day");
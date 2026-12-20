CREATE TABLE "admin_sessions" (
	"id" serial PRIMARY KEY NOT NULL,
	"admin_id" integer NOT NULL,
	"token_hash" varchar(64) NOT NULL,
	"expires_at" timestamp NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "admin_sessions_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "admins" (
	"id" serial PRIMARY KEY NOT NULL,
	"admin_id" varchar(50) NOT NULL,
	"name" varchar(120) NOT NULL,
	"shop" varchar(150) NOT NULL,
	"password_hash" text NOT NULL,
	"role" varchar(20) DEFAULT 'admin' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "admins_admin_id_unique" UNIQUE("admin_id")
);
--> statement-breakpoint
CREATE TABLE "customers" (
	"id" serial PRIMARY KEY NOT NULL,
	"uid" text,
	"name" varchar(120) NOT NULL,
	"ration_card" varchar(32) NOT NULL,
	"card_type" varchar(10) NOT NULL,
	"phone" varchar(15) NOT NULL,
	"members" integer DEFAULT 1 NOT NULL,
	"shop" varchar(150) NOT NULL,
	"password_hash" text NOT NULL,
	"role" varchar(20) DEFAULT 'customer' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "customers_uid_unique" UNIQUE("uid"),
	CONSTRAINT "customers_ration_card_unique" UNIQUE("ration_card"),
	CONSTRAINT "customers_phone_unique" UNIQUE("phone")
);
--> statement-breakpoint
CREATE TABLE "inventory" (
	"id" serial PRIMARY KEY NOT NULL,
	"shop_code" varchar(32) DEFAULT 'FPS-204' NOT NULL,
	"sku" varchar(64) NOT NULL,
	"name" varchar(120) NOT NULL,
	"category" varchar(60) NOT NULL,
	"unit" varchar(16) NOT NULL,
	"available" integer DEFAULT 0 NOT NULL,
	"capacity" integer DEFAULT 100 NOT NULL,
	"low_threshold" integer DEFAULT 20 NOT NULL,
	"price_per_unit" numeric(10, 2) DEFAULT '0' NOT NULL,
	"quota_per_family" integer DEFAULT 1 NOT NULL,
	"card_eligibility" varchar(80) NOT NULL,
	"icon" varchar(16) DEFAULT '📦' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"restocked_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "inventory_sku_unique" UNIQUE("sku")
);
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" serial PRIMARY KEY NOT NULL,
	"customer_id" integer NOT NULL,
	"token_id" integer,
	"type" varchar(32) DEFAULT 'INFO' NOT NULL,
	"title" varchar(120) DEFAULT 'RationShaathi Update' NOT NULL,
	"message" text NOT NULL,
	"channel" varchar(20) DEFAULT 'in_app' NOT NULL,
	"is_read" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" serial PRIMARY KEY NOT NULL,
	"customer_id" integer NOT NULL,
	"token_hash" varchar(64) NOT NULL,
	"expires_at" timestamp NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "sessions_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "shop_settings" (
	"id" serial PRIMARY KEY NOT NULL,
	"shop_code" varchar(32) NOT NULL,
	"shop_name" varchar(150) NOT NULL,
	"queue_paused" boolean DEFAULT false NOT NULL,
	"grace_period_minutes" integer DEFAULT 15 NOT NULL,
	"avg_service_minutes" integer DEFAULT 6 NOT NULL,
	"active_counters" integer DEFAULT 2 NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "shop_settings_shop_code_unique" UNIQUE("shop_code")
);
--> statement-breakpoint
CREATE TABLE "slots" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" varchar(64) NOT NULL,
	"shop_code" varchar(32) DEFAULT 'FPS-204' NOT NULL,
	"slot_date" varchar(10) DEFAULT '2026-12-19' NOT NULL,
	"start_time" varchar(10) DEFAULT '09:00' NOT NULL,
	"end_time" varchar(10) DEFAULT '10:30' NOT NULL,
	"label" varchar(80) NOT NULL,
	"capacity" integer DEFAULT 15 NOT NULL,
	"booked" integer DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "slots_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "tokens" (
	"id" serial PRIMARY KEY NOT NULL,
	"token_no" varchar(32) NOT NULL,
	"customer_id" integer,
	"slot_id" integer NOT NULL,
	"shop_code" varchar(32) DEFAULT 'FPS-204' NOT NULL,
	"booking_date" varchar(10) DEFAULT '2026-12-19' NOT NULL,
	"slot_label" varchar(80) DEFAULT '' NOT NULL,
	"guest_name" varchar(120),
	"guest_card" varchar(32),
	"guest_card_type" varchar(10),
	"guest_phone" varchar(15),
	"is_assisted" boolean DEFAULT false NOT NULL,
	"counter" varchar(32) DEFAULT 'Counter 1' NOT NULL,
	"status" varchar(20) DEFAULT 'CONFIRMED' NOT NULL,
	"queue_order" integer DEFAULT 0 NOT NULL,
	"requested_items" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"notes" text,
	"grace_until" timestamp,
	"issued_at" timestamp DEFAULT now() NOT NULL,
	"completed_at" timestamp,
	"distributed_at" timestamp,
	CONSTRAINT "tokens_token_no_unique" UNIQUE("token_no")
);
--> statement-breakpoint
CREATE TABLE "transactions" (
	"id" serial PRIMARY KEY NOT NULL,
	"token_id" integer NOT NULL,
	"customer_id" integer,
	"inventory_id" integer NOT NULL,
	"distributed_by_admin_id" integer,
	"quantity" integer NOT NULL,
	"unit_price" numeric(10, 2) DEFAULT '0' NOT NULL,
	"total_amount" numeric(10, 2) DEFAULT '0' NOT NULL,
	"notes" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "admin_sessions" ADD CONSTRAINT "admin_sessions_admin_id_admins_id_fk" FOREIGN KEY ("admin_id") REFERENCES "public"."admins"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_token_id_tokens_id_fk" FOREIGN KEY ("token_id") REFERENCES "public"."tokens"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tokens" ADD CONSTRAINT "tokens_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tokens" ADD CONSTRAINT "tokens_slot_id_slots_id_fk" FOREIGN KEY ("slot_id") REFERENCES "public"."slots"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_token_id_tokens_id_fk" FOREIGN KEY ("token_id") REFERENCES "public"."tokens"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_inventory_id_inventory_id_fk" FOREIGN KEY ("inventory_id") REFERENCES "public"."inventory"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_distributed_by_admin_id_admins_id_fk" FOREIGN KEY ("distributed_by_admin_id") REFERENCES "public"."admins"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "inventory_shop_code_idx" ON "inventory" USING btree ("shop_code");--> statement-breakpoint
CREATE INDEX "notifications_customer_idx" ON "notifications" USING btree ("customer_id");--> statement-breakpoint
CREATE UNIQUE INDEX "slots_shop_date_start_idx" ON "slots" USING btree ("shop_code","slot_date","start_time");--> statement-breakpoint
CREATE INDEX "tokens_shop_date_status_idx" ON "tokens" USING btree ("shop_code","booking_date","status");--> statement-breakpoint
CREATE UNIQUE INDEX "tokens_active_customer_date_idx" ON "tokens" USING btree ("customer_id","booking_date") WHERE "tokens"."customer_id" IS NOT NULL AND "tokens"."status" IN ('BOOKED','CONFIRMED','WAITING','SERVING','RESCHEDULED');--> statement-breakpoint
CREATE UNIQUE INDEX "tokens_customer_shop_date_unique_idx" ON "tokens" USING btree ("customer_id","shop_code","booking_date") WHERE "tokens"."customer_id" IS NOT NULL AND "tokens"."status" <> 'CANCELLED';--> statement-breakpoint
CREATE INDEX "transactions_token_idx" ON "transactions" USING btree ("token_id");
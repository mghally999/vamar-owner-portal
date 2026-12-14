CREATE TYPE "public"."document_kind" AS ENUM('emirates_id', 'passport', 'visa', 'agreement', 'title_deed', 'tenancy_contract', 'cheque_copy', 'bank_letter', 'trade_license', 'other');--> statement-breakpoint
ALTER TYPE "public"."attachment_entity_type" ADD VALUE 'owner';--> statement-breakpoint
ALTER TYPE "public"."attachment_entity_type" ADD VALUE 'tenant';--> statement-breakpoint
ALTER TABLE "owners" ADD COLUMN "emirates_id" text;--> statement-breakpoint
ALTER TABLE "owners" ADD COLUMN "passport_no" text;--> statement-breakpoint
ALTER TABLE "owners" ADD COLUMN "nationality" text;--> statement-breakpoint
ALTER TABLE "owners" ADD COLUMN "alt_phone" text;--> statement-breakpoint
ALTER TABLE "owners" ADD COLUMN "address" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "owners" ADD COLUMN "bank_name" text;--> statement-breakpoint
ALTER TABLE "owners" ADD COLUMN "bank_account_name" text;--> statement-breakpoint
ALTER TABLE "owners" ADD COLUMN "iban" text;--> statement-breakpoint
ALTER TABLE "owners" ADD COLUMN "bank_account_no" text;--> statement-breakpoint
ALTER TABLE "owners" ADD COLUMN "notes" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN "emirates_id" text;--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN "passport_no" text;--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN "nationality" text;--> statement-breakpoint
ALTER TABLE "attachments" ADD COLUMN "doc_kind" "document_kind";
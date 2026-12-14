# Vamar Owner Portal: technical documentation

For the developer or team that takes over, maintains or moves the system. It describes the code
on branch `main` as of 14 December 2026 (last commit `3da1903`; production runs tag `v1.3.6` of
29 November 2026). Where another document already covers a topic in depth, this one links to it
instead of repeating it.

| Document                           | Read it for                                                           |
| ---------------------------------- | --------------------------------------------------------------------- |
| [README.md](README.md)             | What the product does, live links, screenshots, quick start           |
| [ARCHITECTURE.md](ARCHITECTURE.md) | One-page diagram, request flow, where each kind of code lives         |
| [HANDOVER.md](HANDOVER.md)         | Where it runs, how a change reaches people, health, running costs     |
| [PROJECT.md](PROJECT.md)           | Engineering notes: business rules, index rationale, decisions         |
| [GOLIVE.md](GOLIVE.md)             | Moving production from demo data to real data; secret rotation record |
| [DEMO.md](DEMO.md)                 | Demo accounts and click-throughs                                      |
| [STORE.md](STORE.md)               | App Store and Google Play listing texts and steps                     |
| [AUDIT.md](AUDIT.md)               | The October 2026 audit, defect register, scores, load numbers         |
| [BLOCKED.md](BLOCKED.md)           | Items that need an account or a click from the project owner          |
| [FUTURE.md](FUTURE.md)             | Deliberately postponed improvements, with reason and size             |
| [PROGRESS.md](PROGRESS.md)         | Delivery history phase by phase (English and Arabic summaries)        |
| `monitor/README.md`                | The uptime Worker: what it checks and how to deploy it                |

Contents:

1. [System overview](#1-system-overview)
2. [Repository layout](#2-repository-layout)
3. [Data model](#3-data-model)
4. [API reference](#4-api-reference)
5. [Staff dashboard](#5-staff-dashboard)
6. [Owner app](#6-owner-app)
7. [Settings, security, backups and monitoring](#7-settings-security-backups-and-monitoring)
8. [Local development, tests, CI and releases](#8-local-development-tests-ci-and-releases)
9. [Operations runbook, known limits and the account transfer](#9-operations-runbook-known-limits-and-the-account-transfer)

---

## 1. System overview

### 1.1 The parts

| Part                                 | Code                | Technology                                                     | Runs on                                                                                 |
| ------------------------------------ | ------------------- | -------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| API                                  | `apps/api`          | Hono on Cloudflare Workers, Drizzle ORM, zod, jose, otpauth    | Worker `vamar-owner-portal` (production), `vamar-owner-portal-staging` (staging)        |
| Staff dashboard                      | `apps/dashboard`    | React 19, Vite, TanStack Router / Query / Virtual, Tailwind v4 | Static assets of the same Worker, at `/`                                                |
| Owner app, Android                   | `apps/mobile`       | Expo (React Native), Expo Router, React Native Firebase        | APK downloaded from `/download` (64-bit ARM only), updated over the air with EAS Update |
| Owner app, iPhone and other browsers | `apps/mobile` (web) | The same Expo code exported for the web (`expo export`)        | Static files of the same Worker, at `/app` (Safari, Add to Home Screen)                 |
| Shared rules                         | `packages/shared`   | Pure TypeScript and zod schemas                                | Bundled into all three apps                                                             |
| Database schema                      | `packages/db`       | Drizzle schema, SQL migrations, seed and operations scripts    | Neon Postgres 17 (branch `main` = production, branch `staging`)                         |
| Design tokens                        | `packages/tokens`   | Colours, type, spacing, logo, fonts                            | Bundled; `dist/tokens.css` for the dashboard                                            |
| Uptime monitor                       | `monitor`           | A separate small Worker with a cron and KV                     | Worker `vamar-uptime`                                                                   |

External services: **Firebase Authentication** (project `vamar-owner-portal-c55c2`: owner phone
SMS codes, staff e-mail and password), **Cloudflare R2** (private buckets for files and the APK),
**Neon** (Postgres), **Expo / EAS** (Android builds, over-the-air updates, the push service),
**GitHub** (code, Actions for CI, deploys, backups and the backup uptime check).

### 1.2 How they talk

```
 Staff dashboard (/)   Owner web app (/app)   Owner Android app
        |                      |                     |
        |  1. sign in with Firebase (e-mail+password / phone+SMS code)
        |  2. POST /api/auth/{staff|owner}/exchange  (Firebase ID token -> our tokens)
        |  3. HTTPS JSON with "Authorization: Bearer <15-minute access token>"
        v                      v                     v
   +------------------------------------------------------------+
   | Cloudflare Worker (Hono, apps/api)                          |
   |  /api/*  JSON API          /app/*  owner web app files      |
   |  /healthz /readyz /privacy /download  /assets/* dashboard   |
   |  cron 04:00 UTC daily jobs (production only)                |
   +-----+-----------------+-------------------+----------------+
         |                 |                   |
   Neon Postgres     R2 bucket (files,     Expo push service -> phones
   (HTTP driver for  cheque images, APK)
   reads, pooled
   WebSocket for transactions)
```

- One origin serves everything, so the dashboard and the web app call the API on the same host and
  the staff refresh cookie stays first-party. `apps/api/wrangler.jsonc` `run_worker_first` lists
  the paths the Worker answers itself; every other path is a dashboard static file, with the
  single-page fallback.
- Business rules (money in fils, Dubai dates, cheque state machine, shares, expense allocation,
  periods, labels, phone rules) live once in `packages/shared` and run unchanged in the Worker, the
  browser and the phone.
- The API is the only thing that touches the database and R2. Clients never see storage keys or
  connection details.

### 1.3 Environments

| Environment | Address                                                        | Database                                                    | Files                        | Cron                               |
| ----------- | -------------------------------------------------------------- | ----------------------------------------------------------- | ---------------------------- | ---------------------------------- |
| Local       | http://localhost:5173 (dashboard), http://localhost:8787 (API) | Postgres 17 (native cluster on 5433, or Docker on 5432)     | Folder `apps/api/.dev-files` | `POST /__cron` on the dev server   |
| Docker      | http://localhost:8787                                          | Compose service `postgres`                                  | Folder in the container      | Same                               |
| Tests       | In process                                                     | PGlite (in-process Postgres); Playwright uses a CI Postgres | Fake bucket                  | Called directly                    |
| Staging     | https://vamar-owner-portal-staging.vamar-api.workers.dev       | Neon branch `staging`                                       | R2 `vamar-files-staging`     | None: `POST /api/staff/jobs/daily` |
| Production  | https://vamar-owner-portal.vamar-api.workers.dev               | Neon branch `main`                                          | R2 `vamar-files`             | `0 4 * * *` (08:00 Dubai)          |

Both deployed environments use the same Firebase project, `APP_ENV` (`staging` or `production`),
their own Worker secrets, and the `workers.dev` subdomain of the Cloudflare account. No custom
domain is configured.

### 1.4 How a change reaches each environment

| Change                                  | Path                                                                                                                                                                                                                                                                                                |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Any push or pull request                | `.github/workflows/ci.yml`: typecheck, lint, format, tests with coverage floors, monitor and tooling checks, dashboard build and bundle budget, Worker dry run, owner app bundle, gitleaks and `pnpm audit`, Playwright with axe and a load smoke, Docker compose stack                             |
| Push to `main` with green CI            | `.github/workflows/deploy.yml` job **Staging**: migrate the staging branch, build dashboard and web app, `wrangler deploy --env staging --var RELEASE:<sha7>`, smoke test, iPhone web-app Playwright run, staging Playwright run                                                                    |
| Tag `v*` (for example `v1.3.7`)         | Same staging job, then job **Production**: migrate Neon `main`, build, `wrangler deploy --var RELEASE:<tag>`, smoke test                                                                                                                                                                            |
| Owner app JavaScript (no native change) | `eas update --channel preview --environment preview` from `apps/mobile`; installed APKs of runtime `1.2.0` pick it up on their next launches. The web app at `/app` is rebuilt by every Worker deploy                                                                                               |
| Owner app native change                 | Raise `version` in `apps/mobile/app.config.ts`, `eas build --profile preview --platform android`, then the **Publish APK** workflow (once for `production`, once for `staging`), then raise `APP_LATEST_VERSION` (and only if old apps must stop, `APP_MIN_VERSION`) in `wrangler.jsonc` and deploy |
| Database schema                         | A new SQL migration in `packages/db/migrations`, applied by the deploy jobs (staging first, production on the tag) before the Worker is deployed                                                                                                                                                    |

Deploy jobs need the GitHub secret `CLOUDFLARE_API_TOKEN` and fail (red) without it, on purpose.
The manual procedure (build, `wrangler deploy`, smoke) is in HANDOVER.md "How a change reaches
people"; rollback is `npx wrangler rollback <version id>` (list with `npx wrangler deployments
list`).

**Not yet in production:** the work merged after `v1.3.6` (owner and tenant profiles, document
kinds and owner documents, cheque contracts and files, PDF downloads, manual import, Contact
Vamar, admin-only owner access; migration `0015`) is on `main` and reaches production with the
next `v*` tag. The owner app part of it is JavaScript only and ships as an EAS update on runtime
`1.2.0` (section 6.8).

---

## 2. Repository layout

pnpm workspace (`pnpm-workspace.yaml`: `apps/*`, `packages/*`, hoisted `node_modules` for React
Native on Windows), Turborepo for `build`, `typecheck`, `lint`, `test`, `coverage`. Node 24
(`.nvmrc`), pnpm 12 (`packageManager` in `package.json`). Internal packages export TypeScript
source; there is no build step except `packages/tokens` (writes `dist/tokens.css`).

| Path                                     | What lives there                                                                                                                                            |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/api/src/index.ts`                  | Worker entry: refuses to serve when the environment is invalid (`config.ts validateEnv`), `fetch` and `scheduled` handlers                                  |
| `apps/api/src/app.ts`                    | Hono app: request id and access log, security headers, body limits, health, `/app`, `/assets`, `/download`, route mounting, error envelope                  |
| `apps/api/src/auth/`                     | Firebase ID token check, our JWT and refresh sessions, session cache, TOTP, rate limits, role middleware                                                    |
| `apps/api/src/routes/`                   | Owner and auth routes; `routes/staff/` one file per staff domain; `routes/staff/common.ts` role guards                                                      |
| `apps/api/src/services/`                 | Queries and business logic per domain; `owner-scope.ts` scopes every owner query; `attachments.ts` R2 files; `notifications.ts` push                        |
| `apps/api/src/cron.ts`                   | The daily jobs                                                                                                                                              |
| `apps/api/src/util/`                     | Logging, error reporting, outbound fetch with deadline and retries, keyset pagination, crypto helpers, Dubai "today"                                        |
| `apps/api/src/dev-server.ts`             | Node dev server used by `pnpm dev`, CI and Docker (local Postgres through `pg`, files in a folder)                                                          |
| `apps/api/test/`                         | Vitest integration tests on PGlite (`harness.ts`), one file per area (latest: `v4-profiles-documents.test.ts`)                                              |
| `apps/dashboard/src/pages/`              | Most dashboard pages, one file per page                                                                                                                     |
| `apps/dashboard/src/v2/`                 | Calendar, unit record, settings, holidays, categories, vendors, budgets, approvals, owner messages                                                          |
| `apps/dashboard/src/lib/`                | API client and auth, query hooks (`queries.ts`, `queries-v2.ts`, `people-queries.ts`), i18n dictionaries (`messages.ts`, `people-messages.ts`), export, PDF |
| `apps/dashboard/src/ui/`                 | Building blocks: shell, primitives, tables, dialogs, file list, date picker, search palette                                                                 |
| `apps/dashboard/e2e/`                    | Playwright specs (local stack, staging, owner web app on an iPhone screen, screenshots, axe)                                                                |
| `apps/dashboard/public/`                 | `_headers` (security headers for static files), fonts, `vamar-import-template.xlsx`, icons                                                                  |
| `apps/mobile/app/`                       | Expo Router screens: `(auth)`, `(tabs)`, stack screens                                                                                                      |
| `apps/mobile/src/lib/`                   | API client, auth, queries, owner wording (`messages.ts`), push, statements, files; `*.web.ts` replaces a module in the web build                            |
| `apps/mobile/src/ui/`, `src/screens/`    | UI components; lock and update-required overlays                                                                                                            |
| `apps/mobile/app.config.ts`, `eas.json`  | App identity, plugins, EAS Update settings, build profiles                                                                                                  |
| `packages/shared/src/`                   | Rules (`money`, `dates`, `periods`, `cheques`, `shares`, `expenses`, `rent`, `calendar`, `approvals`, `budgets`, `pdf`, ...) and `schemas/` (zod)           |
| `packages/db/src/schema/`                | Drizzle tables, enums, relations                                                                                                                            |
| `packages/db/migrations/`                | SQL migrations and the Drizzle journal                                                                                                                      |
| `packages/db/scripts/`                   | `migrate`, `seed`, `reset`, `demo-reset`, `golive-blank`                                                                                                    |
| `packages/tokens/`                       | Tokens, brand assets (logo, icons, splash), Almarai fonts                                                                                                   |
| `monitor/`                               | Uptime Worker (`vamar-uptime`) with tests                                                                                                                   |
| `tooling/dev/`                           | `start.mjs` (`pnpm dev`), Android demo, demo reset, staff TOTP reset, web app build, screenshot scripts                                                     |
| `tooling/ci/`                            | Bundle budget, smoke test, Playwright installer, Vitest reporter that fails when a test file never ran                                                      |
| `tooling/load/`, `tooling/qa/`           | Load runner and large datasets; staging owner and staff flow scripts                                                                                        |
| `tooling/ops/restore-drill.mjs`          | Backup restore drill                                                                                                                                        |
| `tooling/firebase/`, `tooling/postgres/` | Auth emulator config, local database roles                                                                                                                  |
| `tooling/golive/`                        | Generator of the import template                                                                                                                            |
| `.github/workflows/`                     | `ci`, `deploy`, `backup`, `publish-apk`, `uptime`, `load`                                                                                                   |
| `Dockerfile`, `docker-compose.yml`       | Whole local stack in containers (not used in deployed environments)                                                                                         |
| `demo/`                                  | Screenshots and the download QR code                                                                                                                        |

Import rule for `@vamar/shared`: the API and dashboard use the index; bundles that never validate
input use `@vamar/shared/rules` or a single module such as `@vamar/shared/dates`. The owner app
imports single modules (Metro does not tree-shake). `packages/shared/src/rules.test.ts` enforces
that rule modules never import zod.

---

## 3. Data model

Drizzle schema in `packages/db/src/schema/` (`casing: 'snake_case'`: the column `phoneE164` is
`phone_e164` in SQL). 35 tables. Conventions:

- Ids are UUID v7 generated in code. Money is `bigint` fils (AED x 100) in columns ending
  `_fils`. Ownership shares are basis points (`share_bp`, 10,000 = 100 %).
- Business dates are Postgres `date` read as `YYYY-MM-DD` strings in the Dubai calendar;
  instants are `timestamptz`.
- Postgres enums mirror the constants in `@vamar/shared`, so the database refuses values the code
  does not know.
- The runtime role `vamar_app` (used by the Workers) may not update or delete `audit_log` and
  `cheque_events` (migration `0001`); migrations and scripts use the owner role.

### 3.1 Tables

**People and access**

| Table         | Purpose                                     | Key columns                                                                                                                                                                                                                                                                                                                                     |
| ------------- | ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `owners`      | Property owners who use the app             | `phone_e164` (unique, must equal the Firebase phone), `name_ar`, `name_en`, `email`, `preferred_lang`, `status` (invited, active, disabled); profile: `emirates_id`, `passport_no`, `nationality`, `alt_phone` (never used to sign in), `address`, `bank_name`, `bank_account_name`, `iban` (no spaces, upper case), `bank_account_no`, `notes` |
| `devices`     | Each phone or browser an owner signed in on | `owner_id`, `device_id` (unique per owner), `platform` (ios, android, web), `model`, `push_token`, `first_seen`, `last_seen`, `revoked_at`                                                                                                                                                                                                      |
| `sessions`    | Refresh sessions of owners and staff        | `subject_type`, `subject_id`, `device_id`, `token_hash` (SHA-256, unique), `expires_at`, `rotated_from`, `revoked_at`                                                                                                                                                                                                                           |
| `staff_users` | Dashboard accounts                          | `firebase_uid` (unique; `invite:` placeholder until first sign-in), `email` (unique), `name`, `role`, `totp_secret_enc`, `totp_enabled`, `totp_required`, `totp_failures`, `totp_locked_until`, `totp_last_step`, `active`                                                                                                                      |

**Property**

| Table                | Purpose                                      | Key columns                                                                                                                                                                                                                                          |
| -------------------- | -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `buildings`          | Buildings                                    | `name_ar`, `name_en`, `area`, `address`, `plot_no`, `makani_no`, `title_deed_no`, `completion_year`, `floors_count`                                                                                                                                  |
| `units`              | Units in a building                          | `building_id`, `unit_no` (unique per building), `type`, `bedrooms`, `size_sqft`, `active`, `status` (manual status only; a check refuses `occupied`), `title_deed_no`, `plot_no`, `makani_no`, `dewa_premise_no`, `municipality_no`, `handover_date` |
| `unit_ownerships`    | Who owns what share of a unit, over time     | `unit_id`, `owner_id`, `share_bp`, `from_date`, `to_date` (null = current)                                                                                                                                                                           |
| `unit_status_events` | Append-only history of manual status changes | `unit_id`, `from_status`, `to_status`, `reason`, `actor_staff_id`, `at`                                                                                                                                                                              |
| `tenants`            | Tenants                                      | `name`, `phone`, `email`, `company`, `emirates_id`, `passport_no`, `nationality`, `notes`                                                                                                                                                            |

**Leases and cheques**

| Table           | Purpose                     | Key columns                                                                                                                                                                                                                                                          |
| --------------- | --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `contracts`     | Lease contracts             | `unit_id`, `tenant_id`, `start_date`, `end_date`, `annual_rent_fils`, `cheque_count`, `status`, `previous_contract_id` (renewal chain), `ejari_no`, `notes`                                                                                                          |
| `cheques`       | Rent cheques of a contract  | `contract_id`, `seq` (unique per contract), `due_date`, `amount_fils`, `cheque_no`, `bank_name`, `status`, `status_changed_at`, `deposited_at`, `cleared_at`, `bounced_at`, `bounce_reason`, `replaces_cheque_id`, `image_key` (R2 key of the cheque's photo or PDF) |
| `cheque_events` | Append-only cheque timeline | `cheque_id`, `from_status`, `to_status`, `note`, `actor_staff_id`, `at`                                                                                                                                                                                              |

**Disputes**

| Table              | Purpose                             | Key columns                                                                                                                                                          |
| ------------------ | ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `disputes`         | Legal cases                         | `case_no` (unique, numbered per year), `unit_id`, `contract_id`, `tenant_id`, `type`, `amount_claimed_fils`, `status`, `next_hearing_date`, `opened_at`, `closed_at` |
| `dispute_cheques`  | The bounced cheques a case is about | `dispute_id`, `cheque_id`                                                                                                                                            |
| `dispute_updates`  | Case notes                          | `dispute_id`, `note`, `visible_to_owner`, `actor_staff_id`, `at`                                                                                                     |
| `dispute_counters` | Case number sequence                | `year`, `last`                                                                                                                                                       |

**Money out**

| Table                     | Purpose                                          | Key columns                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------- | ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `expense_categories`      | Fixed and variable categories (admin-maintained) | `name_ar`, `name_en`, `kind`, `parent_id`, `sort`, `active`                                                                                                                                                                                                                                                                                                 |
| `vendors`                 | Suppliers                                        | `name`, `phone`, `email`, `trn` (a TRN proposes 5 % VAT), `active`                                                                                                                                                                                                                                                                                          |
| `recurring_expense_rules` | Fixed costs that repeat                          | `scope`, `building_id`, `unit_id`, `category_id`, `vendor_id`, `reason_ar`, `reason_en`, `amount_fils`, `vat_fils`, `frequency`, `day_of_month`, `start_date`, `end_date`, `allocation_method`, `visible_to_owner`, `active`                                                                                                                                |
| `expenses`                | Invoices                                         | `scope` (building or unit), `kind`, `category_id`, `vendor_id`, `reason_ar`, `reason_en`, `invoice_no`, `invoice_date`, `covers_from`, `covers_to`, `amount_fils`, `vat_fils`, `total_fils`, `status` (draft, posted, void), `allocation_method`, `visible_to_owner`, `recurring_rule_id`, `dispute_id`, `corrects_expense_id`, posted and voided by and at |
| `expense_allocations`     | A posted expense split to owners                 | `expense_id`, `unit_id`, `owner_id`, `amount_fils`, `on_date`                                                                                                                                                                                                                                                                                               |
| `budgets`                 | Yearly building budgets                          | `building_id`, `year`, `category_id` (null = the building's total), `amount_fils`                                                                                                                                                                                                                                                                           |

**Work, approvals, messages**

| Table              | Purpose                              | Key columns                                                                                                                                                                                                 |
| ------------------ | ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `work_orders`      | Maintenance and breakdowns           | `building_id`, `unit_id`, `title_ar`, `title_en`, `priority`, `status`, `reported_on`, `scheduled_for`, `completed_at`, `vendor_id`, `expense_id` (the paying invoice), `visible_to_owner`, `estimate_fils` |
| `repair_approvals` | One owner's answer on a large repair | `work_order_id` or `expense_id`, `owner_id` (unique per job and owner), `amount_fils`, `share_fils`, `status`, `note`, `asked_on`, `answered_at`, override columns                                          |
| `message_threads`  | Owner conversations with Vamar       | `owner_id`, `link_type`, `link_id`, `subject`, `status`, `assigned_staff_id`, `last_message_at`, `last_sender_type`, `owner_last_read_at`, `staff_last_read_at`, `closed_at`                                |
| `thread_messages`  | Messages in a thread                 | `thread_id`, `sender_type`, `sender_id`, `body` (a file is an attachment of entity type `message`)                                                                                                          |

**System**

| Table              | Purpose                                         | Key columns                                                                                                                 |
| ------------------ | ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `attachments`      | Metadata of every stored file (bytes are in R2) | `entity_type`, `entity_id`, `r2_key` (unique), `mime`, `size_bytes`, `file_name`, `doc_kind`, `uploaded_by`                 |
| `calendar_events`  | Manual calendar entries                         | `title_ar`, `title_en`, `starts_at`, `ends_at`, `all_day`, `type`, `building_id`, `unit_id`, `owner_id`, `visible_to_owner` |
| `holidays`         | Public holidays (admin-maintained)              | `date` (primary key), `name_ar`, `name_en`, `tentative`                                                                     |
| `app_settings`     | Admin settings, one row per key                 | `key`, `value` (jsonb), `updated_by`, `updated_at` (keys in section 7.1)                                                    |
| `notification_log` | Every push, deduplicated                        | `owner_id`, `type`, `entity_id`, `dedupe_key` (unique), `result`, `attempts`, `next_attempt_at`, `payload`                  |
| `push_tickets`     | Expo tickets awaiting their receipt             | `id` (Expo ticket id), `notification_id`, `device_id`, `push_token`                                                         |
| `audit_log`        | Append-only record of every change              | `actor_type`, `actor_id`, `action`, `entity_type`, `entity_id`, `before`, `after`, `ip`, `user_agent`, `at`                 |
| `imports`          | One row per import batch                        | `file_name`, row counts, `status`, `idempotency_key` (unique), `results`                                                    |
| `rate_limits`      | Fixed-window counters                           | `key`, `window_start`, `count`                                                                                              |

Main relations: `buildings` 1-n `units`; `units` n-n `owners` through `unit_ownerships`;
`units` 1-n `contracts` n-1 `tenants`; `contracts` 1-n `cheques` 1-n `cheque_events`; `disputes`
n-1 `units` and n-n `cheques` through `dispute_cheques`; `expenses` 1-n `expense_allocations`
n-1 `owners`; `work_orders` and `expenses` 1-n `repair_approvals`; `owners` 1-n
`message_threads` 1-n `thread_messages`; `attachments` point at any row by
`(entity_type, entity_id)` (no foreign key). Full list: `packages/db/src/schema/relations.ts`.
Index rationale: PROJECT.md "Indexes and why".

### 3.2 Enums

| Enum                     | Values                                                                                                                                                                                                            |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `staff_role`             | admin, editor, viewer                                                                                                                                                                                             |
| `owner_status`           | invited, active, disabled                                                                                                                                                                                         |
| `lang`                   | ar, en                                                                                                                                                                                                            |
| `unit_type`              | apartment, villa, shop, office, warehouse, other                                                                                                                                                                  |
| `unit_status`            | occupied (derived, never stored), vacant_ready, under_maintenance, reserved, not_available                                                                                                                        |
| `contract_status`        | draft, active, expired, terminated, renewed                                                                                                                                                                       |
| `cheque_status`          | upcoming, deposited, cleared, bounced, replaced, cancelled. Moves: upcoming to deposited or cancelled; deposited to cleared or bounced; bounced to deposited or replaced (`packages/shared/src/cheques.ts`)       |
| `dispute_type`           | rent_arrears, bounced_cheque, eviction, damages, other                                                                                                                                                            |
| `dispute_status`         | open, in_progress, hearing_scheduled, judgment_issued, closed                                                                                                                                                     |
| `attachment_entity_type` | cheque, dispute, contract, unit, expense, work_order, message, owner, tenant                                                                                                                                      |
| `document_kind`          | emirates_id, passport, visa, agreement, title_deed, tenancy_contract, cheque_copy, bank_letter, trade_license, other (null on older files and photos)                                                             |
| `device_platform`        | ios, android, web                                                                                                                                                                                                 |
| `subject_type`           | owner, staff                                                                                                                                                                                                      |
| `notification_type`      | cheque_due_soon, cheque_bounced, contract_ending_60, contract_ending_30, new_device_login, monthly_summary, hearing_soon, work_order_done, large_expense, repair_approval_needed, budget_threshold, message_reply |
| `import_status`          | validating, ready, committing, done, failed                                                                                                                                                                       |
| `audit_actor_type`       | staff, owner, system                                                                                                                                                                                              |
| `expense_kind`           | fixed, variable                                                                                                                                                                                                   |
| `expense_scope`          | building, unit                                                                                                                                                                                                    |
| `expense_status`         | draft, posted, void                                                                                                                                                                                               |
| `payment_method`         | cash, cheque, transfer, card                                                                                                                                                                                      |
| `allocation_method`      | by_ownership, equal_units, by_area, single_unit                                                                                                                                                                   |
| `recurring_frequency`    | monthly, quarterly, yearly                                                                                                                                                                                        |
| `work_order_priority`    | low, normal, urgent                                                                                                                                                                                               |
| `work_order_status`      | open, scheduled, in_progress, done, cancelled                                                                                                                                                                     |
| `calendar_event_type`    | inspection, meeting, handover, reminder, other                                                                                                                                                                    |
| `repair_approval_status` | pending, approved, rejected, approved_by_silence                                                                                                                                                                  |
| `message_thread_status`  | open, closed                                                                                                                                                                                                      |
| `message_link_type`      | unit, cheque, expense, work_order, dispute                                                                                                                                                                        |

### 3.3 Migrations

`packages/db/migrations`, applied in order by `pnpm db:migrate` (`scripts/migrate.ts`, Drizzle
migrator, journal in `migrations/meta/_journal.json`).

| File                                       | What it does                                                                                                                                |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `0000_initial.sql`                         | First schema: people, property, leases, disputes, attachments, notifications, audit, imports, rate limits (19 tables)                       |
| `0001_app_role_grants.sql`                 | Grants for the runtime role `vamar_app`; `audit_log` and `cheque_events` append-only (skipped if the role is missing)                       |
| `0002_staff_totp_required.sql`             | `staff_users.totp_required`                                                                                                                 |
| `0003_totp_step_and_indexes.sql`           | `staff_users.totp_last_step` (single-use codes) and list indexes                                                                            |
| `0004_import_results.sql`                  | `imports.results`                                                                                                                           |
| `0005_device_platform_web.sql`             | `web` device platform for the owner web app                                                                                                 |
| `0006_v2_expenses_calendar_records.sql`    | Expenses, allocations, recurring rules, work orders, unit records and status events, dispute cheques, calendar, holidays, settings          |
| `0007_v2_categories_holidays_settings.sql` | Reference data: expense categories, holidays, default settings (idempotent inserts)                                                         |
| `0008_v2_owner_expense_cover_indexes.sql`  | Covering indexes for the owner expense queries                                                                                              |
| `0009_v3_staff_report_cover_index.sql`     | Covering index for the staff report                                                                                                         |
| `0010_v3_repair_approvals.sql`             | `repair_approvals` and its notification type                                                                                                |
| `0011_v3_building_budgets.sql`             | `budgets` and the budget notification type                                                                                                  |
| `0012_v3_owner_messages.sql`               | `message_threads`, `thread_messages`, message attachments and the reply notification type                                                   |
| `0013_perf_index_order.sql`                | Index column order fixes (drops and recreates indexes only)                                                                                 |
| `0014_push_retries_receipts.sql`           | `push_tickets`; retry columns on `notification_log`                                                                                         |
| `0015_v4_profiles_documents.sql`           | `document_kind` enum and `attachments.doc_kind`; owner and tenant attachment types; owner profile and bank columns; tenant identity columns |

**Rules for new migrations.**

1. Change `packages/db/src/schema/*.ts`, run `pnpm db:generate`, read the generated SQL, commit it
   with the schema change.
2. **Additive only.** Add tables, nullable columns or columns with defaults, enum values and
   indexes. Do not drop, rename or retype in the same release: the deploy jobs migrate before the
   new Worker is live, so the running Worker and installed apps meet the new schema first. Remove
   old columns in a later release once nothing reads them.
3. **Staging first.** The Deploy workflow migrates the staging branch on every green `main`; the
   production branch is migrated only by the tag job after staging passed. By hand, the same
   order: staging, check, then production (owner-role connection strings, never the `vamar_app`
   ones).
4. A new table is covered by the `vamar_app` default privileges of `0001`; an append-only table
   needs its own `REVOKE`.
5. After a schema change, repeat the backup restore drill (HANDOVER.md "Keeping it healthy").

---

## 4. API reference

All JSON. Base path `/api`. Errors always have the shape
`{ "error": { "code", "message", "details"?, "requestId"? } }` (codes such as `validation`,
`not_found`, `forbidden`, `unauthorized`, `totp_required`, `rate_limited`, `payload_too_large`,
`owner_not_registered`, `owner_disabled`, `internal`). Lists use keyset pagination
(`?cursor=&limit=`, at most 100, default 50; response `{ items, nextCursor }`); sortable lists
take `?sort=&dir=` checked against an allow-list (422 otherwise). Input is validated with the zod
schemas from `@vamar/shared`.

### 4.1 Authentication and sessions

**Owners (phone).**

1. The app signs in with Firebase phone authentication (native SDK on Android, Firebase JS SDK
   with invisible reCAPTCHA in the web app).
2. `POST /api/auth/owner/exchange` with the Firebase ID token and the device (`deviceId`,
   `platform`, `model`, optional `pushToken`). The Worker verifies the token (RS256 against
   Google's keys, issuer and audience pinned to `FIREBASE_PROJECT_ID`), requires the phone to be
   in `ALLOWED_PHONE_COUNTRIES` (`AE`) and to match `owners.phone_e164`. Unknown number:
   `owner_not_registered` (the app shows "contact Vamar"); disabled owner: `owner_disabled`; an
   `invited` owner becomes `active`.
3. Response: a 15-minute access token (HS256 JWT signed with `JWT_SECRET`) and a 30-day refresh
   token bound to the device. One live session per device. A first sign-in on a new device sends
   the owner a `new_device_login` push.
4. `POST /refresh` rotates the refresh token; presenting an already-rotated token revokes the
   whole chain.

**Staff (e-mail, password, authenticator).**

1. Firebase e-mail and password in the dashboard, then `POST /api/auth/staff/exchange`. The
   e-mail must belong to an active `staff_users` row (invite only). On the first sign-in after an
   invite the Firebase uid is bound to the row, only if Firebase says the e-mail is verified.
2. The answer is a pre-authentication token (`mfa: false`), refused by every route except the TOTP
   ones. `POST /totp/setup` (first time: QR and key) and `POST /totp/verify` (6-digit code, one
   step of clock drift either way, each step usable once, 5 failures lock for 15 minutes).
3. A verified code gives the access token in the body and the refresh token in the cookie
   `vamar_staff_refresh` (httpOnly, Secure, SameSite=Strict, path `/api/auth/staff`). Sessions
   last 12 hours.
4. Exception during the client trial: only while the Worker variable `DEMO_TRIAL` is `"true"`,
   only for the e-mails listed in `apps/api/src/config.ts` (`DEMO_TRIAL_EMAILS`), and only when
   their row has `totp_required = false`, the TOTP step is skipped. Set `DEMO_TRIAL` to `"false"`
   on go-live day (GOLIVE.md).

**Every protected request.** `requireOwner` or `requireStaff(role)` verifies the access token and
checks that the session row is not revoked; a positive answer is cached per Worker isolate for
60 seconds, so a revocation reaches every isolate within a minute. The owner id always comes from
the token, never from the request.

**Roles.**

| API role | Name in the dashboard | Can                                                                                                                                                                                                        |
| -------- | --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `admin`  | Super admin           | Everything: staff users, audit log, settings, categories, holidays, budgets, creating owners, enabling or disabling them, changing their phone, voiding expenses, overriding approvals, status corrections |
| `editor` | Data entry            | Create and edit data: buildings, units, tenants, contracts, cheques, disputes, expenses, work orders, files, imports, replies to owners; edit an owner's profile                                           |
| `viewer` | Viewer                | Read only. Exists in the API and tests; the dashboard does not offer it when inviting staff                                                                                                                |

Roles rank viewer < editor < admin; a route open to `editor` is open to `admin`.

**Rate limits** (fixed windows in the `rate_limits` table, counted before any transaction, 429
with `retryAfterSeconds`):

| Rule                      | Limit                                        |
| ------------------------- | -------------------------------------------- |
| Owner exchange per IP     | 100 / 10 minutes                             |
| Owner exchange per phone  | 10 / 10 minutes                              |
| Token refresh per IP      | 300 / 10 minutes                             |
| Staff exchange per IP     | 60 / 10 minutes                              |
| Staff exchange per e-mail | 10 / 10 minutes                              |
| TOTP per IP               | 60 / 15 minutes                              |
| TOTP per staff user       | 10 / 15 minutes                              |
| Owner messages per owner  | 20 / hour (new threads and replies together) |

### 4.2 Public endpoints

| Method | Path                            | Purpose                                                                                          |
| ------ | ------------------------------- | ------------------------------------------------------------------------------------------------ |
| GET    | `/healthz`                      | Liveness: `{ ok, env }`, no database                                                             |
| GET    | `/readyz`                       | Readiness: `select 1`; 503 when the database does not answer (generic body in deployed envs)     |
| GET    | `/privacy`                      | Privacy policy page                                                                              |
| GET    | `/download`                     | Install page: APK on Android, web app instructions on iPhone                                     |
| GET    | `/download/vamar-owner-app.apk` | The APK, streamed from R2 key `releases/vamar-owner-app.apk`                                     |
| GET    | `/api/app/version`              | `latestVersion`, `minimumVersion` (from `APP_LATEST_VERSION`, `APP_MIN_VERSION`), download links |
| GET    | `/app`, `/app/*`                | Owner web app files; any other `/app` path gets the app's `index.html`                           |

### 4.3 Auth routes

| Method | Path                                    | Guard               | Purpose                              |
| ------ | --------------------------------------- | ------------------- | ------------------------------------ |
| POST   | `/api/auth/owner/exchange`              | none (rate limited) | Firebase ID token to owner session   |
| POST   | `/api/auth/owner/refresh`               | refresh token       | Rotate tokens                        |
| POST   | `/api/auth/owner/logout`                | refresh token       | End this device's session            |
| GET    | `/api/auth/owner/devices`               | owner               | The owner's devices                  |
| POST   | `/api/auth/owner/devices/:id/revoke`    | owner               | Sign one device out                  |
| POST   | `/api/auth/owner/devices/revoke-others` | owner               | Sign every other device out          |
| POST   | `/api/auth/staff/exchange`              | none (rate limited) | Firebase ID token to pre-auth token  |
| POST   | `/api/auth/staff/totp/setup`            | pre-auth token      | Start authenticator enrolment        |
| POST   | `/api/auth/staff/totp/verify`           | pre-auth token      | Check the code, start the session    |
| POST   | `/api/auth/staff/refresh`               | refresh cookie      | Rotate tokens                        |
| POST   | `/api/auth/staff/logout`                | refresh cookie      | End this session                     |
| GET    | `/api/auth/staff/me`                    | viewer              | Current staff user                   |
| POST   | `/api/auth/staff/logout-all`            | viewer              | End every session of this staff user |

### 4.4 Owner routes (`/api/owner`, owner token)

Every query goes through `services/owner-scope.ts`: an owner sees only units in which they hold a
current share (`unit_ownerships.to_date IS NULL`) and what hangs off them; cheques follow the
ownership valid on their due date, so a seller keeps the cheques of their period.

| Method | Path                               | Purpose                                                                                                         |
| ------ | ---------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| GET    | `/me`                              | Profile (identity and bank details included) and the owner-visible settings (section 7.1)                       |
| PATCH  | `/me`                              | Change preferred language                                                                                       |
| GET    | `/home`                            | Month figures for Home (one database round trip)                                                                |
| GET    | `/summary`                         | Any period: rent (expected, collected, outstanding, at risk), expenses, net, comparison period, monthly buckets |
| GET    | `/statement-years`                 | Years that have statement data                                                                                  |
| GET    | `/cheques`                         | Cheques with filters (month or range, building, unit, statuses)                                                 |
| GET    | `/cheques/:id`                     | One cheque with its contract dates, its files and the image's type                                              |
| GET    | `/cheques/:id/image`               | The cheque's photo or PDF                                                                                       |
| GET    | `/buildings`, `/units`             | The owner's buildings and units with status                                                                     |
| GET    | `/units/:id`                       | One unit                                                                                                        |
| GET    | `/units/:id/timeline`              | The unit's history                                                                                              |
| GET    | `/disputes`, `/disputes/:id`       | Cases on the owner's units                                                                                      |
| GET    | `/disputes/:id/attachments`        | A case's files                                                                                                  |
| GET    | `/expenses`, `/expenses/:id`       | Posted, owner-visible expenses with the owner's share                                                           |
| GET    | `/work-orders`, `/work-orders/:id` | Owner-visible work orders                                                                                       |
| GET    | `/calendar`                        | Calendar items for a date range                                                                                 |
| GET    | `/approvals`, `/approvals/:id`     | Repair approvals asked of this owner                                                                            |
| POST   | `/approvals/:id`                   | Approve or reject, with an optional note                                                                        |
| GET    | `/budgets`                         | Budgets of the owner's buildings                                                                                |
| GET    | `/documents`                       | Every file the owner may download: profile, unit, contract and cheque documents                                 |
| GET    | `/attachments/:id`                 | Download one file, after the scope check (section 4.6)                                                          |
| GET    | `/messages`                        | The owner's threads                                                                                             |
| POST   | `/messages`                        | New thread (JSON, or multipart with one file), rate limited                                                     |
| GET    | `/messages/:id`                    | A thread (by thread id or by one of its message ids)                                                            |
| POST   | `/messages/:id/messages`           | Reply, optionally with one file, rate limited                                                                   |
| POST   | `/messages/:id/read`               | Mark read                                                                                                       |
| POST   | `/push-token`                      | Register this device's Expo push token                                                                          |
| DELETE | `/push-token`                      | Remove it (notifications off, sign-out)                                                                         |
| POST   | `/account/delete-request`          | Deletion request: disables the account and revokes its sessions                                                 |

### 4.5 Staff routes (`/api/staff`)

Role in the third column is the minimum. Every write runs in one transaction with its audit row.

**Overview, reports, search, jobs**

| Method | Path               | Role   | Purpose                                                                             |
| ------ | ------------------ | ------ | ----------------------------------------------------------------------------------- |
| GET    | `/overview`        | viewer | Overview figures                                                                    |
| GET    | `/today`           | viewer | The Today panel: work needing action today                                          |
| GET    | `/reports/summary` | viewer | Every report for a period (`preset` or range, `compare`)                            |
| GET    | `/search`          | viewer | Global search (Ctrl+K): owners, tenants, buildings, units, cheques, cases, expenses |
| POST   | `/jobs/daily`      | admin  | Run the daily jobs now (staging has no cron)                                        |

**Owners, tenants, properties, unit records**

| Method | Path                         | Role   | Purpose                                                           |
| ------ | ---------------------------- | ------ | ----------------------------------------------------------------- |
| GET    | `/owners`                    | viewer | List; search matches names, phones, e-mail, Emirates ID, passport |
| POST   | `/owners`                    | admin  | Create an owner (gives app access)                                |
| GET    | `/owners/:id`                | viewer | Owner page: profile, holdings, devices                            |
| PATCH  | `/owners/:id`                | editor | Edit profile, identity and bank details                           |
| POST   | `/owners/:id/phone`          | admin  | Change the sign-in phone                                          |
| POST   | `/owners/:id/status`         | admin  | Enable or disable app access                                      |
| GET    | `/tenants`                   | viewer | List with contract count and current contract; ID search          |
| POST   | `/tenants`                   | editor | Create                                                            |
| GET    | `/tenants/:id`               | viewer | Tenant page with contracts                                        |
| PATCH  | `/tenants/:id`               | editor | Edit                                                              |
| GET    | `/buildings`                 | viewer | List                                                              |
| POST   | `/buildings`                 | editor | Create                                                            |
| GET    | `/buildings/:id`             | viewer | Building with units                                               |
| PATCH  | `/buildings/:id`             | editor | Edit                                                              |
| PATCH  | `/buildings/:id/identifiers` | editor | Plot, Makani, deed, year, floors                                  |
| GET    | `/buildings/:id/timeline`    | viewer | Building history                                                  |
| POST   | `/units`                     | editor | Create                                                            |
| GET    | `/units/:id`                 | viewer | Unit                                                              |
| PATCH  | `/units/:id`                 | editor | Edit                                                              |
| PUT    | `/units/:id/owners`          | editor | Set the owners and shares (dated)                                 |
| POST   | `/units/:id/status`          | editor | Set a manual status with a reason                                 |
| GET    | `/units/:id/status-history`  | viewer | Status changes                                                    |
| PATCH  | `/units/:id/identifiers`     | editor | Deed, plot, Makani, DEWA/SEWA, municipality, handover date        |
| GET    | `/units/:id/timeline`        | viewer | Unit history                                                      |

**Contracts, cheques, disputes**

| Method           | Path                                | Role   | Purpose                                                          |
| ---------------- | ----------------------------------- | ------ | ---------------------------------------------------------------- |
| GET              | `/contracts`                        | viewer | List (filters incl. ending within N days)                        |
| POST             | `/contracts`                        | editor | Create a draft with its cheque schedule                          |
| GET              | `/contracts/:id`                    | viewer | Contract with tenant and cheques                                 |
| GET              | `/contracts/:id/renewal-suggestion` | viewer | Rent suggestion from recent contracts and the Dubai increase cap |
| PATCH            | `/contracts/:id`                    | editor | Edit                                                             |
| POST             | `/contracts/:id/activate`           | editor | Activate                                                         |
| POST             | `/contracts/:id/terminate`          | editor | Terminate                                                        |
| POST             | `/contracts/:id/renew`              | editor | Renew into a new contract                                        |
| GET              | `/cheques`                          | viewer | List with lease dates and file counts; filters incl. unit        |
| GET              | `/cheques/:id`                      | viewer | Cheque with its contract and timeline                            |
| PATCH            | `/cheques/:id`                      | editor | Edit due date, amount, number, bank                              |
| POST             | `/cheques/:id/status`               | editor | Status change (admins may also correct)                          |
| POST             | `/cheques/bulk-status`              | editor | All-or-nothing change of up to 200 cheques                       |
| POST             | `/cheques/:id/image`                | editor | Upload or replace the cheque's photo or PDF                      |
| GET              | `/cheques/:id/image`                | viewer | Download it                                                      |
| GET              | `/cheques/bank-candidates`          | editor | Cheques a bank statement may match                               |
| GET, PUT, DELETE | `/settings/bank-csv-mappings`       | editor | Saved column mappings per bank                                   |
| GET              | `/disputes`                         | viewer | List                                                             |
| POST             | `/disputes`                         | editor | Create, optionally with its bounced cheques                      |
| GET              | `/disputes/:id`                     | viewer | Case                                                             |
| PATCH            | `/disputes/:id`                     | editor | Edit                                                             |
| PUT              | `/disputes/:id/cheques`             | editor | Set the linked cheques                                           |
| POST             | `/disputes/:id/updates`             | editor | Add a note (optionally visible to owners)                        |

**Expenses, budgets, work orders**

| Method              | Path                                  | Role   | Purpose                                       |
| ------------------- | ------------------------------------- | ------ | --------------------------------------------- |
| GET                 | `/expense-categories`                 | viewer | List                                          |
| POST, PATCH         | `/expense-categories[/:id]`           | admin  | Create, rename, reorder, deactivate           |
| GET                 | `/vendors`                            | viewer | List                                          |
| POST, PATCH         | `/vendors[/:id]`                      | editor | Create, edit                                  |
| GET                 | `/expenses`                           | viewer | List with totals                              |
| POST                | `/expenses`                           | editor | Create a draft                                |
| POST                | `/expenses/preview-allocation`        | editor | Owners' shares before posting                 |
| POST                | `/expenses/warnings`                  | editor | Duplicate invoice and unusual amount warnings |
| POST                | `/expenses/bulk`                      | editor | Bulk actions on several expenses              |
| GET                 | `/expenses/:id`                       | viewer | Expense with shares, files, links             |
| PATCH               | `/expenses/:id`                       | editor | Edit a draft                                  |
| DELETE              | `/expenses/:id`                       | editor | Delete a draft                                |
| POST                | `/expenses/:id/post`                  | editor | Post (splits to owners)                       |
| POST                | `/expenses/:id/visibility`            | admin  | Show or hide from owners                      |
| POST                | `/expenses/:id/approvals/override`    | admin  | Override owner approvals, with a reason       |
| POST                | `/expenses/:id/void`                  | admin  | Void, optionally with a corrected copy        |
| GET                 | `/recurring-rules`                    | viewer | List                                          |
| POST, PATCH         | `/recurring-rules[/:id]`              | editor | Create, edit, pause, resume                   |
| GET                 | `/budgets`                            | viewer | Budgets with actuals                          |
| POST, PATCH, DELETE | `/budgets[/:id]`                      | admin  | Maintain budgets                              |
| GET                 | `/work-orders`                        | viewer | List and board                                |
| POST                | `/work-orders`                        | editor | Create                                        |
| GET                 | `/work-orders/:id`                    | viewer | Work order                                    |
| PATCH               | `/work-orders/:id`                    | editor | Edit, change status                           |
| POST                | `/work-orders/:id/approvals/override` | admin  | Override owner approvals, with a reason       |

After any successful staff `POST` under `/expenses/*` the budgets are checked in the background
for the 80 % and 100 % alerts.

**Calendar, messages, files, import, settings, staff**

| Method             | Path                                 | Role            | Purpose                                                                           |
| ------------------ | ------------------------------------ | --------------- | --------------------------------------------------------------------------------- |
| GET                | `/calendar`                          | viewer          | All calendar items for a range                                                    |
| POST               | `/calendar-events`                   | editor          | Create an event                                                                   |
| GET, PATCH, DELETE | `/calendar-events/:id`               | viewer / editor | Read, edit, delete                                                                |
| GET                | `/holidays`                          | viewer          | Holidays                                                                          |
| PUT                | `/holidays`                          | admin           | Add or edit a holiday                                                             |
| DELETE             | `/holidays/:date`                    | admin           | Remove                                                                            |
| GET                | `/messages`                          | viewer          | Inbox with filters                                                                |
| GET                | `/messages/counts`                   | viewer          | Unread and open counts (polled by the dashboard)                                  |
| GET                | `/messages/assignees`                | viewer          | Staff a thread may be assigned to                                                 |
| GET                | `/messages/:id`                      | viewer          | Thread                                                                            |
| POST               | `/messages/:id/messages`             | editor          | Reply, optionally with a file (pushes `message_reply`)                            |
| POST               | `/messages/:id/read`                 | viewer          | Mark read                                                                         |
| POST               | `/messages/:id/status`               | editor          | Open or close                                                                     |
| POST               | `/messages/:id/assign`               | editor          | Assign to a colleague                                                             |
| GET                | `/attachments?entityType=&entityId=` | viewer          | Files of a record                                                                 |
| POST               | `/attachments`                       | editor          | Upload one file (multipart: `entityType`, `entityId`, optional `docKind`, `file`) |
| GET                | `/attachments/:id`                   | viewer          | Download                                                                          |
| PATCH              | `/attachments/:id`                   | editor          | Set or clear the document kind                                                    |
| DELETE             | `/attachments/:id`                   | editor          | Delete (row in the transaction, object after commit)                              |
| POST               | `/import/commit`                     | editor          | Commit one batch of import rows (idempotency key)                                 |
| GET                | `/settings`                          | viewer          | Settings                                                                          |
| PATCH              | `/settings`                          | admin           | Change settings                                                                   |
| GET                | `/staff`                             | admin           | Staff users                                                                       |
| POST               | `/staff`                             | admin           | Invite (creates the row; the Firebase account is made in the Firebase console)    |
| PATCH              | `/staff/:id`                         | admin           | Role, active, 2-step requirement                                                  |
| POST               | `/staff/:id/reset-totp`              | admin           | Reset the authenticator                                                           |
| GET                | `/audit`                             | admin           | Audit log                                                                         |

A test (`apps/api/test/route-bypass.test.ts`) checks that no owner or staff route answers without
its guard.

### 4.6 Files and attachments

- **Storage.** Private R2 bucket (`FILES` binding), never public. Key
  `<entityType>/<entityId>/<uuid>.<ext>`; the APK under `releases/`. Uploads and downloads stream
  through the Worker after the auth check.
- **Types.** JPEG, PNG, WebP, HEIC and PDF only, decided from the file's first bytes, not its name
  or declared type. Size 1 byte to **10 MB** (request bodies up to 11 MB for multipart, 1 MB for
  JSON).
- **Records that take files.** `cheque`, `dispute`, `contract`, `unit`, `expense` (invoices),
  `work_order` (before and after photos), `message` (sent with the message only), `owner` and
  `tenant` (identity papers and agreements). A file may carry a **document kind** (section 3.2);
  staff upload several files at once, choose a kind and change it later (audited).
- **Cheque image.** `cheques.image_key` points at the cheque's photo or PDF; it is also an
  attachment row of the cheque. Replacing it deletes the old row and, after commit, the old object.
  The owner app shows it once (left out of the cheque's file list) and opens a PDF as a file.
- **Write order.** The row and audit entry are written in the transaction, then the object; if
  the object cannot be stored the transaction rolls back and the object is removed. Deletion
  removes the row first and the object after commit.
- **Downloads.** `content-security-policy: sandbox; default-src 'none'`, `cache-control: private,
no-store`, `nosniff`; PDFs are sent as `attachment`, images `inline`.
- **What an owner may download** (`getAttachmentForOwner`, anything else is 404):

  | Entity type                        | Rule                                                                                       |
  | ---------------------------------- | ------------------------------------------------------------------------------------------ |
  | `owner`                            | Their own profile documents                                                                |
  | `unit`                             | Units they currently hold a share in                                                       |
  | `contract`                         | Non-draft contracts of those units                                                         |
  | `cheque`                           | Cheques in their scope whose contract is not a draft                                       |
  | `dispute`                          | Cases on their units                                                                       |
  | `expense`                          | Expenses they have a share in, only while the setting `owners_see_invoice_files` is on     |
  | `work_order`                       | Work orders they can see                                                                   |
  | `message`                          | Messages in their own threads                                                              |
  | `expense`, `work_order` (approval) | Photos and quotes of a repair they are asked to approve, even while the expense is a draft |
  | `tenant`                           | **Never.** Tenant files are staff-only                                                     |

  `GET /api/owner/documents` lists exactly the owner, unit, contract and cheque files above.

### 4.7 Audit log

`services/audit.ts` writes one `audit_log` row in the same transaction as every change, with the
actor (staff, owner or system), action (for example `attachment.update`, `settings.update`,
`contract.expire`), entity, `before` and `after` JSON, IP and user agent. The table is append-only
for the runtime role. Admins read it on the dashboard's Audit page (`GET /api/staff/audit`).

### 4.8 Daily jobs (cron)

`apps/api/src/cron.ts`, trigger `0 4 * * *` (08:00 Dubai), production only. Each step runs on
its own; a failure is logged and the next step still runs.

| Step           | What it does                                                                                                 |
| -------------- | ------------------------------------------------------------------------------------------------------------ |
| alerts         | Push for cheques due in 3 days and active contracts ending in 60 and 30 days                                 |
| expire         | Active contracts past their end date become `expired` (one audit row)                                        |
| retention      | Delete rate-limit windows older than a day, sessions dead for 30 days, notification rows older than 365 days |
| recurring      | Draft expenses for recurring rules due in the last seven days                                                |
| hearings       | Hearing reminder 3 days before                                                                               |
| monthly        | Summary of the month that ended to every owner on the 1st; the 2nd and 3rd retry under the same key          |
| approvals      | Unanswered repair approvals older than the setting's number of days become `approved_by_silence`             |
| push-follow-up | Retry failed pushes that are due and read Expo receipts                                                      |

A minute after the run the Worker reads the receipts of the morning's pushes while the database is
still awake. Staging has no cron: an admin runs `POST /api/staff/jobs/daily`.

### 4.9 Push notifications

- Owners' devices register an Expo push token (`POST /api/owner/push-token`, also sent on
  sign-in). The Worker posts to the Expo push API in batches (`services/notifications.ts`), through
  `util/outbound.ts` (deadline and retries). `EXPO_ACCESS_TOKEN` is optional.
- Each notification is claimed in `notification_log` under a unique `dedupe_key` before sending,
  so it is sent at most once. Results: `ok`, `no_device`, `error:<code>` (permanent),
  `failed:<reason>` (transport; retried after 15 minutes, 1 hour and 4 hours, at most 4 attempts
  within a day), `undelivered:<code>` (from receipts). A timeout is not retried (Expo may have
  accepted it). `DeviceNotRegistered` clears the device's token.
- Event pushes (cheque bounced, large expense, work order done, approval needed, budget
  threshold, message reply, new device) are sent from the request with `waitUntil`; the rest come
  from the daily job. Texts are in the owner's language (`notificationCopy` in `@vamar/shared`).
- Android delivery needs the Firebase FCM V1 service account key uploaded to Expo credentials
  (HANDOVER.md step 4). The app maps each `type` to a screen (`apps/mobile/src/lib/push-routes.ts`).
  The web app does not receive pushes.

---

## 5. Staff dashboard

`apps/dashboard`, a single-page app served by the Worker at `/`. Arabic by default (RTL), English
one click away; Default and White themes. Only signed-in staff with a completed 2-step login see
anything beyond `/login`.

### 5.1 Pages

| Path                                                             | Page                                                                                                                                                                                                | Who                                   |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| `/login`                                                         | E-mail and password, then authenticator setup or code                                                                                                                                               | everyone                              |
| `/`                                                              | Overview: Today panel, period bar, money cards, rent versus expenses chart, action lists                                                                                                            | all staff                             |
| `/owners`, `/owners/$id`                                         | Owners list (search by name, phone, e-mail, Emirates ID, passport); owner page with holdings, devices, identity and bank details, documents with kinds, app access card and `/download` invite link | create, enable, disable, phone: admin |
| `/tenants`, `/tenants/$id`                                       | Tenants list; tenant page with contact, identity papers and every contract                                                                                                                          | all staff                             |
| `/buildings`, `/buildings/$id`                                   | Buildings and their units, identifiers, history                                                                                                                                                     | all staff                             |
| `/units/$id`                                                     | Unit record: numbers, status with history, owners and tenant ("people" section), contracts, timeline                                                                                                | all staff                             |
| `/contracts`, `/contracts/new`, `/contracts/$id`                 | Contracts; new contract with cheque schedule; contract page with the tenant's details and files, renewal suggestion                                                                                 | all staff                             |
| `/cheques`                                                       | Cheques with lease dates and file counts, filters in the URL (including `?unitId=`), bulk status changes                                                                                            | all staff                             |
| `/cheques/bank-statement`                                        | Bank statement CSV matching (read in the browser)                                                                                                                                                   | editor+                               |
| `/cheques/$id`                                                   | Cheque with its lease contract, its photo or PDF, timeline, status dialog                                                                                                                           | all staff                             |
| `/disputes`, `/disputes/$id`                                     | Cases with linked cheques, updates, files                                                                                                                                                           | all staff                             |
| `/expenses`, `/expenses/new`, `/expenses/$id`, `/expenses/rules` | Expenses with drafts queue and bulk bar; draft form and invoice upload; posted read-only with shares; recurring rules                                                                               | void: admin                           |
| `/work-orders`, `/work-orders/new`, `/work-orders/$id`           | List and board; work order with photos, invoice, approvals                                                                                                                                          | override: admin                       |
| `/reports`                                                       | Owner statement, building P&L, expenses by category, collection rate, occupancy, outstanding and bounced; Excel and PDF                                                                             | all staff                             |
| `/calendar`                                                      | FullCalendar (year, month, week, list) of computed and manual items                                                                                                                                 | all staff                             |
| `/messages`, `/messages/$id`                                     | Owner messages inbox and threads                                                                                                                                                                    | reply: editor+                        |
| `/budgets`                                                       | Building budgets against actuals                                                                                                                                                                    | change: admin                         |
| `/import`                                                        | Excel import or entry by hand (section 5.4)                                                                                                                                                         | editor+                               |
| `/vendors`                                                       | Suppliers                                                                                                                                                                                           | all staff                             |
| `/expense-categories`, `/holidays`, `/settings`                  | Reference data and settings (Settings holds the Vamar contact lines for the owner app)                                                                                                              | admin                                 |
| `/staff`, `/audit`                                               | Staff users (roles Super admin and Data entry), audit log                                                                                                                                           | admin                                 |

Admin-only pages opened by others show "for admins only"; the API refuses their data in any case.
Ctrl+K opens the global search from any page.

### 5.2 State and data patterns

- **Routing:** TanStack Router (`src/router.tsx`), every page lazy-loaded; the shell mounts only
  after the stored session is confirmed, and prefetches the page's code meanwhile.
- **Server state:** TanStack Query. Defaults in `src/main.tsx`: `staleTime` 30 s, up to 5 retries
  with backoff for network errors, 408 and 5xx (a waking Neon database can fail once), no retry on
  429, no refetch on focus. Hooks per domain in `lib/queries.ts`, `lib/queries-v2.ts`,
  `lib/people-queries.ts`, `v2/*-queries.ts`; response types in `lib/types*.ts`.
- **Mutations:** `lib/mutation.ts`. A failed action without its own handler shows a translated
  notice; nothing fails silently.
- **Auth:** `lib/auth.tsx` and `lib/api.ts`. The access token lives in memory only; on a 401 the
  client makes one cookie refresh (shared by concurrent requests) and replays. A localStorage flag
  only remembers that a session may exist.
- **Activity:** `lib/activity.ts`. The token refresh and the 60-second message-count poll run only
  while the tab is visible and used in the last 5 minutes, so an idle tab stops waking the
  database.
- **Lists:** filters kept in the URL (`lib/url-filters.ts`), keyset "load more", sortable columns,
  virtualised rows on the cheques list.

### 5.3 Language and direction

`lib/i18n.tsx` provides `t()`, money, number and date formatting (shared formatters, Dubai dates),
`pick(ar, en)` for bilingual data, and sets `<html lang dir>`. Dictionaries: `lib/messages.ts`
(main), `lib/people-messages.ts` (owners and tenants), `v2/*-messages.ts`. The choice is stored in
localStorage (`vamar.lang`); Arabic is the default.

### 5.4 Exports and import

- **Excel export** (`lib/export.ts`): SheetJS (`xlsx`) loaded on demand, never at start; sheet
  names cleaned to Excel's rules.
- **PDF export** (`lib/export.ts`, `lib/pdf-render.ts`, `@vamar/shared/pdf`): the report's HTML is
  drawn by the browser into a canvas through an SVG `foreignObject` with the Almarai font inlined,
  cut into A4 pages at row and heading boundaries (a wide table is scaled down, never cut), each
  page a JPEG, assembled into a real PDF file by `jpegPagesToPdf` (no PDF library) and downloaded.
  A browser that refuses the canvas (Safari can raise a SecurityError) gets the print view instead
  ("Save as PDF"); if the pop-up is blocked the user is told.
- **Import** (`pages/import.tsx`, `lib/import-rows.ts`, API `services/imports.ts`): eight targets
  in order: owners, buildings, units, tenants, shares, contracts, cheques, expenses. Rows come
  from an Excel file parsed in the browser (choose sheet and target, columns mapped automatically
  by key or label, adjustable) or are **typed by hand** in a table. Every row is checked with the
  shared zod schemas and listed with its problems for review; valid rows are committed in batches
  with an idempotency key, so a retried batch is not applied twice. The ready template is
  `public/vamar-import-template.xlsx` (generator in `tooling/golive/`); the page can also download
  an empty sheet per target with `key | label` headers. Imported expenses never send the
  large-expense push.

### 5.5 Bundle budgets

`tooling/ci/bundle-budget.mjs` (CI, after the dashboard build; locally `pnpm budget`): gzip limits
per chunk (`react` 110 KB, `tanstack` 60 KB, `vendor` 20 KB, `forms` 45 KB, `firebase` 45 KB,
entry 40 KB, `xlsx` 180 KB, `fullcalendar` 90 KB, any route chunk 20 KB) and 175 KB for everything
a cold visit downloads. `firebase`, `forms`, `xlsx`, `fullcalendar` and `datepicker` must never
be in the initial download.

### 5.6 Security headers for static files

Static files are served by the Workers assets layer without running the Worker, so their headers
come from `apps/dashboard/public/_headers`. Keep it in step with the Worker's policy in
`apps/api/src/app.ts` (section 7.2).

---

## 6. Owner app

`apps/mobile`, Expo SDK with Expo Router. The same code builds the Android app and the web app at
`/app` (`app.config.ts` `experiments.baseUrl: '/app'`; platform-specific modules are `*.web.ts`).
Package and bundle id `ae.vamar.owner`; version `1.2.0`.

### 6.1 Screens

| Route (`apps/mobile/app/`)                 | Screen                                                                                                                                                                                 |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `(auth)/index`, `(auth)/otp`               | Phone number, then the SMS code                                                                                                                                                        |
| `(auth)/not-registered`                    | Polite "this number is not registered, contact Vamar"                                                                                                                                  |
| `(tabs)/index`                             | **Home**: any period, expected, collected, outstanding, at risk, fixed and variable expenses, net, 12-month chart, statement, links to documents and Contact Vamar                     |
| `(tabs)/cheques`                           | **Cheques** with filters                                                                                                                                                               |
| `(tabs)/expenses`                          | **Expenses** with the owner's share                                                                                                                                                    |
| `(tabs)/properties`                        | **Properties**: buildings, units, status, budgets                                                                                                                                      |
| `(tabs)/disputes`                          | **Disputes**                                                                                                                                                                           |
| `cheque/[id]`                              | Cheque: status timeline, its lease contract (dates, rent), its photo or PDF, the contract's and cheque's files with Download                                                           |
| `unit/[id]`                                | Unit: numbers, status, history                                                                                                                                                         |
| `dispute/[id]`                             | Case with linked cheques, visible updates, files                                                                                                                                       |
| `expense/[id]`                             | Expense with reason, invoice value and (if allowed) invoice file                                                                                                                       |
| `calendar`                                 | Year, month, week and agenda views                                                                                                                                                     |
| `work-orders`, `work-order/[id]`           | Maintenance jobs with photos                                                                                                                                                           |
| `repair-approvals`, `repair-approval/[id]` | Approve or decline a large repair                                                                                                                                                      |
| `messages`, `message/new`, `message/[id]`  | Threads with Vamar; one file per message                                                                                                                                               |
| `documents`                                | **My documents**: own papers, then contract, cheque and unit files, newest first; tap opens, Download keeps                                                                            |
| `contact`                                  | **Contact Vamar**: phone, WhatsApp, e-mail, address lines from settings; "send a request" form                                                                                         |
| `settings`                                 | Owner profile (contact, identity, bank details, read only, copyable), language, theme, biometric lock, notifications, devices, documents, contact, sign-out, account deletion, version |

Overlays: a biometric lock screen after 5 minutes in the background (when enabled), and a blocking
update screen when the installed version is below `APP_MIN_VERSION` (a banner below
`APP_LATEST_VERSION`).

### 6.2 Data, sessions and storage

- API base from `EXPO_PUBLIC_API_BASE` (EAS profile); empty in the web build (same origin).
- Tokens and preferences in `expo-secure-store` on the phone; in the web app in localStorage
  under the same names (protected by the page's strict CSP), cleared on sign-out.
- React Query (`src/lib/query-client.ts`): `staleTime` 30 s, cache kept 24 h, `offlineFirst`
  with NetInfo (an offline banner keeps the last data on screen), nothing survives a sign-out.

### 6.3 Language and direction (bidi)

- Arabic (default) and English. Owner wording in `src/lib/messages.ts`; `locales/ar.json` and
  `en.json` only localise the app name for the OS.
- On Android the layout direction is set with `I18nManager.forceRTL` and applies after a reload;
  on the web it is the page's `dir` attribute.
- `src/lib/bidi.ts`: `ltr()` wraps phone numbers, codes and IBANs in a left-to-right isolate so
  "+971..." stays whole in Arabic; `textDirection()` gives staff-written text (notes, reasons) the
  direction of its first letter, so an Arabic note reads right to left in the English app.
  Copyable values (profile, contact lines) carry no direction characters into what is copied, and
  contact requests are stored and sent without them.

### 6.4 Files and documents

- Files are behind the owner's Bearer token, so a plain link would get 401. On the phone
  (`src/lib/attachments.ts`) a file is downloaded with the session (`expo-file-system`) and handed
  to the share sheet (`expo-sharing`): open in a viewer, save or send. In the web app
  (`attachments.web.ts`) it is fetched with the token and shown from a blob address in a tab opened
  during the tap, or downloaded if the browser refuses the tab.
- **My documents** (`app/documents.tsx`, `src/lib/documents.ts`) groups `GET /api/owner/documents`
  by source: profile, contract, cheque, unit.

### 6.5 Statements

- Same HTML for both platforms (`src/lib/statement-html.ts`, Almarai embedded), monthly or for any
  period, plus the yearly statement with a month-by-month table.
- **Phone:** `expo-print` makes the PDF on the device (no server CPU) and the share sheet offers it.
- **Web app:** `statement.web.ts` and `html-pdf.web.ts` draw the statement into a real PDF file in
  the browser (as the dashboard does) and download it, or share it on an iPhone. A browser that
  cannot draw it prints the statement instead (a tab opened during the tap, or a hidden frame if
  drawing failed late).
- The monthly summary push opens Home on that month with its statement offered.

### 6.6 Contact Vamar

`app/contact.tsx`, `src/lib/contact-request.ts`. Shows the contact lines the admin set on the
dashboard's Settings page (`contact_phone`, `contact_whatsapp`, `contact_email`,
`contact_address`; an empty line is hidden) with call, chat and mail actions. "Send a request":
the owner picks a reason (vacant unit, maintenance, contract, payment, other), optionally a unit,
and writes a note (up to 1,000 characters). The request is created as a message thread (staff see
it in the dashboard inbox) and, when a WhatsApp number is set, WhatsApp opens with the same text
(`https://wa.me/<digits>?text=...`).

### 6.7 Push

`src/lib/push.ts`: asks for permission after sign-in (later only from the Settings switch),
registers the token for this device, follows token changes, removes it when notifications are
turned off or on sign-out, and records the outcome so Settings can say when notifications are on
but not reaching the phone. `push.web.ts` is a no-op.

### 6.8 Builds, channels and over-the-air updates

| EAS profile   | Channel      | API                      | Output                                    |
| ------------- | ------------ | ------------------------ | ----------------------------------------- |
| `development` | none         | emulator host (10.0.2.2) | Dev client APK                            |
| `preview`     | `preview`    | production               | The distributed APK, `arm64-v8a` only     |
| `emulator`    | `preview`    | production               | x86_64 APK for an Android emulator        |
| `staging`     | `staging`    | staging                  | APK for staging, `arm64-v8a`              |
| `production`  | `production` | production               | App bundle for Google Play (not used yet) |

`runtimeVersion` follows the app version, so every installed APK today is **runtime `1.2.0`**.
EAS Update (`checkAutomatically: ON_LOAD`) downloads a new JavaScript bundle at launch and runs
it on the next launch.

**Constraint for every change to `apps/mobile` until a new APK ships:** it must be JavaScript only.
No new or upgraded native dependency, no config plugin or permission change, no change to
`app.config.ts` native fields, no Expo SDK upgrade. Anything native needs a new version number, an
EAS build, the Publish APK workflow and a version bump in `wrangler.jsonc` (section 1.4). The
December work uses only modules already in the 1.2.0 build (`expo-print`, `expo-sharing`,
`expo-file-system`), and `apps/mobile/package.json` is unchanged since `v1.3.6`.

The web app is rebuilt by `pnpm build:web` (`tooling/dev/build-web-app.mjs`: `expo export` into
`apps/dashboard/dist/app` with the dashboard's public Firebase web config) and changes with every
Worker deploy; it registers a service worker (`public/sw.js`).

---

## 7. Settings, security, backups and monitoring

### 7.1 Application settings (`app_settings`)

Defaults and parser in `packages/shared/src/settings.ts`; a missing or malformed row falls back to
the default. Changed by admins on the Settings page (`PATCH /api/staff/settings`, audited).

| Key                              | Default            | Meaning                                                            | Sent to owners |
| -------------------------------- | ------------------ | ------------------------------------------------------------------ | -------------- |
| `week_start`                     | Monday             | First day of the week in calendars and week presets                | yes            |
| `hijri_display`                  | false              | Show the Hijri date next to the Gregorian one                      | yes            |
| `show_before_fee_label`          | true               | Label net amounts "before Vamar's management fee"                  | yes            |
| `large_expense_alert_fils`       | 500000 (AED 5,000) | A posted expense at or above this pushes the owners                | no             |
| `owners_see_invoice_files`       | true               | Owners may open invoice files of expenses they see                 | yes            |
| `repair_approval_threshold_fils` | 500000 (AED 5,000) | A repair at or above this needs the owners' approval               | no             |
| `repair_approval_silence_days`   | 3                  | Days until no answer counts as approval (0 = off, at most 60)      | no             |
| `contact_phone`                  | empty              | Vamar phone in the owner app (empty hides the line)                | yes            |
| `contact_whatsapp`               | empty              | WhatsApp number (E.164) for requests (empty hides WhatsApp)        | yes            |
| `contact_email`                  | empty              | Vamar e-mail in the owner app                                      | yes            |
| `contact_address`                | empty              | Vamar address in the owner app                                     | yes            |
| `bank_csv_mappings`              | none               | Saved bank CSV column mappings (Cheques > Bank statement, editors) | no             |

Worker variables (`apps/api/wrangler.jsonc`, per environment, not secret): `FIREBASE_PROJECT_ID`,
`ALLOWED_PHONE_COUNTRIES` (`AE`), `APP_LATEST_VERSION` and `APP_MIN_VERSION` (`1.2.0` and
`1.0.0`), `DEMO_TRIAL` (`"true"` during the client trial), `APP_ENV`, and `RELEASE` (set by the
deploy command).

### 7.2 Security

- **Configuration guard.** `validateEnv` makes the Worker answer 500 to everything when a secret
  is missing or too short, a development placeholder or a localhost database reaches a deployed
  environment, or the Firebase emulator bypass is set outside development.
- **Headers** (`app.ts`): HSTS two years with preload, `X-Frame-Options: DENY`, `nosniff`,
  `Referrer-Policy: strict-origin-when-cross-origin`, Permissions-Policy (no camera, microphone,
  geolocation), CSP `default-src 'self'` with no inline script; `/app` additionally allows
  Google's reCAPTCHA (script and frame) for phone sign-in. `/api/*` responses are `no-store`.
  Hashed dashboard assets are cached a year; a missing one is a 404, never the HTML shell.
- **Owner isolation** through `owner-scope.ts`, proven by `owner-isolation.test.ts`; staff roles
  enforced on the server for every route.
- **Data at rest:** TOTP secrets AES-GCM encrypted with `TOTP_ENC_KEY`; refresh tokens stored as
  SHA-256; append-only audit and cheque timeline.
- **Logs** never carry bodies, query strings or headers; phones and e-mails are masked.
- **Supply chain:** gitleaks over the full history, `pnpm audit --prod --audit-level high`,
  pinned overrides and accepted advisories documented in `pnpm-workspace.yaml`.

**Secrets (names only; values are never in the repository).**

| Where                                                                   | Names                                                                                                                                                                                                                                             |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Worker `vamar-owner-portal` and `--env staging` (`wrangler secret put`) | `DATABASE_URL` (runtime role `vamar_app`), `JWT_SECRET`, `TOTP_ENC_KEY`; optional `EXPO_ACCESS_TOKEN`, `SENTRY_DSN`                                                                                                                               |
| Worker `vamar-uptime`                                                   | `GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY` (or the alternative `GITHUB_TOKEN`)                                                                                                                                                                     |
| GitHub Actions secrets                                                  | `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `STAGING_DATABASE_URL_OWNER`, `PROD_DATABASE_URL_OWNER`, `BACKUP_AGE_RECIPIENT`, optional `BACKUP_DATABASE_URL`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BACKUP_BUCKET` |
| GitHub Actions variables (public)                                       | `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_APP_ID`, `UPTIME_WORKER_URL`, `UPTIME_MENTION`                                                                                                   |
| Expo / EAS                                                              | Android signing keystore (held by EAS), FCM V1 service account key, Firebase config files (`GOOGLE_SERVICES_JSON`, `GOOGLE_SERVICES_PLIST`)                                                                                                       |
| Local only                                                              | `apps/api/.dev.vars` (copy of `.dev.vars.example`), `apps/dashboard/.env.production`, the dev machine's `.local/` folder (backup decryption key, connection strings)                                                                              |

Rotation: GOLIVE.md step 2 and its rotation record; rotate again whenever someone with access
leaves.

### 7.3 Backups

- `.github/workflows/backup.yml`, nightly at 00:30 UTC (04:30 Dubai): `pg_dump` of production,
  gzip, encrypted with `age` to `BACKUP_AGE_RECIPIENT`, kept as a workflow artifact for 35 days;
  also copied to the R2 bucket `vamar-backups` when the R2 secrets exist (BLOCKED.md item 1).
- The decryption key exists only offline (dev machine `.local/` and the password manager); without
  it no backup can be read.
- Neon point-in-time restore on top (see the Neon console for the window on the current plan).
- Restore and drill: HANDOVER.md "Keeping it healthy", `tooling/ops/restore-drill.mjs`.

### 7.4 Monitoring and logs

| What           | How                                                                                                                                                                  |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Request logs   | One JSON line per API call (`requestId`, method, route pattern, status, ms, release); `npx wrangler tail [--env staging] --format json` or Workers Observability     |
| Request id     | `x-request-id` header (Cloudflare ray id), also in every 500 body                                                                                                    |
| Errors         | `util/report.ts`: always a log line; also Sentry when `SENTRY_DSN` is set (not set today, BLOCKED.md item 3)                                                         |
| Uptime         | Worker `vamar-uptime` every 5 minutes: `/healthz` each time, `/readyz` every 2 h (production) and 12 h (staging); two failures open a GitHub issue labelled `outage` |
| Backup monitor | `.github/workflows/uptime.yml` (scheduled every 10 minutes, GitHub runs it a few times a day), checks the monitor Worker first                                       |
| Load           | Load smoke in CI (20 users, 15 s, p95 under 1.5 s); manual "Load comparison" workflow on the large dataset                                                           |
| Running costs  | All free plans; estimates and limits in HANDOVER.md "Running costs and limits" (Neon compute hours are the limit that can bite)                                      |

---

## 8. Local development, tests, CI and releases

### 8.1 Running locally

Prerequisites: Node 24, pnpm 12, PostgreSQL 17 and a JDK 21 for the Firebase Auth emulator (or
Docker instead of both). Details and the Android emulator setup: PROJECT.md "Local development".

```sh
cp .env.example .env            # DATABASE_URL for the local cluster
cp apps/api/.dev.vars.example apps/api/.dev.vars
pnpm install
pnpm infra:up                   # Postgres + Firebase Auth emulator (or: pnpm dev:docker)
pnpm db:migrate && pnpm db:seed # schema and demo data
pnpm dev                        # infra + API + dashboard
```

| Service                    | Address                                                                                     |
| -------------------------- | ------------------------------------------------------------------------------------------- |
| Dashboard (Vite)           | http://localhost:5173 (proxies `/api` to 8787)                                              |
| API (Node dev server, tsx) | http://localhost:8787 (`pnpm --filter @vamar/api dev:wrangler` runs `wrangler dev` instead) |
| Firebase Auth emulator     | http://localhost:9099, UI http://localhost:4000 (SMS codes appear here)                     |
| Postgres                   | localhost:5433 (native cluster) or 5432 (Docker)                                            |
| Whole stack in Docker      | `docker compose up -d --build`, then http://localhost:8787                                  |

Other commands: `pnpm demo:android` (Android emulator and Metro), `pnpm db:reset` (local only),
`pnpm db:generate`, `pnpm db:studio`, `pnpm build:web` (dashboard and web app into
`apps/dashboard/dist`), `pnpm staff:reset-totp <email>`, `pnpm demo:reset`, `pnpm golive:blank`.
Demo accounts: DEMO.md.

### 8.2 Tests

| Package           | Runner                                                                | Coverage floor (lines / functions / statements / branches) |
| ----------------- | --------------------------------------------------------------------- | ---------------------------------------------------------- |
| `packages/shared` | Vitest (unit, property-based where useful)                            | 99 / 98 / 99 / 95                                          |
| `packages/db`     | Vitest on PGlite (migrations and seed)                                | none                                                       |
| `packages/tokens` | Vitest (incl. contrast checks for both themes)                        | none                                                       |
| `apps/api`        | Vitest integration tests on PGlite, real Hono app, fake R2 and push   | 93 / 95 / 88 / 75                                          |
| `apps/dashboard`  | Vitest with Testing Library; Playwright end-to-end with axe           | 96 / 93 / 95 / 89                                          |
| `apps/mobile`     | Vitest (`src/lib/*.test.ts`) and Jest with `jest-expo` (`*.test.tsx`) | none                                                       |
| `monitor`         | Vitest                                                                | none                                                       |

Commands: `pnpm test`, `pnpm coverage`, `pnpm check` (typecheck, lint, tests),
`pnpm format:check`. Playwright needs the stack running:
`pnpm --filter @vamar/dashboard e2e`; against staging `e2e:staging` (`STAGING_URL`) and the
iPhone web-app run `e2e:pwa` (`PWA_URL`). A Vitest reporter (`tooling/ci/vitest-all-files-ran.ts`)
fails a run in which any test file did not execute.

### 8.3 CI checks

`ci.yml` jobs, all required to be green before a deploy: **check** (typecheck, lint, monitor and
tooling checks, format, coverage), **build** (dashboard, bundle budget, `wrangler deploy
--dry-run`, `expo export` for Android), **security** (gitleaks full history, dependency audit),
**e2e** (Postgres service, Auth emulator, API, dashboard, owner web app, Playwright and axe, load
smoke), **docker** (compose stack healthy, non-root container).

### 8.4 Release steps

1. Merge to `main`; CI green; the Deploy workflow updates staging. Check staging (smoke, the
   staging Playwright run, a look in both languages).
2. Add a PROGRESS.md entry if the release is user-visible.
3. `git tag -a v1.x.y -m v1.x.y && git push origin v1.x.y`: the Deploy workflow migrates and
   deploys production after staging passes, then smoke-tests it. The Worker reports the tag as
   `RELEASE`.
4. Owner app JavaScript: `eas update --channel preview --environment preview` (and the `staging`
   channel for the staging APK). Native changes: section 1.4.
5. Watch `wrangler tail` and the uptime issues for the first hour. Roll back with
   `npx wrangler rollback`; migrations are additive, so the previous Worker runs on the new schema.

---

## 9. Operations runbook, known limits and the account transfer

### 9.1 Common tasks

| Task                                  | How                                                                                                                                                                           |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Read live logs                        | `cd apps/api && npx wrangler tail [--env staging] --format json`; match the `x-request-id` a user reports                                                                     |
| Roll back the Worker                  | `npx wrangler deployments list`, then `npx wrangler rollback <version id>`                                                                                                    |
| Run the daily jobs on staging         | `POST /api/staff/jobs/daily` as an admin                                                                                                                                      |
| Add a staff member                    | Staff page > Invite (admin), then create the same e-mail in Firebase Authentication with a temporary password; first sign-in binds the account and asks for the authenticator |
| Staff member lost their authenticator | Staff page > Reset authenticator, or `pnpm staff:reset-totp <email> --live`                                                                                                   |
| Give an owner app access              | Owners page (admin): create the owner, or enable a disabled one on the owner page; send the `/download` link from the owner page; the phone must be the one Firebase verifies |
| Change an owner's sign-in phone       | Owner page > change phone (admin)                                                                                                                                             |
| Disable an owner                      | Owner page > disable (admin); sessions end within a minute                                                                                                                    |
| Publish a new APK                     | HANDOVER.md "How a change reaches people", step 4; the **Publish APK** workflow keeps the replaced file under `releases/archive/`                                             |
| Restore from backup                   | HANDOVER.md "Keeping it healthy" (download artifact, decrypt with the offline key, `psql` into a new Neon branch, point `DATABASE_URL`)                                       |
| Go live with real data                | GOLIVE.md                                                                                                                                                                     |
| Reset the demo data                   | `pnpm demo:reset`, optionally with `--local`, `--live` or `--staging`                                                                                                         |

### 9.2 Known limits and open items

- **BLOCKED.md**: backup copy to R2 (optional), Firebase authorised domain and API key
  restriction for iPhone sign-in, GitHub App for uptime alerts, Sentry account, keystore download,
  Cloudflare deploy token. Check each against the current state of the accounts before acting:
  PROGRESS.md records tag deploys by the Deploy workflow since `v1.3.1`, which needs the deploy
  token.
- **FUTURE.md**: route splitting of the owner web app, splitting large dashboard files, visual
  regression, refresh-token grace window, idempotency keys on cheque status changes, owner data
  export and erasure, persisted cache on the phone, shared client package, maintenance requests
  and expense approval from the app, online payment, Ejari, response types in `@vamar/shared`.
- Firebase phone sign-in for real numbers needs the Blaze plan; the demo uses test numbers.
- The APK runs only on 64-bit ARM phones; the web app does not receive push notifications.
- Staging has no cron; the monthly summary and reminders run there only by hand.
- Staff accounts are created in the Firebase console by hand (no Admin SDK on the Worker).
- The import page commits with the `editor` role, including the **owners** sheet, while
  `POST /api/staff/owners` (create an owner one at a time) is admin-only. Decide whether owner
  rows in an import should also require the admin.
- Neon free-plan compute hours are the main running limit (HANDOVER.md "Running costs").

### 9.3 Moving to the company's own accounts (Pulse Management)

Pending; nothing has been transferred. Everything below is today in the developer's accounts and
would need to move, ideally in a quiet window with staging first.

| Item                   | What exists today                                                                                                                                                                                             | What to transfer or recreate                                                                                                                                                                                                                                                                                           |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GitHub repository      | `mghally999/vamar-owner-portal` (public), Actions secrets and variables (section 7.2), environments `staging` and `production`, workflow artifacts (backups)                                                  | Transfer the repository to the company organisation (or mirror), re-enter every secret and variable, recreate the environments, decide public or private (private changes the Actions minutes, HANDOVER.md), update `GITHUB_REPO` in `monitor/wrangler.jsonc` and the uptime GitHub App                                |
| Cloudflare account     | Workers `vamar-owner-portal`, `vamar-owner-portal-staging`, `vamar-uptime`; R2 buckets `vamar-files`, `vamar-files-staging`, `vamar-backups`; the monitor's KV namespace; `workers.dev` subdomain `vamar-api` | Create the Workers in the new account, copy the R2 objects (attachments, cheque images, `releases/` APKs, backups), set Worker secrets, new API token for GitHub, new KV namespace. A new `workers.dev` subdomain changes every URL, so plan a custom domain (section below)                                           |
| Neon project           | One project with branches `main` (production) and `staging`; roles: owner role for migrations, `vamar_app` for runtime                                                                                        | Neon project transfer to the company's Neon organisation, or a new project restored from a backup; recreate `vamar_app` and its grants (`pnpm db:migrate` re-applies them); new connection strings in the Worker and GitHub secrets                                                                                    |
| Firebase project       | `vamar-owner-portal-c55c2`: phone and e-mail sign-in, test phone numbers, authorised domains, staff accounts, Android app config, FCM                                                                         | Add the company as owner of the project (keeps every user and uid) rather than recreating it; move billing (Blaze for real SMS) to the company; if it is ever recreated, every staff `firebase_uid` and the app's Firebase config files change                                                                         |
| Expo / EAS project     | Account `best-coder-alive`, project `vamar-owner-portal` (id in `app.config.ts`), channels `preview` and `staging`, Android keystore, FCM V1 key                                                              | Transfer the project to a company Expo organisation (keeps the project id, so installed apps keep receiving updates); download the keystore first (BLOCKED.md item 5). A new project id means a new APK for every owner                                                                                                |
| Domains                | None; all URLs are `*.vamar-api.workers.dev`                                                                                                                                                                  | Add a company domain (for example a subdomain of `vamar.ae`) as a Worker custom domain; then update `EXPO_PUBLIC_API_BASE` in `eas.json` (native rebuild), Firebase authorised domains, the API key's website restrictions, monitor targets, smoke URLs in `deploy.yml`, Playwright staging URLs, docs and the QR code |
| Secrets                | Section 7.2                                                                                                                                                                                                   | Generate new values in the new accounts (do not copy old ones); `TOTP_ENC_KEY` must stay the same or every staff member re-enrols; a new `JWT_SECRET` signs everyone out once                                                                                                                                          |
| Monitoring and errors  | Monitor Worker with a GitHub App; Sentry not set up                                                                                                                                                           | New GitHub App on the company organisation; Sentry under the company if wanted                                                                                                                                                                                                                                         |
| Store accounts (later) | None                                                                                                                                                                                                          | Apple Developer and Google Play under the company (STORE.md)                                                                                                                                                                                                                                                           |

Order that keeps owners working: Firebase and Expo ownership first (no URL or id change), then
GitHub, then Cloudflare and Neon together with the custom domain, then a new APK pointing at the
domain, raising `APP_MIN_VERSION` only once owners have it.

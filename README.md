<div align="center">

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/readme-assets/Screenshot 2026-12-24 175001.png" />
  <img src="docs/readme-assets/hero-gradient.gif" alt="Subtle indigo gradient animation for TKS Enterprises" width="960" height="240" />
</picture>

<h1>TKS Enterprises</h1>

<p><strong>Digital Solutions. Designed for Growth.</strong></p>

<p>A digital agency website and customer platform built with a modern web stack.</p>

<p>
  <a href="https://github.com/tapish786/tks-enterprises">Repository</a> ·
  <a href="https://github.com/tapish786/tks-enterprises/issues">Issues</a> ·
  <a href="LICENSE">MIT License</a>
</p>

<a href="https://nextjs.org/"><img src="https://img.shields.io/badge/Next.js-16-111827?style=for-the-badge&logo=nextdotjs&logoColor=white" alt="Next.js 16" /></a>
<a href="https://react.dev/"><img src="https://img.shields.io/badge/React-19-111827?style=for-the-badge&logo=react&logoColor=61DAFB" alt="React 19" /></a>
<a href="https://www.typescriptlang.org/"><img src="https://img.shields.io/badge/TypeScript-5-111827?style=for-the-badge&logo=typescript&logoColor=3178C6" alt="TypeScript 5" /></a>
<a href="https://tailwindcss.com/"><img src="https://img.shields.io/badge/Tailwind_CSS-4-111827?style=for-the-badge&logo=tailwindcss&logoColor=06B6D4" alt="Tailwind CSS 4" /></a>
<a href="https://expressjs.com/"><img src="https://img.shields.io/badge/Express-5-111827?style=for-the-badge&logo=express&logoColor=white" alt="Express 5" /></a>
<a href="https://www.postgresql.org/"><img src="https://img.shields.io/badge/PostgreSQL-database-111827?style=for-the-badge&logo=postgresql&logoColor=4169E1" alt="PostgreSQL" /></a>
<a href="https://www.prisma.io/"><img src="https://img.shields.io/badge/Prisma-7-111827?style=for-the-badge&logo=prisma&logoColor=white" alt="Prisma 7" /></a>

</div>

<p align="center">━━━━━━━━━━━━━━━━━━━━━━ &nbsp; DIGITAL EXPERIENCES, BUILT WITH INTENTION &nbsp; ━━━━━━━━━━━━━━━━━━━━━━</p>

## Project overview

TKS Enterprises is a digital agency website and customer account platform. The repository combines public pages for agency services and work with customer registration, authentication, profile management, contact enquiry handling, and a TypeScript API. The ERP area includes dashboard and module views; some modules remain placeholders rather than complete business workflows.

## Demo and visual preview

- **Repository:** [tapish786/tks-enterprises](https://github.com/tapish786/tks-enterprises)
- **Issues:** [Open an issue](https://github.com/tapish786/tks-enterprises/issues)
- **Live website:** No verified public deployment URL is configured in the project, so a live link is omitted.

No product screenshots are included yet. The local frontend returned HTTP 200 during this review, but a browser screenshot capture tool was unavailable. Manual screenshots still needed: homepage, services, sign-in/registration, customer profile, and mobile layout. Add only captures of the running app with test data and no personal information.

## Features

**Agency website**

- Home, about, services, individual service pages, work, blog preview, and contact pages.
- Service pages cover web development, SEO, UI/UX design, graphic design, WordPress development, and website maintenance.
- Contact submissions are validated, stored through the API, protected by an idempotency key, and queued for notification email.

**Customer and account features**

- Customer registration, email OTP verification and resend, sign-in, sign-out, and invitation acceptance.
- Customer account dashboard with verified-email and account details.
- Profile editing for name, phone, and company. Email changes and profile image upload are not implemented.
- Password change verifies the current password and revokes existing sessions.
- Account deletion request requires confirmation and current-password verification. It records a request; it does not delete the account. No admin review endpoint is currently exposed.

**Backend platform**

- Role and permission administration with server-side authorization policies.
- PostgreSQL persistence through Prisma.
- Brevo transactional email delivery through a persistent encrypted outbox and background worker.
- Sanitized delivery diagnostics, bounded retry handling, and conservative handling of ambiguous delivery outcomes. Exactly-once delivery is not guaranteed.

## Technology stack

| Area | Technologies |
| --- | --- |
| Frontend | Next.js 16 App Router, React 19, TypeScript, Tailwind CSS 4 |
| Backend | Node.js, Express 5, TypeScript |
| Data | PostgreSQL, Prisma ORM 7, Prisma PostgreSQL adapter |
| Email | Brevo API v3 SDK, encrypted email outbox, background worker |
| Quality | ESLint, TypeScript checks, backend and frontend test suites |

## Architecture

```mermaid
flowchart LR
    Customer[Visitor or customer] --> Web[Next.js frontend]
    Web -->|HTTP JSON; session cookie and CSRF for protected actions| API[Express API]
    API --> Auth[Authentication and profile services]
    API --> Contact[Contact enquiry service]
    Auth --> Prisma[Prisma ORM]
    Contact --> Prisma
    Prisma --> DB[(PostgreSQL)]
    Auth -->|Verification message| Outbox[(Email outbox)]
    Contact -->|Contact notification| Outbox
    Worker[Outbox worker] <-->|claim and update delivery state| Outbox
    Worker -->|Transactional email| Brevo[Brevo API]
```

The API and outbox worker run in the backend process. The worker claims queued rows from PostgreSQL, sends through Brevo, and records delivery state and sanitized error categories.

## Repository structure

```text
tks-enterprises/
├── LICENSE
├── README.md
├── docs/readme-assets/       # README hero artwork and static fallback
├── frontend/
│   ├── app/                  # Marketing, auth, customer, and ERP routes
│   ├── components/           # Shared customer, auth, ERP, and marketing UI
│   ├── lib/                  # API clients, validation, and frontend helpers
│   └── tests/
└── backend/
    ├── prisma/               # Prisma schema and SQL migrations
    ├── src/config/           # CORS and rate-limit policy
    ├── src/database/         # Prisma setup and connection check
    ├── src/modules/          # Auth, contact, customer profile, and email
    └── tests/
```

## API overview

All routes are under `/api/v1`. Authenticated requests use the HTTP-only session cookie. Authenticated state-changing requests require `X-CSRF-Token`.

| Method | Route | Access | Purpose |
| --- | --- | --- | --- |
| `GET` | `/health` | Public | Liveness response; it does not check database readiness. |
| `POST` | `/auth/register` | Public, rate limited | Register a customer and enqueue verification. |
| `POST` | `/auth/verify-email` | Public, rate limited | Verify a customer OTP. |
| `POST` | `/auth/resend-verification` | Public, rate limited | Resend verification subject to cooldown. |
| `POST` | `/auth/login` | Public, rate limited | Sign in and issue a session cookie. |
| `POST` | `/auth/invitations/accept` | Invitation token, rate limited | Accept an invitation and create a session. |
| `GET` | `/auth/me` | Session | Get the current public user and CSRF token. |
| `POST` | `/auth/logout` | Session + CSRF | Revoke the current session. |
| `GET` | `/customer/profile` | Customer session | Read the authenticated customer's profile. |
| `PATCH` | `/customer/profile` | Customer session + CSRF | Update name, phone, or company. |
| `POST` | `/customer/password` | Customer session + CSRF | Change password and revoke sessions. |
| `POST` | `/customer/deletion-request` | Customer session + CSRF | Record a confirmed deletion request. |
| `POST` | `/contact/` | Public, rate limited | Submit an enquiry; requires an `Idempotency-Key` UUID header. |
| `PUT` | `/admin/users/:userId/role` | Session + CSRF + role policy | Assign a role within the actor's authority. |
| `PUT` | `/admin/roles/:roleCode/permissions` | Session + CSRF + permission policy | Replace a role permission set within the actor's authority. |

## Authentication and security

- Passwords are hashed using Argon2id; session tokens are opaque, with token digests stored in the database.
- Sessions use HTTP-only cookies. Authenticated write operations require a session-bound CSRF token.
- Registration codes are verified using HMAC-based challenge data; resend and verification routes are rate limited.
- Request bodies are validated, API responses avoid internal credential fields, and production CORS origins are explicitly configured.
- Password change checks the current password and revokes sessions. Account deletion requests are persisted without immediately deleting account data.

## Database and migrations

The Prisma data model is in [`backend/prisma/schema.prisma`](backend/prisma/schema.prisma). It defines users, roles and permissions, teams, sessions, invitations, verification challenges, contact enquiries, email outbox records, and account deletion requests.

Migrations are versioned under `backend/prisma/migrations/`. Review the target database and backup readiness before applying a migration. Use `prisma migrate deploy` for deployment; do not use `migrate dev` against production Neon.

```bash
cd backend
npm exec -- prisma migrate status --config prisma7.config.ts
npm exec -- prisma migrate deploy --config prisma7.config.ts
```

Run `migrate deploy` only after the database safety checks and backup/restore readiness are confirmed.

**Customer profile migration:** `20261210090000_customer_account_profile` is present in the repository. The latest reported read-only Neon check (10 Dec 2026) found it pending; it has not been confirmed applied. That check also found the extra `playing_with_neon` table, which must be preserved. `User_active_password_hash_check` is defined in the invitations migration and enforces a non-empty password hash for active users; retain it. A Neon restore point was not verifiable from the development workspace. Resolve backup and drift checks before migration. This README update does not apply migrations.

## Brevo email and outbox

The backend uses the Brevo SDK for transactional messages. Registration verification and contact notifications are persisted in `EmailOutbox`; payloads are encrypted before storage. The worker starts with the backend server, polls for work, and retries eligible failures with a bounded schedule. When a delivery result is ambiguous outside the conservative 15-minute provider idempotency window, the record is marked with an unknown outcome instead of claiming exactly-once delivery.

The sender must be configured and verified in Brevo. Keep `BREVO_API_KEY` in the backend environment only. Automated tests use mocked delivery and must not send live email.

## Installation and local development

Use Node.js 24 and npm. Configure a local backend environment from [`backend/.env.example`](backend/.env.example), filling in secrets through a secure local method. Do not overwrite an existing `.env` or commit environment values.

Run the backend and frontend in separate terminals:

```bash
cd backend
npm ci
if [ ! -e .env ]; then cp .env.example .env; fi
npm run db:generate
npm run dev
```

```bash
cd frontend
npm ci
npm run dev
```

The frontend is available at `http://localhost:3000`; the backend defaults to `http://localhost:5000` and exposes `/api/v1`. Frontend local development defaults its API base to `http://localhost:5000/api/v1`.

## Environment variables

`backend/.env.example` documents these backend variable names: `API_RATE_LIMIT_WINDOW_MS`, `API_RATE_LIMIT_MAX`, `CORS_ORIGINS`, `CSRF_SECRET`, `OTP_HMAC_SECRET`, `BUSINESS_NOTIFICATION_EMAIL`, `OUTBOX_ENCRYPTION_KEY`, `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, and `BREVO_SENDER_NAME`.

The backend runtime also requires `DATABASE_URL` (pooled PostgreSQL connection); Prisma migration commands use `DIRECT_URL` (direct connection). These database URLs are intentionally not included in `.env.example`. The frontend uses `NEXT_PUBLIC_API_URL` in deployed environments. The backend accepts `PORT` and defaults to `5000`. Never add actual keys, passwords, tokens, or database URLs to this repository.

## Development commands and verification

```bash
# Backend, from backend/
npm test
npm run typecheck
npm run build
npm audit

# Frontend, from frontend/
npm test
npx tsc --noEmit
npm run lint
npm run build
npm audit
```

Latest reported verification (10 Dec 2026; not rerun for this README update): backend **80 tests passed**, frontend **35 tests passed**, backend and frontend type checks/builds passed, frontend lint passed, and both npm audits reported zero vulnerabilities. `git diff --check` passed. The frontend package has no dedicated typecheck script, so `npx tsc --noEmit` is used.

## Deployment

The planned hosting arrangement is Vercel for the frontend, Render for the backend, and Neon PostgreSQL. Configure the frontend API base URL, backend environment variables, Brevo sender, production CORS origins, and pooled/direct database connections in the hosting platforms. Confirm the backup and migration plan before release. No current public deployment URL was found in project configuration; no new deployment is claimed here.

## Git workflow and contributions

```text
feature/*  →  develop  →  main
```

Create focused feature branches from `develop`, run the relevant checks, and open a reviewed pull request into `develop`. Promote stable, reviewed changes to `main` through the project workflow. Do not commit environment files or generated artifacts.

## Roadmap

- Capture and review real desktop and mobile screenshots for the README.
- Add an authorized review workflow for customer deletion requests.
- Complete the pending profile migration after backup and schema-drift checks are resolved.

These are follow-up items, not claims of implemented functionality.

## License

This project is licensed under the [MIT License](LICENSE).

<div align="center">

<strong>TKS ENTERPRISES</strong> · Digital Solutions. Designed for Growth.

<br /><br />

<a href="https://github.com/tapish786/tks-enterprises">Repository</a> ·
<a href="https://github.com/tapish786/tks-enterprises/issues">Issues</a> ·
<a href="LICENSE">MIT License</a>

</div>

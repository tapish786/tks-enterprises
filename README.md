# tks-enterprises
Team project for TKS Enterprises web application

TKS Enterprises is a digital agency website and customer account application. The project includes public agency pages, customer registration and authentication, email verification, profile management, contact enquiries, and backend APIs. Some ERP module pages are placeholders rather than complete business workflows.

Technology: Next.js 16, React, TypeScript, and Tailwind CSS on the frontend; Express and TypeScript on the backend; PostgreSQL with Prisma ORM; Brevo transactional email API with an encrypted outbox and background worker.

Project structure: `frontend/app` contains marketing, authentication, customer, and ERP pages; `frontend/components` and `frontend/lib` contain shared UI and API clients. `backend/src/modules` contains authentication, customer profile, contact, and email features. `backend/prisma/schema.prisma` defines the data model, and `backend/prisma/migrations` contains database migrations.

Implemented customer features include registration, email OTP verification and resend, cookie-based sign-in, invitation acceptance, a customer dashboard, profile editing (name, phone, and company), password changes with session revocation, and account deletion requests. A deletion request is recorded; it does not delete the account, and there is no admin review endpoint. Email changes and profile image uploads are not implemented. Contact submissions are validated, persisted with an idempotency key, and queued for email notification through Brevo.

API routes (all under `/api/v1`):

- `GET /health` — health response; does not check database readiness.
- `POST /auth/register`, `POST /auth/verify-email`, `POST /auth/resend-verification` — public registration and email verification flows.
- `POST /auth/login`, `POST /auth/invitations/accept`, `GET /auth/me`, `POST /auth/logout` — authentication and invitation flows.
- `GET /customer/profile`, `PATCH /customer/profile`, `POST /customer/password`, `POST /customer/deletion-request` — authenticated customer profile and account actions.
- `POST /contact/` — public contact enquiry; requires an `Idempotency-Key` UUID header.
- `PUT /admin/users/:userId/role`, `PUT /admin/roles/:roleCode/permissions` — authenticated, CSRF-protected role administration subject to authorization policy.

Authenticated state-changing requests require the session cookie and `X-CSRF-Token`. Public flows have request validation and rate limits where implemented.

Database: Prisma schema and SQL migrations are under `backend/prisma`. Check migration status before applying changes and use `prisma migrate deploy` for deployment migrations; do not use `migrate dev` against production Neon. The `20261210090000_customer_account_profile` migration was pending in the latest reported Neon check and has not been confirmed applied. The existing `User_active_password_hash_check` is defined in the invitations migration and must be preserved; the extra `playing_with_neon` table must also be preserved. A Neon backup/restore point was not verifiable from the development workspace, so resolve that safety check before applying the pending migration.

Environment: use `backend/.env.example` for backend variable names (`API_RATE_LIMIT_WINDOW_MS`, `API_RATE_LIMIT_MAX`, `CORS_ORIGINS`, `CSRF_SECRET`, `OTP_HMAC_SECRET`, `BUSINESS_NOTIFICATION_EMAIL`, `OUTBOX_ENCRYPTION_KEY`, `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, and `BREVO_SENDER_NAME`). Runtime database configuration uses `DATABASE_URL` (pooled) and Prisma migration configuration uses `DIRECT_URL` (direct); neither value belongs in source control. The frontend uses `NEXT_PUBLIC_API_URL`; local development defaults to `http://localhost:5000/api/v1`. The backend defaults to port `5000`.

Local development, in separate terminals:

```bash
cd backend
npm ci
# Create backend/.env from .env.example only if it does not already exist;
# supply local database and secret values securely.
npm run db:generate
npm run dev
```

```bash
cd frontend
npm ci
npm run dev
```

The frontend runs at `http://localhost:3000`. Backend development startup launches the API and email outbox worker. Automated email tests use mocks and should not send real email.

Latest reported verification (not rerun for this README update): backend 80 tests and frontend 35 tests passed; backend and frontend type checks, backend and frontend builds, frontend lint, both npm audits, and `git diff --check` passed. The frontend has no `typecheck` script; use `npx tsc --noEmit`.

Deployment targets: Vercel for the frontend, Render for the backend, and Neon PostgreSQL. Configure `NEXT_PUBLIC_API_URL`, backend secrets, Brevo sender settings, production CORS origins, and pooled/direct database connections in the hosting environments. Confirm migration and backup readiness before release. These are deployment instructions; no new deployment is claimed.

Development workflow: `feature/* → develop → main`. Run the frontend and backend locally in separate terminals, review changes, and promote through the project branches using the team's review process.

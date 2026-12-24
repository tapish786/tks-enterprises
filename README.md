
<div align="center">

# TKS Enterprises

[![Typing SVG](https://readme-typing-svg.demolab.com?font=Fira+Code&weight=600&size=22&pause=1000&color=2F81F7&center=true&vCenter=true&width=650&lines=Building+Modern+Digital+Experiences;Full-Stack+Web+Development;Scalable+Backend+Architecture;Technology+%7C+Innovation+%7C+Growth)](https://git.io/typing-svg)

**A Full-Stack Digital Agency Web Application**

A personal full-stack development project focused on building modern web experiences, scalable backend services, secure authentication, and database-driven applications.

<br/>

[Live Website](https://tks-enterprises.vercel.app) · [Backend API](https://tks-enterprises.onrender.com) · [Repository](https://github.com/tapish786/tks-enterprises)

</div>

---

## About the Project

**TKS Enterprises** is a full-stack digital agency web application designed to present digital services through a modern, responsive interface and provide a structured backend architecture.

This is an independently developed project, built to strengthen practical software engineering skills and apply real-world development practices.

The project combines a modern frontend with a REST API, relational database, authentication, authorization, and backend service architecture.

## Project Goals

- Build a professional and responsive digital agency website.
- Develop reusable frontend components and maintainable application architecture.
- Design RESTful APIs using Express.js.
- Implement authentication and role-based access control.
- Manage relational data using PostgreSQL and Prisma ORM.
- Apply software engineering practices, testing, and secure development principles.
- Understand full-stack application development from frontend to deployment.

## Technology Stack

### Frontend

| Technology | Purpose |
|---|---|
| Next.js 16 | React framework and application routing |
| React | Component-based UI development |
| TypeScript | Type safety and maintainability |
| Tailwind CSS | Responsive styling and design system |

### Backend

| Technology | Purpose |
|---|---|
| Node.js | JavaScript runtime |
| Express.js 5 | REST API and backend services |
| TypeScript | Type-safe backend development |
| PostgreSQL | Relational database |
| Prisma ORM | Database access and schema management |

### Development & Infrastructure

| Technology | Purpose |
|---|---|
| Git & GitHub | Version control and source management |
| VS Code | Development environment |
| Ubuntu on WSL 2 | Linux development environment |
| Neon | Managed PostgreSQL database |
| Vercel | Frontend deployment |
| Render | Backend deployment |

## Key Application Modules

### 1. Frontend Architecture
- Modern application structure using Next.js and React.
- Responsive layouts for desktop, tablet, and mobile.
- Reusable UI components.
- Structured routing and service pages.
- Consistent typography, spacing, and visual design.

### 2. Backend Architecture
- Express.js REST API.
- Modular backend structure.
- TypeScript-based server development.
- Centralized application and server configuration.
- Backend validation and error-handling practices.

### 3. Authentication & Authorization
- User registration and login APIs.
- Email verification workflow.
- Authentication session management.
- Role-Based Access Control (RBAC).
- Roles and permissions management.
- Account-related operations.

### 4. Database Architecture
- PostgreSQL relational database.
- Prisma ORM integration.
- Structured database models and relationships.
- Database migrations and seed scripts.
- User, role, permission, team, and invitation data models.

### 5. Contact & Email System
- Contact enquiry management.
- Email verification challenges.
- Email outbox architecture.
- Email delivery status tracking.
- Backend email processing workflows.

## Website Structure

The frontend includes the following main sections and service pages:

- Home
- About
- Services
- Web Development
- SEO
- UI/UX Design

Additional service pages and functionality may be expanded as development progresses.

## System Architecture

```text
                 TKS ENTERPRISES
                        |
          +-------------+-------------+
          |                           |
      FRONTEND                     BACKEND
          |                           |
   Next.js 16                   Node.js
   React                        Express.js 5
   TypeScript                   TypeScript
   Tailwind CSS                      |
          |                     REST API
          |                           |
          +-----------+---------------+
                      |
                 PostgreSQL
                      |
                  Prisma ORM
                      |
                Neon Database
```

## Repository Structure

```text
tks-enterprises/
│
├── frontend/
│   ├── app/
│   ├── components/
│   ├── lib/
│   └── public/
│
├── backend/
│   ├── prisma/
│   │   └── migrations/
│   ├── src/
│   │   ├── app.ts
│   │   └── server.ts
│   └── package.json
│
└── README.md
```

*Note: This is a high-level structure. Actual folders and modules may evolve during development.*

## Local Development

### Prerequisites

- Node.js (LTS recommended)
- npm
- Git
- PostgreSQL database
- VS Code (recommended)

### Clone the Repository

```bash
git clone https://github.com/tapish786/tks-enterprises.git

cd tks-enterprises
```

### Frontend Setup

```bash
cd frontend

npm install

npm run dev
```

Frontend development server:

```text
http://localhost:3000
```

### Backend Setup

Open another terminal:

```bash
cd backend

npm install
```

Configure the required backend environment variables using the project's environment configuration and example files.

Start the backend using the development script defined in `backend/package.json`.

Local backend:

```text
http://localhost:5000
```

## Development Workflow

The project follows a feature-based Git workflow:

```text
feature/*
    |
    v
 develop
    |
    v
   main
```

- `feature/*` — Individual feature development.
- `develop` — Integration and development branch.
- `main` — Production branch.

Changes are developed and tested before being integrated into the main development workflow.

## Deployment

| Component | Platform |
|---|---|
| Frontend | Vercel |
| Backend | Render |
| Database | Neon PostgreSQL |

**Live URLs**

- Website: https://tks-enterprises.vercel.app
- Backend: https://tks-enterprises.onrender.com

## Engineering Principles

- Clean and maintainable code.
- Separation of frontend and backend responsibilities.
- Type safety with TypeScript.
- Reusable and modular architecture.
- Secure authentication and authorization.
- Database consistency and structured migrations.
- Testing and debugging before integration.
- Environment-based configuration.

## Project Status

<details>
<summary><strong>Development Progress</strong></summary>

- [x] Initial frontend architecture
- [x] Homepage development
- [x] Core service pages
- [x] Responsive frontend development
- [x] Backend project setup
- [x] PostgreSQL and Prisma integration
- [x] Authentication and RBAC foundations
- [x] Contact enquiry and email outbox foundations
- [ ] Complete end-to-end authentication verification
- [ ] Further security and performance improvements
- [ ] Additional service pages and enhancements

</details>

## About the Developer

This project is independently developed as part of my journey toward becoming a professional software developer.

My focus is on understanding software engineering fundamentals, backend development, database architecture, API design, and building production-oriented full-stack applications.

**Technologies I am working with:**

JavaScript · TypeScript · React · Next.js · Node.js · Express.js · PostgreSQL · Prisma

---

<div align="center">

### TKS Enterprises

**Building technology-driven digital experiences.**

*Designed and developed with a focus on engineering, learning, and continuous improvement.*

</div>

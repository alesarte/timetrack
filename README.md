# Timetrack

Time tracking, expenses, time off, budgets and invoicing for a team of up to about 25 people. It's built to work the way Harvest users already expect, and it runs on Azure in Canada.

## Status

| Module | State |
|---|---|
| Sign-in (Microsoft 365), roles, audit log | Done |
| Time: day view, timer, week grid, submit for approval | Done |
| Backups, restore test, Azure infrastructure, continuity plan | Done (not yet deployed) |
| Projects (budgets, billing types, task and team assignment), clients, tasks, team, settings | Done |
| Clients with departments: own contacts, address and invoices, shared standard tasks; turning tasks into projects | Done |
| Invoice breakdown by project and code, with general work shared by consulting value; Excel download | Done |
| Approvals (approve, reject with note, reopen) | Done |
| Expenses with receipt uploads, mileage, submit with timesheet | Done |
| Time off: balances, requests, approval, who's away | Done |
| Reports: time (by client, project, task, person), detailed time, expenses, uninvoiced, time off; CSV export | Done |
| Full data export (admin download and weekly copy to SharePoint) | Done (SharePoint copy not yet deployed) |
| Invoices: from tracked time and expenses or blank, line editor, taxes and discount, PDF, payments, write-offs, CSV register | Done |
| Harvest importer (Manage > Import from Harvest, or `npm run import:harvest`); safe to re-run | Done |

## Run it locally

Requirements: Node 22 and PostgreSQL 16.

```bash
npm install
cp .env.example .env        # then edit DATABASE_URL
npm run db:migrate
npm run db:seed             # demo users, clients, projects and 8 weeks of time
npm run dev
```

Open http://localhost:3000 and use the development login with `admin@example.com`, `manager@example.com` or `member@example.com`.

## Tests

```bash
npm test          # unit tests
npm run typecheck
npm run build
```

## Production

Follow [docs/Deployment Guide.md](docs/Deployment%20Guide.md). In short: deploy `infra/main.bicep` in two passes, add the sign-in secrets to Key Vault, and connect GitHub to Azure. After that, every change to `main` that passes CI is released by the Deploy workflow, which updates the database first and creates the first admin on the first run.

Read [docs/Security.md](docs/Security.md) and [docs/Business Continuity Plan.md](docs/Business%20Continuity%20Plan.md) before going live.

## Layout

```
src/app/(app)/time    Time screen (day and week views, timer, server actions)
src/lib/authz.ts      Every permission check
src/lib/audit.ts      Audit log writer
prisma/               Data model and migrations
infra/                Azure infrastructure (Bicep)
ops/                  Backup, restore and admin scripts
docs/                 Security and continuity documents
```

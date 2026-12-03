# TaskFlow

A team task-management web app — Next.js + Express + Prisma + PostgreSQL.

This repo is split into two packages:
- `taskflow-backend-v3` — Express API on port **5000**
- `taskflow-frontend-v3` — Next.js app on port **3000**

The root `package.json` ties them together so you only run **one** command.

---

## Setup (first time only)

```bash
# 1. Install everything (root + backend + frontend, all in one go)
npm install

# 2. Add your env file inside taskflow-backend-v3
#    (copy from .env.example if you have one, otherwise create it)
#    Required keys: DATABASE_URL, JWT_SECRET, CLIENT_URL, RESEND_API_KEY (optional)

# 3. Push the Prisma schema to your database
npm run db:push
```

That's it for setup.

---

## Running the project

```bash
npm run dev
```

This boots **both** the Express backend (port 5000) and the Next.js frontend (port 3000) in the same terminal. Backend logs are prefixed `BACKEND` (cyan), frontend logs are prefixed `FRONTEND` (magenta). `Ctrl+C` once kills both.

Open `http://localhost:3000` in the browser.

### Other useful scripts

| Command | What it does |
|---|---|
| `npm run dev` | Start backend + frontend together (the one you'll use 99% of the time) |
| `npm run dev:backend` | Start only the backend |
| `npm run dev:frontend` | Start only the frontend |
| `npm run build` | Build the frontend for production |
| `npm run start` | Run both in production mode (after `build`) |
| `npm run db:push` | Push Prisma schema to the database |
| `npm run db:studio` | Open Prisma Studio to inspect the database |

---

## Project structure

```
.
├── package.json                  # ← root: runs both projects together
├── taskflow-backend-v3/          # Express + Prisma API
│   ├── src/
│   │   ├── controllers/          # auth, workspace, project, task, etc.
│   │   ├── routes/
│   │   ├── middleware/auth.js    # JWT protect + role guards
│   │   └── index.js              # Express entry point
│   └── prisma/schema.prisma
└── taskflow-frontend-v3/         # Next.js 14 (App Router) + Tailwind
    └── src/
        ├── app/                  # routes (auth, dashboard, workspaces, ...)
        ├── components/           # Sidebar, Modal, Avatar, etc.
        ├── context/AuthContext   # current user + token
        └── lib/api.ts            # axios instance with auth interceptor
```

See each subfolder's README for package-specific details.

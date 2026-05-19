# TaskFlow Backend

Node.js + Express + Prisma + PostgreSQL REST API.

## Setup

```bash
# 1. Install dependencies
npm install

# 2. Copy env file and fill in your values
cp .env.example .env

# 3. Push schema to your database
npx prisma db push

# 4. Start development server
npm run dev
```

Server runs at `http://localhost:5000`

## Project Structure

```
src/
├── index.js                    # Entry point — Express app setup
├── lib/
│   └── prisma.js               # Shared Prisma client
├── middleware/
│   └── auth.js                 # JWT protect, requireAdmin, requireMember
├── controllers/
│   ├── auth.controller.js      # register, login, getMe, updateMe
│   ├── workspace.controller.js # workspace CRUD
│   ├── member.controller.js    # list, update role, remove
│   ├── invite.controller.js    # send, accept, cancel invites
│   ├── project.controller.js   # project CRUD
│   ├── task.controller.js      # task CRUD + filters
│   └── dashboard.controller.js # aggregate stats
└── routes/
    ├── auth.routes.js
    ├── workspace.routes.js     # all workspace/project/task routes
    └── invite.routes.js        # invite accept route
```

## API Endpoints

| Method | URL | Auth | Description |
|--------|-----|------|-------------|
| POST | /api/auth/register | ❌ | Register new user |
| POST | /api/auth/login | ❌ | Login |
| GET | /api/auth/me | ✅ | Get current user |
| POST | /api/workspaces | ✅ | Create workspace |
| GET | /api/workspaces | ✅ | Get my workspaces |
| GET | /api/workspaces/:id | ✅ Member | Get workspace detail |
| GET | /api/workspaces/:id/dashboard | ✅ Member | Dashboard stats |
| GET | /api/workspaces/:id/members | ✅ Member | List members |
| POST | /api/workspaces/:id/invites | ✅ Admin | Send invite |
| POST | /api/invites/:token/accept | ✅ | Accept invite |
| POST | /api/workspaces/:id/projects | ✅ Member | Create project |
| GET | /api/workspaces/:id/projects | ✅ Member | List projects |
| POST | /api/workspaces/:id/projects/:pid/tasks | ✅ Member | Create task |
| GET | /api/workspaces/:id/projects/:pid/tasks | ✅ Member | Get tasks (kanban) |
| PATCH | /api/workspaces/:id/projects/:pid/tasks/:tid | ✅ Member | Update task |
| DELETE | /api/workspaces/:id/projects/:pid/tasks/:tid | ✅ Member | Delete task |

## Testing with Postman

Import `TaskFlow.postman_collection.json` into Postman.
Run Register → Login (auto-saves token) → Create Workspace → Create Project → Create Task.

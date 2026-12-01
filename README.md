# KanFlow — Collaborative Kanban Board

- **Live Full-Stack App (Frontend + Node.js Backend + SSE):** https://collaborative-kanban-board-14qo.onrender.com/
- **GitHub Pages Frontend (connected to Render backend):** https://hareramkumarsharma2005-glitch.github.io/kanban-board/

A real-time collaborative Kanban board built for the Machine Coding Round brief with **React + TypeScript** on the frontend, **Node.js + Express** on the backend, **SQLite** (`sql.js`) persistence, and **Server-Sent Events (SSE)** for live multi-user updates.

---

## Architecture & Tech Stack

- **Frontend:** React 18, TypeScript, Vite (`frontend/`)
- **Backend:** Node.js, Express, TypeScript (`backend/`)
- **Database:** SQLite via `sql.js` persisted to disk (`backend/data/kanban.db`)
- **Real-time transport:** Server-Sent Events (`GET /api/events`)

### Implemented API Endpoints

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/board` | Fetch ordered columns (`Backlog`, `Todo`, `In Progress`, `Done`) and all tasks |
| `POST` | `/api/tasks` | Create a new task and broadcast `task_created` via SSE |
| `PATCH` | `/api/tasks/:id` | Update fields and/or move/reorder within or across columns; broadcast `task_updated` |
| `DELETE` | `/api/tasks/:id` | Delete a task, re-index column positions, and broadcast `task_deleted` |
| `GET` | `/api/events` | Subscribe to live SSE board events (`connected`, `task_created`, `task_updated`, `task_deleted`) |
| `GET` | `/api/health` | Healthcheck endpoint for cloud hosting |

---

## How to Install and Run Locally

Prerequisites: **Node.js >= 20** and **npm**.

```bash
# 1. Install backend and frontend dependencies
npm run install:all

# 2. Run both backend (port 3001) and React+Vite dev server (port 5173)
npm run dev
```

Or build and run the unified production server (serves both `/api/*` and the compiled React+TS app from one process):

```bash
npm run build
npm start
# Open http://localhost:3001
```

Run automated backend API + SSE integration tests and frontend TypeScript checks:

```bash
npm test
```

### Testing Simulated API Failures

Toggle **"Simulate API Failure"** in the app header (or pass header `X-Simulate-Failure: true` / query `?fail=true` on any `POST`, `PATCH`, or `DELETE` request, or configure `SIMULATE_FAIL_RATE=0.25` in the server environment) to return `503 Service Unavailable` and verify optimistic rollback.

---

## What Is Complete and What Is Not

### Complete
- **Board & Task CRUD:** Fetches `/api/board`, groups tasks across `Backlog`, `Todo`, `In Progress`, and `Done`, and supports creating, editing, and deleting tasks backed by SQLite.
- **Drag and Drop:** Smooth cross-column moves and within-column reordering persisted atomically via `PATCH /api/tasks/:id` with SQLite column re-indexing.
- **Combined Search & Filters:** Live title search (`q`), priority filter (`low | medium | high`), and assignee filter working together simultaneously.
- **URL State Persistence:** Active search and filter parameters sync into URL query params (`?q=...&priority=...&assignee=...`) and restore cleanly on refresh.
- **Task Detail Drawer:** Slide-over drawer for inspecting and editing title, description, priority, assignee, and status, plus deleting tasks.
- **Optimistic Updates & Rollback:** Instant UI updates for moves, edits, creates, and deletes with automatic state rollback and error toast notifications when requests fail.
- **Real-Time Collaboration (SSE):** Live multi-user synchronization over `GET /api/events` without page reloads.

### Not Included / Production Tradeoffs
- **Free Ephemeral Disk on Render Free Tier:** Because free-tier web containers use ephemeral storage, the SQLite database resets to seed data when the free container spins down or redeploys; attaching a persistent disk or external Postgres/Turso DB would keep changes across restarts.
- **Authentication / User Accounts:** Intentionally omitted per brief; collaborators are distinguished per browser session via `X-Client-Id` headers.

---

## How Optimistic Updates and Rollback Are Handled

All board mutations (`createTask`, `moveTask`, `updateTask`, `deleteTask` in `frontend/src/hooks/useBoardSync.ts`) follow an optimistic snapshot-and-reconcile pattern:

1. **Snapshot:** Before changing state, the current canonical `tasks` array is captured in `snapshot`.
2. **Immediate UI Update:** The client calculates the new task or re-indexed column positions locally (`computeOptimisticMove`) and renders immediately while marking the task ID in `pendingTaskIds` (`Syncing...`).
3. **Server Reconciliation or Rollback:**
   - If the API succeeds, `affectedTasks` returned by the server are merged into state to guarantee exact position/timestamp parity.
   - If the API returns an error (e.g. HTTP `503` when simulated failure is enabled), state immediately reverts to `snapshot`, the pending lock releases, and an error toast explains the rollback.

---

## How Real-Time Events Avoid Overwriting Local Changes

To prevent incoming SSE events from clobbering active local interactions (`frontend/src/hooks/useBoardSync.ts` + `backend/src/sse.ts`):

1. **Mutation Echo Deduplication (`mutationId` + `seq`):** Each mutation generates a unique `X-Mutation-Id` echoed in the SSE broadcast, along with a monotonic `seq` number. Stale or duplicate echoes are ignored.
2. **In-Flight Task Locks & Event Buffering:** While a task has an unresolved local optimistic request (`pendingMutationsByTaskRef`) or while the user is actively dragging a card (`activeDragTaskIdRef`), incoming SSE events targeting locked tasks (or arriving mid-drag) are queued in `bufferedEventsRef` rather than overwriting the UI mid-gesture, then flushed once the local interaction settles.
3. **Unsaved Drawer Draft Protection:** If the Task Detail Drawer is open with unsaved edits (`isDirty === true`) and a collaborator updates that exact task remotely, the incoming remote update is **not** written over the user's form inputs. Instead, a non-destructive conflict banner lets the user either **Apply remote changes** or **Keep my draft** and save.

---

## Coding Agents Used

- **Antigravity** (AI coding assistant) was used to scaffold the TypeScript backend, SQLite persistence layer, SSE event hub, React + TypeScript UI, automated backend API tests, and deployment configuration.

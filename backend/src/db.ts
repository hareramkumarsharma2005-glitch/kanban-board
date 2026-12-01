import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import initSqlJs, { type Database, type SqlJsStatic } from "sql.js";
import {
  BOARD_COLUMNS,
  type ColumnStatus,
  type CreateTaskInput,
  type Priority,
  type Task,
  type UpdateTaskInput,
} from "./types.js";

const VALID_STATUSES = new Set<string>(BOARD_COLUMNS);
const VALID_PRIORITIES = new Set<string>(["low", "medium", "high"]);

const SEED_TASKS: Omit<Task, "id" | "updatedAt">[] = [
  {
    title: "Audit API error boundaries & retry states",
    description:
      "Review optimistic mutation handlers across column drag-and-drop and inline edits to ensure deterministic rollback.",
    priority: "high",
    assignee: "Hareram",
    status: "Backlog",
    position: 0,
  },
  {
    title: "Add keyboard shortcuts for task drawer",
    description: "Support Escape to close drawer and Cmd/Ctrl+Enter to save task edits quickly.",
    priority: "low",
    assignee: "Alice",
    status: "Backlog",
    position: 1,
  },
  {
    title: "Implement Server-Sent Events stream",
    description:
      "Broadcast task_created, task_updated, and task_deleted events over /api/events with heartbeat pings.",
    priority: "high",
    assignee: "Bob",
    status: "Todo",
    position: 0,
  },
  {
    title: "Persist search and filter state in URL",
    description: "Sync title query, priority pill, and assignee filter cleanly into URLSearchParams.",
    priority: "medium",
    assignee: "Carol",
    status: "Todo",
    position: 1,
  },
  {
    title: "Build conflict-safe SSE reconciliation",
    description:
      "Ensure incoming SSE updates never clobber an active drag gesture, pending optimistic request, or dirty drawer draft.",
    priority: "high",
    assignee: "Hareram",
    status: "In Progress",
    position: 0,
  },
  {
    title: "Design dark slate collaborative board UI",
    description: "Create crisp column cards, priority indicators, and responsive drag drop targets.",
    priority: "medium",
    assignee: "Alice",
    status: "In Progress",
    position: 1,
  },
  {
    title: "Set up SQLite persistence & column re-indexing",
    description: "Store tasks in SQLite and re-index column positions atomically on cross-column moves.",
    priority: "high",
    assignee: "Dave",
    status: "Done",
    position: 0,
  },
  {
    title: "Configure Render free deployment blueprint",
    description: "Bundle React + TypeScript frontend and Express + SQLite backend cleanly for single-service deploy.",
    priority: "medium",
    assignee: "Hareram",
    status: "Done",
    position: 1,
  },
];

let SQLPromise: Promise<SqlJsStatic> | null = null;

function getSqlJs(): Promise<SqlJsStatic> {
  if (!SQLPromise) {
    SQLPromise = initSqlJs();
  }
  return SQLPromise;
}

export class TaskDatabase {
  private db: Database;
  private dbPath: string | null;

  private constructor(db: Database, dbPath: string | null) {
    this.db = db;
    this.dbPath = dbPath;
  }

  static async create(dbPath: string | null): Promise<TaskDatabase> {
    const SQL = await getSqlJs();
    let db: Database;

    if (dbPath && fs.existsSync(dbPath)) {
      const fileBytes = fs.readFileSync(dbPath);
      db = new SQL.Database(fileBytes);
    } else {
      db = new SQL.Database();
    }

    const instance = new TaskDatabase(db, dbPath);
    instance.initSchema();
    return instance;
  }

  private initSchema(): void {
    this.db.run(`
      CREATE TABLE IF NOT EXISTS tasks (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        priority TEXT NOT NULL CHECK(priority IN ('low', 'medium', 'high')),
        assignee TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL CHECK(status IN ('Backlog', 'Todo', 'In Progress', 'Done')),
        position INTEGER NOT NULL,
        updatedAt TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_tasks_status_pos ON tasks(status, position);
    `);

    const countRes = this.db.exec("SELECT COUNT(*) FROM tasks");
    const count = Number(countRes[0]?.values[0]?.[0] ?? 0);
    if (count === 0) {
      const now = new Date().toISOString();
      for (const seed of SEED_TASKS) {
        this.db.run(
          `INSERT INTO tasks (id, title, description, priority, assignee, status, position, updatedAt)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            crypto.randomUUID(),
            seed.title,
            seed.description,
            seed.priority,
            seed.assignee,
            seed.status,
            seed.position,
            now,
          ]
        );
      }
      this.persist();
    }
  }

  private persist(): void {
    if (!this.dbPath) return;
    const dir = path.dirname(this.dbPath);
    fs.mkdirSync(dir, { recursive: true });
    const data = this.db.export();
    const tmpPath = `${this.dbPath}.tmp`;
    fs.writeFileSync(tmpPath, Buffer.from(data));
    fs.renameSync(tmpPath, this.dbPath);
  }

  private rowToTask(row: Record<string, unknown>): Task {
    return {
      id: String(row.id),
      title: String(row.title),
      description: String(row.description ?? ""),
      priority: String(row.priority) as Priority,
      assignee: String(row.assignee ?? ""),
      status: String(row.status) as ColumnStatus,
      position: Number(row.position),
      updatedAt: String(row.updatedAt),
    };
  }

  private queryTasks(sql: string, params: (string | number)[] = []): Task[] {
    const stmt = this.db.prepare(sql);
    try {
      stmt.bind(params);
      const results: Task[] = [];
      while (stmt.step()) {
        results.push(this.rowToTask(stmt.getAsObject()));
      }
      return results;
    } finally {
      stmt.free();
    }
  }

  getAllTasks(): Task[] {
    const all = this.queryTasks("SELECT * FROM tasks ORDER BY position ASC, updatedAt DESC");
    const colOrder = new Map<string, number>(BOARD_COLUMNS.map((c, idx) => [c, idx]));
    return all.sort((a, b) => {
      const ca = colOrder.get(a.status) ?? 99;
      const cb = colOrder.get(b.status) ?? 99;
      if (ca !== cb) return ca - cb;
      return a.position - b.position;
    });
  }

  getTaskById(id: string): Task | null {
    const rows = this.queryTasks("SELECT * FROM tasks WHERE id = ?", [id]);
    return rows[0] ?? null;
  }

  getTasksByStatus(status: ColumnStatus): Task[] {
    return this.queryTasks(
      "SELECT * FROM tasks WHERE status = ? ORDER BY position ASC, updatedAt DESC",
      [status]
    );
  }

  private writeColumnOrder(status: ColumnStatus, orderedIds: string[], updatedAt: string, touchId?: string): Task[] {
    orderedIds.forEach((id, idx) => {
      if (id === touchId) {
        this.db.run("UPDATE tasks SET status = ?, position = ?, updatedAt = ? WHERE id = ?", [
          status,
          idx,
          updatedAt,
          id,
        ]);
      } else {
        this.db.run("UPDATE tasks SET status = ?, position = ? WHERE id = ?", [status, idx, id]);
      }
    });
    return this.getTasksByStatus(status);
  }

  createTask(input: CreateTaskInput): { task: Task; affectedTasks: Task[] } {
    const title = typeof input.title === "string" ? input.title.trim().slice(0, 200) : "";
    if (!title) {
      throw new ValidationError("Task title is required");
    }

    const status: ColumnStatus = input.status ?? "Todo";
    if (!VALID_STATUSES.has(status)) {
      throw new ValidationError(`Invalid status: ${String(status)}`);
    }

    const priority: Priority = input.priority ?? "medium";
    if (!VALID_PRIORITIES.has(priority)) {
      throw new ValidationError(`Invalid priority: ${String(priority)}`);
    }

    const id = input.id && input.id.trim() ? input.id.trim().slice(0, 100) : crypto.randomUUID();
    const description =
      typeof input.description === "string" ? input.description.trim().slice(0, 5000) : "";
    const assignee =
      typeof input.assignee === "string" ? input.assignee.trim().slice(0, 80) : "";
    const existingColTasks = this.getTasksByStatus(status);
    const requestedPos =
      typeof input.position === "number" && Number.isFinite(input.position)
        ? Math.max(0, Math.min(Math.round(input.position), existingColTasks.length))
        : existingColTasks.length;

    const now = new Date().toISOString();

    this.db.run("BEGIN TRANSACTION");
    try {
      this.db.run(
        `INSERT INTO tasks (id, title, description, priority, assignee, status, position, updatedAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          title,
          description,
          priority,
          assignee,
          status,
          requestedPos,
          now,
        ]
      );

      const ids = existingColTasks.map((t) => t.id);
      ids.splice(requestedPos, 0, id);
      const affectedTasks = this.writeColumnOrder(status, ids, now);
      this.db.run("COMMIT");
      this.persist();

      const task = this.getTaskById(id)!;
      return { task, affectedTasks };
    } catch (err) {
      this.db.run("ROLLBACK");
      throw err;
    }
  }

  updateTask(id: string, input: UpdateTaskInput): { task: Task; affectedTasks: Task[] } | null {
    const existing = this.getTaskById(id);
    if (!existing) return null;

    if (input.title !== undefined && !input.title.trim()) {
      throw new ValidationError("Task title cannot be empty");
    }
    if (input.status !== undefined && !VALID_STATUSES.has(input.status)) {
      throw new ValidationError(`Invalid status: ${String(input.status)}`);
    }
    if (input.priority !== undefined && !VALID_PRIORITIES.has(input.priority)) {
      throw new ValidationError(`Invalid priority: ${String(input.priority)}`);
    }

    const nextTitle =
      input.title !== undefined ? input.title.trim().slice(0, 200) : existing.title;
    const nextDescription =
      input.description !== undefined
        ? input.description.trim().slice(0, 5000)
        : existing.description;
    const nextPriority: Priority = input.priority ?? existing.priority;
    const nextAssignee =
      input.assignee !== undefined ? input.assignee.trim().slice(0, 80) : existing.assignee;
    const nextStatus: ColumnStatus = input.status ?? existing.status;
    const now = new Date().toISOString();

    this.db.run("BEGIN TRANSACTION");
    try {
      this.db.run(
        `UPDATE tasks SET title = ?, description = ?, priority = ?, assignee = ?, updatedAt = ? WHERE id = ?`,
        [nextTitle, nextDescription, nextPriority, nextAssignee, now, id]
      );

      const affected: Task[] = [];
      const statusChanged = nextStatus !== existing.status;
      const posProvided = typeof input.position === "number" && Number.isFinite(input.position);

      if (statusChanged || posProvided) {
        if (statusChanged) {
          // Close gap in old column
          const oldColIds = this.getTasksByStatus(existing.status)
            .filter((t) => t.id !== id)
            .map((t) => t.id);
          affected.push(...this.writeColumnOrder(existing.status, oldColIds, now));

          // Insert into new column at target position
          const targetColIds = this.getTasksByStatus(nextStatus)
            .filter((t) => t.id !== id)
            .map((t) => t.id);
          const insertIdx = posProvided
            ? Math.max(0, Math.min(Math.round(input.position!), targetColIds.length))
            : targetColIds.length;
          targetColIds.splice(insertIdx, 0, id);
          affected.push(...this.writeColumnOrder(nextStatus, targetColIds, now, id));
        } else {
          // Reorder within same column
          const colIds = this.getTasksByStatus(nextStatus)
            .filter((t) => t.id !== id)
            .map((t) => t.id);
          const insertIdx = Math.max(0, Math.min(Math.round(input.position!), colIds.length));
          colIds.splice(insertIdx, 0, id);
          affected.push(...this.writeColumnOrder(nextStatus, colIds, now, id));
        }
      } else {
        const updated = this.getTaskById(id)!;
        affected.push(updated);
      }

      this.db.run("COMMIT");
      this.persist();

      const task = this.getTaskById(id)!;
      return { task, affectedTasks: affected };
    } catch (err) {
      this.db.run("ROLLBACK");
      throw err;
    }
  }

  deleteTask(id: string): { deleted: Task; affectedTasks: Task[] } | null {
    const existing = this.getTaskById(id);
    if (!existing) return null;

    const now = new Date().toISOString();
    this.db.run("BEGIN TRANSACTION");
    try {
      this.db.run("DELETE FROM tasks WHERE id = ?", [id]);
      const remainingIds = this.getTasksByStatus(existing.status).map((t) => t.id);
      const affectedTasks = this.writeColumnOrder(existing.status, remainingIds, now);
      this.db.run("COMMIT");
      this.persist();
      return { deleted: existing, affectedTasks };
    } catch (err) {
      this.db.run("ROLLBACK");
      throw err;
    }
  }

  close(): void {
    this.db.close();
  }
}

export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ValidationError";
  }
}

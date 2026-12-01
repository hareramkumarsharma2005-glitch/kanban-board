import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express, { type NextFunction, type Request, type Response } from "express";
import cors from "cors";
import { TaskDatabase, ValidationError } from "./db.js";
import { SseHub } from "./sse.js";
import { BOARD_COLUMNS } from "./types.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export type AppOptions = {
  dbPath?: string | null;
  simulateFailRate?: number;
  publicDir?: string;
};

export async function createKanbanApp(options: AppOptions = {}) {
  const defaultDbPath = path.resolve(__dirname, "../data/kanban.db");
  const dbPath =
    options.dbPath === undefined ? process.env.DB_PATH || defaultDbPath : options.dbPath;
  const failRate =
    options.simulateFailRate ?? Number.parseFloat(process.env.SIMULATE_FAIL_RATE || "0");
  const publicDir =
    options.publicDir ?? path.resolve(__dirname, "../public");

  const db = await TaskDatabase.create(dbPath);
  const sse = new SseHub();
  const app = express();

  app.use(
    cors({
      origin: true,
      methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "X-Client-Id", "X-Mutation-Id", "X-Simulate-Failure"],
    })
  );
  app.use(express.json({ limit: "256kb" }));

  // Optional failure middleware on mutating /api/tasks routes to test optimistic rollback
  function maybeSimulateFailure(req: Request, res: Response, next: NextFunction) {
    const forceFail =
      req.headers["x-simulate-failure"] === "true" || req.query.fail === "true";
    const randomFail = Number.isFinite(failRate) && failRate > 0 && Math.random() < failRate;
    if (forceFail || randomFail) {
      res.status(503).json({
        error: "Simulated API failure — optimistic UI changes should roll back.",
      });
      return;
    }
    next();
  }

  function getMeta(req: Request) {
    const clientId =
      typeof req.headers["x-client-id"] === "string" ? req.headers["x-client-id"] : null;
    const mutationId =
      typeof req.headers["x-mutation-id"] === "string" ? req.headers["x-mutation-id"] : null;
    return { clientId, mutationId };
  }

  app.get("/api/health", (_req, res) => {
    res.json({
      ok: true,
      columns: BOARD_COLUMNS,
      taskCount: db.getAllTasks().length,
      sseClients: sse.clientCount,
      timestamp: new Date().toISOString(),
    });
  });

  app.get("/api/board", (_req, res) => {
    res.json({
      columns: BOARD_COLUMNS,
      tasks: db.getAllTasks(),
    });
  });

  app.get("/api/events", (req, res) => {
    sse.connect(req, res);
  });

  app.post("/api/tasks", maybeSimulateFailure, (req, res, next) => {
    try {
      const { clientId, mutationId } = getMeta(req);
      const { task, affectedTasks } = db.createTask(req.body ?? {});
      sse.broadcast({
        type: "task_created",
        seq: sse.nextSeq(),
        clientId,
        mutationId,
        task,
        affectedTasks,
      });
      res.status(201).json({ task, affectedTasks });
    } catch (err) {
      next(err);
    }
  });

  app.patch("/api/tasks/:id", maybeSimulateFailure, (req, res, next) => {
    try {
      const { clientId, mutationId } = getMeta(req);
      const taskId = String(req.params.id);
      const result = db.updateTask(taskId, req.body ?? {});
      if (!result) {
        res.status(404).json({ error: `Task '${taskId}' not found` });
        return;
      }
      sse.broadcast({
        type: "task_updated",
        seq: sse.nextSeq(),
        clientId,
        mutationId,
        task: result.task,
        affectedTasks: result.affectedTasks,
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.delete("/api/tasks/:id", maybeSimulateFailure, (req, res, next) => {
    try {
      const { clientId, mutationId } = getMeta(req);
      const taskId = String(req.params.id);
      const result = db.deleteTask(taskId);
      if (!result) {
        res.status(404).json({ error: `Task '${taskId}' not found` });
        return;
      }
      sse.broadcast({
        type: "task_deleted",
        seq: sse.nextSeq(),
        clientId,
        mutationId,
        id: result.deleted.id,
        status: result.deleted.status,
        affectedTasks: result.affectedTasks,
      });
      res.json({
        deletedId: result.deleted.id,
        status: result.deleted.status,
        affectedTasks: result.affectedTasks,
      });
    } catch (err) {
      next(err);
    }
  });

  if (fs.existsSync(publicDir)) {
    app.use(
      "/assets",
      express.static(path.join(publicDir, "assets"), {
        maxAge: "365d",
        immutable: true,
      })
    );
    app.use(
      express.static(publicDir, {
        setHeaders: (res, filePath) => {
          if (filePath.endsWith(".html")) {
            res.setHeader("Cache-Control", "no-cache");
          }
        },
      })
    );
    app.get("*", (req, res, next) => {
      if (req.path.startsWith("/api/")) return next();
      const indexHtml = path.join(publicDir, "index.html");
      if (fs.existsSync(indexHtml)) {
        res.setHeader("Cache-Control", "no-cache");
        res.sendFile(indexHtml);
        return;
      }
      next();
    });
  }

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ValidationError) {
      res.status(400).json({ error: err.message });
      return;
    }
    console.error("Unhandled backend error:", err);
    res.status(500).json({ error: "Internal server error" });
  });

  return { app, db, sse };
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntrypoint) {
  const port = Number.parseInt(process.env.PORT || "3001", 10);
  createKanbanApp()
    .then(({ app, db, sse }) => {
      const server = app.listen(port, () => {
        console.log(`KanFlow API + SSE server listening on http://localhost:${port}`);
      });

      const shutdown = () => {
        sse.close();
        db.close();
        server.close(() => process.exit(0));
      };
      process.on("SIGINT", shutdown);
      process.on("SIGTERM", shutdown);
    })
    .catch((err) => {
      console.error("Failed to start server:", err);
      process.exit(1);
    });
}

import type {
  BoardEvent,
  ColumnStatus,
  CreateTaskPayload,
  Task,
  UpdateTaskPayload,
} from "./types";

function resolveApiBase(): string {
  const fromEnv = (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_API_BASE;
  if (fromEnv && fromEnv.trim()) {
    return fromEnv.trim().replace(/\/+$/, "");
  }
  if (typeof window !== "undefined") {
    const params = new URLSearchParams(window.location.search);
    const fromQuery = params.get("api");
    if (fromQuery && fromQuery.trim()) {
      const cleaned = fromQuery.trim().replace(/\/+$/, "");
      try {
        localStorage.setItem("kanflow_api_base", cleaned);
      } catch {
        // ignore storage restrictions
      }
      return cleaned;
    }
    try {
      const fromStorage = localStorage.getItem("kanflow_api_base");
      if (fromStorage && fromStorage.trim()) {
        return fromStorage.trim().replace(/\/+$/, "");
      }
    } catch {
      // ignore
    }
  }
  return "";
}

export const API_BASE = resolveApiBase();

export function apiUrl(path: string): string {
  return `${API_BASE}${path}`;
}

async function parseJsonOrThrow<T>(res: Response): Promise<T> {
  let body: Record<string, unknown> | null = null;
  try {
    body = (await res.json()) as Record<string, unknown>;
  } catch {
    body = null;
  }
  if (!res.ok) {
    const msg =
      body && typeof body.error === "string"
        ? body.error
        : `Request failed with status ${res.status}`;
    throw new Error(msg);
  }
  return body as T;
}

export async function fetchBoard(): Promise<{ columns: ColumnStatus[]; tasks: Task[] }> {
  const res = await fetch(apiUrl("/api/board"));
  return parseJsonOrThrow<{ columns: ColumnStatus[]; tasks: Task[] }>(res);
}

export async function createTaskApi(
  payload: CreateTaskPayload,
  opts: { clientId: string; mutationId: string; simulateFailure: boolean }
): Promise<{ task: Task; affectedTasks: Task[] }> {
  const res = await fetch(apiUrl("/api/tasks"), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Client-Id": opts.clientId,
      "X-Mutation-Id": opts.mutationId,
      ...(opts.simulateFailure ? { "X-Simulate-Failure": "true" } : {}),
    },
    body: JSON.stringify(payload),
  });
  return parseJsonOrThrow<{ task: Task; affectedTasks: Task[] }>(res);
}

export async function updateTaskApi(
  id: string,
  payload: UpdateTaskPayload,
  opts: { clientId: string; mutationId: string; simulateFailure: boolean }
): Promise<{ task: Task; affectedTasks: Task[] }> {
  const res = await fetch(apiUrl(`/api/tasks/${encodeURIComponent(id)}`), {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      "X-Client-Id": opts.clientId,
      "X-Mutation-Id": opts.mutationId,
      ...(opts.simulateFailure ? { "X-Simulate-Failure": "true" } : {}),
    },
    body: JSON.stringify(payload),
  });
  return parseJsonOrThrow<{ task: Task; affectedTasks: Task[] }>(res);
}

export async function deleteTaskApi(
  id: string,
  opts: { clientId: string; mutationId: string; simulateFailure: boolean }
): Promise<{ deletedId: string; status: ColumnStatus; affectedTasks: Task[] }> {
  const res = await fetch(apiUrl(`/api/tasks/${encodeURIComponent(id)}`), {
    method: "DELETE",
    headers: {
      "X-Client-Id": opts.clientId,
      "X-Mutation-Id": opts.mutationId,
      ...(opts.simulateFailure ? { "X-Simulate-Failure": "true" } : {}),
    },
  });
  return parseJsonOrThrow<{ deletedId: string; status: ColumnStatus; affectedTasks: Task[] }>(res);
}

export function subscribeBoardEvents(
  clientId: string,
  handlers: {
    onOpen: (meta?: { seq?: number; clientCount?: number }) => void;
    onPresence: (clientCount: number) => void;
    onError: () => void;
    onEvent: (event: BoardEvent) => void;
  }
): () => void {
  const url = apiUrl(`/api/events?clientId=${encodeURIComponent(clientId)}`);
  const es = new EventSource(url);

  es.addEventListener("connected", (e: MessageEvent) => {
    try {
      const data = JSON.parse(e.data) as { seq?: number; clientCount?: number };
      handlers.onOpen({ seq: data.seq, clientCount: data.clientCount });
    } catch {
      handlers.onOpen();
    }
  });

  es.addEventListener("presence", (e: MessageEvent) => {
    try {
      const data = JSON.parse(e.data) as { clientCount?: number };
      if (typeof data.clientCount === "number") {
        handlers.onPresence(data.clientCount);
      }
    } catch {
      // ignore malformed presence frame
    }
  });

  es.onopen = () => {
    handlers.onOpen();
  };

  es.onerror = () => {
    handlers.onError();
  };

  const handleParsed = (e: MessageEvent) => {
    try {
      const parsed = JSON.parse(e.data) as BoardEvent;
      handlers.onEvent(parsed);
    } catch {
      // ignore malformed frames
    }
  };

  es.addEventListener("task_created", handleParsed);
  es.addEventListener("task_updated", handleParsed);
  es.addEventListener("task_deleted", handleParsed);

  return () => {
    es.close();
  };
}

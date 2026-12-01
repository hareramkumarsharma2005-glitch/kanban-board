import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  createTaskApi,
  deleteTaskApi,
  fetchBoard,
  subscribeBoardEvents,
  updateTaskApi,
} from "../api";
import {
  BOARD_COLUMNS,
  type BoardEvent,
  type BoardFilters,
  type ColumnStatus,
  type CreateTaskPayload,
  type Priority,
  type Task,
  type ToastMessage,
  type UpdateTaskPayload,
} from "../types";

const PRIORITIES = new Set<string>(["low", "medium", "high"]);

function readFiltersFromUrl(): BoardFilters {
  if (typeof window === "undefined") {
    return { q: "", priority: "all", assignee: "all" };
  }
  const params = new URLSearchParams(window.location.search);
  const q = params.get("q") ?? "";
  const rawPriority = params.get("priority") ?? "all";
  const priority: "all" | Priority = PRIORITIES.has(rawPriority)
    ? (rawPriority as Priority)
    : "all";
  const assignee = params.get("assignee") || "all";
  return { q, priority, assignee };
}

function writeFiltersToUrl(filters: BoardFilters): void {
  if (typeof window === "undefined") return;
  const params = new URLSearchParams(window.location.search);
  if (filters.q.trim()) params.set("q", filters.q);
  else params.delete("q");

  if (filters.priority !== "all") params.set("priority", filters.priority);
  else params.delete("priority");

  if (filters.assignee !== "all") params.set("assignee", filters.assignee);
  else params.delete("assignee");

  const qs = params.toString();
  const nextUrl = window.location.pathname + (qs ? `?${qs}` : "") + window.location.hash;
  window.history.replaceState(null, "", nextUrl);
}

export function sortTasksForBoard(tasks: Task[]): Task[] {
  const colRank = new Map<string, number>(BOARD_COLUMNS.map((c, i) => [c, i]));
  return [...tasks].sort((a, b) => {
    const ca = colRank.get(a.status) ?? 99;
    const cb = colRank.get(b.status) ?? 99;
    if (ca !== cb) return ca - cb;
    if (a.position !== b.position) return a.position - b.position;
    return b.updatedAt.localeCompare(a.updatedAt);
  });
}

function mergeAffectedTasks(prev: Task[], affected: Task[]): Task[] {
  if (affected.length === 0) return prev;
  const map = new Map<string, Task>(prev.map((t) => [t.id, t]));
  for (const t of affected) {
    map.set(t.id, t);
  }
  return sortTasksForBoard(Array.from(map.values()));
}

function computeOptimisticMove(
  tasks: Task[],
  taskId: string,
  targetStatus: ColumnStatus,
  targetPosition: number
): Task[] {
  const moving = tasks.find((t) => t.id === taskId);
  if (!moving) return tasks;

  const now = new Date().toISOString();
  const sourceStatus = moving.status;
  const updatedMoving: Task = {
    ...moving,
    status: targetStatus,
    position: targetPosition,
    updatedAt: now,
  };

  if (sourceStatus === targetStatus) {
    const colTasks = tasks
      .filter((t) => t.status === targetStatus && t.id !== taskId)
      .sort((a, b) => a.position - b.position);
    const clamped = Math.max(0, Math.min(targetPosition, colTasks.length));
    colTasks.splice(clamped, 0, updatedMoving);
    const reindexed = colTasks.map((t, idx) => ({ ...t, position: idx }));
    const others = tasks.filter((t) => t.status !== targetStatus);
    return sortTasksForBoard([...others, ...reindexed]);
  }

  const oldColTasks = tasks
    .filter((t) => t.status === sourceStatus && t.id !== taskId)
    .sort((a, b) => a.position - b.position)
    .map((t, idx) => ({ ...t, position: idx }));

  const newColTasks = tasks
    .filter((t) => t.status === targetStatus && t.id !== taskId)
    .sort((a, b) => a.position - b.position);
  const clamped = Math.max(0, Math.min(targetPosition, newColTasks.length));
  newColTasks.splice(clamped, 0, updatedMoving);
  const reindexedNew = newColTasks.map((t, idx) => ({ ...t, position: idx }));

  const untouched = tasks.filter(
    (t) => t.status !== sourceStatus && t.status !== targetStatus
  );
  return sortTasksForBoard([...untouched, ...oldColTasks, ...reindexedNew]);
}

export function useBoardSync() {
  const clientIdRef = useRef<string>(
    typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID()
      : `client-${Math.random().toString(36).slice(2)}`
  );

  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sseStatus, setSseStatus] = useState<"connecting" | "connected" | "reconnecting">(
    "connecting"
  );
  const [onlineCount, setOnlineCount] = useState<number>(1);
  const [simulateFailure, setSimulateFailure] = useState(false);
  const [filters, setFilters] = useState<BoardFilters>(() => readFiltersFromUrl());
  const [pendingTaskIds, setPendingTaskIds] = useState<Set<string>>(new Set());
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [remoteConflictTask, setRemoteConflictTask] = useState<Task | null>(null);

  // Refs for conflict-safe SSE processing
  const tasksRef = useRef<Task[]>([]);
  tasksRef.current = tasks;

  const pendingMutationsByTaskRef = useRef<Map<string, Set<string>>>(new Map());
  const seenMutationIdsRef = useRef<Set<string>>(new Set());
  const lastAppliedSeqRef = useRef<number>(0);
  const wasDisconnectedRef = useRef<boolean>(false);
  const activeDragTaskIdRef = useRef<string | null>(null);
  const editingStateRef = useRef<{ taskId: string | null; isDirty: boolean }>({
    taskId: null,
    isDirty: false,
  });
  const bufferedEventsRef = useRef<BoardEvent[]>([]);

  const trackMutationId = useCallback((mutationId: string) => {
    const seen = seenMutationIdsRef.current;
    if (seen.size > 400) {
      seen.clear();
    }
    seen.add(mutationId);
  }, []);

  const pushToast = useCallback((kind: ToastMessage["kind"], text: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev, { id, kind, text }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  const addPendingLock = useCallback((taskId: string, mutationId: string) => {
    const map = pendingMutationsByTaskRef.current;
    if (!map.has(taskId)) map.set(taskId, new Set());
    map.get(taskId)!.add(mutationId);
    setPendingTaskIds(new Set(map.keys()));
  }, []);

  const releasePendingLock = useCallback((taskId: string, mutationId: string) => {
    const map = pendingMutationsByTaskRef.current;
    const set = map.get(taskId);
    if (set) {
      set.delete(mutationId);
      if (set.size === 0) map.delete(taskId);
    }
    setPendingTaskIds(new Set(map.keys()));
  }, []);

  const applySseEvent = useCallback(
    (ev: BoardEvent, allowBuffer = true) => {
      if (ev.seq <= lastAppliedSeqRef.current) return;

      // Ignore echo of our own client mutation if already reconciled
      if (ev.mutationId && seenMutationIdsRef.current.has(ev.mutationId)) {
        lastAppliedSeqRef.current = ev.seq;
        return;
      }

      const targetId = ev.type === "task_deleted" ? ev.id : ev.task.id;

      // 1. Protect active drag-and-drop gesture or in-flight local optimistic lock
      const isTaskLocked = pendingMutationsByTaskRef.current.has(targetId);
      const isDraggingAny = activeDragTaskIdRef.current !== null;
      if (allowBuffer && (isTaskLocked || isDraggingAny)) {
        bufferedEventsRef.current.push(ev);
        return;
      }

      lastAppliedSeqRef.current = ev.seq;

      if (ev.type === "task_created") {
        setTasks((prev) => {
          const filtered = prev.filter((t) => t.id !== ev.task.id);
          return mergeAffectedTasks([...filtered, ev.task], ev.affectedTasks);
        });
        if (ev.clientId !== clientIdRef.current) {
          pushToast("info", `Collaborator added "${ev.task.title}"`);
        }
        return;
      }

      if (ev.type === "task_updated") {
        // 2. Protect active unsaved draft in detail drawer
        const editing = editingStateRef.current;
        if (
          editing.taskId === ev.task.id &&
          editing.isDirty &&
          ev.clientId !== clientIdRef.current
        ) {
          setRemoteConflictTask(ev.task);
          // Apply affected sibling positions without clobbering the edited task's fields
          setTasks((prev) =>
            mergeAffectedTasks(
              prev,
              ev.affectedTasks.filter((t) => t.id !== ev.task.id)
            )
          );
          pushToast("info", `"${ev.task.title}" was updated remotely — review inside drawer`);
          return;
        }

        setTasks((prev) => mergeAffectedTasks(prev, ev.affectedTasks));
        if (ev.clientId !== clientIdRef.current) {
          pushToast("info", `Collaborator updated "${ev.task.title}"`);
        }
        return;
      }

      if (ev.type === "task_deleted") {
        const editing = editingStateRef.current;
        if (editing.taskId === ev.id) {
          pushToast("error", "This task was deleted by another user.");
        } else if (ev.clientId !== clientIdRef.current) {
          pushToast("info", "A collaborator deleted a task");
        }
        setTasks((prev) =>
          mergeAffectedTasks(
            prev.filter((t) => t.id !== ev.id),
            ev.affectedTasks
          )
        );
      }
    },
    [pushToast]
  );

  const flushBufferedEvents = useCallback(() => {
    if (activeDragTaskIdRef.current !== null) return;
    if (bufferedEventsRef.current.length === 0) return;

    const remaining: BoardEvent[] = [];
    const queue = [...bufferedEventsRef.current];
    bufferedEventsRef.current = [];
    for (const ev of queue) {
      const targetId = ev.type === "task_deleted" ? ev.id : ev.task.id;
      if (pendingMutationsByTaskRef.current.has(targetId)) {
        remaining.push(ev);
      } else {
        applySseEvent(ev, false);
      }
    }
    if (remaining.length > 0) {
      bufferedEventsRef.current.unshift(...remaining);
    }
  }, [applySseEvent]);

  const loadBoard = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await fetchBoard();
      setTasks(sortTasksForBoard(data.tasks));
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to load board";
      setLoadError(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadBoard();
  }, [loadBoard]);

  useEffect(() => {
    const unsubscribe = subscribeBoardEvents(clientIdRef.current, {
      onOpen: (meta) => {
        setSseStatus("connected");
        if (typeof meta?.clientCount === "number") {
          setOnlineCount(meta.clientCount);
        }
        // Reset sequence baseline if server restarted or reconnected, and reconcile state cleanly
        if (typeof meta?.seq === "number") {
          const serverRestarted = meta.seq < lastAppliedSeqRef.current;
          lastAppliedSeqRef.current = meta.seq;
          if (wasDisconnectedRef.current || serverRestarted) {
            wasDisconnectedRef.current = false;
            fetchBoard()
              .then((data) => {
                if (activeDragTaskIdRef.current !== null) return;
                const editing = editingStateRef.current;
                setTasks((prev) => {
                  const serverSorted = sortTasksForBoard(data.tasks);
                  if (!editing.taskId || !editing.isDirty) return serverSorted;
                  const localDraftTask = prev.find((t) => t.id === editing.taskId);
                  if (!localDraftTask) return serverSorted;
                  const remoteTarget = serverSorted.find((t) => t.id === editing.taskId);
                  if (remoteTarget && remoteTarget.updatedAt !== localDraftTask.updatedAt) {
                    setRemoteConflictTask(remoteTarget);
                  }
                  return sortTasksForBoard(
                    serverSorted.map((t) => (t.id === editing.taskId ? localDraftTask : t))
                  );
                });
              })
              .catch(() => {
                // ignore background resync failure
              });
          }
        }
      },
      onPresence: (count) => setOnlineCount(count),
      onError: () => {
        wasDisconnectedRef.current = true;
        setSseStatus("reconnecting");
      },
      onEvent: (ev) => applySseEvent(ev, true),
    });
    return unsubscribe;
  }, [applySseEvent]);

  useEffect(() => {
    writeFiltersToUrl(filters);
  }, [filters]);

  useEffect(() => {
    const onPop = () => setFilters(readFiltersFromUrl());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const setActiveDragTask = useCallback(
    (taskId: string | null) => {
      activeDragTaskIdRef.current = taskId;
      if (taskId === null) {
        flushBufferedEvents();
      }
    },
    [flushBufferedEvents]
  );

  const setDrawerEditingState = useCallback((taskId: string | null, isDirty: boolean) => {
    editingStateRef.current = { taskId, isDirty };
    if (!taskId || !isDirty) {
      setRemoteConflictTask(null);
    }
  }, []);

  const createTask = useCallback(
    async (payload: Omit<CreateTaskPayload, "id">) => {
      const id =
        typeof crypto !== "undefined" && crypto.randomUUID
          ? crypto.randomUUID()
          : `task-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const mutationId = `mut-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      trackMutationId(mutationId);

      const snapshot = tasksRef.current;
      const colCount = snapshot.filter((t) => t.status === payload.status).length;
      const optimisticTask: Task = {
        id,
        title: payload.title.trim(),
        description: payload.description.trim(),
        priority: payload.priority,
        assignee: payload.assignee.trim(),
        status: payload.status,
        position: payload.position ?? colCount,
        updatedAt: new Date().toISOString(),
      };

      addPendingLock(id, mutationId);
      setTasks((prev) => sortTasksForBoard([...prev, optimisticTask]));

      try {
        const res = await createTaskApi(
          { ...payload, id },
          { clientId: clientIdRef.current, mutationId, simulateFailure }
        );
        setTasks((prev) => mergeAffectedTasks(prev, res.affectedTasks));
        pushToast("success", `Created "${res.task.title}"`);
      } catch (err) {
        setTasks(snapshot);
        const msg = err instanceof Error ? err.message : "Failed to create task";
        pushToast("error", `Rollback: ${msg}`);
        throw err;
      } finally {
        releasePendingLock(id, mutationId);
        flushBufferedEvents();
      }
    },
    [addPendingLock, flushBufferedEvents, pushToast, releasePendingLock, simulateFailure]
  );

  const moveTask = useCallback(
    async (taskId: string, targetStatus: ColumnStatus, targetPosition: number) => {
      const snapshot = tasksRef.current;
      const existing = snapshot.find((t) => t.id === taskId);
      if (!existing) return;

      if (existing.status === targetStatus && existing.position === targetPosition) {
        return;
      }

      const mutationId = `mut-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      trackMutationId(mutationId);

      const optimisticNext = computeOptimisticMove(
        snapshot,
        taskId,
        targetStatus,
        targetPosition
      );
      const movedOptimistic = optimisticNext.find((t) => t.id === taskId);
      const finalPos = movedOptimistic ? movedOptimistic.position : targetPosition;

      addPendingLock(taskId, mutationId);
      setTasks(optimisticNext);

      try {
        const res = await updateTaskApi(
          taskId,
          { status: targetStatus, position: finalPos },
          { clientId: clientIdRef.current, mutationId, simulateFailure }
        );
        setTasks((prev) => mergeAffectedTasks(prev, res.affectedTasks));
      } catch (err) {
        setTasks(snapshot);
        const msg = err instanceof Error ? err.message : "Failed to move task";
        pushToast("error", `Move rolled back: ${msg}`);
      } finally {
        releasePendingLock(taskId, mutationId);
        flushBufferedEvents();
      }
    },
    [addPendingLock, flushBufferedEvents, pushToast, releasePendingLock, simulateFailure]
  );

  const updateTask = useCallback(
    async (taskId: string, patch: UpdateTaskPayload) => {
      const snapshot = tasksRef.current;
      const existing = snapshot.find((t) => t.id === taskId);
      if (!existing) return;

      const mutationId = `mut-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      trackMutationId(mutationId);

      const optimisticStatus = patch.status ?? existing.status;
      const statusChanged = optimisticStatus !== existing.status;

      let nextBoard: Task[];
      if (statusChanged || patch.position !== undefined) {
        const targetPos =
          patch.position ??
          snapshot.filter((t) => t.status === optimisticStatus && t.id !== taskId).length;
        const moved = computeOptimisticMove(snapshot, taskId, optimisticStatus, targetPos);
        nextBoard = moved.map((t) =>
          t.id === taskId
            ? {
                ...t,
                title: patch.title !== undefined ? patch.title.trim() : t.title,
                description:
                  patch.description !== undefined ? patch.description.trim() : t.description,
                priority: patch.priority ?? t.priority,
                assignee: patch.assignee !== undefined ? patch.assignee.trim() : t.assignee,
                updatedAt: new Date().toISOString(),
              }
            : t
        );
      } else {
        nextBoard = snapshot.map((t) =>
          t.id === taskId
            ? {
                ...t,
                title: patch.title !== undefined ? patch.title.trim() : t.title,
                description:
                  patch.description !== undefined ? patch.description.trim() : t.description,
                priority: patch.priority ?? t.priority,
                assignee: patch.assignee !== undefined ? patch.assignee.trim() : t.assignee,
                updatedAt: new Date().toISOString(),
              }
            : t
        );
      }

      addPendingLock(taskId, mutationId);
      setTasks(nextBoard);
      setRemoteConflictTask(null);

      try {
        const res = await updateTaskApi(taskId, patch, {
          clientId: clientIdRef.current,
          mutationId,
          simulateFailure,
        });
        setTasks((prev) => mergeAffectedTasks(prev, res.affectedTasks));
        pushToast("success", `Saved "${res.task.title}"`);
      } catch (err) {
        setTasks(snapshot);
        const msg = err instanceof Error ? err.message : "Failed to save task";
        pushToast("error", `Edit rolled back: ${msg}`);
        throw err;
      } finally {
        releasePendingLock(taskId, mutationId);
        flushBufferedEvents();
      }
    },
    [addPendingLock, flushBufferedEvents, pushToast, releasePendingLock, simulateFailure]
  );

  const deleteTask = useCallback(
    async (taskId: string) => {
      const snapshot = tasksRef.current;
      const target = snapshot.find((t) => t.id === taskId);
      if (!target) return;

      const mutationId = `mut-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      trackMutationId(mutationId);

      addPendingLock(taskId, mutationId);
      setTasks((prev) => prev.filter((t) => t.id !== taskId));

      try {
        const res = await deleteTaskApi(taskId, {
          clientId: clientIdRef.current,
          mutationId,
          simulateFailure,
        });
        setTasks((prev) => mergeAffectedTasks(prev, res.affectedTasks));
        pushToast("info", `Deleted "${target.title}"`);
      } catch (err) {
        setTasks(snapshot);
        const msg = err instanceof Error ? err.message : "Failed to delete task";
        pushToast("error", `Delete rolled back: ${msg}`);
        throw err;
      } finally {
        releasePendingLock(taskId, mutationId);
        flushBufferedEvents();
      }
    },
    [addPendingLock, flushBufferedEvents, pushToast, releasePendingLock, simulateFailure]
  );

  const applyRemoteConflict = useCallback((task: Task) => {
    setTasks((prev) => mergeAffectedTasks(prev, [task]));
    setRemoteConflictTask(null);
  }, []);

  const assignees = useMemo(() => {
    const names = new Set<string>();
    for (const t of tasks) {
      if (t.assignee.trim()) names.add(t.assignee.trim());
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [tasks]);

  const filteredTasks = useMemo(() => {
    const q = filters.q.trim().toLowerCase();
    return tasks.filter((t) => {
      if (q && !t.title.toLowerCase().includes(q)) return false;
      if (filters.priority !== "all" && t.priority !== filters.priority) return false;
      if (filters.assignee !== "all" && t.assignee !== filters.assignee) return false;
      return true;
    });
  }, [filters, tasks]);

  return {
    tasks,
    filteredTasks,
    assignees,
    loading,
    loadError,
    sseStatus,
    onlineCount,
    simulateFailure,
    setSimulateFailure,
    filters,
    setFilters,
    pendingTaskIds,
    toasts,
    remoteConflictTask,
    applyRemoteConflict,
    dismissRemoteConflict: () => setRemoteConflictTask(null),
    reloadBoard: loadBoard,
    createTask,
    moveTask,
    updateTask,
    deleteTask,
    setActiveDragTask,
    setDrawerEditingState,
  };
}

export const BOARD_COLUMNS = ["Backlog", "Todo", "In Progress", "Done"] as const;

export type ColumnStatus = (typeof BOARD_COLUMNS)[number];
export type Priority = "low" | "medium" | "high";

export type Task = {
  id: string;
  title: string;
  description: string;
  priority: Priority;
  assignee: string;
  status: ColumnStatus;
  position: number;
  updatedAt: string;
};

export type BoardFilters = {
  q: string;
  priority: "all" | Priority;
  assignee: string;
};

export type CreateTaskPayload = {
  id?: string;
  title: string;
  description: string;
  priority: Priority;
  assignee: string;
  status: ColumnStatus;
  position?: number;
};

export type UpdateTaskPayload = {
  title?: string;
  description?: string;
  priority?: Priority;
  assignee?: string;
  status?: ColumnStatus;
  position?: number;
};

export type BoardEvent =
  | {
      type: "task_created";
      seq: number;
      clientId: string | null;
      mutationId: string | null;
      task: Task;
      affectedTasks: Task[];
    }
  | {
      type: "task_updated";
      seq: number;
      clientId: string | null;
      mutationId: string | null;
      task: Task;
      affectedTasks: Task[];
    }
  | {
      type: "task_deleted";
      seq: number;
      clientId: string | null;
      mutationId: string | null;
      id: string;
      status: ColumnStatus;
      affectedTasks: Task[];
    };

export type ToastMessage = {
  id: string;
  kind: "success" | "error" | "info";
  text: string;
};

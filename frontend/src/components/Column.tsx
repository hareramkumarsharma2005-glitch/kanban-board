import type { DragEvent } from "react";
import type { ColumnStatus, Task } from "../types";
import { TaskCard } from "./TaskCard";

export type DropTarget = {
  status: ColumnStatus;
  index: number;
  hoverTaskId: string | null;
  edge: "above" | "below" | null;
};

type Props = {
  status: ColumnStatus;
  tasks: Task[];
  totalInColumn: number;
  pendingTaskIds: Set<string>;
  draggingTaskId: string | null;
  dropTarget: DropTarget | null;
  onSelectTask: (task: Task) => void;
  onQuickMove: (taskId: string, targetStatus: ColumnStatus, targetPosition: number) => void;
  onAddTask: (status: ColumnStatus) => void;
  onDragStart: (e: DragEvent<HTMLDivElement>, task: Task) => void;
  onDragEnd: () => void;
  onDragOverColumn: (e: DragEvent<HTMLElement>, status: ColumnStatus) => void;
  onDragOverCard: (e: DragEvent<HTMLDivElement>, task: Task) => void;
  onDropColumn: (e: DragEvent<HTMLElement>, status: ColumnStatus) => void;
};

const DOT_CLASS: Record<ColumnStatus, string> = {
  Backlog: "dot-backlog",
  Todo: "dot-todo",
  "In Progress": "dot-progress",
  Done: "dot-done",
};

export function Column({
  status,
  tasks,
  totalInColumn,
  pendingTaskIds,
  draggingTaskId,
  dropTarget,
  onSelectTask,
  onQuickMove,
  onAddTask,
  onDragStart,
  onDragEnd,
  onDragOverColumn,
  onDragOverCard,
  onDropColumn,
}: Props) {
  const isColDropActive = dropTarget?.status === status;
  const showEndPlaceholder =
    isColDropActive && dropTarget.hoverTaskId === null && draggingTaskId !== null;

  return (
    <section
      className={`column ${isColDropActive ? "column-drag-over" : ""}`}
      aria-label={`${status} column`}
      onDragOver={(e) => onDragOverColumn(e, status)}
      onDrop={(e) => onDropColumn(e, status)}
    >
      <div className="column-header">
        <div className="column-title-group">
          <span className={`column-dot ${DOT_CLASS[status]}`} />
          <h2>{status}</h2>
          <span className="column-count">
            {tasks.length === totalInColumn
              ? tasks.length
              : `${tasks.length}/${totalInColumn}`}
          </span>
        </div>
        <button
          type="button"
          className="col-add-icon"
          title={`Add task to ${status}`}
          aria-label={`Add task to ${status}`}
          onClick={() => onAddTask(status)}
        >
          +
        </button>
      </div>

      <div className="column-list">
        {tasks.length === 0 && !showEndPlaceholder ? (
          <div className="column-empty">
            {totalInColumn === 0 ? "Drop a task here or add one" : "No matching tasks"}
          </div>
        ) : (
          tasks.map((task, idx) => {
            const indicator =
              dropTarget?.status === status && dropTarget.hoverTaskId === task.id
                ? dropTarget.edge
                : null;
            return (
              <TaskCard
                key={task.id}
                task={task}
                colIndex={idx}
                colLength={tasks.length}
                isPending={pendingTaskIds.has(task.id)}
                isDragging={draggingTaskId === task.id}
                dropIndicator={indicator}
                onSelect={onSelectTask}
                onQuickMove={onQuickMove}
                onDragStart={onDragStart}
                onDragEnd={onDragEnd}
                onDragOverCard={onDragOverCard}
              />
            );
          })
        )}

        {showEndPlaceholder && <div className="drop-placeholder">Drop here</div>}
      </div>

      <button
        type="button"
        className="column-footer-add"
        onClick={() => onAddTask(status)}
      >
        + Add task to {status}
      </button>
    </section>
  );
}

import { memo, type DragEvent } from "react";
import { BOARD_COLUMNS, type ColumnStatus, type Task } from "../types";

type Props = {
  task: Task;
  colIndex: number;
  colLength: number;
  isPending: boolean;
  isDragging: boolean;
  dropIndicator: "above" | "below" | null;
  onSelect: (task: Task) => void;
  onQuickMove: (taskId: string, targetStatus: ColumnStatus, targetPosition: number) => void;
  onDragStart: (e: DragEvent<HTMLDivElement>, task: Task) => void;
  onDragEnd: () => void;
  onDragOverCard: (e: DragEvent<HTMLDivElement>, task: Task) => void;
};

function initials(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return "?";
  return trimmed
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

function formatUpdated(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export const TaskCard = memo(function TaskCard({
  task,
  colIndex,
  colLength,
  isPending,
  isDragging,
  dropIndicator,
  onSelect,
  onQuickMove,
  onDragStart,
  onDragEnd,
  onDragOverCard,
}: Props) {
  const statusIdx = BOARD_COLUMNS.indexOf(task.status);
  const prevStatus = statusIdx > 0 ? BOARD_COLUMNS[statusIdx - 1] : null;
  const nextStatus =
    statusIdx >= 0 && statusIdx < BOARD_COLUMNS.length - 1 ? BOARD_COLUMNS[statusIdx + 1] : null;

  return (
    <div
      className={`task-card priority-border-${task.priority} ${isDragging ? "is-dragging" : ""} ${
        isPending ? "is-pending" : ""
      } ${dropIndicator === "above" ? "drop-above" : ""} ${
        dropIndicator === "below" ? "drop-below" : ""
      }`}
      draggable
      onDragStart={(e) => onDragStart(e, task)}
      onDragEnd={onDragEnd}
      onDragOver={(e) => onDragOverCard(e, task)}
      onClick={() => onSelect(task)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect(task);
        }
      }}
    >
      <div className="task-card-top">
        <span className={`priority-badge priority-${task.priority}`}>{task.priority}</span>
        {isPending ? (
          <span className="sync-tag">Syncing...</span>
        ) : (
          <span className="updated-tag">
            #{task.position + 1} · {formatUpdated(task.updatedAt)}
          </span>
        )}
      </div>

      <h3 className="task-title">{task.title}</h3>
      {task.description && <p className="task-desc">{task.description}</p>}

      <div className="task-footer">
        <div className="assignee-chip">
          <span className="avatar">{initials(task.assignee)}</span>
          <span>{task.assignee || "Unassigned"}</span>
        </div>

        <div className="quick-actions" onClick={(e) => e.stopPropagation()}>
          {prevStatus && (
            <button
              type="button"
              className="qa-btn"
              title={`Move to ${prevStatus}`}
              aria-label={`Move to ${prevStatus}`}
              onClick={() => onQuickMove(task.id, prevStatus, 999)}
            >
              ←
            </button>
          )}
          {colIndex > 0 && (
            <button
              type="button"
              className="qa-btn"
              title="Move up"
              aria-label="Move up"
              onClick={() => onQuickMove(task.id, task.status, task.position - 1)}
            >
              ↑
            </button>
          )}
          {colIndex < colLength - 1 && (
            <button
              type="button"
              className="qa-btn"
              title="Move down"
              aria-label="Move down"
              onClick={() => onQuickMove(task.id, task.status, task.position + 1)}
            >
              ↓
            </button>
          )}
          {nextStatus && (
            <button
              type="button"
              className="qa-btn"
              title={`Move to ${nextStatus}`}
              aria-label={`Move to ${nextStatus}`}
              onClick={() => onQuickMove(task.id, nextStatus, 999)}
            >
              →
            </button>
          )}
        </div>
      </div>
    </div>
  );
});

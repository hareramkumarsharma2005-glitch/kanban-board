import type { DragEvent } from "react";
import type { Task } from "../types";

type Props = {
  task: Task;
  isPending: boolean;
  isDragging: boolean;
  dropIndicator: "above" | "below" | null;
  onSelect: (task: Task) => void;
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

export function TaskCard({
  task,
  isPending,
  isDragging,
  dropIndicator,
  onSelect,
  onDragStart,
  onDragEnd,
  onDragOverCard,
}: Props) {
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
        <span className={`priority-badge priority-${task.priority}`}>
          {task.priority}
        </span>
        {isPending ? (
          <span className="sync-tag">Syncing...</span>
        ) : (
          <span className="updated-tag">#{task.position + 1} · {formatUpdated(task.updatedAt)}</span>
        )}
      </div>

      <h3 className="task-title">{task.title}</h3>
      {task.description && <p className="task-desc">{task.description}</p>}

      <div className="task-footer">
        <div className="assignee-chip">
          <span className="avatar">{initials(task.assignee)}</span>
          <span>{task.assignee || "Unassigned"}</span>
        </div>
        <span className="open-hint">Open →</span>
      </div>
    </div>
  );
}

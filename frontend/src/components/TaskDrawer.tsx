import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  BOARD_COLUMNS,
  type ColumnStatus,
  type Priority,
  type Task,
  type UpdateTaskPayload,
} from "../types";

type Props = {
  task: Task | null;
  remoteConflictTask: Task | null;
  isPending: boolean;
  onClose: () => void;
  onSave: (taskId: string, patch: UpdateTaskPayload) => Promise<void>;
  onDelete: (taskId: string) => Promise<void>;
  onApplyRemote: (task: Task) => void;
  onDismissRemote: () => void;
  onEditingStateChange: (taskId: string | null, isDirty: boolean) => void;
};

export function TaskDrawer({
  task,
  remoteConflictTask,
  isPending,
  onClose,
  onSave,
  onDelete,
  onApplyRemote,
  onDismissRemote,
  onEditingStateChange,
}: Props) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState<Priority>("medium");
  const [assignee, setAssignee] = useState("");
  const [status, setStatus] = useState<ColumnStatus>("Todo");
  const [saving, setSaving] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const prevTaskIdRef = useRef<string | null>(null);

  const isDirty = Boolean(
    task &&
      (title !== task.title ||
        description !== task.description ||
        priority !== task.priority ||
        assignee !== task.assignee ||
        status !== task.status)
  );

  useEffect(() => {
    if (!task) {
      prevTaskIdRef.current = null;
      setSubmitError(null);
      return;
    }
    const isNewTaskOpened = prevTaskIdRef.current !== task.id;
    // Sync form values when opening a task or when remote non-conflicting updates arrive while clean
    if (isNewTaskOpened || !isDirty) {
      prevTaskIdRef.current = task.id;
      setTitle(task.title);
      setDescription(task.description);
      setPriority(task.priority);
      setAssignee(task.assignee);
      setStatus(task.status);
      if (isNewTaskOpened) setSubmitError(null);
    }
  }, [task?.id, task?.updatedAt]);

  useEffect(() => {
    onEditingStateChange(task?.id ?? null, isDirty);
    return () => onEditingStateChange(null, false);
  }, [task?.id, isDirty, onEditingStateChange]);

  useEffect(() => {
    if (!task) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [task, onClose]);

  if (!task) return null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!task || !title.trim()) return;
    setSaving(true);
    setSubmitError(null);
    try {
      await onSave(task.id, {
        title: title.trim(),
        description: description.trim(),
        priority,
        assignee: assignee.trim(),
        status,
      });
      onClose();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Failed to save task");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!task) return;
    setSaving(true);
    setSubmitError(null);
    try {
      await onDelete(task.id);
      onClose();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Failed to delete task");
    } finally {
      setSaving(false);
    }
  }

  function handleLoadRemote() {
    if (!remoteConflictTask) return;
    setTitle(remoteConflictTask.title);
    setDescription(remoteConflictTask.description);
    setPriority(remoteConflictTask.priority);
    setAssignee(remoteConflictTask.assignee);
    setStatus(remoteConflictTask.status);
    setSubmitError(null);
    onApplyRemote(remoteConflictTask);
  }

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside
        className="drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="drawer-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="drawer-header">
          <div>
            <span className="drawer-id">TASK · {task.id.slice(0, 8)}</span>
            <h2 id="drawer-title">Task Details</h2>
          </div>
          <button
            type="button"
            className="icon-close"
            onClick={onClose}
            aria-label="Close drawer"
          >
            ✕
          </button>
        </div>

        {remoteConflictTask && (
          <div className="conflict-banner" role="alert">
            <div>
              <strong>Collaborator update detected</strong>
              <p>
                Another user saved changes while you were editing. Your local draft was preserved.
              </p>
            </div>
            <div className="conflict-actions">
              <button type="button" className="btn btn-sm btn-primary" onClick={handleLoadRemote}>
                Apply remote changes
              </button>
              <button type="button" className="btn btn-sm btn-ghost" onClick={onDismissRemote}>
                Keep my draft
              </button>
            </div>
          </div>
        )}

        {submitError && (
          <div className="form-error" role="alert">
            <strong>Save failed (rolled back):</strong> {submitError}
          </div>
        )}

        <form className="drawer-form" onSubmit={handleSubmit}>
          <label className="field">
            <span>Title</span>
            <input
              type="text"
              required
              maxLength={200}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>

          <label className="field">
            <span>Description</span>
            <textarea
              rows={4}
              maxLength={5000}
              placeholder="Add task details, context, or acceptance notes..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>

          <div className="field-row">
            <label className="field">
              <span>Status</span>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as ColumnStatus)}
              >
                {BOARD_COLUMNS.map((col) => (
                  <option key={col} value={col}>
                    {col}
                  </option>
                ))}
              </select>
            </label>

            <label className="field">
              <span>Priority</span>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as Priority)}
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
              </select>
            </label>
          </div>

          <label className="field">
            <span>Assignee</span>
            <input
              type="text"
              maxLength={80}
              placeholder="e.g. Hareram"
              value={assignee}
              onChange={(e) => setAssignee(e.target.value)}
            />
          </label>

          <div className="drawer-meta">
            <span>Position in column: #{task.position + 1}</span>
            <span>Updated: {new Date(task.updatedAt).toLocaleString()}</span>
          </div>

          <div className="drawer-footer">
            <button
              type="button"
              className="btn btn-danger"
              disabled={saving || isPending}
              onClick={handleDelete}
            >
              Delete Task
            </button>
            <div className="drawer-footer-right">
              <button type="button" className="btn btn-ghost" onClick={onClose}>
                Cancel
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={saving || !title.trim()}
              >
                {saving ? "Saving..." : "Save Changes"}
              </button>
            </div>
          </div>
        </form>
      </aside>
    </div>
  );
}

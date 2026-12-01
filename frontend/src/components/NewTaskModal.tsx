import { useEffect, useState, type FormEvent } from "react";
import {
  BOARD_COLUMNS,
  type ColumnStatus,
  type CreateTaskPayload,
  type Priority,
} from "../types";

type Props = {
  open: boolean;
  defaultStatus: ColumnStatus;
  onClose: () => void;
  onCreate: (payload: Omit<CreateTaskPayload, "id">) => Promise<void>;
};

export function NewTaskModal({ open, defaultStatus, onClose, onCreate }: Props) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState<Priority>("medium");
  const [assignee, setAssignee] = useState("");
  const [status, setStatus] = useState<ColumnStatus>(defaultStatus);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setStatus(defaultStatus);
      setTitle("");
      setDescription("");
      setPriority("medium");
      setAssignee("");
      setSubmitError(null);
    }
  }, [open, defaultStatus]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      await onCreate({
        title: title.trim(),
        description: description.trim(),
        priority,
        assignee: assignee.trim() || "Unassigned",
        status,
      });
      onClose();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Failed to create task");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="new-task-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h2 id="new-task-title">Create New Task</h2>
          <button type="button" className="icon-close" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        {submitError && (
          <div className="form-error" role="alert" style={{ marginTop: "12px" }}>
            <strong>Create rolled back:</strong> {submitError}
          </div>
        )}

        <form className="drawer-form" onSubmit={handleSubmit} style={{ marginTop: "12px" }}>
          <label className="field">
            <span>Title *</span>
            <input
              type="text"
              autoFocus
              required
              maxLength={200}
              placeholder="e.g. Add optimistic rollback test"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>

          <label className="field">
            <span>Description</span>
            <textarea
              rows={3}
              maxLength={5000}
              placeholder="Describe what needs to be done..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>

          <div className="field-row">
            <label className="field">
              <span>Column</span>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as ColumnStatus)}
              >
                {BOARD_COLUMNS.map((c) => (
                  <option key={c} value={c}>
                    {c}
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

          <div className="drawer-footer-right" style={{ marginTop: "8px" }}>
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={submitting || !title.trim()}>
              {submitting ? "Creating..." : "Create Task"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

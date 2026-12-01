import type { ColumnStatus } from "../types";

type Props = {
  sseStatus: "connecting" | "connected" | "reconnecting";
  simulateFailure: boolean;
  onToggleSimulateFailure: (next: boolean) => void;
  onOpenNewTask: (status?: ColumnStatus) => void;
};

export function Header({
  sseStatus,
  simulateFailure,
  onToggleSimulateFailure,
  onOpenNewTask,
}: Props) {
  const statusLabel =
    sseStatus === "connected"
      ? "Live SSE Sync"
      : sseStatus === "reconnecting"
        ? "Reconnecting..."
        : "Connecting SSE...";

  return (
    <header className="topbar">
      <div className="brand">
        <div className="brand-mark">K</div>
        <div>
          <span className="brand-title">KanFlow</span>
          <span className="brand-sub">Collaborative Board · Node + SQLite + SSE</span>
        </div>
      </div>

      <div className="topbar-actions">
        <span className={`sse-pill sse-${sseStatus}`} title="Server-Sent Events real-time stream">
          <span className="sse-dot" />
          {statusLabel}
        </span>

        <label
          className={`fail-toggle ${simulateFailure ? "active" : ""}`}
          title="Force API mutations to return HTTP 503 to verify optimistic UI rollback"
        >
          <input
            type="checkbox"
            checked={simulateFailure}
            onChange={(e) => onToggleSimulateFailure(e.target.checked)}
          />
          <span>Simulate API Failure</span>
        </label>

        <button className="btn btn-primary" type="button" onClick={() => onOpenNewTask("Todo")}>
          + New Task
        </button>
      </div>
    </header>
  );
}

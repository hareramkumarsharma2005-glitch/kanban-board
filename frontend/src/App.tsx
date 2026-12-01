import { useEffect, useRef, useState } from "react";
import { Board } from "./components/Board";
import { FilterBar } from "./components/FilterBar";
import { Header } from "./components/Header";
import { NewTaskModal } from "./components/NewTaskModal";
import { TaskDrawer } from "./components/TaskDrawer";
import { useBoardSync } from "./hooks/useBoardSync";
import type { ColumnStatus } from "./types";

export default function App() {
  const {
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
    dismissRemoteConflict,
    reloadBoard,
    createTask,
    moveTask,
    updateTask,
    deleteTask,
    setActiveDragTask,
    setDrawerEditingState,
  } = useBoardSync();

  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [newTaskOpen, setNewTaskOpen] = useState(false);
  const [newTaskStatus, setNewTaskStatus] = useState<ColumnStatus>("Todo");
  const searchInputRef = useRef<HTMLInputElement>(null);

  const selectedTask = tasks.find((t) => t.id === selectedTaskId) ?? null;

  function openNewTask(status: ColumnStatus = "Todo") {
    setNewTaskStatus(status);
    setNewTaskOpen(true);
  }

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);
      if (isTyping || selectedTaskId || newTaskOpen) return;

      if (e.key === "/") {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === "n" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        openNewTask("Todo");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [newTaskOpen, selectedTaskId]);

  return (
    <div className="app-shell">
      <Header
        sseStatus={sseStatus}
        onlineCount={onlineCount}
        simulateFailure={simulateFailure}
        onToggleSimulateFailure={setSimulateFailure}
        onOpenNewTask={openNewTask}
      />

      <FilterBar
        filters={filters}
        assignees={assignees}
        totalCount={tasks.length}
        visibleCount={filteredTasks.length}
        searchInputRef={searchInputRef}
        onChange={setFilters}
      />

      {loadError ? (
        <div className="error-state">
          <p>Could not reach Kanban API: {loadError}</p>
          <button type="button" className="btn btn-primary" onClick={reloadBoard}>
            Retry Connection
          </button>
        </div>
      ) : loading ? (
        <div className="loading-state">
          <p>Loading board from API...</p>
          <small style={{ color: "var(--muted)" }}>
            If the free Render backend just woke from sleep, initial load can take ~20–30 seconds.
          </small>
        </div>
      ) : (
        <Board
          allTasks={tasks}
          filteredTasks={filteredTasks}
          pendingTaskIds={pendingTaskIds}
          onSelectTask={(task) => setSelectedTaskId(task.id)}
          onAddTask={openNewTask}
          onMoveTask={moveTask}
          onDragStateChange={setActiveDragTask}
        />
      )}

      <TaskDrawer
        task={selectedTask}
        remoteConflictTask={remoteConflictTask}
        isPending={selectedTask ? pendingTaskIds.has(selectedTask.id) : false}
        onClose={() => setSelectedTaskId(null)}
        onSave={updateTask}
        onDelete={deleteTask}
        onApplyRemote={applyRemoteConflict}
        onDismissRemote={dismissRemoteConflict}
        onEditingStateChange={setDrawerEditingState}
      />

      <NewTaskModal
        open={newTaskOpen}
        defaultStatus={newTaskStatus}
        onClose={() => setNewTaskOpen(false)}
        onCreate={createTask}
      />

      <div className="toast-stack" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast toast-${t.kind}`}>
            <span>{t.text}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

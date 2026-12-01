import { useState, type DragEvent } from "react";
import { BOARD_COLUMNS, type ColumnStatus, type Task } from "../types";
import { Column } from "./Column";

type DropTarget = {
  status: ColumnStatus;
  index: number;
  hoverTaskId: string | null;
  edge: "above" | "below" | null;
};

type Props = {
  allTasks: Task[];
  filteredTasks: Task[];
  pendingTaskIds: Set<string>;
  onSelectTask: (task: Task) => void;
  onAddTask: (status: ColumnStatus) => void;
  onMoveTask: (taskId: string, targetStatus: ColumnStatus, targetPosition: number) => void;
  onDragStateChange: (draggingId: string | null) => void;
};

export function Board({
  allTasks,
  filteredTasks,
  pendingTaskIds,
  onSelectTask,
  onAddTask,
  onMoveTask,
  onDragStateChange,
}: Props) {
  const [draggingTask, setDraggingTask] = useState<Task | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);

  function handleDragStart(e: DragEvent<HTMLDivElement>, task: Task) {
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", task.id);
    setDraggingTask(task);
    onDragStateChange(task.id);
  }

  function handleDragEnd() {
    setDraggingTask(null);
    setDropTarget(null);
    onDragStateChange(null);
  }

  function handleDragOverColumn(e: DragEvent<HTMLElement>, status: ColumnStatus) {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    if (!draggingTask) return;

    // Only default to end of column if pointer isn't over a specific card
    const target = e.target as HTMLElement;
    if (!target.closest(".task-card")) {
      const colAll = allTasks
        .filter((t) => t.status === status && t.id !== draggingTask.id)
        .sort((a, b) => a.position - b.position);
      setDropTarget({
        status,
        index: colAll.length,
        hoverTaskId: null,
        edge: null,
      });
    }
  }

  function handleDragOverCard(
    e: DragEvent<HTMLDivElement>,
    overTask: Task,
    _visibleIndex: number
  ) {
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = "move";
    if (!draggingTask || draggingTask.id === overTask.id) return;

    const rect = e.currentTarget.getBoundingClientRect();
    const isUpperHalf = e.clientY < rect.top + rect.height / 2;
    const edge: "above" | "below" = isUpperHalf ? "above" : "below";

    // Compute exact canonical index inside full unfiltered column list
    const fullColWithoutDragged = allTasks
      .filter((t) => t.status === overTask.status && t.id !== draggingTask.id)
      .sort((a, b) => a.position - b.position);
    const overIdx = fullColWithoutDragged.findIndex((t) => t.id === overTask.id);
    const insertIdx =
      overIdx === -1
        ? fullColWithoutDragged.length
        : isUpperHalf
          ? overIdx
          : overIdx + 1;

    setDropTarget({
      status: overTask.status,
      index: insertIdx,
      hoverTaskId: overTask.id,
      edge,
    });
  }

  function handleDropColumn(e: DragEvent<HTMLElement>, status: ColumnStatus) {
    e.preventDefault();
    const draggedId = draggingTask?.id || e.dataTransfer.getData("text/plain");
    if (!draggedId) {
      handleDragEnd();
      return;
    }
    const colWithout = allTasks.filter((t) => t.status === status && t.id !== draggedId);
    const finalIndex =
      dropTarget && dropTarget.status === status ? dropTarget.index : colWithout.length;

    handleDragEnd();
    onMoveTask(draggedId, status, finalIndex);
  }

  return (
    <main className="board-wrap">
      <div className="board-grid">
        {BOARD_COLUMNS.map((status) => {
          const colFiltered = filteredTasks
            .filter((t) => t.status === status)
            .sort((a, b) => a.position - b.position);
          const totalInColumn = allTasks.filter((t) => t.status === status).length;

          return (
            <Column
              key={status}
              status={status}
              tasks={colFiltered}
              totalInColumn={totalInColumn}
              pendingTaskIds={pendingTaskIds}
              draggingTaskId={draggingTask?.id ?? null}
              dropTarget={dropTarget}
              onSelectTask={onSelectTask}
              onAddTask={onAddTask}
              onDragStart={handleDragStart}
              onDragEnd={handleDragEnd}
              onDragOverColumn={handleDragOverColumn}
              onDragOverCard={handleDragOverCard}
              onDropColumn={handleDropColumn}
            />
          );
        })}
      </div>
    </main>
  );
}

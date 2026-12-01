import { useCallback, useMemo, useState, type DragEvent } from "react";
import { BOARD_COLUMNS, type ColumnStatus, type Task } from "../types";
import { Column, type DropTarget } from "./Column";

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

  const grouped = useMemo(() => {
    const allByCol = new Map<ColumnStatus, Task[]>();
    const filteredByCol = new Map<ColumnStatus, Task[]>();
    for (const col of BOARD_COLUMNS) {
      allByCol.set(col, []);
      filteredByCol.set(col, []);
    }
    for (const t of allTasks) {
      allByCol.get(t.status)?.push(t);
    }
    for (const t of filteredTasks) {
      filteredByCol.get(t.status)?.push(t);
    }
    for (const col of BOARD_COLUMNS) {
      allByCol.get(col)!.sort((a, b) => a.position - b.position);
      filteredByCol.get(col)!.sort((a, b) => a.position - b.position);
    }
    return { allByCol, filteredByCol };
  }, [allTasks, filteredTasks]);

  const handleDragStart = useCallback(
    (e: DragEvent<HTMLDivElement>, task: Task) => {
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", task.id);
      setDraggingTask(task);
      onDragStateChange(task.id);
    },
    [onDragStateChange]
  );

  const handleDragEnd = useCallback(() => {
    setDraggingTask(null);
    setDropTarget(null);
    onDragStateChange(null);
  }, [onDragStateChange]);

  const handleDragOverColumn = useCallback(
    (e: DragEvent<HTMLElement>, status: ColumnStatus) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      if (!draggingTask) return;

      const target = e.target as HTMLElement;
      if (target.closest(".task-card")) return;

      // Avoid flicker when passing over the gap between two cards in the same column
      const colList = e.currentTarget.querySelector(".column-list");
      const cards = colList ? colList.querySelectorAll(".task-card") : null;
      if (cards && cards.length > 0) {
        const lastRect = cards[cards.length - 1].getBoundingClientRect();
        if (e.clientY <= lastRect.bottom && dropTarget?.status === status) {
          return;
        }
      }

      const colAll = (grouped.allByCol.get(status) ?? []).filter((t) => t.id !== draggingTask.id);
      setDropTarget({
        status,
        index: colAll.length,
        hoverTaskId: null,
        edge: null,
      });
    },
    [draggingTask, dropTarget?.status, grouped.allByCol]
  );

  const handleDragOverCard = useCallback(
    (e: DragEvent<HTMLDivElement>, overTask: Task) => {
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = "move";
      if (!draggingTask || draggingTask.id === overTask.id) return;

      const rect = e.currentTarget.getBoundingClientRect();
      const isUpperHalf = e.clientY < rect.top + rect.height / 2;
      const edge: "above" | "below" = isUpperHalf ? "above" : "below";

      const fullColWithoutDragged = (grouped.allByCol.get(overTask.status) ?? []).filter(
        (t) => t.id !== draggingTask.id
      );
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
    },
    [draggingTask, grouped.allByCol]
  );

  const handleDropColumn = useCallback(
    (e: DragEvent<HTMLElement>, status: ColumnStatus) => {
      e.preventDefault();
      const draggedId = draggingTask?.id || e.dataTransfer.getData("text/plain");
      if (!draggedId) {
        handleDragEnd();
        return;
      }
      const colWithout = (grouped.allByCol.get(status) ?? []).filter((t) => t.id !== draggedId);
      const finalIndex =
        dropTarget && dropTarget.status === status ? dropTarget.index : colWithout.length;

      handleDragEnd();
      onMoveTask(draggedId, status, finalIndex);
    },
    [draggingTask?.id, dropTarget, grouped.allByCol, handleDragEnd, onMoveTask]
  );

  const handleQuickMove = useCallback(
    (taskId: string, targetStatus: ColumnStatus, targetPosition: number) => {
      const colCount = (grouped.allByCol.get(targetStatus) ?? []).filter(
        (t) => t.id !== taskId
      ).length;
      const clamped = Math.max(0, Math.min(targetPosition, colCount));
      onMoveTask(taskId, targetStatus, clamped);
    },
    [grouped.allByCol, onMoveTask]
  );

  return (
    <main className="board-wrap">
      <div className="board-grid">
        {BOARD_COLUMNS.map((status) => {
          const colFiltered = grouped.filteredByCol.get(status) ?? [];
          const totalInColumn = (grouped.allByCol.get(status) ?? []).length;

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
              onQuickMove={handleQuickMove}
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

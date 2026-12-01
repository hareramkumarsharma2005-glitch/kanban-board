import type { RefObject } from "react";
import type { BoardFilters, Priority } from "../types";

type Props = {
  filters: BoardFilters;
  assignees: string[];
  totalCount: number;
  visibleCount: number;
  searchInputRef?: RefObject<HTMLInputElement>;
  onChange: (next: BoardFilters) => void;
};

const PRIORITY_OPTIONS: Array<{ value: "all" | Priority; label: string }> = [
  { value: "all", label: "All Priorities" },
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
];

export function FilterBar({
  filters,
  assignees,
  totalCount,
  visibleCount,
  searchInputRef,
  onChange,
}: Props) {
  const hasFilters =
    filters.q.trim() !== "" || filters.priority !== "all" || filters.assignee !== "all";

  const assigneeList =
    filters.assignee !== "all" && !assignees.includes(filters.assignee)
      ? [filters.assignee, ...assignees]
      : assignees;

  return (
    <div className="filter-bar">
      <div className="search-box">
        <span className="search-icon" aria-hidden="true">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="11" cy="11" r="8" />
            <path d="m21 21-4.35-4.35" />
          </svg>
        </span>
        <input
          ref={searchInputRef}
          type="text"
          aria-label="Search tasks by title"
          placeholder="Search tasks by title... (/)"
          value={filters.q}
          onChange={(e) => onChange({ ...filters, q: e.target.value })}
        />
        {filters.q && (
          <button
            type="button"
            className="search-clear"
            aria-label="Clear search"
            onClick={() => onChange({ ...filters, q: "" })}
          >
            ✕
          </button>
        )}
      </div>

      <div className="priority-pills" role="group" aria-label="Filter by priority">
        {PRIORITY_OPTIONS.map((opt) => (
          <button
            key={opt.value}
            type="button"
            className={`pill ${filters.priority === opt.value ? "active" : ""} ${
              opt.value !== "all" ? `pill-${opt.value}` : ""
            }`}
            onClick={() => onChange({ ...filters, priority: opt.value })}
          >
            {opt.label}
          </button>
        ))}
      </div>

      <select
        aria-label="Filter by assignee"
        className="assignee-select"
        value={filters.assignee}
        onChange={(e) => onChange({ ...filters, assignee: e.target.value })}
      >
        <option value="all">All Assignees</option>
        {assigneeList.map((name) => (
          <option key={name} value={name}>
            {name}
          </option>
        ))}
      </select>

      {hasFilters && (
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={() => onChange({ q: "", priority: "all", assignee: "all" })}
        >
          Reset filters
        </button>
      )}

      <span className="filter-count">
        Showing <strong>{visibleCount}</strong> of {totalCount} tasks
      </span>
    </div>
  );
}

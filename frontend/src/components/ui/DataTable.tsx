import React, { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { EmptyState } from "./EmptyState";
import { TableSkeleton } from "./Skeleton";

export interface ColumnDef<T> {
  key: string;
  header: string;
  sortValue?: (row: T) => string | number;
  render: (row: T) => React.ReactNode;
  align?: "left" | "right" | "center";
  className?: string;
}

export function DataTable<T>({
  data,
  columns,
  rowKey,
  loading = false,
  emptyIcon,
  emptyTitle = "No records found",
  emptyDescription = "Adjust filters or create a new record to populate this table.",
  onRowClick,
}: {
  data: T[];
  columns: ColumnDef<T>[];
  rowKey: (row: T) => string | number;
  loading?: boolean;
  emptyIcon?: React.ReactNode;
  emptyTitle?: string;
  emptyDescription?: string;
  onRowClick?: (row: T) => void;
}) {
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");

  const sortedData = useMemo(() => {
    if (!sortKey) return data;
    const col = columns.find((c) => c.key === sortKey);
    if (!col?.sortValue) return data;
    const getter = col.sortValue;
    return [...data].sort((a, b) => {
      const va = getter(a);
      const vb = getter(b);
      if (va < vb) return sortDir === "asc" ? -1 : 1;
      if (va > vb) return sortDir === "asc" ? 1 : -1;
      return 0;
    });
  }, [data, columns, sortKey, sortDir]);

  const toggleSort = (key: string) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir("asc");
    }
  };

  if (loading) return <TableSkeleton rows={6} />;

  if (data.length === 0) {
    return (
      <EmptyState
        icon={emptyIcon || <ArrowUpDown className="w-5 h-5" />}
        title={emptyTitle}
        description={emptyDescription}
      />
    );
  }

  return (
    <div className="bg-white rounded-xl border border-[#DCE4DE] shadow-card overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="bg-[#F4F7F5] border-b border-[#DCE4DE] text-[11px] font-semibold uppercase tracking-wider text-[#586962]">
              {columns.map((col) => {
                const alignCls =
                  col.align === "right" ? "text-right" : col.align === "center" ? "text-center" : "text-left";
                return (
                  <th key={col.key} className={`p-3 ${alignCls} ${col.className || ""}`}>
                    {col.sortValue ? (
                      <button
                        type="button"
                        onClick={() => toggleSort(col.key)}
                        className="inline-flex items-center gap-1 hover:text-[#17211C] font-semibold uppercase"
                      >
                        <span>{col.header}</span>
                        {sortKey === col.key ? (
                          sortDir === "asc" ? (
                            <ArrowUp className="w-3 h-3 text-[#0F5132]" />
                          ) : (
                            <ArrowDown className="w-3 h-3 text-[#0F5132]" />
                          )
                        ) : (
                          <ArrowUpDown className="w-3 h-3 opacity-45" />
                        )}
                      </button>
                    ) : (
                      col.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EFF3F0]">
            {sortedData.map((row) => (
              <tr
                key={rowKey(row)}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                className={`transition-colors hover:bg-[#F8FAF8] ${onRowClick ? "cursor-pointer" : ""}`}
              >
                {columns.map((col) => {
                  const alignCls =
                    col.align === "right" ? "text-right" : col.align === "center" ? "text-center" : "text-left";
                  return (
                    <td key={col.key} className={`p-3 ${alignCls} ${col.className || ""}`}>
                      {col.render(row)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

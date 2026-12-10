import React from "react";
import { Card, CardHeader } from "./Card";
import { EmptyState } from "./EmptyState";
import { ErrorState } from "./ErrorState";
import { SkeletonBlock } from "./Skeleton";

export const ChartContainer: React.FC<{
  title: string;
  subtitle?: string;
  timeRange?: string;
  dataSource?: string;
  action?: React.ReactNode;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  isEmpty?: boolean;
  emptyIcon?: React.ReactNode;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}> = ({
  title,
  subtitle,
  timeRange,
  dataSource,
  action,
  loading = false,
  error = null,
  onRetry,
  isEmpty = false,
  emptyIcon,
  emptyTitle = "No chart data available",
  emptyDescription = "Generate or select an active timetable version to inspect metrics.",
  emptyAction,
  children,
  className = "",
}) => (
  <Card className={className}>
    <CardHeader title={title} subtitle={subtitle} action={action} />
    {loading ? (
      <SkeletonBlock className="h-56 w-full" />
    ) : error ? (
      <ErrorState message={error} onRetry={onRetry} />
    ) : isEmpty ? (
      <EmptyState
        icon={emptyIcon || <span className="text-xs font-bold">0</span>}
        title={emptyTitle}
        description={emptyDescription}
        action={emptyAction}
      />
    ) : (
      <div>{children}</div>
    )}
    {(timeRange || dataSource) && (
      <div className="mt-3 pt-2.5 border-t border-[#EFF3F0] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#586962]">
        {timeRange && <span>Window: {timeRange}</span>}
        {dataSource && <span>Source: {dataSource}</span>}
      </div>
    )}
  </Card>
);

import React from "react";

export const SkeletonBlock: React.FC<{ className?: string }> = ({ className = "h-4 w-full" }) => (
  <div className={`animate-pulse rounded-md bg-[#E3EAE6] ${className}`} />
);

export const DashboardSkeleton: React.FC = () => (
  <div className="space-y-6">
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
      {[1, 2, 3, 4].map((i) => (
        <div key={i} className="bg-white rounded-xl border border-[#DCE3DF] p-5 space-y-3">
          <SkeletonBlock className="h-3 w-28" />
          <SkeletonBlock className="h-7 w-16" />
          <SkeletonBlock className="h-3 w-36" />
        </div>
      ))}
    </div>
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
      <div className="lg:col-span-2 bg-white rounded-xl border border-[#DCE3DF] p-5 h-72">
        <SkeletonBlock className="h-4 w-48 mb-4" />
        <SkeletonBlock className="h-52 w-full" />
      </div>
      <div className="bg-white rounded-xl border border-[#DCE3DF] p-5 h-72 space-y-3">
        <SkeletonBlock className="h-4 w-36" />
        <SkeletonBlock className="h-12 w-full" />
        <SkeletonBlock className="h-12 w-full" />
        <SkeletonBlock className="h-12 w-full" />
      </div>
    </div>
  </div>
);

export const TableSkeleton: React.FC<{ rows?: number }> = ({ rows = 6 }) => (
  <div className="bg-white rounded-xl border border-[#DCE3DF] p-5 space-y-3">
    <SkeletonBlock className="h-8 w-64 mb-2" />
    {Array.from({ length: rows }).map((_, idx) => (
      <SkeletonBlock key={idx} className="h-10 w-full" />
    ))}
  </div>
);

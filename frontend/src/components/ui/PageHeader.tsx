import React from "react";
import { BreadcrumbItem, Breadcrumbs } from "./Breadcrumbs";

export const PageHeader: React.FC<{
  title: string;
  subtitle?: string;
  eyebrow?: string;
  breadcrumbs?: BreadcrumbItem[];
  badge?: React.ReactNode;
  actions?: React.ReactNode;
}> = ({ title, subtitle, eyebrow, breadcrumbs, badge, actions }) => (
  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-6 pb-4 border-b border-[#DCE4DE] dark:border-[#2A3A30]">
    <div className="min-w-0">
      {breadcrumbs && breadcrumbs.length > 0 ? (
        <Breadcrumbs items={breadcrumbs} className="mb-1.5" />
      ) : eyebrow ? (
        <div className="text-[11px] font-semibold uppercase tracking-widest text-[#16865B] dark:text-[#45B982] mb-1">
          {eyebrow}
        </div>
      ) : null}
      <div className="flex items-center gap-2.5 flex-wrap">
        <h1 className="text-xl sm:text-2xl font-bold text-[#17211C] dark:text-[#F0F5F1] tracking-tight">
          {title}
        </h1>
        {badge}
      </div>
      {subtitle && <p className="text-xs sm:text-sm text-[#586962] dark:text-[#A0B0A5] mt-1">{subtitle}</p>}
    </div>
    {actions && <div className="flex items-center gap-2 flex-wrap shrink-0">{actions}</div>}
  </div>
);

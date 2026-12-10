import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, Database, Moon, Search, Sparkles, Sun, X } from "lucide-react";
import { api } from "../../api/client";
import { useOptionalTheme } from "../../context/ThemeContext";
import { useWorkspace } from "../../context/WorkspaceContext";
import { Badge } from "./Badge";

export interface PaletteRoute {
  to: string;
  label: string;
  group: string;
}

interface PaletteEntry {
  id: string;
  section: "actions" | "routes" | "records";
  label: string;
  subtitle: string;
  badge?: string;
  onExecute: () => void;
}

export const CommandPalette: React.FC<{
  open: boolean;
  onClose: () => void;
  routes: PaletteRoute[];
  workspace: "demo" | "real";
}> = ({ open, onClose, routes, workspace }) => {
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [dbResults, setDbResults] = useState<any[]>([]);
  const [searching, setSearching] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  const { isDark, toggleTheme } = useOptionalTheme();
  const { setWorkspace, capabilities } = useWorkspace();

  useEffect(() => {
    if (open) {
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 30);
    } else {
      setQuery("");
      setDbResults([]);
      setActiveIndex(0);
    }
  }, [open]);

  useEffect(() => {
    const q = deferredQuery.trim();
    if (!q) {
      setDbResults([]);
      return;
    }
    let active = true;
    setSearching(true);
    api
      .search(q, workspace)
      .then((res) => {
        if (active) setDbResults(res.results || []);
      })
      .catch(() => {
        if (active) setDbResults([]);
      })
      .finally(() => {
        if (active) setSearching(false);
      });
    return () => {
      active = false;
    };
  }, [deferredQuery, workspace]);

  const quickActions = useMemo<PaletteEntry[]>(() => {
    const q = deferredQuery.trim().toLowerCase();
    const list: PaletteEntry[] = [
      {
        id: "act-theme",
        section: "actions",
        label: isDark ? "Switch to Light Mode" : "Switch to Dark Mode",
        subtitle: "Toggle visual canvas polarity",
        badge: "Theme",
        onExecute: () => {
          toggleTheme();
          onClose();
        },
      },
      ...(capabilities.can_access_demo_workspace
        ? [
            {
              id: "act-workspace",
              section: "actions" as const,
              label: workspace === "demo" ? "Switch to Real Institution Workspace" : "Switch to Demo Workspace",
              subtitle: "Change active data isolation boundary",
              badge: "Workspace",
              onExecute: () => {
                setWorkspace(workspace === "demo" ? "real" : "demo");
                onClose();
              },
            },
          ]
        : []),
    ];
    if (!q) return list;
    return list.filter(
      (a) => a.label.toLowerCase().includes(q) || a.subtitle.toLowerCase().includes(q)
    );
  }, [deferredQuery, isDark, toggleTheme, workspace, setWorkspace, onClose]);

  const routeHits = useMemo<PaletteEntry[]>(() => {
    const q = deferredQuery.trim().toLowerCase();
    const filtered = !q
      ? routes.slice(0, 6)
      : routes.filter(
          (r) => r.label.toLowerCase().includes(q) || r.to.toLowerCase().includes(q)
        );
    return filtered.map((r) => ({
      id: `route-${r.to}`,
      section: "routes" as const,
      label: r.label,
      subtitle: r.group,
      onExecute: () => {
        onClose();
        navigate(r.to);
      },
    }));
  }, [deferredQuery, routes, navigate, onClose]);

  const recordHits = useMemo<PaletteEntry[]>(
    () =>
      dbResults.map((item, idx) => ({
        id: `rec-${item.type}-${item.id}-${idx}`,
        section: "records" as const,
        label: item.title,
        subtitle: item.subtitle,
        badge: item.type,
        onExecute: () => {
          onClose();
          navigate(item.route);
        },
      })),
    [dbResults, navigate, onClose]
  );

  const flatEntries = useMemo(
    () => [...quickActions, ...routeHits, ...recordHits],
    [quickActions, routeHits, recordHits]
  );

  useEffect(() => {
    setActiveIndex((prev) =>
      flatEntries.length === 0 ? 0 : Math.min(prev, flatEntries.length - 1)
    );
  }, [flatEntries.length]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIndex((i) => (flatEntries.length ? (i + 1) % flatEntries.length : 0));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIndex((i) =>
          flatEntries.length ? (i - 1 + flatEntries.length) % flatEntries.length : 0
        );
      } else if (e.key === "Enter" && flatEntries[activeIndex]) {
        e.preventDefault();
        flatEntries[activeIndex].onExecute();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose, flatEntries, activeIndex]);

  if (!open) return null;

  const renderSection = (title: string, items: PaletteEntry[], startOffset: number) => {
    if (items.length === 0) return null;
    return (
      <div className="p-2">
        <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[#586962] dark:text-[#A0B0A5]">
          {title}
        </div>
        {items.map((item, idx) => {
          const globalIdx = startOffset + idx;
          const isSelected = globalIdx === activeIndex;
          return (
            <button
              key={item.id}
              id={`cp-item-${globalIdx}`}
              type="button"
              onMouseEnter={() => setActiveIndex(globalIdx)}
              onClick={item.onExecute}
              className={`w-full text-left px-3 py-2 rounded-xl flex items-center justify-between gap-2 text-xs transition-colors ${
                isSelected
                  ? "bg-[#E9F5EF] dark:bg-[#1E2E26] ring-1 ring-[#1C9564]/35 dark:ring-[#45B982]/40"
                  : "hover:bg-[#F3F6F4] dark:hover:bg-[#1E2B23]"
              }`}
            >
              <div className="min-w-0 flex items-center gap-2">
                {item.id === "act-theme" ? (
                  isDark ? (
                    <Sun className="w-3.5 h-3.5 text-[#45B982] shrink-0" />
                  ) : (
                    <Moon className="w-3.5 h-3.5 text-[#145C3B] shrink-0" />
                  )
                ) : item.id === "act-workspace" ? (
                  <Database className="w-3.5 h-3.5 text-[#D99B32] shrink-0" />
                ) : item.section === "routes" ? (
                  <Sparkles className="w-3.5 h-3.5 text-[#1C9564] dark:text-[#45B982] shrink-0" />
                ) : null}
                <div className="min-w-0">
                  <span className="font-semibold text-[#17211C] dark:text-[#F0F5F1] truncate block">
                    {item.label}
                  </span>
                  <span className="text-[11px] text-[#586962] dark:text-[#A0B0A5] truncate block">
                    {item.subtitle}
                  </span>
                </div>
              </div>
              {item.badge ? (
                <Badge tone="neutral">{item.badge}</Badge>
              ) : (
                <ArrowRight className="w-3.5 h-3.5 text-[#0F5132] dark:text-[#45B982] shrink-0" />
              )}
            </button>
          );
        })}
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] bg-[#17211C]/50 backdrop-blur-[2px] px-4"
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl bg-white dark:bg-[#17211B] rounded-2xl border border-[#DCE4DE] dark:border-[#2A3A30] shadow-elevated overflow-hidden animate-page-enter"
      >
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-[#DCE4DE] dark:border-[#2A3A30]">
          <Search className="w-4 h-4 text-[#0F5132] dark:text-[#45B982] shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            aria-activedescendant={flatEntries[activeIndex] ? `cp-item-${activeIndex}` : undefined}
            placeholder="Jump to routes, rooms, labs, faculty, batches, courses..."
            className="flex-1 bg-transparent text-sm text-[#17211C] dark:text-[#F0F5F1] placeholder:text-[#73847D] focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close command palette"
            className="p-1 rounded-md text-[#586962] dark:text-[#A0B0A5] hover:bg-[#F3F6F4] dark:hover:bg-[#1E2B23]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-80 overflow-y-auto divide-y divide-[#EFF3F0] dark:divide-[#24332A]">
          {renderSection("Quick Actions", quickActions, 0)}
          {renderSection("Navigation Routes", routeHits, quickActions.length)}

          {deferredQuery.trim() && (
            <div>
              {searching ? (
                <div className="px-4 py-3 text-xs text-[#586962] dark:text-[#A0B0A5]">
                  Searching campus database...
                </div>
              ) : recordHits.length > 0 ? (
                renderSection(
                  `Campus Records (${workspace === "demo" ? "Demo Workspace" : "Real Workspace"})`,
                  recordHits,
                  quickActions.length + routeHits.length
                )
              ) : (
                <div className="px-4 py-3 text-xs text-[#586962] dark:text-[#A0B0A5]">
                  No campus records match &ldquo;{deferredQuery.trim()}&rdquo;.
                </div>
              )}
            </div>
          )}
        </div>

        <div className="px-4 py-2 bg-[#F8FAF8] dark:bg-[#101713] border-t border-[#DCE4DE] dark:border-[#2A3A30] flex items-center justify-between text-[10px] font-medium text-[#68756C] dark:text-[#A0B0A5]">
          <span>↑↓ Navigate • ↵ Execute selected</span>
          <span>Esc Close</span>
        </div>
      </div>
    </div>
  );
};

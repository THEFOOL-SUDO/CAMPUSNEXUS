import React from "react";
import { CheckCircle2, Cpu, GitCompare, Redo2, Save, ShieldCheck, Undo2, UploadCloud } from "lucide-react";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";

interface Props {
  draftName: string;
  dirtyCount: number;
  canUndo: boolean;
  canRedo: boolean;
  saving: boolean;
  repairing: boolean;
  publishing: boolean;
  canPublish: boolean;
  validationPassed: boolean;
  compareMode: boolean;
  selectedCount: number;
  onUndo: () => void;
  onRedo: () => void;
  onSaveDraft: () => void;
  onRepairAll: () => void;
  onToggleCompare: () => void;
  onPublish: () => void;
  onExitStudio: () => void;
}

export const StudioDraftBar: React.FC<Props> = ({
  draftName,
  dirtyCount,
  canUndo,
  canRedo,
  saving,
  repairing,
  publishing,
  canPublish,
  validationPassed,
  compareMode,
  selectedCount,
  onUndo,
  onRedo,
  onSaveDraft,
  onRepairAll,
  onToggleCompare,
  onPublish,
  onExitStudio,
}) => {
  return (
    <div className="sticky top-[68px] z-20 p-3 rounded-xl border border-[#BFE3D2] dark:border-[#285C42] bg-[#F5FBF8]/95 dark:bg-[#13221B]/95 backdrop-blur-md shadow-sm flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Badge tone="green" dot>Edit Studio Active</Badge>
        <span className="font-semibold text-[#17211C] dark:text-[#F0F5F1]">{draftName}</span>
        {dirtyCount > 0 ? (
          <Badge tone="amber">{dirtyCount} unsaved change(s)</Badge>
        ) : (
          <Badge tone="neutral">Synced with Draft</Badge>
        )}
        {selectedCount > 0 && <Badge tone="blue">{selectedCount} selected</Badge>}
        {validationPassed ? (
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0F5132] dark:text-[#45B982]">
            <CheckCircle2 className="w-3.5 h-3.5" /> Draft Validated
          </span>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <Button size="sm" variant="outline" disabled={!canUndo} onClick={onUndo} icon={<Undo2 className="w-3.5 h-3.5" />} title="Undo (Ctrl+Z)">
          Undo
        </Button>
        <Button size="sm" variant="outline" disabled={!canRedo} onClick={onRedo} icon={<Redo2 className="w-3.5 h-3.5" />} title="Redo (Ctrl+Y)">
          Redo
        </Button>
        <Button size="sm" variant="outline" loading={repairing} onClick={onRepairAll} icon={<Cpu className="w-3.5 h-3.5" />}>
          CP-SAT Repair
        </Button>
        <Button size="sm" variant={compareMode ? "primary" : "outline"} onClick={onToggleCompare} icon={<GitCompare className="w-3.5 h-3.5" />}>
          {compareMode ? "Hide Diff" : "Compare Active"}
        </Button>
        <Button size="sm" variant="outline" loading={saving} onClick={onSaveDraft} icon={<Save className="w-3.5 h-3.5" />}>
          Save Draft
        </Button>
        {canPublish ? (
          <Button size="sm" loading={publishing} onClick={onPublish} icon={<UploadCloud className="w-3.5 h-3.5" />}>
            Publish Active
          </Button>
        ) : (
          <span className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg bg-[#FEF7E8] border border-[#F6DDA8] text-[11px] font-medium text-[#8F5B09]">
            <ShieldCheck className="w-3.5 h-3.5" /> Admin Publish Required
          </span>
        )}
        <Button size="sm" variant="ghost" onClick={onExitStudio}>
          Exit Studio
        </Button>
      </div>
    </div>
  );
};

import React, { useEffect, useState } from "react";
import { Building2, Plus, Save, Upload } from "lucide-react";
import { api } from "../../api/client";
import { Button } from "../ui/Button";
import { Modal } from "../ui/Modal";
import { useToast } from "../ui/Toast";
import { BuildingRecord, RoomRecord } from "./types";

interface Props {
  open: boolean;
  onClose: () => void;
  buildings: BuildingRecord[];
  initialRoom: RoomRecord | null;
  onSaved: () => Promise<void> | void;
}

export const CampusEditorModal: React.FC<Props> = ({
  open,
  onClose,
  buildings,
  initialRoom,
  onSaved,
}) => {
  const { pushToast } = useToast();
  const [tab, setTab] = useState<"building" | "new-building" | "room">(initialRoom ? "room" : "building");
  const [busy, setBusy] = useState(false);

  // Selected building state
  const [selectedBuildingId, setSelectedBuildingId] = useState<number>(buildings[0]?.id || 0);
  const [bForm, setBForm] = useState({
    name: "",
    short_name: "",
    description: "",
    site_x: 0,
    site_z: 0,
    footprint_w: 18,
    footprint_d: 11,
    floor_height: 3.4,
    schematic_floors: 3,
    roof_type: "hipped",
    facade_color: "#F3EFE6",
    roof_color: "#A6523B",
    source: "estimated" as "verified" | "estimated" | "uploaded",
    source_ref: "",
    source_date: new Date().toISOString().slice(0, 10),
  });

  // New building state
  const [newBForm, setNewBForm] = useState({
    code: "",
    name: "",
    short_name: "",
    description: "",
    site_x: -24,
    site_z: 18,
    footprint_w: 14,
    footprint_d: 10,
    floor_height: 3.4,
    schematic_floors: 2,
    roof_type: "hipped",
    facade_color: "#F3EFE6",
    roof_color: "#A6523B",
    source: "estimated" as "verified" | "estimated" | "uploaded",
    source_ref: "Campus Editor schematic block",
    source_date: new Date().toISOString().slice(0, 10),
  });

  // Room state
  const [rForm, setRForm] = useState({
    wing: "Main Wing",
    x_pos: 1,
    y_pos: 1,
    capacity: 60,
    room_type: "classroom",
    source: "estimated" as "verified" | "estimated" | "uploaded",
    source_ref: "",
    source_date: new Date().toISOString().slice(0, 10),
  });

  useEffect(() => {
    if (!open) return;
    if (initialRoom) {
      setTab("room");
      setRForm({
        wing: initialRoom.wing || "Main Wing",
        x_pos: initialRoom.x_pos ?? 1,
        y_pos: initialRoom.y_pos ?? 1,
        capacity: initialRoom.capacity,
        room_type: initialRoom.room_type,
        source: (initialRoom.source as any) || "estimated",
        source_ref: initialRoom.source_ref || "",
        source_date: initialRoom.source_date || new Date().toISOString().slice(0, 10),
      });
    } else {
      setTab("building");
    }
    const targetB = buildings.find((b) => b.id === selectedBuildingId) || buildings[0];
    if (targetB) {
      setSelectedBuildingId(targetB.id);
      setBForm({
        name: targetB.name,
        short_name: targetB.short_name,
        description: targetB.description || "",
        site_x: targetB.site_x,
        site_z: targetB.site_z,
        footprint_w: targetB.footprint_w,
        footprint_d: targetB.footprint_d,
        floor_height: targetB.floor_height,
        schematic_floors: targetB.schematic_floors,
        roof_type: targetB.roof_type,
        facade_color: targetB.facade_color,
        roof_color: targetB.roof_color,
        source: targetB.source,
        source_ref: targetB.source_ref || "",
        source_date: targetB.source_date || new Date().toISOString().slice(0, 10),
      });
    }
  }, [open, initialRoom, buildings]);

  const handleBuildingPick = (id: number) => {
    setSelectedBuildingId(id);
    const b = buildings.find((item) => item.id === id);
    if (!b) return;
    setBForm({
      name: b.name,
      short_name: b.short_name,
      description: b.description || "",
      site_x: b.site_x,
      site_z: b.site_z,
      footprint_w: b.footprint_w,
      footprint_d: b.footprint_d,
      floor_height: b.floor_height,
      schematic_floors: b.schematic_floors,
      roof_type: b.roof_type,
      facade_color: b.facade_color,
      roof_color: b.roof_color,
      source: b.source,
      source_ref: b.source_ref || "",
      source_date: b.source_date || new Date().toISOString().slice(0, 10),
    });
  };

  const handlePlanReferenceUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const allowed = [".svg", ".png", ".jpg", ".jpeg", ".json"];
    const lower = file.name.toLowerCase();
    if (!allowed.some((ext) => lower.endsWith(ext))) {
      pushToast({
        type: "error",
        title: "Unsupported reference file",
        description: "Only SVG, PNG, JPG, or schematic JSON references are accepted.",
      });
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      pushToast({
        type: "error",
        title: "File too large",
        description: "Reference file must be under 2 MB.",
      });
      return;
    }
    const today = new Date().toISOString().slice(0, 10);
    if (tab === "building") {
      setBForm((f) => ({
        ...f,
        source: "uploaded",
        source_ref: `Assisted upload reference: ${file.name} (manual verification required)`,
        source_date: today,
      }));
    } else if (tab === "room") {
      setRForm((f) => ({
        ...f,
        source: "uploaded",
        source_ref: `Assisted upload reference: ${file.name} (manual verification required)`,
        source_date: today,
      }));
    }
    pushToast({
      type: "info",
      title: "Assisted Reference Attached",
      description: `${file.name} recorded as provenance metadata. Dimensions remain manually verified.`,
    });
  };

  const handleSaveBuilding = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBuildingId) return;
    setBusy(true);
    try {
      await api.updateBuildingGeometry(selectedBuildingId, {
        ...bForm,
        site_x: Number(bForm.site_x),
        site_z: Number(bForm.site_z),
        footprint_w: Number(bForm.footprint_w),
        footprint_d: Number(bForm.footprint_d),
        floor_height: Number(bForm.floor_height),
        schematic_floors: Number(bForm.schematic_floors),
      });
      pushToast({ type: "success", title: "Building geometry saved", description: `${bForm.name} updated.` });
      await onSaved();
      onClose();
    } catch (err: any) {
      pushToast({ type: "error", title: "Save failed", description: err.message });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateBuilding = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newBForm.code.trim() || !newBForm.name.trim()) return;
    setBusy(true);
    try {
      await api.createBuildingGeometry({
        ...newBForm,
        site_x: Number(newBForm.site_x),
        site_z: Number(newBForm.site_z),
        footprint_w: Number(newBForm.footprint_w),
        footprint_d: Number(newBForm.footprint_d),
        floor_height: Number(newBForm.floor_height),
        schematic_floors: Number(newBForm.schematic_floors),
      });
      pushToast({ type: "success", title: "Schematic block added", description: `${newBForm.name} created.` });
      await onSaved();
      onClose();
    } catch (err: any) {
      pushToast({ type: "error", title: "Creation failed", description: err.message });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!initialRoom) return;
    setBusy(true);
    try {
      await api.updateRoomGeometry(initialRoom.id, {
        ...rForm,
        x_pos: Number(rForm.x_pos),
        y_pos: Number(rForm.y_pos),
        capacity: Number(rForm.capacity),
      });
      pushToast({ type: "success", title: "Room metadata saved", description: `${initialRoom.name} updated.` });
      await onSaved();
      onClose();
    } catch (err: any) {
      pushToast({ type: "error", title: "Room update failed", description: err.message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Campus Schematic Editor"
      subtitle="Edit building footprints, storey counts, roof style, or room positions. Geometry provenance is explicitly tracked and never alters CP-SAT hard constraints."
      maxWidth="max-w-2xl"
    >
      <div className="space-y-4">
        {/* Mode Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E7ECE9] pb-3">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setTab("building")}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                tab === "building" ? "bg-[#0F5132] text-white" : "bg-[#F3F6F4] text-[#586962]"
              }`}
            >
              <Building2 className="w-3.5 h-3.5 inline mr-1" /> Edit Building
            </button>
            <button
              type="button"
              onClick={() => setTab("new-building")}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                tab === "new-building" ? "bg-[#0F5132] text-white" : "bg-[#F3F6F4] text-[#586962]"
              }`}
            >
              <Plus className="w-3.5 h-3.5 inline mr-1" /> Add Block
            </button>
            {initialRoom && (
              <button
                type="button"
                onClick={() => setTab("room")}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                  tab === "room" ? "bg-[#0F5132] text-white" : "bg-[#F3F6F4] text-[#586962]"
                }`}
              >
                Edit Room ({initialRoom.room_code})
              </button>
            )}
          </div>

          <label className="cursor-pointer inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#DCE4DE] bg-[#F8FAF8] hover:bg-[#EDF4EF] text-[11px] font-medium text-[#17211C]">
            <Upload className="w-3.5 h-3.5 text-[#16865B]" />
            Attach Plan Reference
            <input
              type="file"
              accept=".svg,.png,.jpg,.jpeg,.json"
              onChange={handlePlanReferenceUpload}
              className="hidden"
            />
          </label>
        </div>

        {tab === "building" && (
          <form onSubmit={handleSaveBuilding} className="space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-[#586962] mb-1">Target Building</label>
                <select
                  value={selectedBuildingId}
                  onChange={(e) => handleBuildingPick(Number(e.target.value))}
                  className="w-full h-9 px-2.5 rounded-lg border border-[#DCE4DE] bg-white text-[#17211C]"
                >
                  {buildings.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.code})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-[#586962] mb-1">Provenance Source</label>
                <select
                  value={bForm.source}
                  onChange={(e) => setBForm({ ...bForm, source: e.target.value as any })}
                  className="w-full h-9 px-2.5 rounded-lg border border-[#DCE4DE] bg-white text-[#17211C]"
                >
                  <option value="estimated">estimated (Design placeholder)</option>
                  <option value="uploaded">uploaded (Assisted floor plan)</option>
                  <option value="verified">verified (Surveyed institutional record)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <label className="block">
                <span className="font-semibold text-[#586962]">Site X</span>
                <input
                  type="number"
                  step="0.5"
                  value={bForm.site_x}
                  onChange={(e) => setBForm({ ...bForm, site_x: Number(e.target.value) })}
                  className="mt-1 w-full h-8 px-2 rounded-md border border-[#DCE4DE]"
                />
              </label>
              <label className="block">
                <span className="font-semibold text-[#586962]">Site Z</span>
                <input
                  type="number"
                  step="0.5"
                  value={bForm.site_z}
                  onChange={(e) => setBForm({ ...bForm, site_z: Number(e.target.value) })}
                  className="mt-1 w-full h-8 px-2 rounded-md border border-[#DCE4DE]"
                />
              </label>
              <label className="block">
                <span className="font-semibold text-[#586962]">Width (m)</span>
                <input
                  type="number"
                  min="6"
                  max="48"
                  step="0.5"
                  value={bForm.footprint_w}
                  onChange={(e) => setBForm({ ...bForm, footprint_w: Number(e.target.value) })}
                  className="mt-1 w-full h-8 px-2 rounded-md border border-[#DCE4DE]"
                />
              </label>
              <label className="block">
                <span className="font-semibold text-[#586962]">Depth (m)</span>
                <input
                  type="number"
                  min="6"
                  max="36"
                  step="0.5"
                  value={bForm.footprint_d}
                  onChange={(e) => setBForm({ ...bForm, footprint_d: Number(e.target.value) })}
                  className="mt-1 w-full h-8 px-2 rounded-md border border-[#DCE4DE]"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <label className="block">
                <span className="font-semibold text-[#586962]">Storeys</span>
                <input
                  type="number"
                  min="1"
                  max="8"
                  value={bForm.schematic_floors}
                  onChange={(e) => setBForm({ ...bForm, schematic_floors: Number(e.target.value) })}
                  className="mt-1 w-full h-8 px-2 rounded-md border border-[#DCE4DE]"
                />
              </label>
              <label className="block">
                <span className="font-semibold text-[#586962]">Floor Height (m)</span>
                <input
                  type="number"
                  min="2.5"
                  max="6"
                  step="0.1"
                  value={bForm.floor_height}
                  onChange={(e) => setBForm({ ...bForm, floor_height: Number(e.target.value) })}
                  className="mt-1 w-full h-8 px-2 rounded-md border border-[#DCE4DE]"
                />
              </label>
              <label className="block">
                <span className="font-semibold text-[#586962]">Roof Style</span>
                <select
                  value={bForm.roof_type}
                  onChange={(e) => setBForm({ ...bForm, roof_type: e.target.value })}
                  className="mt-1 w-full h-8 px-2 rounded-md border border-[#DCE4DE] bg-white"
                >
                  <option value="hipped">Hipped (Terracotta)</option>
                  <option value="parapet">Flat Parapet</option>
                </select>
              </label>
              <label className="block">
                <span className="font-semibold text-[#586962]">Roof Color</span>
                <input
                  type="color"
                  value={bForm.roof_color}
                  onChange={(e) => setBForm({ ...bForm, roof_color: e.target.value })}
                  className="mt-1 w-full h-8 p-0.5 rounded-md border border-[#DCE4DE] bg-white"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <label className="block sm:col-span-2">
                <span className="font-semibold text-[#586962]">Source Reference / Note</span>
                <input
                  type="text"
                  value={bForm.source_ref}
                  onChange={(e) => setBForm({ ...bForm, source_ref: e.target.value })}
                  placeholder="URL, sheet name, or manual note"
                  className="mt-1 w-full h-8 px-2.5 rounded-md border border-[#DCE4DE]"
                />
              </label>
              <label className="block">
                <span className="font-semibold text-[#586962]">Recorded Date</span>
                <input
                  type="date"
                  value={bForm.source_date}
                  onChange={(e) => setBForm({ ...bForm, source_date: e.target.value })}
                  className="mt-1 w-full h-8 px-2 rounded-md border border-[#DCE4DE]"
                />
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[#E7ECE9]">
              <Button type="button" variant="outline" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" loading={busy} icon={<Save className="w-3.5 h-3.5" />}>
                Save Building Geometry
              </Button>
            </div>
          </form>
        )}

        {tab === "new-building" && (
          <form onSubmit={handleCreateBuilding} className="space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <label className="block">
                <span className="font-semibold text-[#586962]">Code *</span>
                <input
                  required
                  value={newBForm.code}
                  onChange={(e) => setNewBForm({ ...newBForm, code: e.target.value })}
                  placeholder="e.g. BLK-D"
                  className="mt-1 w-full h-8 px-2.5 rounded-md border border-[#DCE4DE]"
                />
              </label>
              <label className="block">
                <span className="font-semibold text-[#586962]">Building Name *</span>
                <input
                  required
                  value={newBForm.name}
                  onChange={(e) => setNewBForm({ ...newBForm, name: e.target.value })}
                  placeholder="e.g. Research Annex"
                  className="mt-1 w-full h-8 px-2.5 rounded-md border border-[#DCE4DE]"
                />
              </label>
              <label className="block">
                <span className="font-semibold text-[#586962]">Short Label *</span>
                <input
                  required
                  value={newBForm.short_name}
                  onChange={(e) => setNewBForm({ ...newBForm, short_name: e.target.value })}
                  placeholder="e.g. Annex D"
                  className="mt-1 w-full h-8 px-2.5 rounded-md border border-[#DCE4DE]"
                />
              </label>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <label className="block">
                <span className="font-semibold text-[#586962]">Site X</span>
                <input
                  type="number"
                  value={newBForm.site_x}
                  onChange={(e) => setNewBForm({ ...newBForm, site_x: Number(e.target.value) })}
                  className="mt-1 w-full h-8 px-2 rounded-md border border-[#DCE4DE]"
                />
              </label>
              <label className="block">
                <span className="font-semibold text-[#586962]">Site Z</span>
                <input
                  type="number"
                  value={newBForm.site_z}
                  onChange={(e) => setNewBForm({ ...newBForm, site_z: Number(e.target.value) })}
                  className="mt-1 w-full h-8 px-2 rounded-md border border-[#DCE4DE]"
                />
              </label>
              <label className="block">
                <span className="font-semibold text-[#586962]">Storeys</span>
                <input
                  type="number"
                  min="1"
                  max="8"
                  value={newBForm.schematic_floors}
                  onChange={(e) => setNewBForm({ ...newBForm, schematic_floors: Number(e.target.value) })}
                  className="mt-1 w-full h-8 px-2 rounded-md border border-[#DCE4DE]"
                />
              </label>
              <label className="block">
                <span className="font-semibold text-[#586962]">Roof Type</span>
                <select
                  value={newBForm.roof_type}
                  onChange={(e) => setNewBForm({ ...newBForm, roof_type: e.target.value })}
                  className="mt-1 w-full h-8 px-2 rounded-md border border-[#DCE4DE] bg-white"
                >
                  <option value="hipped">Hipped</option>
                  <option value="parapet">Parapet</option>
                </select>
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-[#E7ECE9]">
              <Button type="button" variant="outline" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" loading={busy} icon={<Plus className="w-3.5 h-3.5" />}>
                Create Schematic Block
              </Button>
            </div>
          </form>
        )}

        {tab === "room" && initialRoom && (
          <form onSubmit={handleSaveRoom} className="space-y-3 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <label className="block sm:col-span-2">
                <span className="font-semibold text-[#586962]">Wing / Zone</span>
                <input
                  value={rForm.wing}
                  onChange={(e) => setRForm({ ...rForm, wing: e.target.value })}
                  className="mt-1 w-full h-8 px-2.5 rounded-md border border-[#DCE4DE]"
                />
              </label>
              <label className="block">
                <span className="font-semibold text-[#586962]">Bay X</span>
                <input
                  type="number"
                  value={rForm.x_pos}
                  onChange={(e) => setRForm({ ...rForm, x_pos: Number(e.target.value) })}
                  className="mt-1 w-full h-8 px-2 rounded-md border border-[#DCE4DE]"
                />
              </label>
              <label className="block">
                <span className="font-semibold text-[#586962]">Bay Y</span>
                <input
                  type="number"
                  value={rForm.y_pos}
                  onChange={(e) => setRForm({ ...rForm, y_pos: Number(e.target.value) })}
                  className="mt-1 w-full h-8 px-2 rounded-md border border-[#DCE4DE]"
                />
              </label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <label className="block">
                <span className="font-semibold text-[#586962]">Capacity</span>
                <input
                  type="number"
                  min="1"
                  max="500"
                  value={rForm.capacity}
                  onChange={(e) => setRForm({ ...rForm, capacity: Number(e.target.value) })}
                  className="mt-1 w-full h-8 px-2 rounded-md border border-[#DCE4DE]"
                />
              </label>
              <label className="block">
                <span className="font-semibold text-[#586962]">Provenance</span>
                <select
                  value={rForm.source}
                  onChange={(e) => setRForm({ ...rForm, source: e.target.value as any })}
                  className="mt-1 w-full h-8 px-2 rounded-md border border-[#DCE4DE] bg-white"
                >
                  <option value="estimated">estimated</option>
                  <option value="uploaded">uploaded</option>
                  <option value="verified">verified</option>
                </select>
              </label>
              <label className="block">
                <span className="font-semibold text-[#586962]">Recorded Date</span>
                <input
                  type="date"
                  value={rForm.source_date}
                  onChange={(e) => setRForm({ ...rForm, source_date: e.target.value })}
                  className="mt-1 w-full h-8 px-2 rounded-md border border-[#DCE4DE]"
                />
              </label>
            </div>
            <label className="block">
              <span className="font-semibold text-[#586962]">Source Reference</span>
              <input
                value={rForm.source_ref}
                onChange={(e) => setRForm({ ...rForm, source_ref: e.target.value })}
                className="mt-1 w-full h-8 px-2.5 rounded-md border border-[#DCE4DE]"
              />
            </label>
            <div className="flex justify-end gap-2 pt-2 border-t border-[#E7ECE9]">
              <Button type="button" variant="outline" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" loading={busy} icon={<Save className="w-3.5 h-3.5" />}>
                Save Room Metadata
              </Button>
            </div>
          </form>
        )}
      </div>
    </Modal>
  );
};

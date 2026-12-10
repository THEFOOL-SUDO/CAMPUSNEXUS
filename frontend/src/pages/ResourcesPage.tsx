import React, { useEffect, useState } from "react";
import { Building2, Edit3, FlaskConical, Plus, Search, Trash2 } from "lucide-react";
import { api } from "../api/client";
import { Badge, StatusBadge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { ConfirmDialog, Modal } from "../components/ui/Modal";
import { PageHeader } from "../components/ui/PageHeader";
import { TableSkeleton } from "../components/ui/Skeleton";
import { useToast } from "../components/ui/Toast";
import { useWorkspace } from "../context/WorkspaceContext";
import { RoomItem } from "../types";

export const ResourcesPage: React.FC = () => {
  const [rooms, setRooms] = useState<RoomItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("ALL");
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<RoomItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<RoomItem | null>(null);

  const [form, setForm] = useState({
    room_code: "",
    name: "",
    building: "Academic Block A",
    floor: 1,
    capacity: 60,
    room_type: "classroom",
    is_available: true,
    unavailable_reason: "",
    equipment_text: "Projector, Smart Board",
  });

  const { pushToast } = useToast();
  const { workspace, workspaceRevision } = useWorkspace();

  const loadRooms = async () => {
    setLoading(true);
    try {
      const data = await api.getResources();
      setRooms(data.rooms || []);
    } catch (err: any) {
      pushToast({ type: "error", title: "Failed to load rooms", description: err.message });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadRooms();
  }, [workspace, workspaceRevision]);

  const openCreate = () => {
    setEditing(null);
    setForm({
      room_code: "",
      name: "",
      building: "Academic Block A",
      floor: 1,
      capacity: 60,
      room_type: "classroom",
      is_available: true,
      unavailable_reason: "",
      equipment_text: "Projector, Smart Board",
    });
    setModalOpen(true);
  };

  const openEdit = (r: RoomItem) => {
    setEditing(r);
    setForm({
      room_code: r.room_code,
      name: r.name,
      building: r.building,
      floor: r.floor,
      capacity: r.capacity,
      room_type: r.room_type,
      is_available: r.is_available,
      unavailable_reason: r.unavailable_reason || "",
      equipment_text: (r.equipment || []).join(", "),
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const equipment_names = form.equipment_text
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    try {
      if (editing) {
        await api.updateRoom(editing.id, {
          name: form.name,
          building: form.building,
          floor: Number(form.floor),
          capacity: Number(form.capacity),
          room_type: form.room_type,
          is_available: form.is_available,
          unavailable_reason: form.is_available ? null : form.unavailable_reason || "Offline",
          equipment_names,
        });
        pushToast({ type: "success", title: `Updated ${form.name}` });
      } else {
        await api.createRoom({
          room_code: form.room_code,
          name: form.name,
          building: form.building,
          floor: Number(form.floor),
          capacity: Number(form.capacity),
          room_type: form.room_type,
          is_available: form.is_available,
          unavailable_reason: form.is_available ? null : form.unavailable_reason || "Offline",
          equipment_names,
        });
        pushToast({ type: "success", title: `Added ${form.name}` });
      }
      setModalOpen(false);
      await loadRooms();
    } catch (err: any) {
      pushToast({ type: "error", title: "Save failed", description: err.message });
    }
  };

  const toggleAvailability = async (r: RoomItem) => {
    try {
      await api.updateRoom(r.id, {
        is_available: !r.is_available,
        unavailable_reason: r.is_available ? "Marked unavailable by administrator" : null,
      });
      pushToast({
        type: "info",
        title: `${r.name} marked ${r.is_available ? "Unavailable" : "Available"}`,
      });
      await loadRooms();
    } catch (err: any) {
      pushToast({ type: "error", title: "Update failed", description: err.message });
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await api.deleteRoom(deleteTarget.id);
      pushToast({ type: "success", title: `Removed ${deleteTarget.name}` });
      setDeleteTarget(null);
      await loadRooms();
    } catch (err: any) {
      pushToast({ type: "error", title: "Delete failed", description: err.message });
    }
  };

  const filtered = rooms.filter((r) => {
    if (typeFilter !== "ALL" && r.room_type !== typeFilter) return false;
    if (search) {
      const q = search.toLowerCase();
      return (
        r.name.toLowerCase().includes(q) ||
        r.room_code.toLowerCase().includes(q) ||
        r.building.toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <div className="space-y-5">
      <PageHeader
        title="Rooms & Laboratories Inventory"
        subtitle={`${rooms.filter((r) => r.room_type !== "laboratory").length} classrooms • ${rooms.filter((r) => r.room_type === "laboratory").length} laboratories • Real-time equipment & availability`}
        actions={
          <Button icon={<Plus className="w-4 h-4" />} onClick={openCreate}>
            Add Room / Lab
          </Button>
        }
      />

      <Card padding={false} className="p-4">
        <div className="flex flex-col sm:flex-row gap-3 justify-between">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-[#5B6D67] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter by room name, code, or building..."
              className="w-full h-9 pl-9 pr-3 rounded-lg border border-[#DCE3DF] text-xs sm:text-sm"
            />
          </div>
          <div className="flex gap-1.5">
            {["ALL", "classroom", "laboratory", "seminar_hall"].map((t) => (
              <button
                key={t}
                onClick={() => setTypeFilter(t)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${
                  typeFilter === t
                    ? "bg-[#102D26] text-white border-[#102D26]"
                    : "bg-white text-[#5B6D67] border-[#DCE3DF] hover:bg-[#F5F7F6]"
                }`}
              >
                {t === "ALL" ? "All" : t === "laboratory" ? "Laboratories" : t === "classroom" ? "Classrooms" : "Seminar"}
              </button>
            ))}
          </div>
        </div>
      </Card>

      {loading ? (
        <TableSkeleton />
      ) : (
        <Card padding={false} className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#F5F7F6] border-b border-[#DCE3DF] text-[11px] uppercase text-[#5B6D67]">
                <th className="p-3">Room</th>
                <th className="p-3">Building & Floor</th>
                <th className="p-3">Type</th>
                <th className="p-3">Capacity</th>
                <th className="p-3">Equipment</th>
                <th className="p-3">Utilization</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFF3F1]">
              {filtered.map((r) => (
                <tr key={r.id} className="hover:bg-[#F9FBFA]">
                  <td className="p-3">
                    <div className="flex items-center gap-2">
                      {r.room_type === "laboratory" ? (
                        <FlaskConical className="w-4 h-4 text-[#3B82F6] shrink-0" />
                      ) : (
                        <Building2 className="w-4 h-4 text-[#167A55] shrink-0" />
                      )}
                      <div>
                        <div className="font-semibold text-[#0F1E1A]">{r.name}</div>
                        <div className="text-[11px] text-[#5B6D67]">{r.room_code}</div>
                      </div>
                    </div>
                  </td>
                  <td className="p-3">
                    {r.building} • Floor {r.floor}
                  </td>
                  <td className="p-3 capitalize">{r.room_type.replace("_", " ")}</td>
                  <td className="p-3 font-semibold tabular-nums">{r.capacity} seats</td>
                  <td className="p-3">
                    <div className="flex flex-wrap gap-1">
                      {(r.equipment || []).map((eq) => (
                        <Badge key={eq} tone="neutral">{eq}</Badge>
                      ))}
                    </div>
                  </td>
                  <td className="p-3 tabular-nums">
                    <div className="flex items-center gap-2">
                      <span>{r.used_hours ?? 0}/40h ({r.utilization_pct ?? 0}%)</span>
                      <div className="w-14 h-1.5 rounded-full bg-[#E3EAE6] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#3B82F6]"
                          style={{ width: `${Math.min(100, r.utilization_pct ?? 0)}%` }}
                        />
                      </div>
                    </div>
                  </td>
                  <td className="p-3">
                    <button onClick={() => toggleAvailability(r)} title="Toggle availability">
                      <StatusBadge status={r.is_available ? "AVAILABLE" : "UNAVAILABLE"} />
                    </button>
                  </td>
                  <td className="p-3 text-right space-x-1 whitespace-nowrap">
                    <Button variant="ghost" size="sm" icon={<Edit3 className="w-3.5 h-3.5" />} onClick={() => openEdit(r)} />
                    <Button variant="ghost" size="sm" icon={<Trash2 className="w-3.5 h-3.5 text-[#D94F4F]" />} onClick={() => setDeleteTarget(r)} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? `Edit ${editing.name}` : "Add Classroom or Laboratory"}>
        <form onSubmit={handleSave} className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium mb-1">Room Code</label>
              <input
                required
                disabled={Boolean(editing)}
                value={form.room_code}
                onChange={(e) => setForm({ ...form, room_code: e.target.value })}
                placeholder="RM-C101"
                className="w-full h-9 px-3 rounded-lg border border-[#DCE3DF] disabled:bg-[#F5F7F6]"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Room Name</label>
              <input
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Classroom C-101"
                className="w-full h-9 px-3 rounded-lg border border-[#DCE3DF]"
              />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block font-medium mb-1">Building</label>
              <input
                required
                value={form.building}
                onChange={(e) => setForm({ ...form, building: e.target.value })}
                className="w-full h-9 px-3 rounded-lg border border-[#DCE3DF]"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Floor</label>
              <input
                type="number"
                min={0}
                max={20}
                value={form.floor}
                onChange={(e) => setForm({ ...form, floor: Number(e.target.value) })}
                className="w-full h-9 px-3 rounded-lg border border-[#DCE3DF]"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Capacity</label>
              <input
                type="number"
                min={5}
                max={500}
                value={form.capacity}
                onChange={(e) => setForm({ ...form, capacity: Number(e.target.value) })}
                className="w-full h-9 px-3 rounded-lg border border-[#DCE3DF]"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium mb-1">Type</label>
              <select
                value={form.room_type}
                onChange={(e) => setForm({ ...form, room_type: e.target.value })}
                className="w-full h-9 px-3 rounded-lg border border-[#DCE3DF] bg-white"
              >
                <option value="classroom">Classroom</option>
                <option value="laboratory">Laboratory</option>
                <option value="seminar_hall">Seminar Hall</option>
              </select>
            </div>
            <div className="flex items-end pb-2">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.is_available}
                  onChange={(e) => setForm({ ...form, is_available: e.target.checked })}
                  className="accent-[#167A55]"
                />
                <span className="font-medium">Available for Scheduling</span>
              </label>
            </div>
          </div>
          <div>
            <label className="block font-medium mb-1">Equipment (comma-separated)</label>
            <input
              value={form.equipment_text}
              onChange={(e) => setForm({ ...form, equipment_text: e.target.value })}
              className="w-full h-9 px-3 rounded-lg border border-[#DCE3DF]"
            />
          </div>
          <div className="pt-2 flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit">Save Room</Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title={`Delete ${deleteTarget?.name}?`}
        description="Deleting this room will remove it from the campus resource inventory and any linked equipment."
        confirmLabel="Delete Room"
      />
    </div>
  );
};

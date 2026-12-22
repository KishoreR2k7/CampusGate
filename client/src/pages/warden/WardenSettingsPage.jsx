import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { http } from '../../api/http';
import { useAuth } from '../../context/AuthContext';
import { Badge, Button, Card, Skeleton, StatusChip, useToast } from '../../components/ui';

export function WardenSettingsPage() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const campusId = user?.campusId || 1;

  const [exportDate, setExportDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [staffForm, setStaffForm] = useState({ name: '', email: '', phone: '', password: '' });
  const [winEdits, setWinEdits] = useState({});

  const { data: winData, isLoading: winLoading } = useQuery({
    queryKey: ['warden-windows', campusId],
    queryFn: async () => (await http.get(`/warden/${campusId}/windows`)).data,
  });

  const { data: restData } = useQuery({
    queryKey: ['warden-restaurants', campusId],
    queryFn: async () => (await http.get(`/warden/${campusId}/restaurants`)).data,
  });

  const { data: blockData } = useQuery({
    queryKey: ['warden-blocks', campusId],
    queryFn: async () => (await http.get(`/warden/${campusId}/blocks`)).data,
  });

  const { data: staffData } = useQuery({
    queryKey: ['warden-gate-staff', campusId],
    queryFn: async () => (await http.get(`/warden/${campusId}/gate-staff`)).data,
  });

  const saveWinMut = useMutation({
    mutationFn: async (payload) => (await http.put(`/warden/${campusId}/windows`, payload)).data,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['warden-windows', campusId] });
      showToast('Window saved', 'success');
    },
    onError: (err) => showToast(err?.response?.data?.error?.message || 'Update failed', 'error'),
  });

  const toggleRestMut = useMutation({
    mutationFn: async (payload) => (await http.put(`/warden/${campusId}/restaurants`, payload)).data,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['warden-restaurants', campusId] });
      showToast('Restaurant approval updated', 'success');
    },
    onError: (err) => showToast(err?.response?.data?.error?.message || 'Update failed', 'error'),
  });

  const toggleBlockMut = useMutation({
    mutationFn: async (payload) => (await http.put(`/warden/${campusId}/blocks`, payload)).data,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['warden-blocks', campusId] });
      showToast('Block access updated', 'success');
    },
    onError: (err) => showToast(err?.response?.data?.error?.message || 'Update failed', 'error'),
  });

  const inviteMut = useMutation({
    mutationFn: async () => (await http.post(`/warden/${campusId}/gate-staff`, staffForm)).data,
    onSuccess: () => {
      setStaffForm({ name: '', email: '', phone: '', password: '' });
      queryClient.invalidateQueries({ queryKey: ['warden-gate-staff', campusId] });
      showToast('Gate staff invited', 'success');
    },
    onError: (err) => showToast(err?.response?.data?.error?.message || 'Invite failed', 'error'),
  });

  const handleExportCsv = async () => {
    try {
      const res = await http.get(`/warden/${campusId}/export?date=${exportDate}`, {
        responseType: 'blob',
      });
      const url = window.URL.createObjectURL(new Blob([res.data], { type: 'text/csv' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `handoffs-${exportDate}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      showToast('CSV exported', 'success');
    } catch {
      showToast('Failed to export CSV', 'error');
    }
  };

  const windows = winData?.windows || [];
  const restaurants = restData?.restaurants || [];
  const blocks = blockData?.blocks || [];
  const staff = staffData?.staff || [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[28px] font-extrabold tracking-[-1px] text-ink">Settings</h1>
        <p className="text-[13px] text-muted">
          Configure delivery windows, hostel block access, approved restaurants, gate staff, and CSV logs.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
        {/* Left Column: Window Schedules + Block Access */}
        <div className="space-y-5">
          <Card className="p-5 space-y-4">
            <h2 className="text-[20px] font-extrabold tracking-[-0.5px] text-ink">Window time</h2>
            {winLoading ? (
              <Skeleton className="h-24 w-full" />
            ) : (
              <div className="space-y-4">
                {windows.map((w) => {
                  const draft = winEdits[w.id] || {
                    startTime: w.startTime.slice(0, 5),
                    endTime: w.endTime.slice(0, 5),
                    cutoffMinutes: w.cutoffMinutes,
                    active: w.active,
                  };
                  const setDraft = (patch) =>
                    setWinEdits((prev) => ({ ...prev, [w.id]: { ...draft, ...patch } }));

                  return (
                    <div
                      key={w.id}
                      className="p-3.5 rounded-[14px] border border-line space-y-3 bg-[#FAFBFB]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <div className="text-[14px] font-bold text-ink">{w.label}</div>
                          <div className="text-[12px] text-muted">
                            {w.dayOfWeek === null ? 'Daily' : 'Sunday'}
                          </div>
                        </div>
                        <label className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-ink cursor-pointer">
                          <input
                            type="checkbox"
                            checked={draft.active}
                            onChange={(e) => setDraft({ active: e.target.checked })}
                            className="accent-success"
                          />
                          Active
                        </label>
                      </div>

                      <div className="grid grid-cols-3 gap-2 text-[12px]">
                        <label className="block space-y-1">
                          <span className="font-semibold text-muted">Start</span>
                          <input
                            type="time"
                            value={draft.startTime}
                            onChange={(e) => setDraft({ startTime: e.target.value })}
                            className="w-full px-2.5 py-2 rounded-xl border border-line bg-white text-[13px]"
                          />
                        </label>
                        <label className="block space-y-1">
                          <span className="font-semibold text-muted">End</span>
                          <input
                            type="time"
                            value={draft.endTime}
                            onChange={(e) => setDraft({ endTime: e.target.value })}
                            className="w-full px-2.5 py-2 rounded-xl border border-line bg-white text-[13px]"
                          />
                        </label>
                        <label className="block space-y-1">
                          <span className="font-semibold text-muted">Cut-off min</span>
                          <input
                            type="number"
                            min={5}
                            max={120}
                            value={draft.cutoffMinutes}
                            onChange={(e) => setDraft({ cutoffMinutes: Number(e.target.value) })}
                            className="w-full px-2.5 py-2 rounded-xl border border-line bg-white text-[13px]"
                          />
                        </label>
                      </div>

                      <Button
                        size="sm"
                        disabled={saveWinMut.isPending}
                        onClick={() =>
                          saveWinMut.mutate({
                            windowId: w.id,
                            startTime: draft.startTime,
                            endTime: draft.endTime,
                            cutoffMinutes: draft.cutoffMinutes,
                            active: draft.active,
                          })
                        }
                      >
                        Save window
                      </Button>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          <Card className="p-5 space-y-3">
            <h2 className="text-[20px] font-extrabold tracking-[-0.5px] text-ink">Block access</h2>
            <div className="divide-y divide-[#EEEEEE]">
              {blocks.map((b) => (
                <div key={b.id} className="py-3 flex items-center justify-between gap-2">
                  <span className="text-[14px] font-semibold text-ink">{b.name}</span>
                  <button
                    type="button"
                    aria-label={`Toggle ${b.name} access`}
                    aria-pressed={b.accessEnabled}
                    disabled={toggleBlockMut.isPending}
                    onClick={() =>
                      toggleBlockMut.mutate({ blockId: b.id, accessEnabled: !b.accessEnabled })
                    }
                    className="p-1.5 rounded-xl hover:bg-[#F3F4F5] inline-flex items-center gap-2 text-[12px] font-semibold text-muted"
                  >
                    <span>{b.accessEnabled ? 'Enabled' : 'Paused'}</span>
                    <span className={`cg-toggle ${b.accessEnabled ? 'on' : ''}`}>
                      <span className="cg-toggle-knob" />
                    </span>
                  </button>
                </div>
              ))}
            </div>
          </Card>
        </div>

        {/* Right Column: Approved Restaurants + Gate Staff + CSV Export */}
        <div className="space-y-5">
          <Card className="p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[20px] font-extrabold tracking-[-0.5px] text-ink">
                Approved restaurants
              </h2>
              <Badge tone="neutral">
                {restaurants.filter((r) => r.approved).length}/{restaurants.length}
              </Badge>
            </div>
            <div className="divide-y divide-[#EEEEEE] max-h-[380px] overflow-y-auto">
              {restaurants.map((r) => (
                <div key={r.id} className="py-3 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[14px] font-bold text-ink flex items-center gap-1.5 truncate">
                      <span>{r.name}</span>
                      {r.vegOnly && <Badge tone="success">Veg</Badge>}
                    </div>
                    <div className="text-[12px] text-muted">
                      {r.cuisine} · {r.distanceKm} km · ★ {r.rating}
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label={`Toggle approval for ${r.name}`}
                    aria-pressed={r.approved}
                    disabled={toggleRestMut.isPending}
                    onClick={() =>
                      toggleRestMut.mutate({ restaurantId: r.id, approved: !r.approved })
                    }
                    className="p-1.5 rounded-xl hover:bg-[#F3F4F5] shrink-0"
                  >
                    <span className={`cg-toggle ${r.approved ? 'on' : ''}`}>
                      <span className="cg-toggle-knob" />
                    </span>
                  </button>
                </div>
              ))}
            </div>
          </Card>

          <Card className="p-5 space-y-3">
            <h2 className="text-[20px] font-extrabold tracking-[-0.5px] text-ink">
              Gate staff ({staff.length})
            </h2>
            <div className="divide-y divide-[#EEEEEE] max-h-36 overflow-y-auto">
              {staff.map((s) => (
                <div key={s.id} className="py-2 flex items-center justify-between text-[13px]">
                  <div>
                    <div className="font-semibold text-ink">{s.name}</div>
                    <div className="text-[12px] text-muted">{s.email}</div>
                  </div>
                  <StatusChip color={s.status === 'active' ? 'green' : 'grey'}>
                    {s.status}
                  </StatusChip>
                </div>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!staffForm.name || !staffForm.email) return;
                inviteMut.mutate();
              }}
              className="pt-2 border-t border-[#EAEBEC] grid grid-cols-1 sm:grid-cols-2 gap-2"
            >
              <input
                type="text"
                required
                placeholder="Staff name"
                value={staffForm.name}
                onChange={(e) => setStaffForm((s) => ({ ...s, name: e.target.value }))}
                className="px-3 py-2 rounded-xl border border-line text-[13px]"
              />
              <input
                type="email"
                required
                placeholder="Email address"
                value={staffForm.email}
                onChange={(e) => setStaffForm((s) => ({ ...s, email: e.target.value }))}
                className="px-3 py-2 rounded-xl border border-line text-[13px]"
              />
              <input
                type="tel"
                placeholder="Phone (optional)"
                value={staffForm.phone}
                onChange={(e) => setStaffForm((s) => ({ ...s, phone: e.target.value }))}
                className="px-3 py-2 rounded-xl border border-line text-[13px]"
              />
              <Button type="submit" size="sm" disabled={inviteMut.isPending}>
                {inviteMut.isPending ? 'Adding...' : 'Invite staff'}
              </Button>
            </form>
          </Card>

          <Card className="p-5 flex flex-wrap items-center justify-between gap-3">
            <label className="block flex-1 min-w-[160px]">
              <span className="text-[12px] font-semibold text-muted block mb-1">Handoff date</span>
              <input
                type="date"
                value={exportDate}
                onChange={(e) => setExportDate(e.target.value)}
                aria-label="Export date"
                className="w-full px-3 py-2 rounded-xl border border-line text-[13px] bg-white text-ink"
              />
            </label>
            <Button variant="secondary" onClick={handleExportCsv} className="self-end">
              <Download className="w-4 h-4" aria-hidden="true" />
              Export log (CSV)
            </Button>
          </Card>
        </div>
      </div>
    </div>
  );
}

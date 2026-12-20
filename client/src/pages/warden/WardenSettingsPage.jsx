import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, Clock, Download, Store, UserPlus } from 'lucide-react';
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
      showToast('Window schedule updated', 'success');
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
      showToast('Hostel block access updated', 'success');
    },
    onError: (err) => showToast(err?.response?.data?.error?.message || 'Update failed', 'error'),
  });

  const inviteMut = useMutation({
    mutationFn: async () => (await http.post(`/warden/${campusId}/gate-staff`, staffForm)).data,
    onSuccess: () => {
      setStaffForm({ name: '', email: '', phone: '', password: '' });
      queryClient.invalidateQueries({ queryKey: ['warden-gate-staff', campusId] });
      showToast('Gate staff account created', 'success');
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
      a.download = `campus-gate-log-${exportDate}.csv`;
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
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-bold text-ink">W2 Hostel & Gate Settings</h1>
          <p className="text-[13px] text-muted">
            Configure approved restaurants, window timings, hostel block access, gate staff, and CSV exports.
          </p>
        </div>

        {/* Export Log CSV */}
        <div className="flex items-center gap-2">
          <input
            type="date"
            value={exportDate}
            onChange={(e) => setExportDate(e.target.value)}
            aria-label="Export date"
            className="px-3 py-1.5 rounded-lg border border-line text-[13px] bg-white text-ink"
          />
          <Button variant="secondary" onClick={handleExportCsv}>
            <Download className="w-4 h-4" />
            Export CSV
          </Button>
        </div>
      </div>

      {/* Window Times Editor */}
      <Card className="p-4 space-y-3">
        <div className="flex items-center gap-2 text-[16px] font-bold text-ink">
          <Clock className="w-4 h-4 text-accent" />
          Delivery Window Schedules
        </div>
        {winLoading ? (
          <Skeleton className="h-24 w-full" />
        ) : (
          <div className="space-y-3">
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
                  className="p-3 rounded-xl border border-line flex flex-wrap items-center justify-between gap-3 bg-[#F8F9FA]"
                >
                  <div className="min-w-[180px]">
                    <div className="text-[14px] font-bold text-ink">{w.label}</div>
                    <div className="text-[12px] text-muted">
                      {w.dayOfWeek === null ? 'Daily' : 'Sunday'}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[13px]">
                    <input
                      type="time"
                      value={draft.startTime}
                      onChange={(e) => setDraft({ startTime: e.target.value })}
                      className="px-2 py-1 rounded-lg border border-line bg-white"
                    />
                    <span>to</span>
                    <input
                      type="time"
                      value={draft.endTime}
                      onChange={(e) => setDraft({ endTime: e.target.value })}
                      className="px-2 py-1 rounded-lg border border-line bg-white"
                    />
                    <label className="flex items-center gap-1 text-[12px] text-muted">
                      Cut-off (min):
                      <input
                        type="number"
                        min={5}
                        max={120}
                        value={draft.cutoffMinutes}
                        onChange={(e) => setDraft({ cutoffMinutes: Number(e.target.value) })}
                        className="w-16 px-2 py-1 rounded-lg border border-line bg-white text-ink"
                      />
                    </label>
                    <label className="inline-flex items-center gap-1.5 text-[12px] font-semibold">
                      <input
                        type="checkbox"
                        checked={draft.active}
                        onChange={(e) => setDraft({ active: e.target.checked })}
                      />
                      Active
                    </label>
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
                      Save
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Block-wise Access Toggles */}
        <Card className="p-4 space-y-3">
          <div className="flex items-center gap-2 text-[16px] font-bold text-ink">
            <Building2 className="w-4 h-4 text-accent" />
            Hostel Block Access
          </div>
          <div className="divide-y divide-line">
            {blocks.map((b) => (
              <div key={b.id} className="py-2.5 flex items-center justify-between gap-2">
                <span className="text-[14px] font-medium text-ink">{b.name}</span>
                <div className="flex items-center gap-2">
                  <StatusChip color={b.accessEnabled ? 'green' : 'grey'}>
                    {b.accessEnabled ? 'Enabled' : 'Paused'}
                  </StatusChip>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={toggleBlockMut.isPending}
                    onClick={() =>
                      toggleBlockMut.mutate({ blockId: b.id, accessEnabled: !b.accessEnabled })
                    }
                  >
                    {b.accessEnabled ? 'Disable' : 'Enable'}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </Card>

        {/* Gate Staff List + Invite */}
        <Card className="p-4 space-y-3">
          <div className="flex items-center gap-2 text-[16px] font-bold text-ink">
            <UserPlus className="w-4 h-4 text-accent" />
            Gate Staff Accounts ({staff.length})
          </div>
          <div className="divide-y divide-line max-h-40 overflow-y-auto">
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
            className="pt-2 border-t border-line grid grid-cols-1 sm:grid-cols-2 gap-2"
          >
            <input
              type="text"
              required
              placeholder="Staff name"
              value={staffForm.name}
              onChange={(e) => setStaffForm((s) => ({ ...s, name: e.target.value }))}
              className="px-3 py-1.5 rounded-lg border border-line text-[13px]"
            />
            <input
              type="email"
              required
              placeholder="Email address"
              value={staffForm.email}
              onChange={(e) => setStaffForm((s) => ({ ...s, email: e.target.value }))}
              className="px-3 py-1.5 rounded-lg border border-line text-[13px]"
            />
            <input
              type="tel"
              placeholder="Phone (optional)"
              value={staffForm.phone}
              onChange={(e) => setStaffForm((s) => ({ ...s, phone: e.target.value }))}
              className="px-3 py-1.5 rounded-lg border border-line text-[13px]"
            />
            <Button type="submit" size="sm" disabled={inviteMut.isPending}>
              {inviteMut.isPending ? 'Adding...' : 'Invite Gate Staff'}
            </Button>
          </form>
        </Card>
      </div>

      {/* Approved Restaurants Toggle List */}
      <Card className="p-4 space-y-3">
        <div className="flex items-center gap-2 text-[16px] font-bold text-ink">
          <Store className="w-4 h-4 text-accent" />
          Campus-Approved Restaurants ({restaurants.filter((r) => r.approved).length}/
          {restaurants.length})
        </div>
        <div className="divide-y divide-line">
          {restaurants.map((r) => (
            <div key={r.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-[14px] font-bold text-ink flex items-center gap-2">
                  <span>{r.name}</span>
                  {r.vegOnly && <Badge tone="success">Pure Veg</Badge>}
                </div>
                <div className="text-[12px] text-muted">
                  {r.cuisine} • {r.distanceKm} km from gate • ★ {r.rating}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <StatusChip color={r.approved ? 'green' : 'grey'}>
                  {r.approved ? 'Approved' : 'Blocked'}
                </StatusChip>
                <Button
                  size="sm"
                  variant={r.approved ? 'secondary' : 'primary'}
                  disabled={toggleRestMut.isPending}
                  onClick={() =>
                    toggleRestMut.mutate({ restaurantId: r.id, approved: !r.approved })
                  }
                >
                  {r.approved ? 'Unapprove' : 'Approve'}
                </Button>
              </div>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

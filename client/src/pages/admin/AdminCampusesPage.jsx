import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, MapPin, Plus, Save, Trash2 } from 'lucide-react';
import { http } from '../../api/http';
import { Badge, Button, Card, Skeleton, StatusChip, useToast } from '../../components/ui';

export function AdminCampusesPage() {
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  const [form, setForm] = useState({
    name: '',
    city: '',
    gateName: 'Main Gate Security Post',
    gateLat: '11.4970',
    gateLng: '77.2770',
    blocksText: 'Block A, Block B',
  });
  const [editing, setEditing] = useState({});
  const [newBlockByCampus, setNewBlockByCampus] = useState({});

  const { data, isLoading } = useQuery({
    queryKey: ['admin-campuses'],
    queryFn: async () => (await http.get('/admin/campuses')).data,
  });

  const createMut = useMutation({
    mutationFn: async () =>
      (
        await http.post('/admin/campuses', {
          name: form.name,
          city: form.city,
          gateName: form.gateName,
          gateLat: Number(form.gateLat),
          gateLng: Number(form.gateLng),
          blocks: form.blocksText
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
        })
      ).data,
    onSuccess: () => {
      setForm({
        name: '',
        city: '',
        gateName: 'Main Gate Security Post',
        gateLat: '11.4970',
        gateLng: '77.2770',
        blocksText: 'Block A, Block B',
      });
      queryClient.invalidateQueries({ queryKey: ['admin-campuses'] });
      showToast('Campus created', 'success');
    },
    onError: (err) => showToast(err?.response?.data?.error?.message || 'Create failed', 'error'),
  });

  const updateMut = useMutation({
    mutationFn: async ({ id, payload }) =>
      (await http.put(`/admin/campuses/${id}`, payload)).data,
    onSuccess: (_, vars) => {
      setEditing((prev) => {
        const copy = { ...prev };
        delete copy[vars.id];
        return copy;
      });
      queryClient.invalidateQueries({ queryKey: ['admin-campuses'] });
      showToast('Campus updated', 'success');
    },
    onError: (err) => showToast(err?.response?.data?.error?.message || 'Update failed', 'error'),
  });

  const deleteMut = useMutation({
    mutationFn: async (id) => (await http.delete(`/admin/campuses/${id}`)).data,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-campuses'] });
      showToast('Campus deleted', 'info');
    },
    onError: (err) => showToast(err?.response?.data?.error?.message || 'Delete failed', 'error'),
  });

  const addBlockMut = useMutation({
    mutationFn: async ({ campusId, name }) =>
      (await http.post(`/admin/campuses/${campusId}/blocks`, { name })).data,
    onSuccess: (_, vars) => {
      setNewBlockByCampus((p) => ({ ...p, [vars.campusId]: '' }));
      queryClient.invalidateQueries({ queryKey: ['admin-campuses'] });
      showToast('Hostel block added', 'success');
    },
    onError: (err) => showToast(err?.response?.data?.error?.message || 'Add block failed', 'error'),
  });

  const toggleBlockMut = useMutation({
    mutationFn: async ({ blockId, accessEnabled }) =>
      (await http.put(`/admin/blocks/${blockId}`, { accessEnabled })).data,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['admin-campuses'] }),
  });

  const deleteBlockMut = useMutation({
    mutationFn: async (blockId) => (await http.delete(`/admin/blocks/${blockId}`)).data,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['admin-campuses'] }),
  });

  const campuses = data?.campuses || [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[22px] font-bold text-ink">A1 Campus Governance</h1>
        <p className="text-[13px] text-muted">
          Create and manage campuses, gate coordinates, and hostel blocks.
        </p>
      </div>

      {/* Add Campus Form */}
      <Card className="p-4 space-y-3">
        <div className="flex items-center gap-2 text-[15px] font-bold text-ink">
          <Plus className="w-4 h-4 text-accent" />
          Add New Campus
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMut.mutate();
          }}
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3"
        >
          <input
            type="text"
            required
            placeholder="Campus Name (e.g. PSG Tech Coimbatore)"
            value={form.name}
            onChange={(e) => setForm((s) => ({ ...s, name: e.target.value }))}
            className="px-3 py-2 rounded-xl border border-line text-[13px]"
          />
          <input
            type="text"
            required
            placeholder="City"
            value={form.city}
            onChange={(e) => setForm((s) => ({ ...s, city: e.target.value }))}
            className="px-3 py-2 rounded-xl border border-line text-[13px]"
          />
          <input
            type="text"
            required
            placeholder="Gate Desk Name"
            value={form.gateName}
            onChange={(e) => setForm((s) => ({ ...s, gateName: e.target.value }))}
            className="px-3 py-2 rounded-xl border border-line text-[13px]"
          />
          <input
            type="number"
            step="0.000001"
            required
            placeholder="Gate Lat"
            value={form.gateLat}
            onChange={(e) => setForm((s) => ({ ...s, gateLat: e.target.value }))}
            className="px-3 py-2 rounded-xl border border-line text-[13px]"
          />
          <input
            type="number"
            step="0.000001"
            required
            placeholder="Gate Lng"
            value={form.gateLng}
            onChange={(e) => setForm((s) => ({ ...s, gateLng: e.target.value }))}
            className="px-3 py-2 rounded-xl border border-line text-[13px]"
          />
          <div className="flex gap-2">
            <input
              type="text"
              placeholder="Hostel blocks (comma separated)"
              value={form.blocksText}
              onChange={(e) => setForm((s) => ({ ...s, blocksText: e.target.value }))}
              className="flex-1 px-3 py-2 rounded-xl border border-line text-[13px]"
            />
            <Button type="submit" disabled={createMut.isPending}>
              {createMut.isPending ? 'Adding...' : 'Create'}
            </Button>
          </div>
        </form>
      </Card>

      {/* Campus List */}
      {isLoading ? (
        <Skeleton className="h-44 w-full" />
      ) : (
        <div className="space-y-4">
          {campuses.map((c) => {
            const draft = editing[c.id];
            return (
              <Card key={c.id} className="p-4 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  {draft ? (
                    <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
                      <input
                        type="text"
                        value={draft.name}
                        onChange={(e) =>
                          setEditing((p) => ({ ...p, [c.id]: { ...draft, name: e.target.value } }))
                        }
                        className="px-2.5 py-1.5 rounded-lg border border-line text-[13px]"
                      />
                      <input
                        type="text"
                        value={draft.city}
                        onChange={(e) =>
                          setEditing((p) => ({ ...p, [c.id]: { ...draft, city: e.target.value } }))
                        }
                        className="px-2.5 py-1.5 rounded-lg border border-line text-[13px]"
                      />
                      <input
                        type="text"
                        value={draft.gateName}
                        onChange={(e) =>
                          setEditing((p) => ({ ...p, [c.id]: { ...draft, gateName: e.target.value } }))
                        }
                        className="px-2.5 py-1.5 rounded-lg border border-line text-[13px]"
                      />
                      <input
                        type="number"
                        step="0.000001"
                        value={draft.gateLat}
                        onChange={(e) =>
                          setEditing((p) => ({
                            ...p,
                            [c.id]: { ...draft, gateLat: Number(e.target.value) },
                          }))
                        }
                        className="px-2.5 py-1.5 rounded-lg border border-line text-[13px]"
                      />
                      <input
                        type="number"
                        step="0.000001"
                        value={draft.gateLng}
                        onChange={(e) =>
                          setEditing((p) => ({
                            ...p,
                            [c.id]: { ...draft, gateLng: Number(e.target.value) },
                          }))
                        }
                        className="px-2.5 py-1.5 rounded-lg border border-line text-[13px]"
                      />
                    </div>
                  ) : (
                    <div>
                      <div className="flex items-center gap-2">
                        <Building2 className="w-4 h-4 text-accent" />
                        <h2 className="text-[16px] font-bold text-ink">{c.name}</h2>
                        <Badge tone="neutral">ID #{c.id}</Badge>
                        <Badge tone="accent">{c.userCount} users</Badge>
                      </div>
                      <div className="text-[12px] text-muted mt-1 flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-accent" />
                        {c.city} • {c.gateName} ({c.gateLat}, {c.gateLng})
                      </div>
                    </div>
                  )}

                  <div className="flex items-center gap-2">
                    {draft ? (
                      <>
                        <Button
                          size="sm"
                          disabled={updateMut.isPending}
                          onClick={() => updateMut.mutate({ id: c.id, payload: draft })}
                        >
                          <Save className="w-3.5 h-3.5" /> Save
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            setEditing((p) => {
                              const cp = { ...p };
                              delete cp[c.id];
                              return cp;
                            })
                          }
                        >
                          Cancel
                        </Button>
                      </>
                    ) : (
                      <>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() =>
                            setEditing((p) => ({
                              ...p,
                              [c.id]: {
                                name: c.name,
                                city: c.city,
                                gateName: c.gateName,
                                gateLat: c.gateLat,
                                gateLng: c.gateLng,
                              },
                            }))
                          }
                        >
                          Edit
                        </Button>
                        {c.id !== 1 && (
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={deleteMut.isPending}
                            onClick={() => deleteMut.mutate(c.id)}
                          >
                            <Trash2 className="w-3.5 h-3.5 text-red-600" />
                          </Button>
                        )}
                      </>
                    )}
                  </div>
                </div>

                {/* Hostel Blocks */}
                <div className="pt-3 border-t border-line space-y-2">
                  <div className="text-[12px] font-bold text-muted uppercase">
                    Hostel Blocks ({c.blocks.length})
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {c.blocks.map((b) => (
                      <div
                        key={b.id}
                        className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#F6F7F9] border border-line text-[12px]"
                      >
                        <span className="font-semibold text-ink">{b.name}</span>
                        <button
                          type="button"
                          onClick={() =>
                            toggleBlockMut.mutate({ blockId: b.id, accessEnabled: !b.accessEnabled })
                          }
                        >
                          <StatusChip color={b.accessEnabled ? 'green' : 'grey'}>
                            {b.accessEnabled ? 'Open' : 'Paused'}
                          </StatusChip>
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete block ${b.name}`}
                          onClick={() => deleteBlockMut.mutate(b.id)}
                          className="text-muted hover:text-red-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const bName = (newBlockByCampus[c.id] || '').trim();
                      if (!bName) return;
                      addBlockMut.mutate({ campusId: c.id, name: bName });
                    }}
                    className="flex gap-2 max-w-sm pt-1"
                  >
                    <input
                      type="text"
                      placeholder="New hostel block name..."
                      value={newBlockByCampus[c.id] || ''}
                      onChange={(e) =>
                        setNewBlockByCampus((p) => ({ ...p, [c.id]: e.target.value }))
                      }
                      className="flex-1 px-2.5 py-1.5 rounded-lg border border-line text-[12px]"
                    />
                    <Button type="submit" size="sm" variant="secondary">
                      Add Block
                    </Button>
                  </form>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

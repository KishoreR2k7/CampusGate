import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DownloadCloud, Plug, Save, Store } from 'lucide-react';
import { http } from '../../api/http';
import { Badge, Button, Card, Skeleton, useToast } from '../../components/ui';

export function AdminRestaurantsPage() {
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  const [mcpQuery, setMcpQuery] = useState('');
  const [importCampusId, setImportCampusId] = useState('1');
  const [edits, setEdits] = useState({});

  const { data: mcpStatus } = useQuery({
    queryKey: ['mcp-status'],
    queryFn: async () => (await http.get('/mcp/status')).data,
  });

  useEffect(() => {
    if (searchParams.get('mcp') === 'connected') {
      showToast('Swiggy Food MCP connected via OAuth 2.1 + PKCE!', 'success');
      queryClient.invalidateQueries({ queryKey: ['mcp-status'] });
      searchParams.delete('mcp');
      setSearchParams(searchParams, { replace: true });
    }
  }, [searchParams, setSearchParams, showToast, queryClient]);

  const connectMut = useMutation({
    mutationFn: async () => (await http.get('/mcp/connect?format=json')).data,
    onSuccess: (res) => {
      if (res?.authorizationUrl) {
        window.location.href = res.authorizationUrl;
      }
    },
    onError: (err) =>
      showToast(err?.response?.data?.error?.message || 'Failed to initiate Swiggy OAuth', 'error'),
  });

  const { data: campData } = useQuery({
    queryKey: ['admin-campuses'],
    queryFn: async () => (await http.get('/admin/campuses')).data,
  });

  const { data, isLoading } = useQuery({
    queryKey: ['admin-restaurants'],
    queryFn: async () => (await http.get('/admin/restaurants')).data,
  });

  const importMut = useMutation({
    mutationFn: async () =>
      (
        await http.post('/admin/restaurants/import-mcp', {
          query: mcpQuery,
          campusId: importCampusId ? Number(importCampusId) : null,
        })
      ).data,
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['admin-restaurants'] });
      showToast(
        `MCP sync complete (${res.source}): ${res.inserted} added, ${res.updated} updated`,
        'success'
      );
    },
    onError: (err) => showToast(err?.response?.data?.error?.message || 'MCP import failed', 'error'),
  });

  const saveMut = useMutation({
    mutationFn: async ({ id, payload }) =>
      (await http.put(`/admin/restaurants/${id}`, payload)).data,
    onSuccess: (_, vars) => {
      setEdits((p) => {
        const cp = { ...p };
        delete cp[vars.id];
        return cp;
      });
      queryClient.invalidateQueries({ queryKey: ['admin-restaurants'] });
      showToast('Restaurant updated', 'success');
    },
    onError: (err) => showToast(err?.response?.data?.error?.message || 'Update failed', 'error'),
  });

  const campuses = campData?.campuses || [];
  const restaurants = data?.restaurants || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-bold text-ink">A3 Master Restaurants</h1>
          <p className="text-[13px] text-muted">
            Import kitchens from Swiggy Food MCP search and tune prep times and GPS coordinates.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge tone={mcpStatus?.connected ? 'success' : 'warning'}>
            {mcpStatus?.connected ? 'Swiggy MCP connected' : 'MCP Demo / Disconnected'}
          </Badge>
          <Button
            size="sm"
            variant="secondary"
            disabled={connectMut.isPending}
            onClick={() => connectMut.mutate()}
          >
            <Plug className="w-3.5 h-3.5" />
            {mcpStatus?.connected ? 'Reconnect Swiggy MCP' : 'Connect Swiggy MCP'}
          </Button>
        </div>
      </div>

      {/* MCP Import Bar */}
      <Card className="p-4 flex flex-wrap items-center gap-3">
        <input
          type="text"
          value={mcpQuery}
          onChange={(e) => setMcpQuery(e.target.value)}
          placeholder="Optional MCP search filter (e.g. biryani)..."
          className="flex-1 min-w-[200px] px-3 py-2 rounded-xl border border-line text-[13px]"
        />
        <select
          value={importCampusId}
          onChange={(e) => setImportCampusId(e.target.value)}
          aria-label="Auto-approve campus"
          className="px-3 py-2 rounded-xl border border-line text-[13px] bg-white"
        >
          <option value="">Import to master only</option>
          {campuses.map((c) => (
            <option key={c.id} value={c.id}>
              Approve on {c.name}
            </option>
          ))}
        </select>
        <Button disabled={importMut.isPending} onClick={() => importMut.mutate()}>
          <DownloadCloud className="w-4 h-4" />
          {importMut.isPending ? 'Importing...' : 'Import from MCP search'}
        </Button>
      </Card>

      {/* Master List */}
      <Card className="p-4 space-y-3">
        <div className="flex items-center gap-2 text-[15px] font-bold text-ink">
          <Store className="w-4 h-4 text-accent" />
          Restaurants ({restaurants.length})
        </div>

        {isLoading ? (
          <Skeleton className="h-48 w-full" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px] border-collapse">
              <thead>
                <tr className="border-b border-line text-[12px] text-muted uppercase">
                  <th className="py-2 pr-3">Restaurant</th>
                  <th className="py-2 px-3">Prep (min)</th>
                  <th className="py-2 px-3">Latitude</th>
                  <th className="py-2 px-3">Longitude</th>
                  <th className="py-2 px-3">Approved</th>
                  <th className="py-2 pl-3 text-right">Edit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {restaurants.map((r) => {
                  const draft = edits[r.id];
                  return (
                    <tr key={r.id} className="hover:bg-[#F8F9FA]">
                      <td className="py-2.5 pr-3">
                        <div className="font-bold text-ink flex items-center gap-1.5">
                          <span>{r.name}</span>
                          {r.vegOnly && <Badge tone="success">Veg</Badge>}
                        </div>
                        <div className="text-[11px] text-muted">
                          {r.cuisine} • {r.mcpRestaurantId}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        {draft ? (
                          <input
                            type="number"
                            value={draft.avgPrepMin}
                            onChange={(e) =>
                              setEdits((p) => ({
                                ...p,
                                [r.id]: { ...draft, avgPrepMin: Number(e.target.value) },
                              }))
                            }
                            className="w-16 px-2 py-1 rounded border border-line text-[12px]"
                          />
                        ) : (
                          <span>{r.avgPrepMin} min</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[12px]">
                        {draft ? (
                          <input
                            type="number"
                            step="0.000001"
                            value={draft.lat}
                            onChange={(e) =>
                              setEdits((p) => ({
                                ...p,
                                [r.id]: { ...draft, lat: Number(e.target.value) },
                              }))
                            }
                            className="w-24 px-2 py-1 rounded border border-line text-[12px]"
                          />
                        ) : (
                          r.lat
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[12px]">
                        {draft ? (
                          <input
                            type="number"
                            step="0.000001"
                            value={draft.lng}
                            onChange={(e) =>
                              setEdits((p) => ({
                                ...p,
                                [r.id]: { ...draft, lng: Number(e.target.value) },
                              }))
                            }
                            className="w-24 px-2 py-1 rounded border border-line text-[12px]"
                          />
                        ) : (
                          r.lng
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        <Badge tone="neutral">{r.approvedCampusesCount} campus</Badge>
                      </td>
                      <td className="py-2.5 pl-3 text-right">
                        {draft ? (
                          <div className="inline-flex gap-1.5">
                            <Button
                              size="sm"
                              disabled={saveMut.isPending}
                              onClick={() => saveMut.mutate({ id: r.id, payload: draft })}
                            >
                              <Save className="w-3.5 h-3.5" /> Save
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() =>
                                setEdits((p) => {
                                  const cp = { ...p };
                                  delete cp[r.id];
                                  return cp;
                                })
                              }
                            >
                              Cancel
                            </Button>
                          </div>
                        ) : (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() =>
                              setEdits((p) => ({
                                ...p,
                                [r.id]: {
                                  avgPrepMin: r.avgPrepMin,
                                  lat: r.lat,
                                  lng: r.lng,
                                },
                              }))
                            }
                          >
                            Edit
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

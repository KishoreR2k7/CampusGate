import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Search, UserPlus } from 'lucide-react';
import { http } from '../../api/http';
import { Badge, Button, Card, Skeleton, StatusChip, useToast } from '../../components/ui';

const ROLES = ['super_admin', 'ops', 'warden', 'gate_staff', 'student'];

export function AdminUsersPage() {
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [campusFilter, setCampusFilter] = useState('all');

  const [invite, setInvite] = useState({
    name: '',
    email: '',
    phone: '',
    password: 'demo1234',
    role: 'warden',
    campusId: '1',
  });

  const { data: campData } = useQuery({
    queryKey: ['admin-campuses'],
    queryFn: async () => (await http.get('/admin/campuses')).data,
  });

  const { data: userData, isLoading } = useQuery({
    queryKey: ['admin-users', search, roleFilter, campusFilter],
    queryFn: async () =>
      (
        await http.get('/admin/users', {
          params: { search, role: roleFilter, campusId: campusFilter },
        })
      ).data,
  });

  const createMut = useMutation({
    mutationFn: async () =>
      (
        await http.post('/admin/users', {
          name: invite.name,
          email: invite.email || undefined,
          phone: invite.phone || undefined,
          password: invite.password || 'demo1234',
          role: invite.role,
          campusId: invite.role === 'super_admin' ? null : Number(invite.campusId || 1),
        })
      ).data,
    onSuccess: () => {
      setInvite((s) => ({ ...s, name: '', email: '', phone: '' }));
      queryClient.invalidateQueries({ queryKey: ['admin-users'] });
      showToast('User created & activated', 'success');
    },
    onError: (err) => showToast(err?.response?.data?.error?.message || 'Invite failed', 'error'),
  });

  const updateMut = useMutation({
    mutationFn: async ({ id, payload }) => (await http.put(`/admin/users/${id}`, payload)).data,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-users'] });
      showToast('User updated', 'success');
    },
    onError: (err) => showToast(err?.response?.data?.error?.message || 'Update failed', 'error'),
  });

  const campuses = campData?.campuses || [];
  const users = userData?.users || [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[22px] font-bold text-ink">A2 Users &amp; RBAC</h1>
        <p className="text-[13px] text-muted">
          Invite staff/students, assign campus scopes, switch roles, and enable/disable accounts.
        </p>
      </div>

      {/* Invite User Form */}
      <Card className="p-4 space-y-3">
        <div className="flex items-center gap-2 text-[15px] font-bold text-ink">
          <UserPlus className="w-4 h-4 text-accent" />
          Invite User with Role &amp; Campus
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMut.mutate();
          }}
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5"
        >
          <input
            type="text"
            required
            placeholder="Full Name"
            value={invite.name}
            onChange={(e) => setInvite((s) => ({ ...s, name: e.target.value }))}
            className="px-3 py-2 rounded-xl border border-line text-[13px]"
          />
          <input
            type="email"
            placeholder="Email"
            value={invite.email}
            onChange={(e) => setInvite((s) => ({ ...s, email: e.target.value }))}
            className="px-3 py-2 rounded-xl border border-line text-[13px]"
          />
          <input
            type="tel"
            placeholder="Phone (optional)"
            value={invite.phone}
            onChange={(e) => setInvite((s) => ({ ...s, phone: e.target.value }))}
            className="px-3 py-2 rounded-xl border border-line text-[13px]"
          />
          <select
            value={invite.role}
            onChange={(e) => setInvite((s) => ({ ...s, role: e.target.value }))}
            aria-label="Invite role"
            className="px-3 py-2 rounded-xl border border-line text-[13px] bg-white"
          >
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
          <select
            value={invite.campusId}
            disabled={invite.role === 'super_admin'}
            onChange={(e) => setInvite((s) => ({ ...s, campusId: e.target.value }))}
            aria-label="Invite campus"
            className="px-3 py-2 rounded-xl border border-line text-[13px] bg-white disabled:opacity-50"
          >
            {campuses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <Button type="submit" disabled={createMut.isPending}>
            {createMut.isPending ? 'Saving...' : 'Invite User'}
          </Button>
        </form>
      </Card>

      {/* Filters & Users Table */}
      <Card className="p-4 space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-muted absolute left-3 top-2.5" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, email, phone..."
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-line text-[13px]"
            />
          </div>

          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            aria-label="Filter by role"
            className="px-3 py-2 rounded-xl border border-line text-[13px] bg-white"
          >
            <option value="all">All Roles</option>
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>

          <select
            value={campusFilter}
            onChange={(e) => setCampusFilter(e.target.value)}
            aria-label="Filter by campus"
            className="px-3 py-2 rounded-xl border border-line text-[13px] bg-white"
          >
            <option value="all">All Campuses</option>
            {campuses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>

        {isLoading ? (
          <Skeleton className="h-48 w-full" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px] border-collapse">
              <thead>
                <tr className="border-b border-line text-[12px] text-muted uppercase">
                  <th className="py-2 pr-3">User</th>
                  <th className="py-2 px-3">Role</th>
                  <th className="py-2 px-3">Campus</th>
                  <th className="py-2 px-3">Status</th>
                  <th className="py-2 pl-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {users.map((u) => (
                  <tr key={u.id} className="hover:bg-[#F8F9FA]">
                    <td className="py-2.5 pr-3">
                      <div className="font-semibold text-ink">{u.name}</div>
                      <div className="text-[11px] text-muted">{u.email || u.phone}</div>
                    </td>
                    <td className="py-2.5 px-3">
                      <select
                        value={u.role}
                        aria-label={`Role for ${u.name}`}
                        disabled={updateMut.isPending}
                        onChange={(e) =>
                          updateMut.mutate({ id: u.id, payload: { role: e.target.value } })
                        }
                        className="px-2 py-1 rounded-lg border border-line text-[12px] bg-white"
                      >
                        {ROLES.map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-2.5 px-3">
                      {u.role === 'super_admin' ? (
                        <Badge tone="neutral">Global</Badge>
                      ) : (
                        <select
                          value={u.campusId || ''}
                          aria-label={`Campus for ${u.name}`}
                          disabled={updateMut.isPending}
                          onChange={(e) =>
                            updateMut.mutate({
                              id: u.id,
                              payload: { campusId: e.target.value ? Number(e.target.value) : null },
                            })
                          }
                          className="px-2 py-1 rounded-lg border border-line text-[12px] bg-white"
                        >
                          <option value="">Unassigned</option>
                          {campuses.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      )}
                    </td>
                    <td className="py-2.5 px-3">
                      <StatusChip color={u.status === 'active' ? 'green' : 'red'}>
                        {u.status}
                      </StatusChip>
                    </td>
                    <td className="py-2.5 pl-3 text-right">
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={updateMut.isPending}
                        onClick={() =>
                          updateMut.mutate({
                            id: u.id,
                            payload: { status: u.status === 'active' ? 'disabled' : 'active' },
                          })
                        }
                      >
                        {u.status === 'active' ? 'Disable' : 'Enable'}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

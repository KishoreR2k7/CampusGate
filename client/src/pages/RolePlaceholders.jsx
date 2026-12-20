import { useQuery } from '@tanstack/react-query';
import { http } from '../api/http';
import { useAuth } from '../context/AuthContext';

export function StudentHomePlaceholder() {
  const { user } = useAuth();
  const { data } = useQuery({
    queryKey: ['student-orders-preview'],
    queryFn: async () => (await http.get('/student/orders')).data,
  });

  return (
    <div className="p-4 space-y-3">
      <div className="p-4 rounded-xl bg-tint border border-accent/20">
        <div className="text-[16px] font-bold text-ink">Welcome, {user?.name}</div>
        <div className="text-[12px] text-muted mt-1">
          {user?.hostelBlockName} • Room {user?.roomNo}
        </div>
      </div>
      <div className="p-4 rounded-xl border border-line bg-white">
        <div className="text-[14px] font-semibold text-ink">My Seeded Orders</div>
        <div className="text-[12px] text-muted mt-1">
          Verified ownOnly API returned {data?.orders?.length ?? '...'} personal order(s).
        </div>
      </div>
    </div>
  );
}

export function StudentSubPlaceholder({ title }) {
  return (
    <div className="p-4">
      <div className="p-4 rounded-xl border border-line bg-white">
        <div className="text-[16px] font-semibold text-ink">{title}</div>
        <p className="text-[12px] text-muted mt-1">Protected student view ready for upcoming phase.</p>
      </div>
    </div>
  );
}

export function WardenHomePlaceholder() {
  const { data } = useQuery({
    queryKey: ['warden-parcels-preview'],
    queryFn: async () => (await http.get('/warden/parcels')).data,
  });

  return (
    <div className="bg-white border border-line rounded-xl p-5 space-y-2">
      <h1 className="text-[20px] font-bold text-ink">Warden Dashboard (BIT Sathy)</h1>
      <p className="text-[14px] text-muted">
        Campus-scoped privacy view: {data?.parcels?.length ?? '...'} parcels visible (student name, room, status only — zero food items).
      </p>
    </div>
  );
}

export function GateHomePlaceholder() {
  const { data } = useQuery({
    queryKey: ['gate-handoffs-preview'],
    queryFn: async () => (await http.get('/gate/handoffs')).data,
  });

  return (
    <div className="bg-white border border-line rounded-xl p-5 space-y-2">
      <h1 className="text-[20px] font-bold text-ink">Gate Desk Handover</h1>
      <p className="text-[14px] text-muted">
        Campus-scoped gate queue loaded ({data?.orders?.length ?? '...'} orders).
      </p>
    </div>
  );
}

export function OpsHomePlaceholder() {
  const { data } = useQuery({
    queryKey: ['ops-runs-preview'],
    queryFn: async () => (await http.get('/ops/runs')).data,
  });

  return (
    <div className="bg-white border border-line rounded-xl p-5 space-y-2">
      <h1 className="text-[20px] font-bold text-ink">Operations &amp; Unit Economics</h1>
      <p className="text-[14px] text-muted">
        Economics config loaded: basket Rs {data?.economics?.basket_avg ?? '150'}, platform fee Rs {data?.economics?.platform_fee_net ?? '14.90'}.
      </p>
    </div>
  );
}

export function AdminHomePlaceholder({ section = 'campuses' }) {
  const { data } = useQuery({
    queryKey: ['admin-preview', section],
    queryFn: async () =>
      section === 'users'
        ? (await http.get('/admin/audit-logs')).data
        : (await http.get('/admin/campuses')).data,
  });

  return (
    <div className="bg-white border border-line rounded-xl p-5 space-y-2">
      <h1 className="text-[20px] font-bold text-ink">
        {section === 'users' ? 'Users & Audit Logs' : 'Super Admin Governance'}
      </h1>
      <p className="text-[14px] text-muted">
        {section === 'users'
          ? `Recent audit log entries: ${data?.logs?.length ?? '...'}`
          : `Managed campuses: ${data?.campuses?.length ?? '...'}`}
      </p>
    </div>
  );
}

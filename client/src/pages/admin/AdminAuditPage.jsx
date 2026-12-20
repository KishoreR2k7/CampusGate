import { Fragment, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronUp, ClipboardList } from 'lucide-react';
import { http } from '../../api/http';
import { Badge, Card, Skeleton } from '../../components/ui';

export function AdminAuditPage() {
  const [actor, setActor] = useState('');
  const [action, setAction] = useState('');
  const [entity, setEntity] = useState('');
  const [date, setDate] = useState('');
  const [expandedId, setExpandedId] = useState(null);

  const { data, isLoading } = useQuery({
    queryKey: ['admin-audit-logs', actor, action, entity, date],
    queryFn: async () =>
      (
        await http.get('/admin/audit-logs', {
          params: { actor, action, entity, date },
        })
      ).data,
  });

  const logs = data?.logs || [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[22px] font-bold text-ink">A4 Audit Logs</h1>
        <p className="text-[13px] text-muted">
          Inspect all staff &amp; admin mutations with before/after JSON snapshots.
        </p>
      </div>

      {/* Filters */}
      <Card className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <input
          type="text"
          value={actor}
          onChange={(e) => setActor(e.target.value)}
          placeholder="Filter actor name/email/id..."
          className="px-3 py-2 rounded-xl border border-line text-[13px]"
        />
        <input
          type="text"
          value={action}
          onChange={(e) => setAction(e.target.value)}
          placeholder="Filter action (e.g. gate.handoff)..."
          className="px-3 py-2 rounded-xl border border-line text-[13px]"
        />
        <input
          type="text"
          value={entity}
          onChange={(e) => setEntity(e.target.value)}
          placeholder="Filter entity (e.g. orders, users)..."
          className="px-3 py-2 rounded-xl border border-line text-[13px]"
        />
        <input
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          aria-label="Filter date"
          className="px-3 py-2 rounded-xl border border-line text-[13px] bg-white"
        />
      </Card>

      <Card className="p-4 space-y-3">
        <div className="flex items-center gap-2 text-[15px] font-bold text-ink">
          <ClipboardList className="w-4 h-4 text-accent" />
          Entries ({logs.length})
        </div>

        {isLoading ? (
          <Skeleton className="h-48 w-full" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px] border-collapse">
              <thead>
                <tr className="border-b border-line text-[12px] text-muted uppercase">
                  <th className="py-2 pr-3">Timestamp</th>
                  <th className="py-2 px-3">Actor</th>
                  <th className="py-2 px-3">Action</th>
                  <th className="py-2 px-3">Entity</th>
                  <th className="py-2 pl-3 text-right">Diff</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {logs.map((row) => {
                  const open = expandedId === row.id;
                  return (
                    <Fragment key={row.id}>
                      <tr className="hover:bg-[#F8F9FA]">
                        <td className="py-2.5 pr-3 text-[12px] text-muted whitespace-nowrap">
                          {new Date(row.createdAt).toLocaleString()}
                        </td>
                        <td className="py-2.5 px-3">
                          <span className="font-semibold text-ink">{row.actorName}</span>{' '}
                          <Badge tone="neutral">{row.actorRole || 'system'}</Badge>
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[12px] text-accent">
                          {row.action}
                        </td>
                        <td className="py-2.5 px-3 text-[12px] text-ink">
                          {row.entity} <span className="text-muted">#{row.entityId}</span>
                        </td>
                        <td className="py-2.5 pl-3 text-right">
                          <button
                            type="button"
                            onClick={() => setExpandedId(open ? null : row.id)}
                            className="inline-flex items-center gap-1 text-[12px] font-semibold text-accent hover:underline"
                          >
                            JSON
                            {open ? (
                              <ChevronUp className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </td>
                      </tr>
                      {open && (
                        <tr>
                          <td colSpan={5} className="bg-[#F8F9FA] p-3">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[11px]">
                              <div>
                                <div className="font-bold text-muted mb-1">Before JSON</div>
                                <pre className="p-2.5 rounded-lg bg-white border border-line overflow-x-auto max-h-48">
                                  {JSON.stringify(row.beforeJson, null, 2)}
                                </pre>
                              </div>
                              <div>
                                <div className="font-bold text-muted mb-1">After JSON</div>
                                <pre className="p-2.5 rounded-lg bg-white border border-line overflow-x-auto max-h-48">
                                  {JSON.stringify(row.afterJson, null, 2)}
                                </pre>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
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

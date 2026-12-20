import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Users, X } from 'lucide-react';
import { http } from '../api/http';
import { getCartSummary, useCartStore } from '../store/cartStore';
import { useToast } from './ui';

export function ActiveSquadSyncBar() {
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  const items = useCartStore((s) => s.items);
  const activeSquad = useCartStore((s) => s.activeSquad);
  const clearActiveSquad = useCartStore((s) => s.clearActiveSquad);
  const { totalItems } = getCartSummary(items);

  const [syncing, setSyncing] = useState(false);
  const prevSigRef = useRef(null);
  const activeSquadIdRef = useRef(null);

  useEffect(() => {
    if (!activeSquad?.id) {
      activeSquadIdRef.current = null;
      prevSigRef.current = null;
      return;
    }

    const compact = items.map((it) => ({
      restaurantId: Number(it.restaurantId),
      itemId: Number(it.itemId),
      qty: Number(it.qty),
    }));
    const sig = JSON.stringify(compact);

    if (activeSquadIdRef.current !== activeSquad.id) {
      activeSquadIdRef.current = activeSquad.id;
      prevSigRef.current = sig;
      return;
    }

    if (sig === prevSigRef.current) return;
    prevSigRef.current = sig;

    let cancelled = false;
    setSyncing(true);
    http
      .put(`/squads/${activeSquad.id}/my-items`, { items: compact })
      .then((res) => {
        if (!cancelled && res.data?.squad) {
          queryClient.setQueryData(['squad', String(activeSquad.id)], res.data.squad);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          showToast(err?.response?.data?.error?.message || 'Could not sync squad items', 'error');
        }
      })
      .finally(() => {
        if (!cancelled) setSyncing(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeSquad, items, queryClient, showToast]);

  if (!activeSquad?.id || location.pathname === `/app/squad/${activeSquad.id}`) {
    return null;
  }

  return (
    <div className="bg-emerald-50 border-b border-success/25 px-3.5 py-2 flex items-center justify-between gap-2 text-[12px]">
      <div className="flex items-center gap-2 min-w-0">
        <Users className="w-4 h-4 text-success shrink-0" aria-hidden="true" />
        <div className="min-w-0">
          <div className="font-bold text-ink truncate">Squad: {activeSquad.name}</div>
          <div className="text-[11px] text-success">
            {syncing ? 'Syncing with squad...' : `${totalItems} item(s) synced live`}
          </div>
        </div>
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={() => navigate(`/app/squad/${activeSquad.id}`)}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-success text-white font-semibold hover:opacity-95"
        >
          Back to Squad
          <ArrowRight className="w-3 h-3" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={clearActiveSquad}
          aria-label="Exit squad mode"
          className="p-1 rounded-md text-muted hover:text-ink"
        >
          <X className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

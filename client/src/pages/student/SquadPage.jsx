import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Check,
  ChevronLeft,
  Clock,
  Copy,
  Loader2,
  MessageCircle,
  PlusCircle,
  QrCode,
  ShieldCheck,
  Sparkles,
  Store,
  Users,
  Wallet,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useTranslation } from 'react-i18next';
import { http } from '../../api/http';
import { useAuth } from '../../context/AuthContext';
import { useSocket } from '../../hooks/useSocket';
import { getCartSummary, useCartStore } from '../../store/cartStore';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  PriceText,
  Sheet,
  Skeleton,
  StatusChip,
  useToast,
} from '../../components/ui';

function formatCountdown(seconds) {
  if (seconds <= 0) return '0m 00s';
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  if (hrs > 0) return `${hrs}h ${mins}m ${String(secs).padStart(2, '0')}s`;
  return `${mins}m ${String(secs).padStart(2, '0')}s`;
}

export function SquadPage() {
  const { id } = useParams();
  const squadId = String(id || '');
  const { t } = useTranslation();
  const { user } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { socket, connected } = useSocket();

  const cartItems = useCartStore((s) => s.items);
  const { totalItems: cartTotalItems } = getCartSummary(cartItems);
  const replaceCart = useCartStore((s) => s.replaceCart);
  const clearCart = useCartStore((s) => s.clearCart);
  const setActiveSquad = useCartStore((s) => s.setActiveSquad);
  const clearActiveSquad = useCartStore((s) => s.clearActiveSquad);

  const [addSheetOpen, setAddSheetOpen] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [upiSheetOpen, setUpiSheetOpen] = useState(false);
  const [upiApp, setUpiApp] = useState('GPay • hostel@okaxis');
  const [spinning, setSpinning] = useState(false);
  const [copied, setCopied] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const { data: squad, isLoading, error } = useQuery({
    queryKey: ['squad', squadId],
    enabled: Boolean(squadId),
    queryFn: async () => (await http.get(`/squads/${squadId}`)).data.squad,
  });

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!socket || !squadId) return;

    const joinRoom = () => {
      socket.emit('squad:join', { squadId: Number(squadId) });
    };

    if (socket.connected) joinRoom();
    socket.on('connect', joinRoom);

    const onUpdated = (payload) => {
      if (payload?.squad && String(payload.squad.id) === squadId) {
        queryClient.setQueryData(['squad', squadId], payload.squad);
        if (payload.actorId && Number(payload.actorId) !== Number(user?.sub)) {
          showToast(t('squad.liveUpdatedToast'), 'success');
        }
      }
    };

    socket.on('squad:updated', onUpdated);

    return () => {
      socket.off('connect', joinRoom);
      socket.off('squad:updated', onUpdated);
      socket.emit('squad:leave', { squadId: Number(squadId) });
    };
  }, [socket, squadId, queryClient, user?.sub, showToast, t]);

  const syncCartMut = useMutation({
    mutationFn: async (itemsPayload) => {
      const res = await http.put(`/squads/${squadId}/my-items`, { items: itemsPayload });
      return res.data;
    },
    onSuccess: (data) => {
      if (data?.squad) {
        queryClient.setQueryData(['squad', squadId], data.squad);
      }
      setAddSheetOpen(false);
      showToast(t('squad.itemsUpdatedToast'), 'success');
    },
    onError: (err) => {
      showToast(err?.response?.data?.error?.message || 'Could not update squad items', 'error');
    },
  });

  const payMut = useMutation({
    mutationFn: async () => {
      const res = await http.post(`/squads/${squadId}/pay`, {});
      return res.data;
    },
    onSuccess: (data) => {
      setUpiSheetOpen(false);
      clearActiveSquad();
      clearCart();
      if (data?.squad) {
        queryClient.setQueryData(['squad', squadId], data.squad);
      }
      showToast(`Paid! Gate OTP: ${data?.order?.otp}`, 'success');
    },
    onError: (err) => {
      setUpiSheetOpen(false);
      showToast(err?.response?.data?.error?.message || 'Payment failed', 'error');
    },
  });

  const handleConfirmPay = async () => {
    setSpinning(true);
    await new Promise((r) => setTimeout(r, 2000));
    setSpinning(false);
    payMut.mutate();
  };

  if (isLoading) {
    return (
      <div className="p-4 space-y-3">
        <Skeleton className="h-28 w-full rounded-[18px]" />
        <Skeleton className="h-24 w-full rounded-[18px]" />
        <Skeleton className="h-24 w-full rounded-[18px]" />
      </div>
    );
  }

  if (error || !squad) {
    return (
      <div className="p-4">
        <EmptyState
          icon={Users}
          title="Could not open squad"
          hint={error?.response?.data?.error?.message || 'Check your invite link or join another squad.'}
          action={<Button onClick={() => navigate('/app/squad')}>Back to Squads</Button>}
        />
      </div>
    );
  }

  const lockMs = squad.lockAt ? new Date(squad.lockAt).getTime() : 0;
  const secondsRemaining = lockMs ? Math.max(0, Math.floor((lockMs - nowMs) / 1000)) : 0;
  const isLocked = squad.isLocked || (lockMs > 0 && secondsRemaining === 0);

  const inviteUrl = `${window.location.origin}/join/${squad.inviteCode}`;
  const whatsappText = `Join my Swiggy Campus Gate squad "${squad.name}" (${squad.windowLabel})! Pick your items & pay your own UPI share before lock: ${inviteUrl}`;
  const waUrl = `https://wa.me/?text=${encodeURIComponent(whatsappText)}`;

  const me = squad.members.find((m) => Number(m.userId) === Number(user?.sub));

  const prepareSquadBrowsing = (targetRoute) => {
    if (me?.items?.length > 0) {
      replaceCart(me.items);
    } else {
      clearCart();
    }
    setActiveSquad({ id: squad.id, name: squad.name });
    setAddSheetOpen(false);
    navigate(targetRoute);
  };

  const handleCopyInvite = async () => {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      showToast('Link copied', 'success');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      showToast(inviteUrl, 'info');
    }
  };

  return (
    <div className="p-4 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => navigate('/app/squad')}
            aria-label="All squads"
            className="w-10 h-10 rounded-xl border border-line bg-white hover:bg-[#F3F4F5] grid place-items-center shrink-0"
          >
            <ChevronLeft className="w-5 h-5 text-ink" />
          </button>
          <h1 className="text-[22px] font-extrabold tracking-[-0.6px] text-ink truncate">
            Dinner squad
          </h1>
        </div>
        <StatusChip color={connected ? 'green' : 'grey'}>
          {connected ? 'Live' : 'Sync'}
        </StatusChip>
      </div>

      {/* Squad Invite & Countdown Card matching Campus-Gate-UI */}
      <Card className="p-5 text-center space-y-3">
        <div>
          <h2 className="text-[20px] font-extrabold text-ink">{squad.name}</h2>
          <p className="text-[12px] text-muted mt-0.5">{squad.windowLabel}</p>
        </div>

        <p className="text-[13px] text-muted">
          {isLocked ? (
            <strong className="text-danger">{t('squad.locked')}</strong>
          ) : (
            <>
              {t('squad.locksIn')}{' '}
              <strong className="text-ink tabular-nums">{formatCountdown(secondsRemaining)}</strong>
            </>
          )}
          {' · '}
          {squad.totals.memberCount}/{squad.maxMembers} members · {squad.totals.paidCount} paid
        </p>

        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => setQrOpen((v) => !v)}
          className="mx-auto"
        >
          <QrCode className="w-4 h-4" aria-hidden="true" />
          Invite · {squad.inviteCode} · {qrOpen ? 'Hide QR' : 'Show QR'}
        </Button>

        {qrOpen && (
          <div className="pt-2 flex flex-col items-center gap-2">
            <div className="p-3 bg-white border border-line rounded-2xl inline-block">
              <QRCodeSVG value={inviteUrl} size={150} level="M" includeMargin />
            </div>
            <span className="text-[11px] text-muted font-mono break-all">{inviteUrl}</span>
          </div>
        )}

        <div className="flex flex-wrap justify-center gap-2 pt-1">
          <Button type="button" variant="secondary" size="sm" onClick={handleCopyInvite}>
            {copied ? <Check className="w-4 h-4 text-success" /> : <Copy className="w-4 h-4" />}
            Copy link
          </Button>
          <a
            href={waUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-line bg-white hover:bg-[#F3F4F5] text-[12px] font-semibold text-ink"
          >
            <MessageCircle className="w-4 h-4 text-success" aria-hidden="true" />
            WhatsApp
          </a>
        </div>
      </Card>

      {/* Live Member List with peach .avatar badges */}
      <Card className="p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-[16px] font-bold text-ink">{t('squad.membersHeading')}</h3>
          <span className="text-[13px] font-bold text-ink">
            Total <PriceText value={squad.totals.squadTotal} />
          </span>
        </div>

        <div className="divide-y divide-[#EEEEEE]">
          {squad.members.map((member) => {
            const isMe = Number(member.userId) === Number(user?.sub);
            return (
              <div key={member.userId} className="py-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-10 h-10 rounded-full bg-[#FFE4CE] text-ink flex items-center justify-center text-[13px] font-bold shrink-0">
                      {member.initials}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[14px] font-bold text-ink truncate">
                          {member.name}
                        </span>
                        {isMe && <Badge tone="neutral" className="!py-0 !px-2 !text-[10px]">You</Badge>}
                      </div>
                      <p className="text-[12px] text-muted truncate">
                        {member.room} · {member.items.length} items
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <PriceText value={member.shareAmount} className="text-[14px] font-bold" />
                    <StatusChip color={member.paid ? 'green' : 'amber'}>
                      {member.paid ? t('squad.paid') : t('squad.notPaid')}
                    </StatusChip>
                  </div>
                </div>

                {member.items.length === 0 ? (
                  <p className="text-[12px] text-muted italic pl-12">{t('squad.noItemsYet')}</p>
                ) : (
                  <div className="pl-12 space-y-1">
                    {member.items.map((it) => (
                      <div
                        key={`${member.userId}-${it.restaurantId}-${it.itemId}`}
                        className="flex items-center justify-between gap-2 text-[12px] text-muted"
                      >
                        <span className="truncate">
                          {it.qty} × {it.name} ({it.restaurantName})
                        </span>
                        <span className="shrink-0 font-medium text-ink">
                          Rs {Math.round(it.price * it.qty)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </Card>

      {me && !me.paid && !isLocked && (
        <div className="space-y-2.5">
          {me.items.length > 0 && (
            <Button
              onClick={() => setUpiSheetOpen(true)}
              disabled={payMut.isPending}
              className="w-full"
            >
              <Wallet className="w-4 h-4" aria-hidden="true" />
              {t('squad.payMyShare')} · Rs {Math.round(me.shareAmount)}
            </Button>
          )}
          <Button
            variant={me.items.length === 0 ? 'primary' : 'secondary'}
            onClick={() => setAddSheetOpen(true)}
            className="w-full"
          >
            <PlusCircle className="w-4 h-4" aria-hidden="true" />
            {t('squad.addMyItems')}
          </Button>
        </div>
      )}

      {me?.paid && me.order && (
        <Card className="p-4 bg-successSoft border-success/25 flex items-center justify-between gap-2">
          <div>
            <div className="text-[14px] font-bold text-success">Your share is paid!</div>
            <div className="text-[12px] text-ink">
              Gate OTP <span className="font-mono font-bold tracking-wider">{me.order.otp}</span>
            </div>
          </div>
          <Button size="sm" variant="secondary" onClick={() => navigate(`/app/track/${me.order.id}`)}>
            Track
          </Button>
        </Card>
      )}

      {/* Add My Items Sheet */}
      <Sheet open={addSheetOpen} onClose={() => setAddSheetOpen(false)} title={t('squad.addMyItems')}>
        <div className="space-y-3">
          <p className="text-[13px] text-muted">
            Pick dishes from Campus kitchens or ask AI Captain. Changes sync live to every roommate.
          </p>

          <Button className="w-full justify-start" onClick={() => prepareSquadBrowsing('/app/home')}>
            <Store className="w-4 h-4" aria-hidden="true" />
            Browse Campus Kitchens
          </Button>

          <Button
            variant="secondary"
            className="w-full justify-start"
            onClick={() => prepareSquadBrowsing('/app/captain')}
          >
            <Sparkles className="w-4 h-4 text-accent" aria-hidden="true" />
            Ask AI Window Captain
          </Button>

          {cartTotalItems > 0 && (
            <Button
              variant="secondary"
              className="w-full"
              disabled={syncCartMut.isPending}
              onClick={() =>
                syncCartMut.mutate(
                  cartItems.map((it) => ({
                    restaurantId: it.restaurantId,
                    itemId: it.itemId,
                    qty: it.qty,
                  }))
                )
              }
            >
              Use Current Cart ({cartTotalItems} items)
            </Button>
          )}
        </div>
      </Sheet>

      {/* Simulated UPI Share Payment Sheet */}
      <Sheet
        open={upiSheetOpen}
        onClose={() => !spinning && setUpiSheetOpen(false)}
        title={t('checkout.upiSheetTitle')}
      >
        <div className="space-y-4">
          <div className="p-3.5 rounded-[14px] bg-tint flex items-center justify-between">
            <span className="text-[14px] font-semibold text-ink">Your Squad Share</span>
            <PriceText value={me?.shareAmount || 0} className="text-[18px] font-extrabold" />
          </div>

          <div className="space-y-2">
            {['GPay • hostel@okaxis', 'PhonePe • student@ybl', 'Paytm • campus@paytm'].map((opt) => (
              <button
                key={opt}
                type="button"
                disabled={spinning}
                onClick={() => setUpiApp(opt)}
                className={`w-full px-3.5 py-3 rounded-xl border text-left text-[14px] font-semibold ${
                  upiApp === opt ? 'border-dark bg-dark text-white' : 'border-line text-ink hover:bg-[#F3F4F5]'
                }`}
              >
                {opt}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 text-[12px] text-muted">
            <ShieldCheck className="w-4 h-4 text-success shrink-0" aria-hidden="true" />
            <span>Creates your own individual gate order & OTP linked to {squad.name}.</span>
          </div>

          <Button className="w-full" disabled={spinning || payMut.isPending} onClick={handleConfirmPay}>
            {spinning || payMut.isPending ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                {t('checkout.processing')}
              </>
            ) : (
              t('checkout.confirmPay')
            )}
          </Button>
        </div>
      </Sheet>
    </div>
  );
}

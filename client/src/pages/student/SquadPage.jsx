import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Check,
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

  // Live 1s countdown ticker
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Join Socket.IO squad room and listen for live updates (<1s sync across browsers)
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
        <Skeleton className="h-28 w-full rounded-2xl" />
        <Skeleton className="h-24 w-full rounded-2xl" />
        <Skeleton className="h-24 w-full rounded-2xl" />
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
      showToast('Invite link copied', 'success');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      showToast(inviteUrl, 'info');
    }
  };

  return (
    <div className="p-4 space-y-4 pb-28">
      <button
        type="button"
        onClick={() => navigate('/app/squad')}
        className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-muted hover:text-ink"
      >
        <ArrowLeft className="w-4 h-4" aria-hidden="true" />
        All Squads
      </button>

      {/* Header + Countdown + Share */}
      <Card className="p-4 space-y-3 border-accent/20 bg-gradient-to-b from-tint/60 to-white">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h1 className="text-[18px] font-bold text-ink leading-snug">{squad.name}</h1>
            <p className="text-[12px] text-muted">{squad.windowLabel}</p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                connected
                  ? 'bg-emerald-50 text-success border-success/20'
                  : 'bg-[#F6F7F9] text-muted border-line'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  connected ? 'bg-success animate-pulse' : 'bg-muted'
                }`}
              />
              {connected ? 'Live' : 'Sync'}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white border border-line font-semibold text-ink">
            <Clock className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
            {isLocked ? t('squad.locked') : `${t('squad.locksIn')} ${formatCountdown(secondsRemaining)}`}
          </div>
          <div className="text-muted font-medium">
            {squad.totals.memberCount}/{squad.maxMembers} members • {squad.totals.paidCount} paid
          </div>
        </div>

        {/* Invite link + QR + Share on WhatsApp */}
        <div className="pt-2 border-t border-line space-y-2.5">
          <div className="flex items-center justify-between gap-2 bg-white border border-line rounded-xl px-2.5 py-2">
            <div className="min-w-0">
              <div className="text-[11px] text-muted">Invite code: <span className="font-bold text-ink">{squad.inviteCode}</span></div>
              <div className="text-[12px] text-ink font-mono truncate">{inviteUrl}</div>
            </div>
            <button
              type="button"
              onClick={handleCopyInvite}
              aria-label="Copy invite link"
              className="p-2 rounded-lg bg-[#F6F7F9] hover:bg-tint text-ink shrink-0"
            >
              {copied ? <Check className="w-4 h-4 text-success" /> : <Copy className="w-4 h-4" />}
            </button>
          </div>

          <div className="flex gap-2">
            <a
              href={waUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#1E7F4F] text-white text-[13px] font-semibold hover:opacity-95"
            >
              <MessageCircle className="w-4 h-4" aria-hidden="true" />
              {t('squad.shareWhatsapp')}
            </a>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setQrOpen((v) => !v)}
              className="shrink-0"
            >
              <QrCode className="w-4 h-4" aria-hidden="true" />
              {qrOpen ? 'Hide QR' : 'QR'}
            </Button>
          </div>

          {qrOpen && (
            <div className="p-3 bg-white border border-line rounded-xl flex flex-col items-center gap-2">
              <QRCodeSVG value={inviteUrl} size={136} level="M" includeMargin />
              <span className="text-[11px] text-muted">Roommate scans to open /join/{squad.inviteCode}</span>
            </div>
          )}
        </div>
      </Card>

      {/* Member Actions for Current Student */}
      {me && !me.paid && !isLocked && (
        <div className="grid grid-cols-2 gap-2.5">
          <Button
            variant="secondary"
            onClick={() => setAddSheetOpen(true)}
            className="w-full"
          >
            <PlusCircle className="w-4 h-4 text-accent" aria-hidden="true" />
            {t('squad.addMyItems')}
          </Button>
          <Button
            onClick={() => setUpiSheetOpen(true)}
            disabled={me.items.length === 0 || payMut.isPending}
            className="w-full"
          >
            <Wallet className="w-4 h-4" aria-hidden="true" />
            {t('squad.payMyShare')}
          </Button>
        </div>
      )}

      {me?.paid && me.order && (
        <Card className="p-3.5 bg-emerald-50 border-success/30 flex items-center justify-between gap-2">
          <div>
            <div className="text-[13px] font-bold text-success">Your share is paid!</div>
            <div className="text-[12px] text-ink">
              Gate OTP: <span className="font-mono font-bold tracking-wider">{me.order.otp}</span>
            </div>
          </div>
          <Button size="sm" variant="secondary" onClick={() => navigate(`/app/track/${me.order.id}`)}>
            Track
          </Button>
        </Card>
      )}

      {/* Live Member List */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-[14px] font-bold text-ink">{t('squad.membersHeading')}</h2>
          <div className="text-[12px] text-muted">
            Squad Total: <PriceText value={squad.totals.squadTotal} className="text-[13px]" />
          </div>
        </div>

        {squad.members.map((member) => {
          const isMe = Number(member.userId) === Number(user?.sub);
          return (
            <Card key={member.userId} className="p-3.5 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className={`w-9 h-9 rounded-full flex items-center justify-center text-[12px] font-bold shrink-0 ${
                      isMe ? 'bg-accent text-white' : 'bg-[#F0F2F5] text-ink'
                    }`}
                  >
                    {member.initials}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[14px] font-bold text-ink truncate">{member.name}</span>
                      {isMe && <Badge tone="accent" className="text-[10px]">You</Badge>}
                    </div>
                    <div className="text-[12px] text-muted truncate">{member.room}</div>
                  </div>
                </div>

                <div className="text-right shrink-0 space-y-1">
                  <PriceText value={member.shareAmount} className="text-[14px] block" />
                  <StatusChip color={member.paid ? 'green' : 'amber'}>
                    {member.paid ? t('squad.paid') : t('squad.notPaid')}
                  </StatusChip>
                </div>
              </div>

              {member.items.length === 0 ? (
                <div className="text-[12px] text-muted italic border-t border-line pt-2">
                  {t('squad.noItemsYet')}
                </div>
              ) : (
                <div className="border-t border-line pt-2 space-y-1">
                  {member.items.map((it) => (
                    <div
                      key={`${member.userId}-${it.restaurantId}-${it.itemId}`}
                      className="flex items-center justify-between gap-2 text-[12px]"
                    >
                      <span className="text-ink truncate">
                        {it.qty} × {it.name}{' '}
                        <span className="text-muted">({it.restaurantName})</span>
                      </span>
                      <span className="text-muted font-medium shrink-0">
                        Rs {Math.round(it.price * it.qty)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          );
        })}
      </div>

      {/* Add My Items Bottom Sheet */}
      <Sheet open={addSheetOpen} onClose={() => setAddSheetOpen(false)} title={t('squad.addMyItems')}>
        <div className="space-y-3">
          <p className="text-[13px] text-muted">
            Pick dishes from approved Campus kitchens or let AI Captain build your share. Every change updates your roommates live.
          </p>

          <Button
            className="w-full justify-start"
            onClick={() => prepareSquadBrowsing('/app/home')}
          >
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
              variant="ghost"
              className="w-full border border-line"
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
          <div className="p-3 rounded-xl bg-tint border border-accent/20 flex items-center justify-between">
            <span className="text-[13px] text-ink font-medium">Your Squad Share (Window)</span>
            <PriceText value={me?.shareAmount || 0} className="text-[18px] text-accent" />
          </div>

          <div className="space-y-2">
            {['GPay • hostel@okaxis', 'PhonePe • student@ybl', 'Paytm • campus@paytm'].map((opt) => (
              <button
                key={opt}
                type="button"
                disabled={spinning}
                onClick={() => setUpiApp(opt)}
                className={`w-full px-3 py-2.5 rounded-xl border text-left text-[13px] font-medium flex items-center justify-between ${
                  upiApp === opt ? 'border-accent bg-tint text-ink' : 'border-line bg-white text-muted'
                }`}
              >
                <span>{opt}</span>
                {upiApp === opt && <Badge tone="accent">Selected</Badge>}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 text-[12px] text-muted">
            <ShieldCheck className="w-4 h-4 text-success shrink-0" />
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

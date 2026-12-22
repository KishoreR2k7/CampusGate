import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, ChevronLeft, Plus, Users } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { http } from '../../api/http';
import { useAuth } from '../../context/AuthContext';
import { Badge, Button, Card, EmptyState, Skeleton, StatusChip, useToast } from '../../components/ui';

export function SquadHubPage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const campusId = user?.campusId || 1;
  const [name, setName] = useState('');
  const [selectedSlotId, setSelectedSlotId] = useState('');
  const [joinCode, setJoinCode] = useState('');

  const { data: squadsData, isLoading: squadsLoading } = useQuery({
    queryKey: ['my-squads'],
    queryFn: async () => (await http.get('/squads')).data,
  });

  const { data: slotsData } = useQuery({
    queryKey: ['campus-window-slots', campusId],
    queryFn: async () => (await http.get(`/campus/${campusId}/windows/slots`)).data,
  });

  const eligibleSlots = (slotsData?.slots || []).filter((s) => s.eligible);
  const effectiveSlotId = selectedSlotId || (eligibleSlots[0]?.id ? String(eligibleSlots[0].id) : '');

  const createMut = useMutation({
    mutationFn: async () => {
      const res = await http.post('/squads', {
        name: name.trim(),
        windowInstanceId: Number(effectiveSlotId),
      });
      return res.data;
    },
    onSuccess: (created) => {
      showToast(t('squad.createdToast'), 'success');
      navigate(`/app/squad/${created.id}`);
    },
    onError: (err) => {
      showToast(err?.response?.data?.error?.message || 'Could not create squad', 'error');
    },
  });

  const joinMut = useMutation({
    mutationFn: async (code) => {
      const res = await http.post(`/squads/${encodeURIComponent(code.trim().toUpperCase())}/join`);
      return res.data;
    },
    onSuccess: (data) => {
      showToast(t('squad.joinedToast'), 'success');
      navigate(`/app/squad/${data.squad.id}`);
    },
    onError: (err) => {
      showToast(err?.response?.data?.error?.message || 'Could not join squad', 'error');
    },
  });

  const mySquads = squadsData?.squads || [];

  return (
    <div className="p-4 space-y-4">
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          onClick={() => navigate('/app/home')}
          aria-label={t('common.back')}
          className="w-10 h-10 rounded-xl border border-line bg-white hover:bg-[#F3F4F5] grid place-items-center shrink-0"
        >
          <ChevronLeft className="w-5 h-5 text-ink" />
        </button>
        <div>
          <h1 className="text-[22px] font-extrabold tracking-[-0.6px] text-ink">
            {t('squad.hubTitle')}
          </h1>
          <p className="text-[12px] text-muted">{t('squad.hubSubtitle')}</p>
        </div>
      </div>

      {/* Create New Squad */}
      <Card className="p-4 space-y-3">
        <h2 className="text-[16px] font-bold text-ink">{t('squad.createTitle')}</h2>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim() || !effectiveSlotId) return;
            createMut.mutate();
          }}
          className="space-y-3"
        >
          <input
            type="text"
            required
            minLength={2}
            maxLength={100}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Bharathi Room 204 Dinner"
            aria-label="Squad name"
            className="w-full px-3.5 py-2.5 rounded-xl border border-line text-[14px] focus:outline-none focus:ring-2 focus:ring-[#244F42]"
          />

          <select
            value={effectiveSlotId}
            onChange={(e) => setSelectedSlotId(e.target.value)}
            aria-label="Delivery window slot"
            className="w-full px-3.5 py-2.5 rounded-xl border border-line text-[14px] bg-white text-ink focus:outline-none focus:ring-2 focus:ring-[#244F42]"
          >
            {eligibleSlots.length === 0 ? (
              <option value="">No open window slots right now</option>
            ) : (
              eligibleSlots.map((slot) => (
                <option key={slot.id} value={slot.id}>
                  {slot.label} ({slot.date})
                </option>
              ))
            )}
          </select>

          <Button
            type="submit"
            className="w-full"
            disabled={!name.trim() || !effectiveSlotId || createMut.isPending}
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            {createMut.isPending ? 'Creating...' : t('squad.createBtn')}
          </Button>
        </form>
      </Card>

      {/* Join by Invite Code */}
      <Card className="p-4 space-y-2.5">
        <h2 className="text-[16px] font-bold text-ink">{t('squad.joinTitle')}</h2>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!joinCode.trim()) return;
            joinMut.mutate(joinCode);
          }}
          className="flex gap-2"
        >
          <input
            type="text"
            required
            value={joinCode}
            onChange={(e) => setJoinCode(e.target.value)}
            placeholder="BIT-B204 or SQ-..."
            aria-label="Invite code"
            className="flex-1 px-3 py-2.5 rounded-xl border border-line text-[14px] uppercase tracking-wider focus:outline-none focus:ring-2 focus:ring-[#244F42]"
          />
          <Button type="submit" variant="secondary" disabled={!joinCode.trim() || joinMut.isPending}>
            {joinMut.isPending ? '...' : t('squad.joinBtn')}
          </Button>
        </form>
      </Card>

      {/* Active / Joined Squads */}
      <div className="space-y-3">
        <h2 className="text-[16px] font-bold text-ink">{t('squad.mySquadsTitle')}</h2>
        {squadsLoading ? (
          <div className="space-y-2">
            <Skeleton className="h-20 w-full rounded-[18px]" />
            <Skeleton className="h-20 w-full rounded-[18px]" />
          </div>
        ) : mySquads.length === 0 ? (
          <EmptyState
            icon={Users}
            title={t('squad.emptyTitle')}
            hint={t('squad.emptyHint')}
          />
        ) : (
          mySquads.map((sq) => (
            <button
              key={sq.id}
              type="button"
              onClick={() => navigate(`/app/squad/${sq.id}`)}
              className="w-full text-left"
            >
              <Card className="p-4 hover:shadow-lift transition-all space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[15px] font-bold text-ink truncate">{sq.name}</div>
                    <div className="text-[12px] text-muted truncate">{sq.windowLabel}</div>
                  </div>
                  <StatusChip color={sq.isLocked ? 'grey' : 'green'}>
                    {sq.isLocked ? t('squad.locked') : t('squad.open')}
                  </StatusChip>
                </div>
                <div className="flex items-center justify-between text-[12px] text-muted">
                  <div className="flex items-center gap-2">
                    <Badge tone="neutral">{sq.inviteCode}</Badge>
                    <span>
                      {sq.memberCount}/8 members · {sq.paidCount} paid
                    </span>
                  </div>
                  <span className="inline-flex items-center gap-1 text-ink font-semibold">
                    Open
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </span>
                </div>
              </Card>
            </button>
          ))
        )}
      </div>
    </div>
  );
}

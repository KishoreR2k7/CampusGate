import { useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Check, ShieldCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { http } from '../../api/http';
import { useAuth } from '../../context/AuthContext';
import { Button, Card, StatusChip, useToast } from '../../components/ui';

export function VerifyStudentPage() {
  const { t } = useTranslation();
  const { user, updateUserSession } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [verifiedId, setVerifiedId] = useState(Boolean(user?.verifiedStudent));
  const [campusId, setCampusId] = useState(user?.campusId ? String(user.campusId) : '');
  const [hostelBlockId, setHostelBlockId] = useState(
    user?.hostelBlockId ? String(user.hostelBlockId) : ''
  );
  const [roomNo, setRoomNo] = useState(user?.roomNo || '');
  const [language, setLanguage] = useState(user?.language || 'en');

  const { data: campusesData } = useQuery({
    queryKey: ['campuses-list'],
    queryFn: async () => (await http.get('/campus')).data,
  });

  const campuses = campusesData?.campuses || [];

  useEffect(() => {
    if (!campusId && campuses.length > 0) {
      setCampusId(String(campuses[0].id));
    }
  }, [campuses, campusId]);

  const activeCampus = campuses.find((c) => String(c.id) === String(campusId)) || campuses[0];
  const blocks = activeCampus?.blocks || [];

  useEffect(() => {
    if (blocks.length > 0 && !blocks.some((b) => String(b.id) === String(hostelBlockId))) {
      setHostelBlockId(String(blocks[0].id));
    }
  }, [blocks, hostelBlockId]);

  const saveMut = useMutation({
    mutationFn: async () => {
      const res = await http.patch('/me/profile', {
        campusId: Number(campusId),
        hostelBlockId: Number(hostelBlockId),
        roomNo,
        language,
        verifiedStudent: true,
      });
      return res.data;
    },
    onSuccess: (data) => {
      updateUserSession({ user: data.user, accessToken: data.accessToken });
      showToast(t('common.saved'), 'success');
      navigate('/app/home', { replace: true });
    },
    onError: (err) => {
      showToast(err?.response?.data?.error?.message || 'Could not update profile', 'error');
    },
  });

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!verifiedId) {
      showToast(t('verify.verifyFirst'), 'warning');
      return;
    }
    saveMut.mutate();
  };

  return (
    <div className="p-4 space-y-4">
      <div className="space-y-1">
        <h1 className="text-[23px] font-extrabold tracking-[-0.6px] text-ink">{t('verify.title')}</h1>
        <p className="text-[12px] text-muted">{t('verify.subtitle')}</p>
      </div>

      <Card className="p-4 space-y-4">
        <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#EAEBEC]">
          <span className="text-[14px] font-semibold text-ink">Hostel ID Check</span>
          {verifiedId ? (
            <StatusChip color="green">
              <Check className="w-3.5 h-3.5" aria-hidden="true" />
              Hostel ID checked
            </StatusChip>
          ) : (
            <Button
              size="sm"
              onClick={() => {
                setVerifiedId(true);
                showToast(t('verify.verifiedBadge'), 'success');
              }}
            >
              <ShieldCheck className="w-4 h-4" />
              {t('verify.verifyBtn')}
            </Button>
          )}
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <label className="block space-y-1.5">
            <span className="text-[13px] font-semibold text-ink">{t('verify.campusLabel')}</span>
            <select
              value={campusId}
              onChange={(e) => setCampusId(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-line bg-white text-[14px] focus:outline-none focus:ring-2 focus:ring-[#244F42]"
            >
              {campuses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.city})
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1.5">
            <span className="text-[13px] font-semibold text-ink">{t('verify.blockLabel')}</span>
            <select
              value={hostelBlockId}
              onChange={(e) => setHostelBlockId(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-line bg-white text-[14px] focus:outline-none focus:ring-2 focus:ring-[#244F42]"
            >
              {blocks.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1.5">
              <span className="text-[13px] font-semibold text-ink">{t('verify.roomLabel')}</span>
              <input
                type="text"
                required
                value={roomNo}
                onChange={(e) => setRoomNo(e.target.value)}
                placeholder="204"
                className="w-full px-3 py-2.5 rounded-xl border border-line text-[14px] focus:outline-none focus:ring-2 focus:ring-[#244F42]"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-[13px] font-semibold text-ink">{t('verify.languageLabel')}</span>
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-line bg-white text-[14px] focus:outline-none focus:ring-2 focus:ring-[#244F42]"
              >
                <option value="en">English</option>
                <option value="ta">தமிழ் (Tamil)</option>
              </select>
            </label>
          </div>

          <Button type="submit" disabled={!verifiedId || saveMut.isPending} className="w-full">
            {saveMut.isPending ? t('common.loading') : t('verify.saveContinue')}
          </Button>
        </form>
      </Card>
    </div>
  );
}

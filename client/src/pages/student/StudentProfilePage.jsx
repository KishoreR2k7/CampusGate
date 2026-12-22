import { useMutation, useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Building2, ChevronRight, Globe, Heart, LogOut, ShieldCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { http } from '../../api/http';
import { useAuth } from '../../context/AuthContext';
import { readFavoriteIds } from '../../utils/foodSprites';
import { Button, Card, StatusChip, useToast } from '../../components/ui';

export function StudentProfilePage() {
  const { t } = useTranslation();
  const { user, updateUserSession, logout } = useAuth();
  const { showToast } = useToast();
  const campusId = user?.campusId || 1;
  const favIds = readFavoriteIds();

  const { data: restData } = useQuery({
    queryKey: ['campus-restaurants', campusId, '', false],
    queryFn: async () => (await http.get(`/campus/${campusId}/restaurants`)).data,
  });

  const savedRestaurants = (restData?.restaurants || []).filter((r) =>
    favIds.includes(Number(r.id))
  );

  const langMut = useMutation({
    mutationFn: async (nextLang) => {
      const res = await http.patch('/me/profile', { language: nextLang });
      return res.data;
    },
    onSuccess: (data) => {
      updateUserSession({ user: data.user, accessToken: data.accessToken });
      showToast(t('common.saved'), 'success');
    },
    onError: (err) => {
      showToast(err?.response?.data?.error?.message || 'Could not change language', 'error');
    },
  });

  const currentLang = user?.language || 'en';

  return (
    <div className="p-4 space-y-4">
      <h1 className="text-[23px] font-extrabold tracking-[-0.6px] text-ink">{t('profile.title')}</h1>

      <Card className="p-4 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-[18px] font-bold text-ink">{user?.name}</h2>
            <p className="text-[12px] text-muted">{user?.phone || user?.email}</p>
          </div>
          {user?.verifiedStudent && (
            <StatusChip color="green">
              <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
              Verified student
            </StatusChip>
          )}
        </div>

        <div className="flex items-center gap-2 text-[13px] text-ink">
          <Building2 className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
          <span>
            {user?.campusName || 'BIT Sathy'} · {user?.hostelBlockName || 'Block'} · Room{' '}
            {user?.roomNo || '—'}
          </span>
        </div>

        <Link
          to="/app/verify"
          className="inline-flex items-center gap-1 text-[13px] font-semibold text-ink border border-line rounded-xl px-3.5 py-2 hover:bg-[#F3F4F5]"
        >
          {t('profile.updateHostel')}
          <ChevronRight className="w-4 h-4" aria-hidden="true" />
        </Link>
      </Card>

      <Card className="p-4 space-y-3">
        <div className="flex items-center gap-2 text-[14px] font-bold text-ink">
          <Globe className="w-4 h-4 text-accent" aria-hidden="true" />
          <span>{t('profile.languageHeading')}</span>
        </div>
        <p className="text-[12px] text-muted">{t('profile.languageHint')}</p>

        <div className="grid grid-cols-2 gap-2">
          <Button
            variant={currentLang === 'en' ? 'dark' : 'secondary'}
            disabled={langMut.isPending}
            onClick={() => langMut.mutate('en')}
          >
            English
          </Button>
          <Button
            variant={currentLang === 'ta' ? 'dark' : 'secondary'}
            disabled={langMut.isPending}
            onClick={() => langMut.mutate('ta')}
          >
            தமிழ் (Tamil)
          </Button>
        </div>
      </Card>

      <Card className="p-4 space-y-2.5">
        <div className="flex items-center gap-2 text-[14px] font-bold text-ink">
          <Heart className="w-4 h-4 text-[#A92F47]" aria-hidden="true" />
          <span>Saved restaurants</span>
        </div>
        {savedRestaurants.length === 0 ? (
          <p className="text-[12px] text-muted">Tap a heart on Campus Kitchens to save favorites.</p>
        ) : (
          <div className="space-y-1.5">
            {savedRestaurants.map((r) => (
              <Link
                key={r.id}
                to={`/app/restaurant/${r.id}`}
                className="flex items-center justify-between px-3 py-2 rounded-xl border border-line hover:bg-[#F3F4F5] text-[13px] font-semibold text-ink"
              >
                <span>{r.name}</span>
                <ChevronRight className="w-4 h-4 text-muted" aria-hidden="true" />
              </Link>
            ))}
          </div>
        )}
      </Card>

      <Button variant="secondary" onClick={logout} className="w-full">
        <LogOut className="w-4 h-4" aria-hidden="true" />
        {t('profile.logout')}
      </Button>
    </div>
  );
}

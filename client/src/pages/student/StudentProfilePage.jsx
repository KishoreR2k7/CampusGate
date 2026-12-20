import { useMutation } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Building2, Globe, LogOut, ShieldCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { http } from '../../api/http';
import { useAuth } from '../../context/AuthContext';
import { Button, Card, StatusChip, useToast } from '../../components/ui';

export function StudentProfilePage() {
  const { t } = useTranslation();
  const { user, updateUserSession, logout } = useAuth();
  const { showToast } = useToast();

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
      <h1 className="text-[20px] font-bold text-ink">{t('profile.title')}</h1>

      <Card className="p-4 space-y-2">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-[16px] font-bold text-ink">{user?.name}</div>
            <div className="text-[12px] text-muted">{user?.phone || user?.email}</div>
          </div>
          {user?.verifiedStudent && (
            <StatusChip color="green">
              <ShieldCheck className="w-3 h-3" />
              Verified
            </StatusChip>
          )}
        </div>

        <div className="pt-2 border-t border-line flex items-center gap-2 text-[13px] text-ink">
          <Building2 className="w-4 h-4 text-accent shrink-0" />
          <span>
            {user?.campusName || 'BIT Sathy'} • {user?.hostelBlockName || 'Block'} • Room{' '}
            {user?.roomNo || '—'}
          </span>
        </div>

        <div className="pt-2">
          <Link
            to="/app/verify"
            className="text-[12px] font-semibold text-accent hover:underline"
          >
            {t('profile.updateHostel')} →
          </Link>
        </div>
      </Card>

      <Card className="p-4 space-y-3">
        <div className="flex items-center gap-2 text-[14px] font-semibold text-ink">
          <Globe className="w-4 h-4 text-accent" />
          <span>{t('profile.languageHeading')}</span>
        </div>
        <p className="text-[12px] text-muted">{t('profile.languageHint')}</p>

        <div className="grid grid-cols-2 gap-2">
          <Button
            variant={currentLang === 'en' ? 'primary' : 'secondary'}
            disabled={langMut.isPending}
            onClick={() => langMut.mutate('en')}
          >
            English
          </Button>
          <Button
            variant={currentLang === 'ta' ? 'primary' : 'secondary'}
            disabled={langMut.isPending}
            onClick={() => langMut.mutate('ta')}
          >
            தமிழ் (Tamil)
          </Button>
        </div>
      </Card>

      <Button variant="secondary" onClick={logout} className="w-full">
        <LogOut className="w-4 h-4" />
        {t('profile.logout')}
      </Button>
    </div>
  );
}

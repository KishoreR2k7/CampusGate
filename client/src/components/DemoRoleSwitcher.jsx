import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BarChart3, Repeat2, ScanLine, Settings, Shield, Smartphone, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { roleHomePath } from '../auth/permissions';

const ROLE_ICONS = {
  student: Smartphone,
  gate_staff: ScanLine,
  warden: Shield,
  ops: BarChart3,
  super_admin: Settings,
};

export function DemoRoleSwitcher() {
  const { demoMode, demoAccounts, user, loginStaff, requestStudentOtp, verifyStudentOtp } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [busyRole, setBusyRole] = useState(null);
  const [error, setError] = useState(null);

  if (!demoMode) return null;

  const switchTo = async (acc) => {
    setError(null);
    setBusyRole(acc.role);
    try {
      let nextUser;
      if (acc.role === 'student') {
        await requestStudentOtp(acc.phone);
        nextUser = await verifyStudentOtp(acc.phone, acc.otp || '123456');
      } else {
        nextUser = await loginStaff(acc.email, 'demo1234');
      }
      setOpen(false);
      navigate(roleHomePath(nextUser.role), { replace: true });
    } catch (err) {
      setError(err?.response?.data?.error?.message || 'Switch failed');
    } finally {
      setBusyRole(null);
    }
  };

  return (
    <div className="fixed top-[18px] right-[104px] md:top-auto md:bottom-5 md:right-6 z-50">
      {open && (
        <div className="mt-2 md:mt-0 md:mb-2 w-72 bg-white border border-line rounded-[18px] shadow-[0_18px_60px_rgba(0,0,0,0.16)] p-4 space-y-2.5 fixed right-4 top-16 md:static">
          <div className="flex items-center justify-between pb-2 border-b border-[#EAEBEC]">
            <span className="text-[16px] font-bold text-ink">Switch role</span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close"
              className="text-muted hover:text-ink p-1 rounded-lg"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {error && <div className="text-[12px] font-semibold text-danger">{error}</div>}

          <div className="space-y-1.5">
            {demoAccounts.map((acc) => {
              const active = user?.role === acc.role;
              const Icon = ROLE_ICONS[acc.role] || Smartphone;
              return (
                <button
                  key={acc.role}
                  type="button"
                  disabled={busyRole !== null}
                  onClick={() => switchTo(acc)}
                  className={`w-full text-left px-3 py-2.5 rounded-xl border text-[13px] font-semibold transition-colors flex items-center justify-between gap-2 ${
                    active
                      ? 'bg-tint border-accent/30 text-ink'
                      : 'bg-white border-line text-ink hover:bg-[#F3F4F5]'
                  }`}
                >
                  <span className="inline-flex items-center gap-2 truncate">
                    <Icon
                      className={`w-4 h-4 shrink-0 ${active ? 'text-accent' : 'text-muted'}`}
                      aria-hidden="true"
                    />
                    <span className="truncate">{acc.label}</span>
                  </span>
                  <span className="text-[11px] text-muted shrink-0">
                    {busyRole === acc.role ? '...' : active ? 'Active' : 'Go'}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Switch role"
        className="inline-flex items-center gap-2 p-2 md:px-4 md:py-2.5 rounded-full bg-dark text-white text-[13px] font-semibold shadow-[0_4px_18px_rgba(0,0,0,0.18)] hover:bg-accentSolid transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#244F42]"
      >
        <Repeat2 className="w-4 h-4" aria-hidden="true" />
        <span className="hidden md:inline">Switch role</span>
      </button>
    </div>
  );
}

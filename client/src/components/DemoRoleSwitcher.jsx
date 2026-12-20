import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Repeat, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { roleHomePath } from '../auth/permissions';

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
    <div className="fixed top-2.5 right-20 md:top-auto md:bottom-5 md:right-5 z-50">
      {open && (
        <div className="mt-2 md:mt-0 md:mb-2 w-64 bg-white border border-line rounded-xl shadow-lg p-3 space-y-2">
          <div className="flex items-center justify-between pb-1 border-b border-line">
            <span className="text-[12px] font-bold uppercase tracking-wider text-muted">
              Demo Switch Role
            </span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="text-muted hover:text-ink p-0.5"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {error && <div className="text-[12px] text-warning">{error}</div>}

          <div className="space-y-1.5">
            {demoAccounts.map((acc) => {
              const active = user?.role === acc.role;
              return (
                <button
                  key={acc.role}
                  type="button"
                  disabled={busyRole !== null}
                  onClick={() => switchTo(acc)}
                  className={`w-full text-left px-3 py-2 rounded-lg border text-[13px] transition-colors flex items-center justify-between ${
                    active
                      ? 'bg-tint border-accent text-accent font-semibold'
                      : 'bg-white border-line text-ink hover:border-accent'
                  }`}
                >
                  <span>{acc.label}</span>
                  <span className="text-[11px] text-muted">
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
        className="inline-flex items-center gap-2 px-3 py-1.5 md:px-3.5 md:py-2 rounded-full bg-ink text-white text-[12px] font-semibold shadow-md hover:bg-accentSolid transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        <Repeat className="w-3.5 h-3.5" />
        Switch role
      </button>
    </div>
  );
}

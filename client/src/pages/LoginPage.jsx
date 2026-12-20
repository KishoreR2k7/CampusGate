import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ShieldCheck, Phone, Mail, ArrowRight } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { roleHomePath } from '../auth/permissions';

export function LoginPage() {
  const { demoMode, loginStaff, requestStudentOtp, verifyStudentOtp } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const nextRaw = searchParams.get('next');
  const safeNext = nextRaw && nextRaw.startsWith('/') && !nextRaw.startsWith('//') ? nextRaw : null;

  const [tab, setTab] = useState('student');
  const [phone, setPhone] = useState('+919840100001');
  const [otp, setOtp] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [demoOtpHint, setDemoOtpHint] = useState(null);

  const [email, setEmail] = useState('warden@demo.com');
  const [password, setPassword] = useState('demo1234');

  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const handleRequestOtp = async (e) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await requestStudentOtp(phone);
      setOtpSent(true);
      if (res.otp) {
        setDemoOtpHint(res.otp);
        setOtp(res.otp);
      }
    } catch (err) {
      setError(err?.response?.data?.error?.message || 'Could not send OTP');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const u = await verifyStudentOtp(phone, otp);
      navigate(safeNext || roleHomePath(u.role), { replace: true });
    } catch (err) {
      setError(err?.response?.data?.error?.message || 'Invalid OTP');
    } finally {
      setBusy(false);
    }
  };

  const handleStaffLogin = async (e) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const u = await loginStaff(email, password);
      navigate(safeNext || roleHomePath(u.role), { replace: true });
    } catch (err) {
      setError(err?.response?.data?.error?.message || 'Sign in failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-tint flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white border border-line rounded-2xl p-6 shadow-sm space-y-5">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-accentSolid flex items-center justify-center text-white font-bold text-[15px]">
            CG
          </div>
          <div>
            <h1 className="text-[20px] font-bold text-ink leading-tight">Campus Gate</h1>
            <p className="text-[12px] text-muted">Scheduled Hostel Window Delivery • BIT Sathy</p>
          </div>
        </div>

        {/* Tabs: Student vs Staff */}
        <div className="grid grid-cols-2 p-1 rounded-xl bg-[#F6F7F9] border border-line">
          <button
            type="button"
            onClick={() => {
              setTab('student');
              setError(null);
            }}
            className={`py-2 rounded-lg text-[14px] font-semibold flex items-center justify-center gap-1.5 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
              tab === 'student' ? 'bg-white text-accentText shadow-sm' : 'text-muted'
            }`}
          >
            <Phone className="w-4 h-4" />
            Student
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('staff');
              setError(null);
            }}
            className={`py-2 rounded-lg text-[14px] font-semibold flex items-center justify-center gap-1.5 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
              tab === 'staff' ? 'bg-white text-accentText shadow-sm' : 'text-muted'
            }`}
          >
            <Mail className="w-4 h-4" />
            Staff
          </button>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-amber-50 border border-warning/30 text-warningText text-[13px] font-medium">
            {error}
          </div>
        )}

        {tab === 'student' ? (
          !otpSent ? (
            <form onSubmit={handleRequestOtp} className="space-y-4">
              <div>
                <label className="block text-[12px] font-semibold text-muted mb-1">
                  Hostel Registered Phone
                </label>
                <input
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+919840100001"
                  className="w-full px-3 py-2.5 rounded-xl border border-line text-[14px] focus:outline-none focus:border-accent"
                />
                {demoMode && (
                  <p className="text-[12px] text-muted mt-1">
                    Demo Hero Student (Karthik): <code>+919840100001</code>
                  </p>
                )}
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full py-2.5 px-4 rounded-xl bg-accentSolid hover:bg-[#AD4600] text-white text-[14px] font-semibold flex items-center justify-center gap-2 disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-ink"
              >
                {busy ? 'Sending OTP...' : 'Request OTP'}
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          ) : (
            <form onSubmit={handleVerifyOtp} className="space-y-4">
              {demoOtpHint && (
                <div className="p-2.5 rounded-lg bg-emerald-50 border border-success/30 text-success text-[12px] font-semibold">
                  DEMO_MODE OTP: {demoOtpHint}
                </div>
              )}
              <div>
                <label className="block text-[12px] font-semibold text-muted mb-1">
                  6-Digit OTP sent to {phone}
                </label>
                <input
                  type="text"
                  required
                  maxLength={6}
                  value={otp}
                  onChange={(e) => setOtp(e.target.value)}
                  placeholder="123456"
                  className="w-full px-3 py-2.5 rounded-xl border border-line text-[16px] font-bold tracking-widest focus:outline-none focus:border-accent"
                />
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setOtpSent(false);
                    setOtp('');
                  }}
                  className="px-3.5 py-2.5 rounded-xl border border-line text-[14px] text-muted"
                >
                  Back
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-accentSolid hover:bg-[#AD4600] text-white text-[14px] font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-ink"
                >
                  {busy ? 'Verifying...' : 'Verify & Sign in'}
                </button>
              </div>
            </form>
          )
        ) : (
          <form onSubmit={handleStaffLogin} className="space-y-4">
            <div>
              <label className="block text-[12px] font-semibold text-muted mb-1">Staff Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="warden@demo.com"
                className="w-full px-3 py-2.5 rounded-xl border border-line text-[14px] focus:outline-none focus:border-accent"
              />
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-muted mb-1">Password</label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-line text-[14px] focus:outline-none focus:border-accent"
              />
            </div>
            {demoMode && (
              <div className="text-[12px] text-muted">
                Demo staff: <code>admin@demo.com</code>, <code>ops@demo.com</code>,{' '}
                <code>warden@demo.com</code>, <code>gate@demo.com</code> (password:{' '}
                <code>demo1234</code>)
              </div>
            )}
            <button
              type="submit"
              disabled={busy}
              className="w-full py-2.5 px-4 rounded-xl bg-accentSolid hover:bg-[#AD4600] text-white text-[14px] font-semibold flex items-center justify-center gap-2 disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-ink"
            >
              {busy ? 'Signing in...' : 'Sign in as Staff'}
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        )}

        <div className="pt-3 border-t border-line flex items-center gap-2 text-[12px] text-muted">
          <ShieldCheck className="w-4 h-4 text-success shrink-0" />
          <span>JWT 15m access + httpOnly 7d refresh • RBAC enforced server-side</span>
        </div>
      </div>
    </div>
  );
}

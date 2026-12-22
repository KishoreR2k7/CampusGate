import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { roleHomePath } from '../auth/permissions';
import { BrandMark, Button } from '../components/ui';

const STAFF_OPTIONS = [
  { label: 'Warden (Hostel Log & Settings)', email: 'warden@demo.com' },
  { label: 'Gate Staff (OTP & QR Desk)', email: 'gate@demo.com' },
  { label: 'Ops Controller (Runs & Economics)', email: 'ops@demo.com' },
  { label: 'Super Admin (Campuses & Audit)', email: 'admin@demo.com' },
];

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

  const handleExploreKarthik = async () => {
    setError(null);
    setBusy(true);
    try {
      await requestStudentOtp('+919840100001');
      const u = await verifyStudentOtp('+919840100001', '123456');
      navigate(safeNext || roleHomePath(u.role), { replace: true });
    } catch (err) {
      setError(err?.response?.data?.error?.message || 'Demo login failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-[100dvh] grid grid-cols-1 md:grid-cols-[1.15fr_1fr] bg-white">
      {/* Left Warm Poster Showcase */}
      <section className="relative bg-hero flex flex-col justify-between overflow-hidden h-[200px] md:h-auto md:pt-[7%]">
        <div className="hidden md:block mx-[9%] space-y-4 relative z-10">
          <BrandMark />
          <div className="pt-4 space-y-3">
            <div className="text-[12px] font-bold tracking-[1.4px] uppercase text-ink">
              Hostel Dining
            </div>
            <h1 className="text-[clamp(40px,5vw,76px)] font-extrabold tracking-[-0.06em] leading-[1.03] text-ink">
              One gate.
              <br />
              More to share.
            </h1>
            <p className="text-[16px] text-muted max-w-md">
              Order together across campus kitchens, save delivery fees, and pick up cleanly at your hostel gate desk.
            </p>
          </div>
        </div>

        <img
          src="/rider.png"
          alt="A delivery rider arriving at the college hostel gate"
          className="w-full md:w-[110%] max-w-none h-full md:h-auto object-cover object-bottom cg-poster-art pointer-events-none select-none"
        />
      </section>

      {/* Right Authentication Form */}
      <section className="flex items-center justify-center p-6 md:p-10 bg-white">
        <div className="w-full max-w-[400px] space-y-5">
          <div className="md:hidden">
            <BrandMark compact />
          </div>

          <div className="space-y-1">
            <h2 className="text-[28px] font-extrabold tracking-[-1px] leading-tight text-ink">
              Welcome to Campus Gate
            </h2>
            <p className="text-[14px] text-muted">
              {tab === 'staff'
                ? 'Open your campus hostel, gate, or ops workspace.'
                : 'Sign in with your hostel phone to join tonight’s kitchens.'}
            </p>
          </div>

          {/* Segmented Student / Staff Switch */}
          <div className="flex p-1 rounded-[14px] bg-canvas">
            <button
              type="button"
              onClick={() => {
                setTab('student');
                setError(null);
              }}
              className={`flex-1 py-2.5 rounded-[11px] text-[14px] font-semibold transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-[#244F42] ${
                tab === 'student'
                  ? 'bg-white text-ink shadow-[0_2px_6px_rgba(0,0,0,0.06)]'
                  : 'text-muted hover:text-ink'
              }`}
            >
              Student
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('staff');
                setError(null);
              }}
              className={`flex-1 py-2.5 rounded-[11px] text-[14px] font-semibold transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-[#244F42] ${
                tab === 'staff'
                  ? 'bg-white text-ink shadow-[0_2px_6px_rgba(0,0,0,0.06)]'
                  : 'text-muted hover:text-ink'
              }`}
            >
              Staff
            </button>
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-dangerSoft text-danger text-[13px] font-semibold">
              {error}
            </div>
          )}

          {tab === 'student' ? (
            !otpSent ? (
              <form onSubmit={handleRequestOtp} className="space-y-4">
                <label className="block space-y-1.5">
                  <span className="text-[13px] font-semibold text-ink">
                    Hostel Registered Phone
                  </span>
                  <input
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+919840100001"
                    className="w-full px-3.5 py-3.5 rounded-xl border border-line text-[16px] bg-white focus:outline-none focus:ring-2 focus:ring-[#244F42]"
                  />
                </label>
                {demoMode && (
                  <p className="text-[12px] text-muted">
                    Demo Hero Student (Karthik): <code>+919840100001</code>
                  </p>
                )}
                <Button type="submit" disabled={busy} className="w-full py-3.5">
                  {busy ? 'Sending OTP...' : 'Request OTP'}
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </Button>
              </form>
            ) : (
              <form onSubmit={handleVerifyOtp} className="space-y-4">
                {demoOtpHint && (
                  <div className="p-3 rounded-xl bg-successSoft text-success text-[12px] font-semibold">
                    Demo OTP code: <b>{demoOtpHint}</b> (simulated, no SMS sent)
                  </div>
                )}
                <label className="block space-y-1.5">
                  <span className="text-[13px] font-semibold text-ink">
                    6-Digit OTP sent to {phone}
                  </span>
                  <input
                    type="text"
                    required
                    maxLength={6}
                    inputMode="numeric"
                    value={otp}
                    onChange={(e) => setOtp(e.target.value)}
                    placeholder="123456"
                    className="w-full px-3.5 py-3.5 rounded-xl border border-line text-[18px] font-bold tracking-[0.25em] text-center bg-white focus:outline-none focus:ring-2 focus:ring-[#244F42]"
                  />
                </label>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => {
                      setOtpSent(false);
                      setOtp('');
                    }}
                  >
                    Change phone
                  </Button>
                  <Button type="submit" disabled={busy} className="flex-1">
                    {busy ? 'Verifying...' : 'Verify & Sign in'}
                  </Button>
                </div>
              </form>
            )
          ) : (
            <form onSubmit={handleStaffLogin} className="space-y-3.5">
              {demoMode && (
                <label className="block space-y-1.5">
                  <span className="text-[13px] font-semibold text-ink">Workspace</span>
                  <select
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    aria-label="Workspace"
                    className="w-full px-3.5 py-3 rounded-xl border border-line text-[14px] bg-white focus:outline-none focus:ring-2 focus:ring-[#244F42]"
                  >
                    {STAFF_OPTIONS.map((opt) => (
                      <option key={opt.email} value={opt.email}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <label className="block space-y-1.5">
                <span className="text-[13px] font-semibold text-ink">Staff Email</span>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="warden@demo.com"
                  className="w-full px-3.5 py-3 rounded-xl border border-line text-[15px] bg-white focus:outline-none focus:ring-2 focus:ring-[#244F42]"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-[13px] font-semibold text-ink">Password</span>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-3.5 py-3 rounded-xl border border-line text-[15px] bg-white focus:outline-none focus:ring-2 focus:ring-[#244F42]"
                />
              </label>

              {demoMode && (
                <p className="text-[12px] text-muted">
                  Demo password: <code>demo1234</code>
                </p>
              )}

              <Button type="submit" disabled={busy} className="w-full py-3.5">
                {busy ? 'Signing in...' : 'Sign in as Staff'}
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Button>
            </form>
          )}

          {demoMode && (
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={handleExploreKarthik}
              className="w-full"
            >
              Explore as Karthik
            </Button>
          )}

          <div className="pt-2 flex items-center gap-2 text-[12px] text-muted">
            <ShieldCheck className="w-4 h-4 text-success shrink-0" aria-hidden="true" />
            <span>JWT 15m + httpOnly refresh • RBAC enforced server-side</span>
          </div>
        </div>
      </section>
    </div>
  );
}

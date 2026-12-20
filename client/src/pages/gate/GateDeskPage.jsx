import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Html5Qrcode } from 'html5-qrcode';
import {
  AlertCircle,
  Camera,
  CameraOff,
  CheckCircle2,
  Clock,
  Delete,
  PackageCheck,
  QrCode,
  ShieldCheck,
} from 'lucide-react';
import { http } from '../../api/http';
import { useSocket } from '../../hooks/useSocket';
import { Badge, Button, Card, EmptyState, Skeleton, StatusChip, useToast } from '../../components/ui';

export function GateDeskPage() {
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const { socket, connected } = useSocket();

  const [otpInput, setOtpInput] = useState('');
  const [qrInput, setQrInput] = useState('');
  const [selectedOrderId, setSelectedOrderId] = useState(null);
  const [verifiedPayload, setVerifiedPayload] = useState(null); // { method, otp, qrToken, orderId, order }
  const [errorMsg, setErrorMsg] = useState(null);
  const [handedSuccess, setHandedSuccess] = useState(null);

  const [cameraActive, setCameraActive] = useState(false);
  const scannerRef = useRef(null);

  const { data, isLoading } = useQuery({
    queryKey: ['gate-pending'],
    queryFn: async () => (await http.get('/gate/pending')).data,
  });

  // Live socket refresh on arrival or handover
  useEffect(() => {
    if (!socket) return;
    const refresh = () => {
      queryClient.invalidateQueries({ queryKey: ['gate-pending'] });
    };
    socket.on('run:updated', refresh);
    socket.on('parcel:handed_over', refresh);
    return () => {
      socket.off('run:updated', refresh);
      socket.off('parcel:handed_over', refresh);
    };
  }, [socket, queryClient]);

  // Cleanup camera on unmount
  useEffect(() => {
    return () => {
      if (scannerRef.current) {
        scannerRef.current.stop().catch(() => {});
        scannerRef.current.clear().catch(() => {});
      }
    };
  }, []);

  const verifyMut = useMutation({
    mutationFn: async (body) => (await http.post('/gate/verify', body)).data,
    onSuccess: (res, variables) => {
      setErrorMsg(null);
      setHandedSuccess(null);
      setVerifiedPayload({
        method: res.method,
        otp: variables.otp,
        qrToken: variables.qrToken,
        orderId: variables.orderId || res.order.id,
        order: res.order,
      });
    },
    onError: (err) => {
      setVerifiedPayload(null);
      setHandedSuccess(null);
      setErrorMsg(err?.response?.data?.error?.message || 'Verification failed');
    },
  });

  const handoffMut = useMutation({
    mutationFn: async (body) => (await http.post('/gate/handoff', body)).data,
    onSuccess: (res) => {
      setErrorMsg(null);
      setVerifiedPayload(null);
      setHandedSuccess(res.order);
      setOtpInput('');
      setQrInput('');
      setSelectedOrderId(null);
      queryClient.invalidateQueries({ queryKey: ['gate-pending'] });
      showToast(`Order #${res.order.id} marked handed over!`, 'success');
    },
    onError: (err) => {
      setErrorMsg(err?.response?.data?.error?.message || 'Handover failed');
    },
  });

  const startScanner = async () => {
    setErrorMsg(null);
    try {
      const qr = new Html5Qrcode('gate-qr-reader');
      scannerRef.current = qr;
      setCameraActive(true);
      await qr.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 220, height: 220 } },
        (decodedText) => {
          qr.stop().catch(() => {});
          setCameraActive(false);
          setQrInput(decodedText);
          verifyMut.mutate({ qrToken: decodedText });
        },
        () => {}
      );
    } catch (err) {
      setCameraActive(false);
      setErrorMsg('Camera unavailable in this browser — paste QR token or use the OTP keypad.');
    }
  };

  const stopScanner = async () => {
    if (scannerRef.current) {
      await scannerRef.current.stop().catch(() => {});
      await scannerRef.current.clear().catch(() => {});
      scannerRef.current = null;
    }
    setCameraActive(false);
  };

  const handleDigit = (d) => {
    if (otpInput.length >= 6) return;
    const next = `${otpInput}${d}`;
    setOtpInput(next);
    if (next.length === 6) {
      verifyMut.mutate({
        otp: next,
        orderId: selectedOrderId || undefined,
      });
    }
  };

  const pending = data?.pending || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-bold text-ink">G1 Gate Handover Desk</h1>
          <p className="text-[13px] text-muted">
            Scan student QR or enter 6-digit OTP. Food items are hidden for privacy.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge tone={connected ? 'success' : 'neutral'}>
            {connected ? 'Live Socket Connected' : 'Syncing'}
          </Badge>
          <Badge tone="accent">{pending.length} Pending at Gate</Badge>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Camera QR Scanner + Large Touch OTP Keypad */}
        <div className="lg:col-span-5 space-y-5">
          {/* QR Scanner Panel */}
          <Card className="p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-[15px] font-bold text-ink">
                <QrCode className="w-5 h-5 text-accent" aria-hidden="true" />
                QR Scanner
              </div>
              <Button
                size="sm"
                variant={cameraActive ? 'secondary' : 'primary'}
                onClick={cameraActive ? stopScanner : startScanner}
              >
                {cameraActive ? (
                  <>
                    <CameraOff className="w-4 h-4" /> Stop Camera
                  </>
                ) : (
                  <>
                    <Camera className="w-4 h-4" /> Start Camera
                  </>
                )}
              </Button>
            </div>

            <div
              id="gate-qr-reader"
              className={`rounded-xl overflow-hidden border border-line bg-[#F6F7F9] ${
                cameraActive ? 'min-h-[240px]' : 'h-0 border-0'
              }`}
            />

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!qrInput.trim()) return;
                verifyMut.mutate({ qrToken: qrInput.trim() });
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={qrInput}
                onChange={(e) => setQrInput(e.target.value)}
                placeholder="Paste / scan QR JWT token..."
                aria-label="QR Token"
                className="flex-1 px-3 py-2.5 rounded-xl border border-line text-[13px] font-mono focus:outline-none focus:border-accent"
              />
              <Button type="submit" variant="secondary" disabled={!qrInput.trim() || verifyMut.isPending}>
                Verify QR
              </Button>
            </form>
          </Card>

          {/* 6-Digit Touch OTP Keypad */}
          <Card className="p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[15px] font-bold text-ink">6-Digit OTP Keypad</span>
              {selectedOrderId && (
                <button
                  type="button"
                  onClick={() => setSelectedOrderId(null)}
                  className="text-[12px] font-semibold text-accent hover:underline"
                >
                  Locked to Order #{selectedOrderId} (Clear)
                </button>
              )}
            </div>

            <div className="py-3 px-4 rounded-xl bg-[#F6F7F9] border border-line text-center text-[28px] font-mono font-bold tracking-[0.38em] text-ink min-h-[60px] flex items-center justify-center">
              {otpInput ? otpInput.padEnd(6, '•') : '••••••'}
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
                <button
                  key={digit}
                  type="button"
                  onClick={() => handleDigit(digit)}
                  className="h-[54px] rounded-xl border border-line bg-white hover:bg-tint hover:border-accent active:scale-[0.98] text-[20px] font-bold text-ink transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  {digit}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  setOtpInput('');
                  setErrorMsg(null);
                }}
                className="h-[54px] rounded-xl border border-line bg-[#F6F7F9] text-[13px] font-bold text-muted hover:text-ink"
              >
                CLEAR
              </button>
              <button
                type="button"
                onClick={() => handleDigit('0')}
                className="h-[54px] rounded-xl border border-line bg-white hover:bg-tint hover:border-accent text-[20px] font-bold text-ink"
              >
                0
              </button>
              <button
                type="button"
                aria-label="Backspace"
                onClick={() => setOtpInput((s) => s.slice(0, -1))}
                className="h-[54px] rounded-xl border border-line bg-[#F6F7F9] flex items-center justify-center text-muted hover:text-ink"
              >
                <Delete className="w-5 h-5" />
              </button>
            </div>

            <Button
              size="lg"
              className="w-full h-[52px] text-[15px]"
              disabled={otpInput.length !== 6 || verifyMut.isPending}
              onClick={() =>
                verifyMut.mutate({
                  otp: otpInput,
                  orderId: selectedOrderId || undefined,
                })
              }
            >
              Verify 6-Digit OTP
            </Button>
          </Card>
        </div>

        {/* Right: Result Card + Pending Parcels Sorted by Waiting Time */}
        <div className="lg:col-span-7 space-y-5">
          {/* Red Error Banner */}
          {errorMsg && (
            <Card className="p-4 bg-red-50 border-red-300 flex items-start gap-3">
              <AlertCircle className="w-6 h-6 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <div className="text-[15px] font-bold text-red-700">Verification Failed</div>
                <p className="text-[14px] text-red-700 mt-0.5">{errorMsg}</p>
              </div>
            </Card>
          )}

          {/* Success Handed Over Banner */}
          {handedSuccess && (
            <Card className="p-5 bg-emerald-50 border-success/30 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <CheckCircle2 className="w-8 h-8 text-success shrink-0" aria-hidden="true" />
                <div>
                  <div className="text-[16px] font-bold text-success">
                    Handed Over — Order #{handedSuccess.id}
                  </div>
                  <div className="text-[13px] text-ink">
                    {handedSuccess.studentName} • Shelf {handedSuccess.shelfNo} • Method{' '}
                    {handedSuccess.method?.toUpperCase()}
                  </div>
                </div>
              </div>
              <Badge tone="success">Collected</Badge>
            </Card>
          )}

          {/* Verified Result Card with HUGE Shelf Number + Mark Handed Over Button */}
          {verifiedPayload && (
            <Card className="p-5 border-2 border-accent bg-tint/40 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="inline-flex items-center gap-1.5 text-[12px] font-bold text-success">
                    <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                    Verified via {verifiedPayload.method?.toUpperCase()} • Order #
                    {verifiedPayload.order.id}
                  </div>
                  <h2 className="text-[22px] font-bold text-ink">
                    {verifiedPayload.order.studentName}
                  </h2>
                  <div className="text-[14px] text-muted font-medium">
                    {verifiedPayload.order.hostelBlock || 'Hostel'} • Room{' '}
                    {verifiedPayload.order.room || '—'}{' '}
                    {verifiedPayload.order.runNo ? `• Run #${verifiedPayload.order.runNo}` : ''}
                  </div>
                </div>

                <div className="px-5 py-3 rounded-2xl bg-white border-2 border-accent text-center shadow-xs">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-muted">
                    Shelf Rack
                  </div>
                  <div className="text-[44px] font-black leading-none text-accent mt-1">
                    {verifiedPayload.order.shelfNo}
                  </div>
                </div>
              </div>

              <Button
                size="lg"
                disabled={handoffMut.isPending}
                onClick={() =>
                  handoffMut.mutate({
                    otp: verifiedPayload.otp,
                    qrToken: verifiedPayload.qrToken,
                    orderId: verifiedPayload.orderId,
                  })
                }
                className="w-full h-[56px] text-[16px]"
              >
                <PackageCheck className="w-5 h-5" aria-hidden="true" />
                {handoffMut.isPending ? 'Recording handover...' : 'Mark handed over'}
              </Button>
            </Card>
          )}

          {/* Pending Parcels List Sorted by Waiting Time */}
          <Card className="p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-[16px] font-bold text-ink">
                Pending at Gate ({pending.length})
              </h2>
              <span className="text-[12px] text-muted">Sorted by longest wait</span>
            </div>

            {isLoading ? (
              <div className="space-y-2">
                <Skeleton className="h-14 w-full" />
                <Skeleton className="h-14 w-full" />
              </div>
            ) : pending.length === 0 ? (
              <EmptyState
                icon={PackageCheck}
                title="No parcels waiting at gate"
                hint="When rider runs arrive at the gate, parcels appear here with auto-assigned shelf numbers."
              />
            ) : (
              <div className="divide-y divide-line max-h-[480px] overflow-y-auto">
                {pending.map((p) => {
                  const selected = Number(selectedOrderId) === Number(p.orderId);
                  return (
                    <div
                      key={p.orderId}
                      className={`py-3 px-2 flex flex-wrap items-center justify-between gap-3 rounded-xl transition-colors ${
                        selected ? 'bg-tint' : 'hover:bg-[#F6F7F9]'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="px-3 py-1.5 rounded-xl bg-white border border-line text-[16px] font-black text-accent shrink-0">
                          {p.shelfNo}
                        </div>
                        <div className="min-w-0">
                          <div className="text-[14px] font-bold text-ink truncate">
                            {p.studentName}{' '}
                            <span className="text-[12px] font-normal text-muted">
                              (Order #{p.orderId})
                            </span>
                          </div>
                          <div className="text-[12px] text-muted">
                            {p.hostelBlock || 'Hostel'} · Room {p.room || '—'}
                            {p.runNo ? ` · Run #${p.runNo}` : ''}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <StatusChip
                          color={
                            p.status === 'uncollected' || p.waitingMinutes >= 15 ? 'red' : 'amber'
                          }
                        >
                          <Clock className="w-3 h-3" aria-hidden="true" />
                          {p.waitingMinutes}m wait
                        </StatusChip>
                        <Button
                          size="sm"
                          variant={selected ? 'primary' : 'secondary'}
                          onClick={() => {
                            setSelectedOrderId(p.orderId);
                            setOtpInput('');
                            setErrorMsg(null);
                          }}
                        >
                          {selected ? 'Selected' : 'Select'}
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}

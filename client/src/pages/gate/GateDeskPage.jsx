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
  ScanQrCode,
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
  const [verifiedPayload, setVerifiedPayload] = useState(null);
  const [errorMsg, setErrorMsg] = useState(null);
  const [handedSuccess, setHandedSuccess] = useState(null);

  const [cameraActive, setCameraActive] = useState(false);
  const scannerRef = useRef(null);

  const { data, isLoading } = useQuery({
    queryKey: ['gate-pending'],
    queryFn: async () => (await http.get('/gate/pending')).data,
  });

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
      showToast(`Handover recorded · Order #${res.order.id}`, 'success');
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
    } catch {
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
          <h1 className="text-[28px] font-extrabold tracking-[-1px] text-ink">Handoff</h1>
          <p className="text-[13px] text-muted">
            Scan student QR or enter 6-digit OTP. Food items are hidden for privacy.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <StatusChip color={connected ? 'green' : 'grey'}>
            {connected ? 'Live Socket' : 'Syncing'}
          </StatusChip>
          <Badge tone="accent">{pending.length} Pending at Gate</Badge>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Dark Scan QR + 6-Digit Touch OTP Keypad matching Campus-Gate-UI */}
        <div className="lg:col-span-5 space-y-5">
          <Card className="p-5 space-y-4">
            <Button
              type="button"
              variant="dark"
              onClick={cameraActive ? stopScanner : startScanner}
              className="w-full h-[68px] text-[18px]"
            >
              {cameraActive ? (
                <>
                  <CameraOff className="w-6 h-6" aria-hidden="true" />
                  Stop Camera
                </>
              ) : (
                <>
                  <ScanQrCode className="w-7 h-7" aria-hidden="true" />
                  Start Camera
                </>
              )}
            </Button>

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
                className="flex-1 px-3 py-2.5 rounded-xl border border-line text-[13px] font-mono bg-white focus:outline-none focus:ring-2 focus:ring-[#244F42]"
              />
              <Button type="submit" variant="secondary" disabled={!qrInput.trim() || verifyMut.isPending}>
                Verify QR
              </Button>
            </form>
          </Card>

          <Card className="p-5 space-y-3.5">
            <div className="flex items-center justify-between">
              <span className="text-[15px] font-bold text-ink">6-Digit OTP Keypad</span>
              {selectedOrderId && (
                <button
                  type="button"
                  onClick={() => setSelectedOrderId(null)}
                  className="text-[12px] font-semibold text-accent hover:underline"
                >
                  Locked to #{selectedOrderId} (Clear)
                </button>
              )}
            </div>

            <div className="py-3 px-4 rounded-xl bg-canvas border border-line text-center text-[32px] font-mono font-extrabold tracking-[6px] text-ink min-h-[62px] flex items-center justify-center">
              {otpInput ? otpInput.padEnd(6, '•') : '••••••'}
            </div>

            <div className="grid grid-cols-3 gap-2">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
                <button
                  key={digit}
                  type="button"
                  onClick={() => handleDigit(digit)}
                  className="min-h-[52px] rounded-xl border border-line bg-white hover:bg-[#F3F4F5] text-[20px] font-bold text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-[#244F42]"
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
                className="min-h-[52px] rounded-xl border border-line bg-[#F6F7F9] text-[13px] font-bold text-muted hover:text-ink"
              >
                Clear
              </button>
              <button
                type="button"
                onClick={() => handleDigit('0')}
                className="min-h-[52px] rounded-xl border border-line bg-white hover:bg-[#F3F4F5] text-[20px] font-bold text-ink"
              >
                0
              </button>
              <button
                type="button"
                aria-label="Backspace"
                onClick={() => setOtpInput((s) => s.slice(0, -1))}
                className="min-h-[52px] rounded-xl border border-line bg-[#F6F7F9] flex items-center justify-center text-muted hover:text-ink"
              >
                <Delete className="w-5 h-5" />
              </button>
            </div>

            <Button
              size="lg"
              className="w-full"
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

        {/* Right: Shelf Result Card + Pending Parcels */}
        <div className="lg:col-span-7 space-y-5">
          {errorMsg && (
            <Card className="p-4 bg-dangerSoft border-danger/25 flex items-start gap-3">
              <AlertCircle className="w-6 h-6 text-danger shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <div className="text-[15px] font-bold text-danger">Verification Failed</div>
                <p className="text-[14px] text-danger mt-0.5">{errorMsg}</p>
              </div>
            </Card>
          )}

          {handedSuccess && (
            <Card className="p-5 bg-successSoft border-success/25 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <CheckCircle2 className="w-8 h-8 text-success shrink-0" aria-hidden="true" />
                <div>
                  <div className="text-[16px] font-bold text-success">
                    Handed Over — Order #{handedSuccess.id}
                  </div>
                  <div className="text-[13px] text-ink">
                    {handedSuccess.studentName} · Shelf {handedSuccess.shelfNo} · Method{' '}
                    {handedSuccess.method?.toUpperCase()}
                  </div>
                </div>
              </div>
              <StatusChip color="green">Collected</StatusChip>
            </Card>
          )}

          {verifiedPayload && (
            <Card className="p-6 text-center space-y-4 border-2 border-accent">
              <div className="inline-flex items-center gap-1.5 text-[14px] font-bold text-success">
                <ShieldCheck className="w-5 h-5" aria-hidden="true" />
                <span>
                  {verifiedPayload.order.studentName} · {verifiedPayload.order.hostelBlock || 'Hostel'} · Room{' '}
                  {verifiedPayload.order.room || '—'}
                </span>
              </div>

              <div>
                <div className="text-[12px] font-bold uppercase tracking-wider text-muted">
                  Order #{verifiedPayload.order.id}
                  {verifiedPayload.order.runNo ? ` · Run #${verifiedPayload.order.runNo}` : ''}
                </div>
                <h2 className="text-[52px] font-black leading-none tracking-[-2px] text-ink mt-1">
                  SHELF {verifiedPayload.order.shelfNo}
                </h2>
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
                className="w-full h-[64px] text-[19px]"
              >
                <PackageCheck className="w-6 h-6" aria-hidden="true" />
                {handoffMut.isPending ? 'Recording handover...' : 'Mark handed over'}
              </Button>
            </Card>
          )}

          <Card className="p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-[20px] font-extrabold tracking-[-0.5px] text-ink">
                  Pending · {pending.length}
                </h2>
                <p className="text-[12px] text-muted">Longest wait first</p>
              </div>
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
              <div className="divide-y divide-[#EEEEEE] max-h-[480px] overflow-y-auto">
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
                        <div className="px-3 py-1.5 rounded-xl bg-white border border-line text-[15px] font-black text-accent shrink-0">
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

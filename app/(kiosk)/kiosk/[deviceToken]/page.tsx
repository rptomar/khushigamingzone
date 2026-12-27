"use client";

import React, { useState, useEffect, useRef } from "react";
import { useParams } from "next/navigation";
import { useLive } from "@/lib/hooks/useLive";
import { KhushiLogo } from "@/components/premium/KhushiLogo";
import { FoodOrderDrawer } from "@/components/kiosk/FoodOrderDrawer";
import { GlowCard } from "@/components/premium/GlowCard";
import { KeypadInput } from "@/components/premium/KeypadInput";
import { StatusPill } from "@/components/premium/StatusPill";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { computeLiveElapsedSeconds, formatDuration, formatPaise } from "@/lib/utils";
import { playAlertChime } from "@/lib/audio/chime";
import confetti from "canvas-confetti";
import { toast } from "sonner";
import {
  Play,
  CheckCircle2,
  StopCircle,
  Pause,
  AlertCircle,
  Clock,
  Sparkles,
  Crown,
  ChevronLeft,
  QrCode,
  Zap,
  FileText,
  Wrench,
  Phone,
  Coffee,
  ShieldAlert,
  UtensilsCrossed,
  Lock,
} from "lucide-react";

type KioskStep = "idle" | "identify" | "plan" | "running" | "stopping" | "payment" | "success";

function formatCountdown(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export default function KioskPage() {
  const params = useParams();
  const deviceToken = params.deviceToken as string;

  // Live polling (2.5s) for table & session state
  const { data, isLoading, mutate, isReconnecting } = useLive<{
    paired?: boolean;
    canStaffSessionPair?: boolean;
    tenantName?: string;
    tenant?: {
      id: string;
      name: string;
      slug: string;
      logoUrl?: string | null;
      brandColor?: string | null;
    } | null;
    serverTimeMs?: number;
    resource: any;
    session: any;
    elapsedSeconds: number;
    effectivePausedSec?: number;
    runningAmountPaise: number;
    invoice?: any;
    upiQrDataUrl?: string;
    upiDeepLink?: string;
    breakLimitSeconds?: number;
    breakUsedSeconds?: number;
    breakRemainingSeconds?: number;
    isBreakOverdue?: boolean;
    foodEnabled?: boolean;
    foodMenu?: any[];
    foodOrders?: any[];
    foodTotals?: { subtotalPaise: number; taxPaise: number; totalPaise: number; count: number };
    paymentDeadlineMinutes?: number;
    paymentRemainingSeconds?: number | null;
    isPaymentOverdue?: boolean;
  }>(`/api/kiosk/${deviceToken}`, { refreshInterval: 2500 });

  const resource = data?.resource;
  const session = data?.session;
  const invoice = data?.invoice;
  const upiQrDataUrl = data?.upiQrDataUrl;
  const studioName = data?.tenant?.name || data?.tenantName || "Gaming Studio";
  const studioLogoUrl = data?.tenant?.logoUrl || null;
  const studioBrandColor = data?.tenant?.brandColor || null;

  // Local interactive flow states
  const [step, setStep] = useState<KioskStep>("idle");
  const [loginMode, setLoginMode] = useState<"phone" | "vip">("phone");
  const [phone, setPhone] = useState("");
  const [vipCode, setVipCode] = useState("");
  const [activeMembership, setActiveMembership] = useState<{
    id: string;
    vipCode?: string;
    name: string;
    remainingMinutes: number;
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmStopOpen, setConfirmStopOpen] = useState(false);
  const [lastPaidInvoiceId, setLastPaidInvoiceId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [continuedHour, setContinuedHour] = useState<number>(0);
  const [showTiming, setShowTiming] = useState<boolean>(false);
  const [foodDrawerOpen, setFoodDrawerOpen] = useState(false);
  const [pairMode, setPairMode] = useState<"pin" | "staff">("pin");
  const [pairPin, setPairPin] = useState("");
  const [pairEmail, setPairEmail] = useState("");
  const [pairPassword, setPairPassword] = useState("");
  const [pairingBusy, setPairingBusy] = useState(false);
  const successTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const breakAlertedRef = useRef<boolean>(false);
  const hourAlertedRef = useRef<number>(0);
  const hourOverdueAlertedRef = useRef<number>(0);
  const [continuingHourBusy, setContinuingHourBusy] = useState(false);

  // Sync server UTC clock offset when payload arrives
  useEffect(() => {
    if (data?.serverTimeMs) {
      setClockOffsetMs(data.serverTimeMs - Date.now());
    }
  }, [data?.serverTimeMs]);

  // 1s ticker for continuous stopwatch, break countdown & 30-min payment countdown
  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const liveElapsedSeconds = computeLiveElapsedSeconds({
    startedAt: session?.startedAt,
    status: session?.status,
    serverElapsedSeconds: data?.elapsedSeconds || 0,
    pausedTotalSec: session?.pausedTotalSec,
    lastPausedAt: session?.lastPausedAt,
    effectivePausedSec: data?.effectivePausedSec,
    nowMs,
    clockOffsetMs,
    maxBreakSeconds: data?.breakLimitSeconds ?? 600,
  });

  // Compute real-time break remaining & payment remaining
  const breakLimitSec = data?.breakLimitSeconds ?? 600;
  const serverNowMs = nowMs + clockOffsetMs;
  const currentPauseLiveSec =
    session?.status === "paused" && session?.lastPausedAt
      ? Math.max(0, Math.floor((serverNowMs - new Date(session.lastPausedAt).getTime()) / 1000))
      : 0;
  const liveBreakUsedSec = (session?.pausedTotalSec || 0) + currentPauseLiveSec;
  const liveBreakRemainingSec = Math.max(0, breakLimitSec - liveBreakUsedSec);
  const liveIsBreakOverdue =
    session?.status === "paused" && (Boolean(data?.isBreakOverdue) || liveBreakUsedSec > breakLimitSec);

  const livePaymentRemainingSec =
    invoice?.status === "issued" && invoice?.issuedAt
      ? Math.max(
          0,
          Math.floor((new Date(invoice.issuedAt).getTime() + 30 * 60 * 1000 - serverNowMs) / 1000)
        )
      : data?.paymentRemainingSeconds ?? null;
  const liveIsPaymentOverdue =
    invoice?.status === "issued" &&
    (Boolean(data?.isPaymentOverdue) ||
      (invoice?.issuedAt ? serverNowMs - new Date(invoice.issuedAt).getTime() > 30 * 60 * 1000 : false));

  useEffect(() => {
    if (liveIsBreakOverdue && !breakAlertedRef.current) {
      breakAlertedRef.current = true;
      playAlertChime();
      toast.error("Your 10-minute break time is over! Play timer has resumed.", { duration: 8000 });
    } else if (session?.status !== "paused") {
      breakAlertedRef.current = false;
    }
  }, [liveIsBreakOverdue, session?.status]);

  // 5-minutes-before-1-hour warning AND post-hour-completion overdue alert
  const serverAckHours = Number(session?.acknowledgedHours ?? 0);
  const acknowledgedHours = Math.max(
    continuedHour,
    Number.isFinite(serverAckHours) ? serverAckHours : 0
  );
  const targetHourNum = acknowledgedHours + 1;
  const targetSeconds = targetHourNum * 3600;
  const secUntilOneHour = Math.max(0, targetSeconds - liveElapsedSeconds);
  const overdueBySec = Math.max(0, liveElapsedSeconds - targetSeconds);
  const isNearHourComplete =
    session?.status === "active" &&
    liveElapsedSeconds >= targetSeconds - 300 &&
    liveElapsedSeconds < targetSeconds;
  const isHourOverdue =
    session?.status === "active" && liveElapsedSeconds >= targetSeconds;
  const showOneHourPrompt = isNearHourComplete || isHourOverdue;

  useEffect(() => {
    if (isNearHourComplete && hourAlertedRef.current < targetHourNum) {
      hourAlertedRef.current = targetHourNum;
      playAlertChime();
    }
    if (isHourOverdue && hourOverdueAlertedRef.current < targetHourNum) {
      hourOverdueAlertedRef.current = targetHourNum;
      playAlertChime();
      toast.warning(
        `Your ${targetHourNum} hour is completed! Please choose Continue or End Session.`,
        { duration: 7000 }
      );
    }
    if (!session) {
      hourAlertedRef.current = 0;
      hourOverdueAlertedRef.current = 0;
      setContinuedHour(0);
    }
  }, [isNearHourComplete, isHourOverdue, targetHourNum, session]);

  // Repeat alert sound on kiosk every 12 seconds once 1 hour is completed until user chooses Continue or End
  useEffect(() => {
    if (!isHourOverdue || confirmStopOpen) return;
    const timer = setInterval(() => {
      playAlertChime();
    }, 12000);
    return () => clearInterval(timer);
  }, [isHourOverdue, confirmStopOpen]);

  const handleContinueHour = async () => {
    const nextAckHour = Math.max(targetHourNum, Math.floor(liveElapsedSeconds / 3600));
    setContinuingHourBusy(true);
    try {
      const res = await fetch(`/api/kiosk/${deviceToken}/continue-hour`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hourNumber: nextAckHour }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || "Failed to confirm continuation");
      }
      setContinuedHour(nextAckHour);
      toast.success("Continuing game! Enjoy your session.");
      await mutate();
    } catch (err: any) {
      toast.error(err?.message || "Could not confirm continuation");
    } finally {
      setContinuingHourBusy(false);
    }
  };

  // Sync step with server session state
  useEffect(() => {
    if (!session || session.status === "paid") {
      if (step === "running" || step === "stopping" || step === "payment") {
        // Just got paid on reception! Trigger success confetti
        triggerSuccessCelebration(invoice?.id);
      }
    } else if (session.status === "active" || session.status === "paused") {
      if (successTimerRef.current) {
        clearTimeout(successTimerRef.current);
        successTimerRef.current = null;
      }
      setStep("running");
    } else if (session.status === "stopping") {
      setStep("stopping");
    } else if (session.status === "billed" || resource?.status === "awaiting_payment") {
      setStep("payment");
    }
  }, [session?.status, resource?.status]);

  // Keep timing hidden by default whenever a new game session starts or resets
  useEffect(() => {
    setShowTiming(false);
  }, [session?.id]);

  useEffect(() => {
    return () => {
      if (successTimerRef.current) clearTimeout(successTimerRef.current);
    };
  }, []);

  const triggerSuccessCelebration = (paidInvId?: string) => {
    if (paidInvId) setLastPaidInvoiceId(paidInvId);
    setStep("success");
    confetti({
      particleCount: 120,
      spread: 70,
      origin: { y: 0.6 },
      colors: ["#8B5CF6", "#06B6D4", "#F59E0B", "#10B981"],
    });

    if (successTimerRef.current) clearTimeout(successTimerRef.current);
    // Auto-reset to idle after 8 seconds as per brief
    successTimerRef.current = setTimeout(() => {
      setStep("idle");
      setLoginMode("phone");
      setPhone("");
      setVipCode("");
      setActiveMembership(null);
      setContinuedHour(0);
      hourAlertedRef.current = 0;
      mutate();
    }, 8000);
  };

  // 1. Phone input via touch keypad
  const handlePhoneDigit = (digit: string) => {
    if (phone.length < 10) {
      setPhone((prev) => prev + digit);
    }
  };
  const handlePhoneDelete = () => {
    setPhone((prev) => prev.slice(0, -1));
  };
  const handlePhoneClear = () => {
    setPhone("");
  };

  // 2. Direct Identification Lookup (NO OTP required)
  const handleIdentifySubmit = async () => {
    if (loginMode === "phone" && phone.length !== 10) {
      toast.error("Please enter a valid 10-digit mobile number");
      return;
    }
    if (loginMode === "vip" && !vipCode.trim()) {
      toast.error("Please enter your VIP Unique ID (e.g. PS07-VIP-1001)");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`/api/kiosk/${deviceToken}/lookup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          loginMode === "vip"
            ? { mode: "vip", vipCode: vipCode.trim().toUpperCase() }
            : { mode: "phone", phone }
        ),
      });
      const resData = await res.json();
      if (!res.ok) throw new Error(resData.error || "Verification failed");

      if (resData.mode === "vip" && resData.activeMembership) {
        setActiveMembership(resData.activeMembership);
        toast.success(`VIP Pass Unlocked (${resData.activeMembership.vipCode})`);
      } else {
        setActiveMembership(null);
        toast.success("Number confirmed! Ready to start.");
      }
      setStep("plan");
    } catch (err: any) {
      toast.error(err.message || "Could not verify details");
    } finally {
      setSubmitting(false);
    }
  };

  // 3. Start Session directly from card action
  const handleStartSession = async (planMode: "hourly" | "membership" = "hourly") => {
    setSubmitting(true);
    try {
      const res = await fetch(`/api/kiosk/${deviceToken}/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: loginMode === "phone" ? phone : undefined,
          vipCode: loginMode === "vip" ? vipCode.trim().toUpperCase() : undefined,
          planName: planMode === "membership" ? "VIP Membership" : "Standard Hourly",
        }),
      });
      const resData = await res.json();
      if (!res.ok) throw new Error(resData.error || "Failed to start session");

      toast.success("Game on! Stopwatch running.");
      setStep("running");
      mutate();
    } catch (err: any) {
      toast.error(err.message || "Could not start session");
    } finally {
      setSubmitting(false);
    }
  };

  // 5. Customer Requests Stop
  const handleRequestStop = async () => {
    setConfirmStopOpen(false);
    setSubmitting(true);
    try {
      const res = await fetch(`/api/kiosk/${deviceToken}/stop`, {
        method: "POST",
      });
      const resData = await res.json();
      if (!res.ok) throw new Error(resData.error || "Failed to request stop");

      toast.info("Stop requested. Waiting for reception to confirm bill.");
      setStep("stopping");
      mutate();
    } catch (err: any) {
      toast.error(err.message || "Could not request stop");
    } finally {
      setSubmitting(false);
    }
  };

  // 6. Pause / Resume Toggle
  const handleTogglePause = async () => {
    try {
      await fetch(`/api/kiosk/${deviceToken}/pause`, { method: "POST" });
      mutate();
    } catch {
      toast.error("Failed to toggle pause");
    }
  };

  // 7. Dev mode simulate payment
  const handleSimulatePayment = async () => {
    if (!invoice?.id) return;
    try {
      const res = await fetch("/api/payments/mock-simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ invoiceId: invoice.id, method: "upi" }),
      });
      const resData = await res.json();
      if (!res.ok) throw new Error(resData.error);
      triggerSuccessCelebration();
    } catch (err: any) {
      toast.error(err.message || "Simulate payment failed");
    }
  };

  const handlePairDevice = async (modeOverride?: "session") => {
    const mode = modeOverride || pairMode;
    if (mode === "pin" && pairPin.trim().length < 4) {
      toast.error("Enter the Studio Kiosk Pairing PIN");
      return;
    }
    if (mode === "staff" && (!pairEmail.trim() || !pairPassword)) {
      toast.error("Enter studio staff email and password");
      return;
    }

    setPairingBusy(true);
    try {
      const payload =
        mode === "session"
          ? { mode: "session" }
          : mode === "pin"
          ? { mode: "pin", pin: pairPin.trim() }
          : { mode: "staff", email: pairEmail.trim(), password: pairPassword };
      const res = await fetch(`/api/kiosk/${deviceToken}/pair`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Pairing failed");
      toast.success(`Tablet paired cleanly to ${json.tableName}!`);
      setPairPin("");
      setPairPassword("");
      await mutate();
    } catch (err: any) {
      toast.error(err.message || "Device authorization failed");
    } finally {
      setPairingBusy(false);
    }
  };

  if (isLoading && !data) {
    return (
      <div className="min-h-screen bg-[#07070B] flex flex-col items-center justify-center p-6 text-center text-slate-100">
        <Clock className="w-10 h-10 text-violet-400 mb-3 animate-spin" />
        <p className="text-sm text-slate-400">Connecting to Kiosk Station...</p>
      </div>
    );
  }

  if (data && data.paired === false) {
    return (
      <div className="min-h-screen w-full bg-[#07070B] text-slate-100 flex flex-col items-center justify-center p-6 relative overflow-hidden">
        <div className="absolute -top-32 -left-32 w-[45vw] h-[45vw] rounded-full bg-amber-500/10 blur-[140px] pointer-events-none" />
        <div className="absolute -bottom-32 -right-32 w-[45vw] h-[45vw] rounded-full bg-violet-600/15 blur-[140px] pointer-events-none" />

        <div className="relative z-10 w-full max-w-md space-y-6">
          <div className="flex flex-col items-center text-center space-y-2">
            <KhushiLogo
              size="md"
              href=""
              name={studioName}
              logoUrl={studioLogoUrl}
              brandColor={studioBrandColor}
            />
            <div className="w-14 h-14 rounded-2xl bg-amber-500/15 border border-amber-500/40 flex items-center justify-center mt-2">
              <Lock className="w-7 h-7 text-amber-400" />
            </div>
            <h1 className="text-2xl font-extrabold text-white font-[family-name:var(--font-display)]">
              Tablet Authorization Required
            </h1>
            <p className="text-xs text-slate-400 max-w-sm leading-relaxed">
              This browser is not paired to <strong className="text-slate-200">{data.tenantName || "this studio"}</strong> for{" "}
              <strong className="text-amber-300">{resource?.name || "this station"}</strong>.
              Random browsers or incognito tabs cannot start games without studio authorization.
            </p>
          </div>

          <GlowCard hoverEffect={false} className="p-6 space-y-4 border-amber-500/30">
            {data.canStaffSessionPair && (
              <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 space-y-2">
                <p className="text-xs text-emerald-200 font-semibold">
                  Verified Studio Staff Session Detected
                </p>
                <Button
                  type="button"
                  size="sm"
                  disabled={pairingBusy}
                  onClick={() => handlePairDevice("session")}
                  className="w-full bg-emerald-600 hover:bg-emerald-500 text-white font-bold"
                >
                  {pairingBusy ? "Authorizing..." : "One-Click Pair This Table Tablet"}
                </Button>
              </div>
            )}

            <div className="grid grid-cols-2 p-1 rounded-xl bg-white/[0.04] border border-white/10">
              <button
                type="button"
                onClick={() => setPairMode("pin")}
                className={`py-2 rounded-lg text-xs font-bold transition-colors ${
                  pairMode === "pin" ? "bg-amber-500 text-black" : "text-slate-400 hover:text-white"
                }`}
              >
                Studio Pairing PIN
              </button>
              <button
                type="button"
                onClick={() => setPairMode("staff")}
                className={`py-2 rounded-lg text-xs font-bold transition-colors ${
                  pairMode === "staff" ? "bg-violet-600 text-white" : "text-slate-400 hover:text-white"
                }`}
              >
                Staff Credentials
              </button>
            </div>

            {pairMode === "pin" ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handlePairDevice();
                }}
                className="space-y-3"
              >
                <label className="block text-xs font-semibold text-slate-300">
                  Enter 6-Digit Studio Kiosk Pairing PIN
                </label>
                <Input
                  type="password"
                  inputMode="numeric"
                  maxLength={12}
                  value={pairPin}
                  onChange={(e) => setPairPin(e.target.value)}
                  placeholder="••••••"
                  className="h-12 text-center text-xl font-mono tracking-[0.4em] bg-black/50 border-amber-500/40"
                  required
                />
                <p className="text-[11px] text-slate-400">
                  Find your studio PIN in <strong>Owner Settings → Kiosk Screens</strong> or <strong>Super Admin → Inspect Studio</strong>.
                </p>
                <Button
                  type="submit"
                  disabled={pairingBusy}
                  className="w-full h-11 font-bold bg-amber-500 hover:bg-amber-400 text-black"
                >
                  {pairingBusy ? "Verifying PIN..." : "Pair & Unlock Table Kiosk"}
                </Button>
              </form>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handlePairDevice();
                }}
                className="space-y-3"
              >
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Studio Staff Email (Owner / Manager / Reception)
                  </label>
                  <Input
                    type="email"
                    value={pairEmail}
                    onChange={(e) => setPairEmail(e.target.value)}
                    placeholder="reception@ps07gaming.com"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Password
                  </label>
                  <Input
                    type="password"
                    value={pairPassword}
                    onChange={(e) => setPairPassword(e.target.value)}
                    placeholder="••••••••"
                    required
                  />
                </div>
                <Button
                  type="submit"
                  disabled={pairingBusy}
                  className="w-full h-11 font-bold"
                >
                  {pairingBusy ? "Authorizing..." : "Authorize Tablet via Staff Login"}
                </Button>
              </form>
            )}
          </GlowCard>
        </div>
      </div>
    );
  }

  if (!resource) {
    return (
      <div className="min-h-screen bg-[#07070B] flex flex-col items-center justify-center p-6 text-center text-slate-100">
        <AlertCircle className="w-12 h-12 text-rose-500 mb-4 animate-bounce" />
        <h1 className="text-xl font-bold">Kiosk Device Not Paired</h1>
        <p className="text-slate-400 text-sm mt-1 max-w-sm">
          Device token <span className="font-mono text-violet-400 font-bold">{deviceToken}</span> is not mapped to any table. Please pair it in the Owner Settings screen.
        </p>
      </div>
    );
  }

  return (
    <div className="min-h-screen w-full bg-[#07070B] text-slate-100 flex flex-col justify-between p-6 sm:p-10 select-none overflow-hidden relative font-[family-name:var(--font-sans)]">
      {/* Background ambient lighting based on game type */}
      <div className="absolute -top-32 -left-32 w-[45vw] h-[45vw] rounded-full bg-violet-600/15 blur-[140px] pointer-events-none" />
      <div className="absolute -bottom-32 -right-32 w-[45vw] h-[45vw] rounded-full bg-cyan-600/15 blur-[140px] pointer-events-none" />

      {/* Top Kiosk Header */}
      <header className="relative z-20 flex items-center justify-between w-full">
        <KhushiLogo
          size="md"
          href=""
          name={studioName}
          logoUrl={studioLogoUrl}
          brandColor={studioBrandColor}
        />

        <div className="flex items-center gap-3">
          {/* Subtle Live Connection Indicator */}
          <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/[0.04] border border-white/[0.08] text-xs font-mono">
            <span
              className={`w-2 h-2 rounded-full ${isReconnecting ? "bg-amber-400 animate-pulse" : "bg-emerald-400"
                }`}
            />
            <span className="text-slate-300">
              {isReconnecting ? "Reconnecting..." : "Table Live"}
            </span>
          </div>

          <StatusPill status={resource.status} />
        </div>
      </header>

      {/* Main Kiosk Interactive Canvas */}
      <main className="relative z-20 my-auto w-full max-w-4xl mx-auto flex flex-col items-center justify-center py-6">
        {/* STEP 1: IDLE SCREEN (Tap to Start) */}
        {step === "idle" && (
          <div className="text-center space-y-8 animate-in fade-in duration-500 flex flex-col items-center">
            <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-violet-500/10 border border-violet-500/20 text-violet-300 text-xs font-semibold">
              <Sparkles className="w-4 h-4 text-violet-400" />
              <span>Smart Gaming Table Tablet</span>
            </div>

            <div className="space-y-2">
              <h1 className="text-4xl sm:text-6xl font-extrabold tracking-tight text-white font-[family-name:var(--font-display)] drop-shadow-md">
                {resource.name}
              </h1>
              <p className="text-xl sm:text-2xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-amber-300 to-yellow-500 font-[family-name:var(--font-mono)]">
                {formatPaise(resource.hourlyRatePaise)} / Hour
              </p>
            </div>

            {/* Giant Animated Tap to Start Button (disabled when under maintenance) */}
            {resource.status === "maintenance" ? (
              <div className="px-8 py-6 rounded-3xl bg-amber-500/10 border border-amber-500/30 text-amber-300 flex flex-col items-center gap-2 max-w-md">
                <Wrench className="w-8 h-8 text-amber-400" />
                <div className="text-lg font-bold text-white">Station Under Maintenance</div>
                <p className="text-xs text-slate-400">
                  This table is temporarily paused by management. Please choose another available station or ask reception.
                </p>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setStep("identify")}
                className="group relative flex items-center justify-center gap-4 px-12 py-7 rounded-3xl bg-gradient-to-r from-violet-600 via-indigo-600 to-cyan-500 text-white font-extrabold text-2xl shadow-2xl shadow-violet-600/40 hover:shadow-violet-600/60 active:scale-95 transition-all duration-200 border border-white/20"
              >
                <div className="p-3 rounded-2xl bg-white/20 group-hover:scale-110 transition-transform">
                  <Play className="w-8 h-8 fill-current" />
                </div>
                <span className="tracking-wide uppercase font-[family-name:var(--font-display)]">
                  Tap to Start Playing
                </span>
              </button>
            )}

            <p className="text-xs text-slate-400 max-w-md">
              Instant start with Mobile Number (Pay-Per-Play) or your secure VIP Unique ID — no OTP wait.
            </p>
          </div>
        )}

        {/* STEP 2: IDENTIFY (MOBILE NO. OR VIP UNIQUE ID - NO OTP) */}
        {step === "identify" && (
          <div className="w-full max-w-md space-y-5 animate-in zoom-in-95 duration-300 flex flex-col items-center">
            {/* Mode Switcher Tabs */}
            <div className="w-full grid grid-cols-2 gap-1.5 p-1.5 rounded-2xl bg-white/[0.04] border border-white/10">
              <button
                type="button"
                onClick={() => setLoginMode("phone")}
                className={`py-2.5 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-all ${
                  loginMode === "phone"
                    ? "bg-violet-600 text-white shadow-lg"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                <Phone className="w-3.5 h-3.5" />
                <span>Mobile Number</span>
              </button>

              {/* Premium Yellowish Running Animation around VIP Unique ID Tab */}
              <div className="vip-tab-frame">
                <div className="vip-tab-beam" />
                <button
                  type="button"
                  onClick={() => setLoginMode("vip")}
                  className={`vip-tab-shimmer relative z-10 w-full h-full py-2.5 px-3 rounded-[10px] text-xs font-extrabold flex items-center justify-center gap-2 overflow-hidden transition-all ${
                    loginMode === "vip"
                      ? "bg-gradient-to-r from-yellow-400 via-amber-400 to-yellow-500 text-black shadow-lg"
                      : "bg-[#14110A] text-amber-300 hover:text-yellow-200"
                  }`}
                >
                  <Crown
                    className={`w-3.5 h-3.5 ${
                      loginMode === "vip" ? "text-black" : "text-yellow-400 animate-pulse"
                    }`}
                  />
                  <span>VIP Unique ID</span>
                </button>
              </div>
            </div>

            {loginMode === "phone" ? (
              <>
                <div className="text-center">
                  <h2 className="text-2xl sm:text-3xl font-extrabold text-white font-[family-name:var(--font-display)]">
                    Enter Mobile Number
                  </h2>
                  <p className="text-xs text-slate-400 mt-1">
                    Instant hourly game start — no OTP needed. (VIP Passes require VIP Unique ID.)
                  </p>
                </div>

                {/* Large Digits Display */}
                <div className="w-full p-4 rounded-2xl bg-white/[0.05] border border-white/10 flex items-center justify-center gap-3">
                  <span className="text-xl font-bold text-slate-400 font-mono">+91</span>
                  <span className="text-3xl sm:text-4xl font-extrabold tracking-widest text-white font-[family-name:var(--font-mono)]">
                    {phone.padEnd(10, "•")}
                  </span>
                </div>

                <KeypadInput
                  onDigit={handlePhoneDigit}
                  onDelete={handlePhoneDelete}
                  onClear={handlePhoneClear}
                />
              </>
            ) : (
              <>
                <div className="text-center">
                  <h2 className="text-2xl sm:text-3xl font-extrabold text-amber-300 font-[family-name:var(--font-display)]">
                    Enter VIP Unique ID
                  </h2>
                  <p className="text-xs text-slate-400 mt-1">
                    Protects your VIP Pass from misuse — no one can spend your pass with just your phone number.
                  </p>
                </div>

                <div className="w-full p-5 rounded-2xl bg-amber-500/10 border border-amber-500/30 space-y-3">
                  <label className="text-[11px] font-bold uppercase tracking-wider text-amber-300 block">
                    Your Unique VIP Pass ID
                  </label>
                  <Input
                    value={vipCode}
                    onChange={(e) => setVipCode(e.target.value.toUpperCase())}
                    placeholder="PS07-VIP-1001"
                    className="h-14 text-center text-2xl font-mono font-extrabold tracking-wider bg-black/50 border-amber-500/40 text-white uppercase"
                    autoFocus
                  />
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>Format: PS07-VIP-XXXX</span>
                    {vipCode && (
                      <button
                        type="button"
                        onClick={() => setVipCode("")}
                        className="text-rose-400 hover:underline font-semibold"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>
              </>
            )}

            <div className="w-full flex gap-3">
              <Button
                variant="outline"
                size="lg"
                onClick={() => setStep("idle")}
                className="flex-1"
              >
                <ChevronLeft className="w-5 h-5 mr-1" />
                <span>Cancel</span>
              </Button>

              <Button
                size="lg"
                onClick={handleIdentifySubmit}
                disabled={
                  submitting ||
                  (loginMode === "phone" ? phone.length !== 10 : !vipCode.trim())
                }
                className="flex-[2] font-bold text-base"
              >
                {submitting
                  ? "Checking..."
                  : loginMode === "vip"
                  ? "Unlock VIP Pass →"
                  : "Continue Instant →"}
              </Button>
            </div>
          </div>
        )}

        {/* STEP 4: START GAME / ORDER FOOD ITEMS */}
        {step === "plan" && (
          <div className="w-full max-w-2xl space-y-6 animate-in zoom-in-95 duration-300">
            <div className="flex items-center justify-between gap-4">
              <button
                type="button"
                onClick={() => setStep("identify")}
                className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-white transition-colors"
              >
                <ChevronLeft className="w-4 h-4" />
                <span>Change {loginMode === "vip" ? "VIP ID" : "Number"}</span>
              </button>
              <span className="text-xs font-mono text-slate-400">
                {activeMembership
                  ? `VIP: ${activeMembership.vipCode}`
                  : `+91 ${phone}`}
              </span>
            </div>

            <div className={`grid grid-cols-1 gap-5 ${data?.foodEnabled ? "sm:grid-cols-2" : "max-w-md mx-auto"}`}>
              {/* Card 1: Clean Full-Card Start Game (No ₹/hr or extra helper text) */}
              <button
                type="button"
                disabled={submitting}
                onClick={() =>
                  handleStartSession(activeMembership ? "membership" : "hourly")
                }
                className={`group p-8 min-h-[240px] rounded-3xl border shadow-xl flex flex-col items-center justify-center gap-4 text-center transition-all active:scale-[0.98] ${
                  activeMembership
                    ? "bg-gradient-to-br from-amber-500/20 via-[#0E0E18] to-violet-600/15 border-amber-500/50 shadow-amber-500/15 hover:border-amber-400"
                    : "bg-gradient-to-br from-violet-600/25 via-[#0E0E18] to-cyan-500/15 border-violet-500/50 shadow-violet-600/20 hover:border-cyan-400"
                }`}
              >
                <div className="w-16 h-16 rounded-2xl bg-gradient-to-r from-violet-600 to-cyan-500 flex items-center justify-center shadow-lg shadow-violet-500/30 group-hover:scale-110 transition-transform">
                  {activeMembership ? (
                    <Crown className="w-8 h-8 text-amber-200" />
                  ) : (
                    <Zap className="w-8 h-8 text-white" />
                  )}
                </div>
                <span className="text-3xl sm:text-4xl font-black tracking-tight text-white font-[family-name:var(--font-display)]">
                  {submitting
                    ? "Starting..."
                    : activeMembership
                    ? "Start VIP Game"
                    : "Start Game"}
                </span>
              </button>

              {/* Card 2: Order Food Items (Only shown when enabled by Super Admin) */}
              {data?.foodEnabled && (
                <button
                  type="button"
                  onClick={() => setFoodDrawerOpen(true)}
                  className="group p-8 min-h-[240px] rounded-3xl bg-gradient-to-br from-amber-500/15 via-[#0E0E18] to-orange-600/10 border border-amber-500/40 hover:border-amber-400 shadow-xl shadow-amber-500/10 flex flex-col items-center justify-center gap-4 text-center transition-all active:scale-[0.98]"
                >
                  <div className="w-16 h-16 rounded-2xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center group-hover:scale-110 transition-transform">
                    <UtensilsCrossed className="w-8 h-8 text-amber-400" />
                  </div>
                  <div className="space-y-1">
                    <span className="text-2xl sm:text-3xl font-black text-white font-[family-name:var(--font-display)] block">
                      Order Food Items
                    </span>
                    <span className="text-xs text-slate-400 block">
                      Served straight to {resource.name}
                    </span>
                  </div>
                </button>
              )}
            </div>
          </div>
        )}

        {/* STEP 5: LIVE RUNNING SESSION (Timer Hidden by Default to Avoid Distraction) */}
        {step === "running" && (
          <div className="w-full max-w-2xl flex flex-col items-center space-y-6 animate-in zoom-in-95 duration-500">
            <div className="text-center space-y-1">
              <div className="text-xs font-mono text-slate-400 uppercase tracking-widest">
                Playing: {resource.name}
              </div>
              <h2 className="text-lg font-bold text-slate-200">
                Gamer: {session?.customerName || "Guest"} ({session?.customerPhone})
              </h2>
            </div>

            {/* Two-Card Running View: Card 1 = Show Timing (hidden by default), Card 2 = Order Food */}
            <div
              className={`w-full grid grid-cols-1 gap-5 ${
                data?.foodEnabled ? "sm:grid-cols-2" : "max-w-md mx-auto"
              }`}
            >
              {/* Card 1: Show / Hide Timing */}
              <button
                type="button"
                onClick={() => setShowTiming((prev) => !prev)}
                className={`group p-8 min-h-[220px] rounded-3xl border shadow-xl flex flex-col items-center justify-center gap-3 text-center transition-all active:scale-[0.98] ${
                  session?.status === "paused"
                    ? "bg-gradient-to-br from-amber-500/20 via-[#0E0E18] to-orange-600/10 border-amber-500/50"
                    : showTiming
                    ? "bg-gradient-to-br from-violet-600/25 via-[#0E0E18] to-cyan-500/15 border-cyan-400/60"
                    : "bg-gradient-to-br from-violet-600/20 via-[#0E0E18] to-indigo-600/15 border-violet-500/45 hover:border-cyan-400"
                }`}
              >
                {showTiming ? (
                  <>
                    <span className="text-[11px] font-mono uppercase tracking-widest text-cyan-300 font-bold">
                      {session?.status === "paused" ? "Session Paused" : "Elapsed Play Time"}
                    </span>
                    <span className="text-4xl sm:text-5xl font-black tracking-tight text-white font-mono">
                      {formatDuration(liveElapsedSeconds)}
                    </span>
                    <span className="text-xs font-mono text-slate-400">
                      Rate: {formatPaise(resource.hourlyRatePaise)}/hr • Tap to Hide Timing
                    </span>
                  </>
                ) : (
                  <>
                    <div className="w-16 h-16 rounded-2xl bg-gradient-to-r from-violet-600 to-cyan-500 flex items-center justify-center shadow-lg shadow-violet-500/30 group-hover:scale-110 transition-transform">
                      <Clock className="w-8 h-8 text-white" />
                    </div>
                    <div className="space-y-1">
                      <span className="text-2xl sm:text-3xl font-black tracking-tight text-white font-[family-name:var(--font-display)] block">
                        Show Timing
                      </span>
                      <span className="text-xs text-slate-400 block">
                        Timer hidden so you can focus • Tap to view
                      </span>
                    </div>
                  </>
                )}
              </button>

              {/* Card 2: Order Food Items (Only when enabled by Super Admin) */}
              {data?.foodEnabled && (
                <button
                  type="button"
                  onClick={() => setFoodDrawerOpen(true)}
                  className="group relative p-8 min-h-[220px] rounded-3xl bg-gradient-to-br from-amber-500/15 via-[#0E0E18] to-orange-600/10 border border-amber-500/40 hover:border-amber-400 shadow-xl shadow-amber-500/10 flex flex-col items-center justify-center gap-3 text-center transition-all active:scale-[0.98]"
                >
                  {(data?.foodOrders?.filter((o: any) => o.status !== "cancelled").length || 0) > 0 && (
                    <span className="absolute top-4 right-4 px-2.5 py-1 rounded-full bg-amber-500 text-black font-mono text-xs font-extrabold">
                      {data.foodOrders!.filter((o: any) => o.status !== "cancelled").length} Ordered
                    </span>
                  )}
                  <div className="w-16 h-16 rounded-2xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center group-hover:scale-110 transition-transform">
                    <UtensilsCrossed className="w-8 h-8 text-amber-400" />
                  </div>
                  <div className="space-y-1">
                    <span className="text-2xl sm:text-3xl font-black text-white font-[family-name:var(--font-display)] block">
                      Order Food
                    </span>
                    <span className="text-xs text-slate-400 block">
                      Snacks &amp; drinks served to {resource.name}
                    </span>
                  </div>
                </button>
              )}
            </div>

            {/* 10-Minute Break Countdown / Overdue Alert */}
            {session?.status === "paused" && (
              <div
                className={`w-full max-w-md p-4 rounded-2xl border flex items-center justify-between gap-3 ${
                  liveIsBreakOverdue
                    ? "bg-rose-500/20 border-rose-500 animate-pulse"
                    : "bg-amber-500/10 border-amber-500/40"
                }`}
              >
                <div className="flex items-center gap-3 text-left">
                  <Coffee
                    className={`w-6 h-6 shrink-0 ${
                      liveIsBreakOverdue ? "text-rose-400" : "text-amber-400"
                    }`}
                  />
                  <div>
                    <div
                      className={`text-sm font-extrabold ${
                        liveIsBreakOverdue ? "text-rose-300" : "text-amber-300"
                      }`}
                    >
                      {liveIsBreakOverdue
                        ? "YOUR BREAK TIME IS OVER!"
                        : "Break Timer Active (10m Max)"}
                    </div>
                    <p className="text-[11px] text-slate-300">
                      {liveIsBreakOverdue
                        ? "10-minute free break ended. Billing timer has resumed automatically."
                        : "Free pause allowance ends when countdown hits 00:00."}
                    </p>
                  </div>
                </div>
                <div
                  className={`font-mono text-2xl font-black shrink-0 ${
                    liveIsBreakOverdue ? "text-rose-400" : "text-amber-300"
                  }`}
                >
                  {liveIsBreakOverdue ? "OVER" : formatCountdown(liveBreakRemainingSec)}
                </div>
              </div>
            )}

            {/* Actions: Pause & End Session */}
            <div className="flex items-center gap-4 w-full max-w-sm">
              <Button
                variant="outline"
                size="lg"
                onClick={handleTogglePause}
                className="flex-1 gap-2 text-sm"
              >
                <Pause className="w-4 h-4" />
                <span>{session?.status === "paused" ? "Resume Game" : "Break (10m Max)"}</span>
              </Button>

              <Button
                variant="destructive"
                size="lg"
                onClick={() => setConfirmStopOpen(true)}
                className="flex-1 gap-2 text-sm font-bold shadow-lg shadow-rose-600/30"
              >
                <StopCircle className="w-4 h-4" />
                <span>End Session</span>
              </Button>
            </div>
          </div>
        )}

        {/* STEP 6: STOPPING / WAITING FOR RECEPTION */}
        {step === "stopping" && (
          <div className="text-center space-y-6 max-w-md animate-in fade-in duration-300">
            <div className="w-20 h-20 rounded-full bg-amber-500/10 border-2 border-amber-500/40 flex items-center justify-center mx-auto animate-pulse">
              <Clock className="w-10 h-10 text-amber-400" />
            </div>

            <div className="space-y-2">
              <h2 className="text-2xl sm:text-3xl font-extrabold text-white font-[family-name:var(--font-display)]">
                Stop Requested
              </h2>
              <p className="text-sm text-slate-400">
                Reception has been notified. Please wait a moment while staff confirms your play time and generates your final bill.
              </p>
            </div>

            <div className="p-4 rounded-xl bg-white/[0.04] border border-white/[0.08] text-xs font-mono text-slate-300">
              Estimated Total: {formatPaise(data?.runningAmountPaise || 0)}
            </div>
          </div>
        )}

        {/* STEP 7: BILL + DYNAMIC UPI QR PAYMENT */}
        {step === "payment" && (
          <div className="w-full max-w-md text-center space-y-6 animate-in zoom-in-95 duration-400 flex flex-col items-center">
            <div className="space-y-1">
              <span className="text-xs font-mono text-slate-400 uppercase tracking-widest">
                Invoice #{invoice?.invoiceNo || "PS07-0000"}
              </span>
              <h2 className="text-3xl font-extrabold text-white font-[family-name:var(--font-display)]">
                {formatPaise(invoice?.totalPaise || data?.runningAmountPaise || 0)}
              </h2>
              {(invoice?.foodSubtotalPaise || 0) > 0 ? (
                <div className="mt-2 p-3 rounded-xl bg-white/[0.04] border border-white/[0.08] text-left text-xs font-mono space-y-1 max-w-xs mx-auto">
                  <div className="flex justify-between text-slate-300">
                    <span>Gaming Charge</span>
                    <span>{formatPaise(invoice.gamingSubtotalPaise ?? invoice.subtotalPaise)}</span>
                  </div>
                  <div className="flex justify-between text-slate-400 text-[11px]">
                    <span>Gaming GST ({invoice.gstRate || 18}%)</span>
                    <span>{formatPaise(invoice.gamingGstPaise ?? invoice.gstPaise)}</span>
                  </div>
                  <div className="flex justify-between text-amber-300 pt-1 border-t border-white/[0.06]">
                    <span>Cafe &amp; Food Items</span>
                    <span>{formatPaise(invoice.foodSubtotalPaise)}</span>
                  </div>
                  <div className="flex justify-between text-amber-200/80 text-[11px]">
                    <span>Food Individual Taxes</span>
                    <span>{formatPaise(invoice.foodGstPaise || 0)}</span>
                  </div>
                </div>
              ) : (
                <span className="text-xs text-slate-400 block">
                  Play Charge: {formatPaise(invoice?.subtotalPaise ?? data?.runningAmountPaise ?? 0)} + 18% GST ({formatPaise(invoice?.gstPaise || 0)})
                </span>
              )}
            </div>

            {/* Dynamic UPI QR Code */}
            {upiQrDataUrl ? (
              <div className="p-4 rounded-3xl bg-white shadow-2xl flex flex-col items-center">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={upiQrDataUrl}
                  alt="UPI QR Code"
                  className="w-56 h-56 object-contain"
                />
                <span className="mt-2 text-[11px] font-bold text-slate-800 font-mono">
                  Scan with GPay / PhonePe / Paytm / BHIM
                </span>
              </div>
            ) : (
              <div className="w-56 h-56 rounded-3xl bg-white/[0.05] border border-white/10 flex items-center justify-center">
                <QrCode className="w-16 h-16 text-slate-600 animate-pulse" />
              </div>
            )}

            <p className="text-xs text-slate-400 max-w-xs">
              Waiting for payment detection... You can also pay cash at reception.
            </p>

            {/* 30-Minute Payment SLA Countdown */}
            {invoice?.status === "issued" && (
              <div
                className={`w-full p-3 rounded-xl border flex items-center justify-between text-xs ${
                  liveIsPaymentOverdue
                    ? "bg-rose-500/20 border-rose-500 text-rose-300 animate-pulse"
                    : "bg-amber-500/10 border-amber-500/30 text-amber-200"
                }`}
              >
                <div className="flex items-center gap-2 font-semibold">
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  <span>
                    {liveIsPaymentOverdue
                      ? "30m Payment Window Expired — Owner Alerted"
                      : "Please pay within 30 mins"}
                  </span>
                </div>
                <span className="font-mono font-extrabold text-sm">
                  {liveIsPaymentOverdue
                    ? "OVERDUE"
                    : formatCountdown(livePaymentRemainingSec ?? 1800)}
                </span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-center gap-2">
              {invoice?.id && (
                <a
                  href={`/api/invoices/${invoice.id}/pdf`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <Button variant="outline" size="sm" className="text-xs gap-1.5 border-white/15">
                    <FileText className="w-3.5 h-3.5 text-violet-400" />
                    <span>View Invoice PDF</span>
                  </Button>
                </a>
              )}

              {/* Dev mode simulation button for instant zero-key test */}
              <Button
                variant="outline"
                size="sm"
                onClick={handleSimulatePayment}
                className="text-xs font-bold text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/10"
              >
                Simulate Instant UPI Payment (Dev Demo)
              </Button>
            </div>
          </div>
        )}

        {/* STEP 8: SUCCESS / THANK YOU */}
        {step === "success" && (
          <div className="text-center space-y-6 max-w-md animate-in zoom-in duration-500 flex flex-col items-center">
            <div className="w-24 h-24 rounded-full bg-emerald-500/20 border-2 border-emerald-500 flex items-center justify-center shadow-xl shadow-emerald-500/30">
              <CheckCircle2 className="w-12 h-12 text-emerald-400" />
            </div>

            <div className="space-y-2">
              <h2 className="text-3xl sm:text-4xl font-extrabold text-white font-[family-name:var(--font-display)]">
                Payment Successful!
              </h2>
              <p className="text-sm text-slate-300">
                Thank you for playing at <span className="font-bold text-white">{studioName}</span>.
              </p>
              <p className="text-xs text-slate-400">
                Your official GST tax invoice has been sent to your WhatsApp.
              </p>
            </div>

            {lastPaidInvoiceId && (
              <a
                href={`/api/invoices/${lastPaidInvoiceId}/pdf`}
                target="_blank"
                rel="noopener noreferrer"
              >
                <Button variant="outline" size="sm" className="text-xs gap-1.5 border-white/15">
                  <FileText className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Download Receipt PDF</span>
                </Button>
              </a>
            )}

            <span className="text-[11px] font-mono text-slate-500">
              Screen resets automatically in a few seconds...
            </span>
          </div>
        )}
      </main>

      {/* 5-Minutes-Before-1-Hour & Hour-Completed Prompt Modal (Continue or End Game) */}
      {showOneHourPrompt && !confirmStopOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
          <GlowCard
            className={`max-w-md w-full p-6 text-center space-y-4 shadow-2xl ${
              isHourOverdue
                ? "border-rose-500/70 shadow-rose-500/25"
                : "border-amber-500/50 shadow-amber-500/20"
            }`}
          >
            <div
              className={`w-16 h-16 rounded-full border flex items-center justify-center mx-auto animate-pulse ${
                isHourOverdue
                  ? "bg-rose-500/20 border-rose-500/50"
                  : "bg-amber-500/15 border-amber-500/40"
              }`}
            >
              <Clock className={`w-8 h-8 ${isHourOverdue ? "text-rose-400" : "text-amber-400"}`} />
            </div>
            <div className="space-y-1.5">
              <span
                className={`text-[11px] font-mono uppercase tracking-widest font-bold ${
                  isHourOverdue ? "text-rose-300" : "text-amber-300"
                }`}
              >
                {isHourOverdue
                  ? `Hour ${targetHourNum} Completed • +${formatCountdown(overdueBySec)} Elapsed`
                  : `Hour ${targetHourNum} Completing Soon`}
              </span>
              <h3 className="text-xl font-extrabold text-white">
                {isHourOverdue
                  ? `Your ${targetHourNum} Hour is Completed!`
                  : `${targetHourNum} Hour Almost Complete!`}
              </h3>
              <p className="text-xs text-slate-300 leading-relaxed">
                {isHourOverdue ? (
                  <>
                    Your {targetHourNum}-hour session finished{" "}
                    <span className="font-mono font-bold text-rose-300">
                      {formatCountdown(overdueBySec)}
                    </span>{" "}
                    ago. Do you want to continue playing or end the session now?
                  </>
                ) : (
                  <>
                    Only{" "}
                    <span className="font-mono font-bold text-amber-300">
                      {formatCountdown(secUntilOneHour)}
                    </span>{" "}
                    remaining before your {targetHourNum}-hour session completes. Would you like to continue playing or end the game now?
                  </>
                )}
              </p>
            </div>
            <div className="flex gap-3 pt-2">
              <Button
                size="lg"
                onClick={handleContinueHour}
                disabled={continuingHourBusy || submitting}
                className="flex-1 font-bold bg-emerald-600 hover:bg-emerald-500 text-white"
              >
                {continuingHourBusy ? "Confirming..." : "Continue Game"}
              </Button>
              <Button
                variant="destructive"
                size="lg"
                onClick={handleRequestStop}
                disabled={submitting || continuingHourBusy}
                className="flex-1 font-bold"
              >
                End Game
              </Button>
            </div>
          </GlowCard>
        </div>
      )}

      {/* Confirmation Modal for Ending Session */}
      {confirmStopOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
          <GlowCard className="max-w-sm w-full p-6 text-center space-y-4">
            <AlertCircle className="w-12 h-12 text-amber-400 mx-auto" />
            <h3 className="text-lg font-bold text-white">End Gaming Session?</h3>
            <p className="text-xs text-slate-400">
              Are you ready to finish? Reception will be notified to confirm your play time and calculate the bill.
            </p>
            <div className="flex gap-2">
              <Button
                variant="outline"
                className="flex-1"
                onClick={() => setConfirmStopOpen(false)}
              >
                Keep Playing
              </Button>
              <Button
                variant="destructive"
                className="flex-1 font-bold"
                onClick={handleRequestStop}
              >
                Yes, End Session
              </Button>
            </div>
          </GlowCard>
        </div>
      )}

      {/* Right-Side Slide-Over Cafe & Food Order Drawer */}
      <FoodOrderDrawer
        open={foodDrawerOpen}
        onClose={() => setFoodDrawerOpen(false)}
        deviceToken={deviceToken}
        tableName={resource.name}
        sessionId={session?.id || null}
        customerPhone={session?.customerPhone || phone || null}
        vipCode={vipCode || null}
        menu={data?.foodMenu || []}
        existingOrders={data?.foodOrders || []}
        onOrderPlaced={() => mutate()}
      />

      {/* Bottom Kiosk Footer */}
      <footer className="relative z-20 flex items-center justify-between text-[11px] text-slate-500 w-full pt-4 border-t border-white/[0.06]">
        <span>{studioName} Kiosk</span>
        <span className="font-mono">Device: {deviceToken}</span>
      </footer>
    </div>
  );
}


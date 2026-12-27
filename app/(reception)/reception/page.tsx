"use client";

import React, { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { useLive } from "@/lib/hooks/useLive";
import { KhushiLogo } from "@/components/premium/KhushiLogo";
import { SessionGuardBar } from "@/components/premium/SessionGuardBar";
import { StatusPill } from "@/components/premium/StatusPill";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  computeLiveElapsedSeconds,
  computeLiveRunningChargePaise,
  formatDuration,
  formatPaise,
} from "@/lib/utils";
import { playAlertChime } from "@/lib/audio/chime";
import { toast } from "sonner";
import {
  Bell,
  BellOff,
  Plus,
  Tv,
  ShieldAlert,
  User,
  FileText,
  QrCode,
  Coffee,
  Calendar,
  Clock,
  CheckCircle2,
  UtensilsCrossed,
  ChefHat,
} from "lucide-react";

function formatCountdown(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export default function ReceptionBoardPage() {
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [filterType, setFilterType] = useState<string>("all");
  const previousStoppingCount = useRef<number>(0);

  // Live short-polling (3s) for the real-time reception board
  const { data, mutate, isReconnecting } = useLive<{
    serverTimeMs?: number;
    tenant?: {
      id: string;
      name: string;
      slug: string;
      logoUrl?: string | null;
      brandColor?: string | null;
    } | null;
    foodEnabled?: boolean;
    tables: any[];
    bookings?: any[];
    summary: {
      todayTotalPaise: number;
      todayCashPaise: number;
      todayUpiPaise: number;
      activeTablesCount: number;
      totalTablesCount: number;
      stoppingRequestsCount: number;
      breakOverdueCount?: number;
      unpaidOverdueCount?: number;
      activeFoodOrdersCount?: number;
    };
  }>("/api/reception", { refreshInterval: 3000 });

  const tables = data?.tables || [];
  const bookings = data?.bookings || [];
  const summary = data?.summary || {
    todayTotalPaise: 0,
    todayCashPaise: 0,
    todayUpiPaise: 0,
    activeTablesCount: 0,
    totalTablesCount: 0,
    stoppingRequestsCount: 0,
    breakOverdueCount: 0,
    unpaidOverdueCount: 0,
  };

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const hourWarnedRef = useRef<Set<string>>(new Set());
  const hourOverdueNotifiedRef = useRef<Set<string>>(new Set());
  const [continuingHourSessionId, setContinuingHourSessionId] = useState<string | null>(null);
  useEffect(() => {
    if (data?.serverTimeMs) {
      setClockOffsetMs(data.serverTimeMs - Date.now());
    }
  }, [data?.serverTimeMs]);
  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const handleReceptionContinueHour = async (sessionId: string, hourNumber: number, tableName: string) => {
    setContinuingHourSessionId(sessionId);
    try {
      const res = await fetch("/api/reception/continue-hour", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, hourNumber }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || "Failed to acknowledge hour");
      }
      toast.success(`${tableName}: Continued for next hour`);
      await mutate();
    } catch (err: any) {
      toast.error(err?.message || "Failed to update hour status");
    } finally {
      setContinuingHourSessionId(null);
    }
  };

  // Notify Reception when any active table enters final 5 mins (55:00-59:59) OR crosses 60+ mins without Continue/End action
  useEffect(() => {
    for (const table of tables) {
      if (table.status !== "running" || !table.session || table.session.status !== "active") {
        continue;
      }
      const el = computeLiveElapsedSeconds({
        startedAt: table.session.startedAt,
        status: table.session.status,
        serverElapsedSeconds: table.elapsedSeconds,
        pausedTotalSec: table.session.pausedTotalSec,
        lastPausedAt: table.session.lastPausedAt,
        effectivePausedSec: table.effectivePausedSec,
        nowMs,
        clockOffsetMs,
      });
      const ackHours = Number(table.session?.acknowledgedHours ?? 0);
      const targetHourNum = (Number.isFinite(ackHours) ? ackHours : 0) + 1;
      const targetSec = targetHourNum * 3600;
      const warnKey = `${table.session.id}:${targetHourNum}:warn`;
      const overdueKey = `${table.session.id}:${targetHourNum}:overdue`;

      if (el >= targetSec - 300 && el < targetSec && !hourWarnedRef.current.has(warnKey)) {
        hourWarnedRef.current.add(warnKey);
        if (soundEnabled) playAlertChime();
        toast.info(`${table.name}: ${targetHourNum} hour completing in under 5 minutes!`, {
          duration: 6000,
        });
      }

      if (el >= targetSec && !hourOverdueNotifiedRef.current.has(overdueKey)) {
        hourOverdueNotifiedRef.current.add(overdueKey);
        if (soundEnabled) playAlertChime();
        toast.error(
          `${table.name}: ${targetHourNum} hour COMPLETED! Waiting for customer Continue or End action.`,
          { duration: 8000 }
        );
      }
    }
  }, [tables, nowMs, clockOffsetMs, soundEnabled]);

  const hourOverdueTables = tables
    .map((table) => {
      if (table.status !== "running" || table.session?.status !== "active") return null;
      const el = computeLiveElapsedSeconds({
        startedAt: table.session.startedAt,
        status: table.session.status,
        serverElapsedSeconds: table.elapsedSeconds,
        pausedTotalSec: table.session.pausedTotalSec,
        lastPausedAt: table.session.lastPausedAt,
        effectivePausedSec: table.effectivePausedSec,
        nowMs,
        clockOffsetMs,
      });
      const ackHours = Number(table.session?.acknowledgedHours ?? 0);
      const targetHourNum = (Number.isFinite(ackHours) ? ackHours : 0) + 1;
      const targetSec = targetHourNum * 3600;
      if (el < targetSec) return null;
      return {
        table,
        targetHourNum,
        nextAckHour: Math.max(targetHourNum, Math.floor(el / 3600)),
        overdueBySec: Math.max(0, el - targetSec),
      };
    })
    .filter((item): item is NonNullable<typeof item> => Boolean(item));

  const hasHourOverdueTable = hourOverdueTables.length > 0;

  // Repeat alert chime on Reception every 12 seconds while any table has an unacknowledged completed hour
  useEffect(() => {
    if (!hasHourOverdueTable || !soundEnabled) return;
    const timer = setInterval(() => {
      playAlertChime();
    }, 12000);
    return () => clearInterval(timer);
  }, [hasHourOverdueTable, soundEnabled]);

  // Sound cue on new stop request
  useEffect(() => {
    if (summary.stoppingRequestsCount > previousStoppingCount.current) {
      if (soundEnabled) {
        playAlertChime();
        toast.warning("Stop request arrived! Please confirm bill.", {
          duration: 5000,
        });
      }
    }
    previousStoppingCount.current = summary.stoppingRequestsCount;
  }, [summary.stoppingRequestsCount, soundEnabled]);

  // Modal States
  const [walkinModalOpen, setWalkinModalOpen] = useState(false);
  const [selectedResourceId, setSelectedResourceId] = useState<string>("");
  const [walkinPhone, setWalkinPhone] = useState("");
  const [walkinName, setWalkinName] = useState("");
  const [walkinReason, setWalkinReason] = useState("");
  const [walkinSubmitting, setWalkinSubmitting] = useState(false);

  // Payment Confirmation Modal
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [activePaymentInvoice, setActivePaymentInvoice] = useState<any>(null);
  const [activePaymentQrUrl, setActivePaymentQrUrl] = useState<string | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<"cash" | "upi" | "card" | "wallet">("upi");
  const [paymentReason, setPaymentReason] = useState("");
  const [paymentSubmitting, setPaymentSubmitting] = useState(false);
  const [checkingInBookingId, setCheckingInBookingId] = useState<string | null>(null);
  const [ordersModalTable, setOrdersModalTable] = useState<any | null>(null);
  const [settlingFood, setSettlingFood] = useState(false);
  const [standaloneMethod, setStandaloneMethod] = useState<"upi" | "cash" | "card">("upi");

  const handleCheckInBooking = async (bookingId: string, bookingCode: string) => {
    setCheckingInBookingId(bookingId);
    try {
      const res = await fetch("/api/reception/checkin-booking", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookingId }),
      });
      const resData = await res.json();
      if (!res.ok) throw new Error(resData.error || "Check-in failed");
      toast.success(`Checked in ${bookingCode}! Session timer started.`);
      mutate();
    } catch (err: any) {
      toast.error(err.message || "Failed to check in booking");
    } finally {
      setCheckingInBookingId(null);
    }
  };

  const handleSettleStandaloneFood = async (resourceId: string) => {
    setSettlingFood(true);
    try {
      const res = await fetch("/api/reception/food-settle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resourceId, method: standaloneMethod }),
      });
      const resData = await res.json();
      if (!res.ok) throw new Error(resData.error || "Settlement failed");
      toast.success(`Food invoice ${resData.invoiceNo} settled via ${standaloneMethod.toUpperCase()}!`);
      setOrdersModalTable(null);
      mutate();
    } catch (err: any) {
      toast.error(err.message || "Failed to settle table food");
    } finally {
      setSettlingFood(false);
    }
  };

  // Confirm Stop loading state (prevents duplicate invoice clicks)
  const [confirmingSessionId, setConfirmingSessionId] = useState<string | null>(null);

  // Confirm Stop Action
  const handleConfirmStop = async (sessionId: string, tableName: string) => {
    if (!sessionId || confirmingSessionId === sessionId) return;
    setConfirmingSessionId(sessionId);
    try {
      const res = await fetch("/api/reception/confirm-stop", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId }),
      });
      const resData = await res.json();
      if (!res.ok) throw new Error(resData.error || "Failed to confirm stop");

      toast.success(`Stop confirmed for ${tableName}. Bill generated!`);
      mutate();
    } catch (err: any) {
      toast.error(err.message || "Failed to confirm stop");
    } finally {
      setConfirmingSessionId(null);
    }
  };

  // Walk-in Start Handler
  const handleStartWalkin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedResourceId || !walkinPhone) {
      toast.error("Please select a table and enter customer phone");
      return;
    }
    if (!walkinReason) {
      toast.error("Audit reason is required for manual staff start");
      return;
    }

    setWalkinSubmitting(true);
    try {
      const res = await fetch("/api/reception/start-walkin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          resourceId: selectedResourceId,
          phone: walkinPhone,
          customerName: walkinName,
          reason: walkinReason,
        }),
      });
      const resData = await res.json();
      if (!res.ok) throw new Error(resData.error || "Failed to start walk-in");

      toast.success("Walk-in session started! Flagged in audit log.");
      setWalkinModalOpen(false);
      setWalkinPhone("");
      setWalkinName("");
      setWalkinReason("");
      mutate();
    } catch (err: any) {
      toast.error(err.message || "Failed to start walk-in");
    } finally {
      setWalkinSubmitting(false);
    }
  };

  // Mark Paid Handler
  const handleMarkPaid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePaymentInvoice?.id) return;

    setPaymentSubmitting(true);
    try {
      const res = await fetch("/api/reception/mark-paid", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          invoiceId: activePaymentInvoice.id,
          method: paymentMethod,
          reason: paymentReason,
        }),
      });
      const resData = await res.json();
      if (!res.ok) throw new Error(resData.error || "Failed to mark paid");

      toast.success(`Payment recorded via ${paymentMethod.toUpperCase()}!`);
      setPaymentModalOpen(false);
      setPaymentReason("");
      mutate();
    } catch (err: any) {
      toast.error(err.message || "Failed to mark payment");
    } finally {
      setPaymentSubmitting(false);
    }
  };

  const filteredTables = tables.filter((t) => {
    if (filterType === "all") return true;
    return t.typeCode === filterType;
  });

  return (
    <div className="min-h-screen bg-[#07070B] text-slate-100 flex flex-col font-[family-name:var(--font-sans)] select-none">
      {/* Top Reception Bar */}
      <header className="sticky top-0 z-40 w-full border-b border-white/[0.08] bg-[#0E0E18]/90 backdrop-blur-xl px-4 sm:px-8 py-3.5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-6">
          <KhushiLogo
            size="md"
            href="/reception"
            name={data?.tenant?.name}
            logoUrl={data?.tenant?.logoUrl}
            brandColor={data?.tenant?.brandColor}
          />
          <div className="hidden md:flex items-center gap-2 px-3 py-1 rounded-xl bg-violet-600/10 border border-violet-500/20 text-xs text-violet-300 font-mono">
            <Tv className="w-3.5 h-3.5" />
            <span>Reception Desk Console</span>
          </div>
        </div>

        {/* Live Metrics: Today's Collection & Cash vs UPI */}
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-4 px-4 py-2 rounded-2xl bg-white/[0.04] border border-white/[0.08] text-xs">
            <div>
              <span className="text-[10px] text-slate-400 block uppercase">
                Today’s Collection
              </span>
              <span className="text-base font-extrabold text-transparent bg-clip-text bg-gradient-to-r from-amber-300 to-yellow-500 font-mono">
                {formatPaise(summary.todayTotalPaise)}
              </span>
            </div>

            <div className="h-6 w-[1px] bg-white/10 hidden sm:block" />

            <div className="hidden sm:flex items-center gap-3 text-[11px] font-mono">
              <span className="text-emerald-400">
                UPI: {formatPaise(summary.todayUpiPaise)}
              </span>
              <span className="text-cyan-400">
                Cash: {formatPaise(summary.todayCashPaise)}
              </span>
            </div>
          </div>

          {/* Sound Toggle */}
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setSoundEnabled(!soundEnabled);
              toast.info(soundEnabled ? "Alert chime muted" : "Alert chime enabled");
            }}
            className="h-10 px-3 text-xs gap-1.5"
            title="Toggle Stop Request Audio Alert"
          >
            {soundEnabled ? (
              <>
                <Bell className="w-4 h-4 text-emerald-400 animate-pulse" />
                <span className="hidden sm:inline">Chime On</span>
              </>
            ) : (
              <>
                <BellOff className="w-4 h-4 text-slate-500" />
                <span className="hidden sm:inline">Muted</span>
              </>
            )}
          </Button>

          {/* Start Walkin Button */}
          <Button
            size="sm"
            onClick={() => {
              const available = tables.find((t) => t.status === "available");
              if (available) setSelectedResourceId(available.id);
              setWalkinModalOpen(true);
            }}
            className="h-10 px-4 text-xs font-bold gap-1.5"
          >
            <Plus className="w-4 h-4" />
            <span>Start Walk-in</span>
          </Button>

          {/* Kitchen KDS Shortcut (shown when Food System is active) */}
          {data?.foodEnabled && (
            <a href="/kitchen">
              <Button
                variant="outline"
                size="sm"
                className="h-10 text-xs gap-1.5 border-amber-500/35 text-amber-300 hover:bg-amber-500/10"
              >
                <ChefHat className="w-4 h-4" />
                <span className="hidden md:inline">Kitchen</span>
                {(summary.activeFoodOrdersCount || 0) > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-amber-500 text-black font-mono text-[10px] font-extrabold">
                    {summary.activeFoodOrdersCount}
                  </span>
                )}
              </Button>
            </a>
          )}

          {/* Owner Dashboard Shortcut */}
          <Link href="/owner">
            <Button variant="ghost" size="sm" className="h-10 text-xs text-slate-400 hover:text-white">
              <span>Owner Portal &rarr;</span>
            </Button>
          </Link>

          <SessionGuardBar expectedPanel="reception" />
        </div>
      </header>

      {/* STOPPING ALERT BANNER */}
      {summary.stoppingRequestsCount > 0 && (
        <div className="w-full bg-gradient-to-r from-amber-600 via-yellow-600 to-amber-700 text-slate-950 font-bold px-6 py-3 flex items-center justify-between shadow-lg animate-in slide-in-from-top-4 duration-300">
          <div className="flex items-center gap-3">
            <ShieldAlert className="w-5 h-5 animate-bounce" />
            <span className="text-sm">
              {summary.stoppingRequestsCount} table session(s) requested stop! Confirm play time to generate customer QR bill.
            </span>
          </div>

          <div className="flex items-center gap-2">
            {tables
              .filter((t) => t.status === "stopping")
              .map((t) => (
                <Button
                  key={t.id}
                  size="sm"
                  onClick={() => handleConfirmStop(t.currentSessionId, t.name)}
                  className="bg-slate-950 hover:bg-slate-900 text-white font-bold text-xs shadow-md"
                >
                  <span>Confirm {t.name}</span>
                </Button>
              ))}
          </div>
        </div>
      )}

      {/* CRITICAL OVERDUE (30m+) / BREAK OVERTIME (10m+) BANNERS */}
      {(summary.unpaidOverdueCount || 0) > 0 && (
        <div className="w-full bg-rose-600 text-white font-bold px-6 py-2.5 flex items-center justify-between shadow-lg animate-pulse">
          <div className="flex items-center gap-3 text-xs sm:text-sm">
            <ShieldAlert className="w-5 h-5 shrink-0" />
            <span>
              CRITICAL PAYMENT OVERDUE: {summary.unpaidOverdueCount} unpaid bill(s) exceeded the 30-minute deadline! Owner Alert sent.
            </span>
          </div>
          <Link href="/owner/alerts" className="text-xs underline font-mono shrink-0">
            View Owner Alerts
          </Link>
        </div>
      )}

      {(summary.breakOverdueCount || 0) > 0 && (
        <div className="w-full bg-orange-600/90 text-white font-bold px-6 py-2 flex items-center justify-between text-xs sm:text-sm">
          <div className="flex items-center gap-2">
            <Coffee className="w-4 h-4 shrink-0" />
            <span>
              {summary.breakOverdueCount} paused table(s) exceeded the 10-minute free break limit — overtime billing resumed automatically.
            </span>
          </div>
        </div>
      )}

      {hourOverdueTables.length > 0 && (
        <div className="w-full bg-gradient-to-r from-rose-700 via-rose-600 to-amber-700 text-white font-bold px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 shadow-lg">
          <div className="flex items-center gap-2.5 text-xs sm:text-sm">
            <Clock className="w-4 h-4 shrink-0 animate-bounce" />
            <span>
              HOUR COMPLETED • NO CUSTOMER ACTION:{" "}
              {hourOverdueTables
                .map((item) => `${item.table.name} (${item.targetHourNum}h +${formatCountdown(item.overdueBySec)})`)
                .join(", ")}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {hourOverdueTables.map((item) => (
              <div key={item.table.id} className="flex items-center gap-1.5">
                <Button
                  size="sm"
                  disabled={continuingHourSessionId === item.table.currentSessionId}
                  onClick={() =>
                    handleReceptionContinueHour(
                      item.table.currentSessionId,
                      item.nextAckHour,
                      item.table.name
                    )
                  }
                  className="h-7 px-2.5 text-[11px] font-bold bg-emerald-600 hover:bg-emerald-500 text-white"
                >
                  Continue {item.table.name}
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={confirmingSessionId === item.table.currentSessionId}
                  onClick={() => handleConfirmStop(item.table.currentSessionId, item.table.name)}
                  className="h-7 px-2.5 text-[11px] font-bold bg-slate-950 hover:bg-slate-900 text-white"
                >
                  Stop &amp; Bill
                </Button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Main Board Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-8 space-y-6">
        {/* Paid Home Bookings Queue */}
        {bookings.filter((b: any) => b.status === "confirmed").length > 0 && (
          <div className="p-4 rounded-2xl bg-cyan-950/20 border border-cyan-500/30 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-cyan-300 flex items-center gap-2">
                <Calendar className="w-4 h-4 text-cyan-400" />
                Advance-Paid Home Bookings Ready for Check-In (
                {bookings.filter((b: any) => b.status === "confirmed").length})
              </h2>
              <span className="text-[11px] text-slate-400">Reserved via Customer Portal</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {bookings
                .filter((b: any) => b.status === "confirmed")
                .map((b: any) => (
                  <div
                    key={b.id}
                    className="p-3 rounded-xl bg-black/40 border border-white/[0.08] flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold text-cyan-300">
                          {b.bookingCode}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 text-[10px] font-bold">
                          Adv Paid {formatPaise(b.advancePaise)}
                        </span>
                      </div>
                      <div className="text-xs font-bold text-white truncate mt-1">
                        {b.resourceName} • {b.customerName} (+91 {b.customerPhone})
                      </div>
                      <div className="text-[11px] text-slate-400 font-mono">
                        Slot:{" "}
                        {new Date(b.slotStart).toLocaleString("en-IN", {
                          day: "numeric",
                          month: "short",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}{" "}
                        ({b.durationMinutes}m)
                      </div>
                    </div>
                    <Button
                      size="sm"
                      disabled={checkingInBookingId === b.id}
                      onClick={() => handleCheckInBooking(b.id, b.bookingCode)}
                      className="text-xs font-bold shrink-0 bg-cyan-600 hover:bg-cyan-500 text-white"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 mr-1" />
                      {checkingInBookingId === b.id ? "Starting..." : "Check In"}
                    </Button>
                  </div>
                ))}
            </div>
          </div>
        )}
        {/* Game Filter Bar & Table Counts */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-2 overflow-x-auto pb-1 sm:pb-0">
            {["all", "snooker", "pool", "ps5", "table_tennis", "carrom"].map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setFilterType(cat)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold capitalize transition-all ${
                  filterType === cat
                    ? "bg-violet-600 text-white shadow-md shadow-violet-600/30"
                    : "bg-white/[0.04] text-slate-400 hover:text-white hover:bg-white/[0.08]"
                }`}
              >
                {cat.replace("_", " ")}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-3 text-xs font-mono text-slate-400">
            <span>
              Occupancy:{" "}
              <strong className="text-emerald-400">
                {summary.activeTablesCount} / {summary.totalTablesCount}
              </strong>{" "}
              Tables Active
            </span>
          </div>
        </div>

        {/* Live Table Cards Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredTables.map((table) => {
            const isRunning = table.status === "running";
            const isStopping = table.status === "stopping";
            const isAwaitingPay = table.status === "awaiting_payment";
            const isAvailable = table.status === "available";

            const cardBorder = isStopping
              ? "border-amber-500/50 shadow-[0_0_25px_rgba(245,158,11,0.2)]"
              : isRunning
              ? "border-violet-500/40 shadow-[0_0_20px_rgba(139,92,246,0.12)]"
              : isAwaitingPay
              ? "border-yellow-500/40 shadow-[0_0_20px_rgba(234,179,8,0.15)]"
              : "border-white/[0.08]";

            const liveElapsed = table.session
              ? computeLiveElapsedSeconds({
                  startedAt: table.session.startedAt,
                  status: table.session.status,
                  serverElapsedSeconds: table.elapsedSeconds,
                  pausedTotalSec: table.session.pausedTotalSec,
                  lastPausedAt: table.session.lastPausedAt,
                  effectivePausedSec: table.effectivePausedSec,
                  nowMs,
                  clockOffsetMs,
                })
              : 0;
            const liveChargePaise = table.session
              ? computeLiveRunningChargePaise({
                  liveElapsedSeconds: liveElapsed,
                  serverAmountPaise: table.runningAmountPaise,
                  effectiveRatePerHourPaise: table.effectiveRatePerHourPaise,
                  supportsLiveCharge: table.supportsLiveCharge,
                  status: table.session.status,
                })
              : 0;
            const ackHours = Number(table.session?.acknowledgedHours ?? 0);
            const completingHourNum = (Number.isFinite(ackHours) ? ackHours : 0) + 1;
            const targetSec = completingHourNum * 3600;
            const isNearHourComplete =
              isRunning &&
              table.session?.status === "active" &&
              liveElapsed >= targetSec - 300 &&
              liveElapsed < targetSec;
            const isHourOverdue =
              isRunning &&
              table.session?.status === "active" &&
              liveElapsed >= targetSec;
            const secRemainingInHour = Math.max(0, targetSec - liveElapsed);
            const overdueBySec = Math.max(0, liveElapsed - targetSec);
            const nextAckHour = Math.max(completingHourNum, Math.floor(liveElapsed / 3600));

            return (
              <div
                key={table.id}
                className={`rounded-2xl bg-[#0E0E18]/80 backdrop-blur-xl border p-5 flex flex-col justify-between transition-all duration-300 relative ${cardBorder}`}
              >
                <div>
                  {/* Top table header */}
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-mono uppercase px-2 py-0.5 rounded bg-white/[0.06] text-slate-300 font-bold">
                      {table.typeCode.replace("_", " ")}
                    </span>
                    <StatusPill status={table.status} />
                  </div>

                  <h3 className="mt-3 text-lg font-extrabold text-white tracking-tight">
                    {table.name}
                  </h3>

                  {/* Customer & Session Info */}
                  {table.session ? (
                    <div className="mt-3 p-3 rounded-xl bg-white/[0.03] border border-white/[0.06] space-y-1.5 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="text-slate-400 flex items-center gap-1.5">
                          <User className="w-3.5 h-3.5 text-violet-400" />
                          <span>{table.session.customerName}</span>
                        </span>
                        <span className="text-slate-400 font-mono">
                          {table.session.customerPhone}
                        </span>
                      </div>

                      {table.session.startedBy === "staff" && (
                        <span className="inline-block text-[10px] text-amber-300 font-mono">
                          Flag: Staff Manual Walk-in
                        </span>
                      )}

                      {table.session.status === "paused" && (
                        <div
                          className={`mt-1.5 px-2.5 py-1 rounded-lg text-[11px] font-mono flex items-center justify-between ${
                            table.isBreakOverdue
                              ? "bg-rose-500/20 text-rose-300 border border-rose-500/40 font-bold"
                              : "bg-amber-500/10 text-amber-300 border border-amber-500/30"
                          }`}
                        >
                          <span className="flex items-center gap-1">
                            <Coffee className="w-3 h-3" />
                            {table.isBreakOverdue ? "BREAK TIME OVER" : "Break (10m Max)"}
                          </span>
                          <span>
                            {table.isBreakOverdue
                              ? "OVERTIME"
                              : formatCountdown(table.breakRemainingSeconds ?? 600)}
                          </span>
                        </div>
                      )}

                      {isNearHourComplete && (
                        <div className="mt-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-mono flex items-center justify-between bg-amber-500/15 text-amber-200 border border-amber-500/40 animate-pulse font-bold">
                          <span className="flex items-center gap-1">
                            <Clock className="w-3 h-3 text-amber-400" />
                            <span>{completingHourNum}h Completing Soon</span>
                          </span>
                          <span>{formatCountdown(secRemainingInHour)} left</span>
                        </div>
                      )}

                      {isHourOverdue && (
                        <div className="mt-1.5 px-2.5 py-2 rounded-lg text-[11px] font-mono space-y-1.5 bg-rose-500/20 text-rose-200 border border-rose-500/60 animate-pulse font-bold">
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex items-center gap-1 text-rose-300">
                              <Clock className="w-3.5 h-3.5 text-rose-400" />
                              <span>Hour {completingHourNum} Completed • No Action</span>
                            </span>
                            <span>+{formatCountdown(overdueBySec)}</span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <Button
                              size="sm"
                              disabled={continuingHourSessionId === table.currentSessionId}
                              onClick={() =>
                                handleReceptionContinueHour(
                                  table.currentSessionId,
                                  nextAckHour,
                                  table.name
                                )
                              }
                              className="h-6 px-2 text-[10px] font-bold bg-emerald-600 hover:bg-emerald-500 text-white flex-1"
                            >
                              {continuingHourSessionId === table.currentSessionId
                                ? "Saving..."
                                : "Continue"}
                            </Button>
                            <Button
                              size="sm"
                              variant="destructive"
                              disabled={confirmingSessionId === table.currentSessionId}
                              onClick={() => handleConfirmStop(table.currentSessionId, table.name)}
                              className="h-6 px-2 text-[10px] font-bold flex-1"
                            >
                              End &amp; Bill
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="mt-3 p-3 rounded-xl bg-white/[0.02] border border-white/[0.04] text-xs text-slate-500">
                      Table currently vacant. Tap Start to assign.
                    </div>
                  )}

                  {/* 30-Minute Payment Deadline Indicator on Awaiting Payment Cards */}
                  {isAwaitingPay && table.invoice?.issuedAt && (
                    <div
                      className={`mt-3 px-3 py-1.5 rounded-xl border text-[11px] font-mono flex items-center justify-between ${
                        nowMs - new Date(table.invoice.issuedAt).getTime() > 30 * 60 * 1000
                          ? "bg-rose-500/20 border-rose-500 text-rose-300 font-bold animate-pulse"
                          : "bg-amber-500/10 border-amber-500/30 text-amber-200"
                      }`}
                    >
                      <span className="flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5" />
                        {nowMs - new Date(table.invoice.issuedAt).getTime() > 30 * 60 * 1000
                          ? "OVERDUE (>30m) • Owner Alerted"
                          : "Payment Deadline (30m)"}
                      </span>
                      <span>
                        {nowMs - new Date(table.invoice.issuedAt).getTime() > 30 * 60 * 1000
                          ? "OVERDUE"
                          : formatCountdown(
                              (new Date(table.invoice.issuedAt).getTime() + 30 * 60 * 1000 - nowMs) /
                                1000
                            )}
                      </span>
                    </div>
                  )}

                  {/* Cafe / Food Orders Badge */}
                  {table.foodSummary?.count > 0 && (
                    <div className="mt-2.5 px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <UtensilsCrossed className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                        <span className="font-semibold text-amber-200 truncate">
                          {table.foodSummary.count} Cafe Order{table.foodSummary.count > 1 ? "s" : ""}
                          {table.foodSummary.pendingKitchenCount > 0 && (
                            <span className="ml-1.5 text-[10px] font-mono text-amber-300 animate-pulse">
                              ({table.foodSummary.pendingKitchenCount} in Kitchen)
                            </span>
                          )}
                        </span>
                      </div>
                      <span className="font-mono font-bold text-amber-300 shrink-0">
                        +{formatPaise(table.foodSummary.totalPaise)}
                      </span>
                    </div>
                  )}

                  {/* Live Elapsed Stopwatch & Running Bill */}
                  <div className="mt-4 pt-3 border-t border-white/[0.06] grid grid-cols-2 gap-3">
                    <div>
                      <span className="text-[10px] uppercase tracking-wider text-slate-500 block">
                        Play Time
                      </span>
                      <span className="text-xl font-extrabold text-white font-mono mt-0.5 block">
                        {formatDuration(liveElapsed)}
                      </span>
                    </div>

                    <div>
                      <span className="text-[10px] uppercase tracking-wider text-slate-500 block">
                        {isAwaitingPay ? "Final Bill (Incl. GST)" : "Running Charge"}
                      </span>
                      <span className="text-xl font-extrabold text-amber-400 font-mono mt-0.5 block">
                        {formatPaise(
                          isAwaitingPay && table.invoice
                            ? table.invoice.totalPaise
                            : liveChargePaise
                        )}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Contextual Action Buttons */}
                <div className="mt-5 pt-3 border-t border-white/[0.06] flex items-center gap-2">
                  {table.foodSummary?.count > 0 && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setOrdersModalTable(table)}
                      className="text-xs font-bold border-amber-500/40 text-amber-300 hover:bg-amber-500/10 gap-1 shrink-0"
                      title="Inspect table food items, GST & kitchen status"
                    >
                      <UtensilsCrossed className="w-3.5 h-3.5" />
                      <span>Orders ({table.foodSummary.count})</span>
                    </Button>
                  )}

                  {isAvailable && (
                    <Button
                      size="sm"
                      onClick={() => {
                        setSelectedResourceId(table.id);
                        setWalkinModalOpen(true);
                      }}
                      className="w-full text-xs font-bold gap-1.5"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Start Walk-in</span>
                    </Button>
                  )}

                  {isRunning && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={confirmingSessionId === table.currentSessionId}
                      onClick={() =>
                        handleConfirmStop(table.currentSessionId, table.name)
                      }
                      className="w-full text-xs font-bold text-amber-300 hover:text-amber-200 border-amber-500/30 hover:bg-amber-500/10"
                    >
                      <span>
                        {confirmingSessionId === table.currentSessionId ? "Billing..." : "Stop & Bill Table"}
                      </span>
                    </Button>
                  )}

                  {isStopping && (
                    <Button
                      size="sm"
                      disabled={confirmingSessionId === table.currentSessionId}
                      onClick={() =>
                        handleConfirmStop(table.currentSessionId, table.name)
                      }
                      className="w-full text-xs font-extrabold bg-gradient-to-r from-amber-500 to-yellow-500 text-slate-950 shadow-lg shadow-amber-500/25 animate-pulse"
                    >
                      <span>
                        {confirmingSessionId === table.currentSessionId
                          ? "Generating QR..."
                          : "Confirm Stop & Generate QR"}
                      </span>
                    </Button>
                  )}

                  {isAwaitingPay && (
                    <div className="w-full flex gap-1.5">
                      <Button
                        size="sm"
                        onClick={() => {
                          setActivePaymentInvoice(table.invoice);
                          setActivePaymentQrUrl(table.upiQrDataUrl || null);
                          setPaymentMethod("upi");
                          setPaymentModalOpen(true);
                        }}
                        className="flex-1 text-xs font-bold bg-emerald-600 hover:bg-emerald-500 gap-1"
                        title="Show UPI QR & Confirm UPI Payment"
                      >
                        <QrCode className="w-3.5 h-3.5" />
                        <span>UPI QR</span>
                      </Button>

                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setActivePaymentInvoice(table.invoice);
                          setActivePaymentQrUrl(table.upiQrDataUrl || null);
                          setPaymentMethod("cash");
                          setPaymentModalOpen(true);
                        }}
                        className="flex-1 text-xs font-bold"
                      >
                        <span>Cash</span>
                      </Button>

                      {table.invoice?.id && (
                        <a
                          href={`/api/invoices/${table.invoice.id}/pdf`}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="Open GST Invoice PDF"
                        >
                          <Button size="sm" variant="outline" className="px-2.5 text-xs">
                            <FileText className="w-3.5 h-3.5 text-violet-400" />
                          </Button>
                        </a>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </main>

      {/* MODAL 1: Start Walk-in */}
      <Dialog open={walkinModalOpen} onOpenChange={setWalkinModalOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Start Manual Walk-in Session</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleStartWalkin} className="space-y-4 mt-2">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Select Table / Station
              </label>
              <select
                value={selectedResourceId}
                onChange={(e) => setSelectedResourceId(e.target.value)}
                className="w-full h-11 rounded-xl bg-white/[0.05] border border-white/10 px-3 text-sm text-white focus:outline-none"
                required
              >
                {tables.filter((t) => t.status === "available").length === 0 ? (
                  <option value="" disabled className="bg-[#0E0E18]">
                    No vacant tables available right now
                  </option>
                ) : (
                  tables
                    .filter((t) => t.status === "available" || t.id === selectedResourceId)
                    .map((t) => (
                      <option key={t.id} value={t.id} className="bg-[#0E0E18]">
                        {t.name} ({formatPaise(t.hourlyRatePaise)}/hr)
                      </option>
                    ))
                )}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Customer Mobile Number
              </label>
              <Input
                type="tel"
                value={walkinPhone}
                onChange={(e) => setWalkinPhone(e.target.value)}
                placeholder="10-digit number e.g. 9820012345"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Customer Name (Optional)
              </label>
              <Input
                value={walkinName}
                onChange={(e) => setWalkinName(e.target.value)}
                placeholder="e.g. Rohit"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-amber-300 mb-1">
                Reason for Manual Start (Anti-Theft Audit Requirement)
              </label>
              <Input
                value={walkinReason}
                onChange={(e) => setWalkinReason(e.target.value)}
                placeholder="e.g., Customer phone dead / Tablet offline"
                required
              />
            </div>

            <Button
              type="submit"
              disabled={walkinSubmitting}
              className="w-full font-bold mt-2"
            >
              {walkinSubmitting ? "Starting..." : "Start Walk-in (Audit Logged)"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      {/* MODAL 2: Record Payment */}
      {activePaymentInvoice && (
        <Dialog open={paymentModalOpen} onOpenChange={setPaymentModalOpen}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>
                Record {paymentMethod.toUpperCase()} Payment
              </DialogTitle>
            </DialogHeader>

            <form onSubmit={handleMarkPaid} className="space-y-4 mt-2">
              <div className="p-4 rounded-xl bg-white/[0.04] border border-white/[0.08] text-center space-y-2">
                <span className="text-xs text-slate-400">Total Invoice Amount</span>
                <div className="text-3xl font-extrabold text-transparent bg-clip-text bg-gradient-to-r from-amber-300 to-yellow-500 font-mono">
                  {formatPaise(activePaymentInvoice.totalPaise)}
                </div>
                {(activePaymentInvoice.foodSubtotalPaise || 0) > 0 ? (
                  <div className="mt-2 pt-2 border-t border-white/[0.08] text-[11px] font-mono space-y-1 text-left">
                    <div className="flex justify-between text-slate-300">
                      <span>Gaming + {activePaymentInvoice.gstRate || 18}% GST</span>
                      <span>
                        {formatPaise(
                          (activePaymentInvoice.gamingSubtotalPaise ?? activePaymentInvoice.subtotalPaise) +
                            (activePaymentInvoice.gamingGstPaise ?? activePaymentInvoice.gstPaise)
                        )}
                      </span>
                    </div>
                    <div className="flex justify-between text-amber-300">
                      <span>Food + Item Taxes</span>
                      <span>
                        {formatPaise(
                          (activePaymentInvoice.foodSubtotalPaise || 0) +
                            (activePaymentInvoice.foodGstPaise || 0)
                        )}
                      </span>
                    </div>
                  </div>
                ) : (
                  <span className="text-[11px] text-slate-500 block font-mono">
                    Invoice #{activePaymentInvoice.invoiceNo} (Includes {activePaymentInvoice.gstRate || 18}% GST)
                  </span>
                )}
              </div>

              {/* Dynamic UPI QR Code on Reception Desk Modal */}
              {paymentMethod === "upi" && activePaymentQrUrl && (
                <div className="p-4 rounded-2xl bg-white flex flex-col items-center text-center shadow-xl">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={activePaymentQrUrl}
                    alt="Reception UPI QR Code"
                    className="w-44 h-44 object-contain"
                  />
                  <span className="mt-1.5 text-[11px] font-bold text-slate-800 font-mono">
                    Customer Scan & Pay • GPay / PhonePe / Paytm
                  </span>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Payment Method
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <Button
                    type="button"
                    variant={paymentMethod === "upi" ? "default" : "outline"}
                    onClick={() => setPaymentMethod("upi")}
                    className="text-xs font-bold"
                  >
                    UPI QR
                  </Button>
                  <Button
                    type="button"
                    variant={paymentMethod === "cash" ? "default" : "outline"}
                    onClick={() => setPaymentMethod("cash")}
                    className="text-xs font-bold"
                  >
                    Cash
                  </Button>
                  <Button
                    type="button"
                    variant={paymentMethod === "card" ? "default" : "outline"}
                    onClick={() => setPaymentMethod("card")}
                    className="text-xs font-bold"
                  >
                    Card
                  </Button>
                  <Button
                    type="button"
                    variant={paymentMethod === "wallet" ? "default" : "outline"}
                    onClick={() => setPaymentMethod("wallet")}
                    className="text-xs font-bold"
                  >
                    Wallet
                  </Button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Cashier Audit Reason / Note {paymentMethod === "cash" && <span className="text-amber-400">*</span>}
                </label>
                <Input
                  value={paymentReason}
                  onChange={(e) => setPaymentReason(e.target.value)}
                  placeholder="e.g. Received ₹500 cash / Verified GPay Ref"
                  required={paymentMethod === "cash"}
                />
              </div>

              <Button
                type="submit"
                disabled={paymentSubmitting}
                className="w-full font-bold bg-emerald-600 hover:bg-emerald-500"
              >
                {paymentSubmitting
                  ? "Recording..."
                  : `Confirm ${formatPaise(activePaymentInvoice.totalPaise)} Paid`}
              </Button>
            </form>
          </DialogContent>
        </Dialog>
      )}

      {/* MODAL 3: Table Ordered Food Items Inspector */}
      {ordersModalTable && (
        <Dialog open={!!ordersModalTable} onOpenChange={(o) => !o && setOrdersModalTable(null)}>
          <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <UtensilsCrossed className="w-5 h-5 text-amber-400" />
                {ordersModalTable.name} — Ordered Food &amp; Cafe Items
              </DialogTitle>
            </DialogHeader>

            <div className="space-y-4 text-xs mt-2">
              {(ordersModalTable.foodOrders || []).map((ord: any) => (
                <div
                  key={ord.id}
                  className="p-3.5 rounded-xl bg-white/[0.03] border border-white/[0.08] space-y-2.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-amber-300">{ord.kotNo}</span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-white/[0.08] text-slate-200">
                      {ord.status}
                    </span>
                  </div>

                  <div className="space-y-1.5 border-t border-white/[0.06] pt-2">
                    {(ord.items || []).map((it: any) => (
                      <div key={it.id} className="flex items-center justify-between gap-2">
                        <div>
                          <span className="font-semibold text-white">
                            {it.qty}x {it.itemName}
                          </span>
                          <span className="text-[10px] text-slate-400 ml-2 font-mono">
                            @{formatPaise(it.unitPricePaise)} + {it.gstRate}% GST ({formatPaise(it.lineTaxPaise)})
                          </span>
                        </div>
                        <span className="font-mono font-bold text-slate-200">
                          {formatPaise(it.lineTotalPaise)}
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="flex justify-between pt-2 border-t border-white/[0.06] font-mono text-[11px] text-slate-400">
                    <span>Sub: {formatPaise(ord.subtotalPaise)} • Tax: {formatPaise(ord.taxPaise)}</span>
                    <span className="text-amber-300 font-bold">Total: {formatPaise(ord.totalPaise)}</span>
                  </div>
                </div>
              ))}

              <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 space-y-1 font-mono">
                <div className="flex justify-between text-slate-300">
                  <span>Cafe Subtotal</span>
                  <span>{formatPaise(ordersModalTable.foodSummary?.subtotalPaise || 0)}</span>
                </div>
                <div className="flex justify-between text-slate-300">
                  <span>Individual Item GST Taxes</span>
                  <span>{formatPaise(ordersModalTable.foodSummary?.taxPaise || 0)}</span>
                </div>
                <div className="flex justify-between text-sm font-bold text-amber-300 pt-1 border-t border-amber-500/20">
                  <span>Combined Cafe Total</span>
                  <span>{formatPaise(ordersModalTable.foodSummary?.totalPaise || 0)}</span>
                </div>
              </div>

              {ordersModalTable.status === "available" && (
                <div className="p-3.5 rounded-xl bg-white/[0.03] border border-white/[0.1] space-y-3">
                  <p className="text-[11px] text-slate-300">
                    No active game session on this table yet. You can settle these cafe orders standalone now, or they will merge automatically if the guest starts a game.
                  </p>
                  <div className="grid grid-cols-3 gap-2">
                    {(["upi", "cash", "card"] as const).map((m) => (
                      <Button
                        key={m}
                        type="button"
                        size="sm"
                        variant={standaloneMethod === m ? "default" : "outline"}
                        onClick={() => setStandaloneMethod(m)}
                        className="text-xs uppercase font-bold"
                      >
                        {m}
                      </Button>
                    ))}
                  </div>
                  <Button
                    type="button"
                    disabled={settlingFood}
                    onClick={() => handleSettleStandaloneFood(ordersModalTable.id)}
                    className="w-full bg-emerald-600 hover:bg-emerald-500 font-bold"
                  >
                    {settlingFood
                      ? "Generating Food Invoice..."
                      : `Settle Food Bill (${formatPaise(ordersModalTable.foodSummary?.totalPaise || 0)})`}
                  </Button>
                </div>
              )}
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { KhushiLogo } from "@/components/premium/KhushiLogo";
import { GlowCard } from "@/components/premium/GlowCard";
import { StatusPill } from "@/components/premium/StatusPill";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatPaise } from "@/lib/utils";
import { toast } from "sonner";
import {
  Calendar,
  Crown,
  KeyRound,
  Phone,
  QrCode,
  Sparkles,
  Wallet,
  CheckCircle2,
  Copy,
  FileText,
  Gamepad2,
  Clock,
  Lock,
  ArrowRight,
  RefreshCw,
} from "lucide-react";

type PortalTab = "book" | "vip" | "history";

function defaultSlotLocal(): string {
  const d = new Date(Date.now() + 60 * 60 * 1000);
  d.setMinutes(0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:00`;
}

function CustomerPortalContent() {
  const searchParams = useSearchParams();
  const initialVip = searchParams.get("vipCode") || "";
  const initialPhone = searchParams.get("phone") || "";

  const [authMode, setAuthMode] = useState<"vip" | "phone">(
    initialVip ? "vip" : initialPhone ? "phone" : "vip"
  );
  const [vipInput, setVipInput] = useState(initialVip);
  const [phoneInput, setPhoneInput] = useState(initialPhone);
  const [activeQuery, setActiveQuery] = useState<string>(() => {
    if (initialVip) return `vipCode=${encodeURIComponent(initialVip)}`;
    if (initialPhone) return `phone=${encodeURIComponent(initialPhone)}`;
    return "";
  });

  const [portalData, setPortalData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [lookupSubmitting, setLookupSubmitting] = useState(false);
  const [activeTab, setActiveTab] = useState<PortalTab>("book");

  // Booking form state
  const [selectedResourceId, setSelectedResourceId] = useState("");
  const [slotStart, setSlotStart] = useState(defaultSlotLocal);
  const [durationMinutes, setDurationMinutes] = useState(60);
  const [bookingPhone, setBookingPhone] = useState(initialPhone);
  const [bookingName, setBookingName] = useState("");
  const [bookingNotes, setBookingNotes] = useState("");
  const [bookingSubmitting, setBookingSubmitting] = useState(false);

  // Payment QR Modal state (used for Booking Advance, VIP Purchase/Recharge, Wallet Top-Up)
  const [qrModal, setQrModal] = useState<{
    open: boolean;
    kind: "booking" | "vip_purchase" | "vip_recharge" | "wallet_topup";
    title: string;
    subtitle: string;
    amountPaise: number;
    upiQrDataUrl: string;
    bookingId?: string;
    planId?: string;
    vipCode?: string;
    phone?: string;
    customerName?: string;
    topupRupees?: number;
  } | null>(null);
  const [confirmingPay, setConfirmingPay] = useState(false);

  // Wallet top-up state
  const [topupRupees, setTopupRupees] = useState(500);

  const fetchPortal = async (queryStr: string, silent = false) => {
    if (!silent) setLoading(true);
    try {
      const url = queryStr ? `/api/customer?${queryStr}` : "/api/customer";
      const res = await fetch(url);
      const data = await res.json();
      if (!res.ok) {
        if (queryStr) toast.error(data.error || "Account not found");
        return false;
      }
      setPortalData(data);
      if (data.customer?.phone) {
        setBookingPhone(data.customer.phone);
        setBookingName(data.customer.name || "");
      }
      if (!selectedResourceId && data.resources?.length > 0) {
        const firstAvail =
          data.resources.find((r: any) => r.status === "available") || data.resources[0];
        setSelectedResourceId(firstAvail.id);
      }
      return true;
    } catch {
      toast.error("Failed to connect to Customer Portal");
      return false;
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPortal(activeQuery);
  }, []);

  const handleLookup = async (e?: React.FormEvent, overrideVip?: string, overridePhone?: string) => {
    if (e) e.preventDefault();
    const vip = (overrideVip ?? vipInput).trim().toUpperCase();
    const ph = (overridePhone ?? phoneInput).replace(/\D/g, "").slice(-10);

    let nextQuery = "";
    if (overrideVip || (!overridePhone && authMode === "vip")) {
      if (!vip) {
        toast.error("Enter your VIP Unique ID (e.g. PS07-VIP-1001)");
        return;
      }
      nextQuery = `vipCode=${encodeURIComponent(vip)}`;
    } else {
      if (ph.length !== 10) {
        toast.error("Enter a valid 10-digit mobile number");
        return;
      }
      nextQuery = `phone=${encodeURIComponent(ph)}`;
    }

    setLookupSubmitting(true);
    const ok = await fetchPortal(nextQuery, true);
    if (ok) {
      setActiveQuery(nextQuery);
      toast.success("Player profile loaded!");
    }
    setLookupSubmitting(false);
  };

  const handleCreateBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    const ph = bookingPhone.replace(/\D/g, "").slice(-10);
    if (ph.length !== 10) {
      toast.error("Please enter your 10-digit mobile number to reserve a table");
      return;
    }
    if (!selectedResourceId) {
      toast.error("Please select a table or console");
      return;
    }

    setBookingSubmitting(true);
    try {
      const res = await fetch("/api/customer/bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: ph,
          customerName: bookingName || undefined,
          resourceId: selectedResourceId,
          slotStart: new Date(slotStart).toISOString(),
          durationMinutes,
          notes: bookingNotes || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Booking failed");

      setQrModal({
        open: true,
        kind: "booking",
        title: `Pay 25% Advance • ${data.booking.bookingCode}`,
        subtitle: `Secures ${data.booking.resourceName} for ${durationMinutes} mins`,
        amountPaise: data.booking.advancePaise,
        upiQrDataUrl: data.upiQrDataUrl,
        bookingId: data.booking.id,
        phone: ph,
      });
    } catch (err: any) {
      toast.error(err.message || "Could not reserve table");
    } finally {
      setBookingSubmitting(false);
    }
  };

  const handleStartVipOrWalletOrder = async (
    action: "purchase" | "recharge" | "wallet_topup",
    planId?: string
  ) => {
    const ph = (bookingPhone || phoneInput || portalData?.customer?.phone || "")
      .replace(/\D/g, "")
      .slice(-10);
    const vipCode =
      portalData?.membership?.vipCode || (authMode === "vip" ? vipInput.trim().toUpperCase() : "");

    if (action === "recharge" && !vipCode) {
      toast.error("Sign in with your VIP Unique ID first to recharge your VIP Pass.");
      return;
    }
    if ((action === "purchase" || action === "wallet_topup") && ph.length !== 10) {
      toast.error("Please enter your 10-digit mobile number first.");
      return;
    }

    try {
      const res = await fetch("/api/customer/vip", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          phone: ph || undefined,
          vipCode: vipCode || undefined,
          customerName: bookingName || portalData?.customer?.name,
          planId,
          topupRupees: action === "wallet_topup" ? topupRupees : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not initiate payment");

      setQrModal({
        open: true,
        kind:
          action === "purchase"
            ? "vip_purchase"
            : action === "recharge"
            ? "vip_recharge"
            : "wallet_topup",
        title: data.label,
        subtitle: `Scan with any UPI app to complete online order (${data.orderRef})`,
        amountPaise: data.amountPaise,
        upiQrDataUrl: data.upiQrDataUrl,
        planId: data.planId,
        vipCode: data.vipCode,
        phone: ph || undefined,
        customerName: bookingName || portalData?.customer?.name,
        topupRupees: data.topupRupees,
      });
    } catch (err: any) {
      toast.error(err.message || "Order failed");
    }
  };

  const handleConfirmMockOnlinePayment = async () => {
    if (!qrModal) return;
    setConfirmingPay(true);
    try {
      const res = await fetch("/api/customer/pay-mock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: qrModal.kind,
          bookingId: qrModal.bookingId,
          planId: qrModal.planId,
          vipCode: qrModal.vipCode,
          phone: qrModal.phone,
          customerName: qrModal.customerName,
          topupRupees: qrModal.topupRupees,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Payment confirmation failed");

      if (data.kind === "booking") {
        toast.success(`Table Confirmed! Show code ${data.booking.bookingCode} at reception.`);
        setActiveTab("history");
      } else if (data.kind === "vip_purchase" || data.kind === "vip_recharge") {
        const issuedCode = data.vipCode;
        setVipInput(issuedCode);
        setAuthMode("vip");
        const q = `vipCode=${encodeURIComponent(issuedCode)}`;
        setActiveQuery(q);
        await fetchPortal(q, true);
        toast.success(
          `VIP Pass Active! Your Unique Kiosk ID is ${issuedCode}`,
          { duration: 8000 }
        );
        setQrModal(null);
        setConfirmingPay(false);
        return;
      } else {
        toast.success(`Wallet credited! New balance: ${formatPaise(data.balancePaise)}`);
      }

      setQrModal(null);
      const q = qrModal.phone
        ? `phone=${encodeURIComponent(qrModal.phone)}`
        : activeQuery;
      if (q) {
        setActiveQuery(q);
        await fetchPortal(q, true);
      }
    } catch (err: any) {
      toast.error(err.message || "Payment failed");
    } finally {
      setConfirmingPay(false);
    }
  };

  const resources = portalData?.resources || [];
  const availablePlans = portalData?.availablePlans || [];
  const customer = portalData?.customer;
  const membership = portalData?.membership;
  const bookingsList = portalData?.bookings || [];
  const invoicesList = portalData?.invoices || [];

  const selectedResource = resources.find((r: any) => r.id === selectedResourceId);
  const estTotalPaise = selectedResource
    ? Math.round(selectedResource.hourlyRatePaise * (durationMinutes / 60))
    : 0;
  const estAdvancePaise = estTotalPaise ? Math.max(5000, Math.round(estTotalPaise * 0.25)) : 0;

  return (
    <div className="min-h-screen bg-[#07070B] text-slate-100 flex flex-col font-[family-name:var(--font-sans)]">
      {/* Header */}
      <header className="sticky top-0 z-40 border-b border-white/[0.08] bg-[#0E0E18]/90 backdrop-blur-xl px-4 sm:px-8 py-3.5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <KhushiLogo size="md" href="/" />
          <div className="hidden sm:flex items-center gap-2 px-3 py-1 rounded-xl bg-cyan-500/10 border border-cyan-500/30 text-xs text-cyan-300 font-semibold">
            <Gamepad2 className="w-3.5 h-3.5" />
            <span>Player &amp; Home Booking Portal</span>
          </div>
        </div>

        <div className="flex items-center gap-2.5 text-xs">
          <Link href="/kiosk/kiosk-snooker-1">
            <Button variant="outline" size="sm" className="text-xs border-white/10">
              In-Lounge Kiosk
            </Button>
          </Link>
          <Link href="/login">
            <Button variant="ghost" size="sm" className="text-xs text-slate-300">
              Staff / VIP Sign In &rarr;
            </Button>
          </Link>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto p-4 sm:p-8 space-y-6">
        {/* Hero / Quick Sign In Card */}
        <GlowCard className="p-5 sm:p-6">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            <div className="space-y-2 max-w-xl">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-violet-500/15 border border-violet-500/30 text-violet-300 text-[11px] font-bold">
                <Sparkles className="w-3.5 h-3.5" />
                <span>Book Tables From Home • Manage VIP Unique ID</span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
                Reserve Your Table &amp; Recharge VIP Pass Online
              </h1>
              <p className="text-xs text-slate-400 leading-relaxed">
                Lock in a Snooker, Pool, or PS5 slot before you arrive by paying a 25% UPI advance, or recharge your VIP Pass hours with your private VIP Unique ID.
              </p>
            </div>

            {/* Lookup Form */}
            <form onSubmit={(e) => handleLookup(e)} className="w-full lg:w-[400px] space-y-3">
              <div className="grid grid-cols-2 p-1 rounded-xl bg-white/[0.04] border border-white/10">
                <button
                  type="button"
                  onClick={() => setAuthMode("vip")}
                  className={`py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                    authMode === "vip"
                      ? "bg-amber-500 text-black"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>VIP Unique ID</span>
                </button>
                <button
                  type="button"
                  onClick={() => setAuthMode("phone")}
                  className={`py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                    authMode === "phone"
                      ? "bg-violet-600 text-white"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  <Phone className="w-3.5 h-3.5" />
                  <span>Mobile Number</span>
                </button>
              </div>

              <div className="flex gap-2">
                {authMode === "vip" ? (
                  <Input
                    value={vipInput}
                    onChange={(e) => setVipInput(e.target.value.toUpperCase())}
                    placeholder="Enter VIP ID e.g. PS07-VIP-1001"
                    className="font-mono uppercase text-xs h-10"
                  />
                ) : (
                  <Input
                    type="tel"
                    value={phoneInput}
                    onChange={(e) => setPhoneInput(e.target.value)}
                    placeholder="10-digit Mobile e.g. 9811122233"
                    className="font-mono text-xs h-10"
                  />
                )}
                <Button type="submit" disabled={lookupSubmitting} className="h-10 px-4 text-xs font-bold shrink-0">
                  {lookupSubmitting ? "..." : "Load"}
                </Button>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-[10px] text-slate-400">
                <span>Quick Demo:</span>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode("vip");
                    setVipInput("PS07-VIP-1001");
                    handleLookup(undefined, "PS07-VIP-1001", undefined);
                  }}
                  className="px-2 py-0.5 rounded bg-amber-500/10 border border-amber-500/30 text-amber-300 font-mono hover:bg-amber-500/20"
                >
                  PS07-VIP-1001
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode("phone");
                    setPhoneInput("9820012345");
                    handleLookup(undefined, undefined, "9820012345");
                  }}
                  className="px-2 py-0.5 rounded bg-white/[0.05] border border-white/10 text-slate-300 font-mono hover:bg-white/10"
                >
                  +91 9820012345
                </button>
              </div>
            </form>
          </div>

          {/* Loaded Customer & VIP Pass Summary Strip */}
          {customer && (
            <div className="mt-5 pt-5 border-t border-white/[0.08] grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="p-3.5 rounded-xl bg-white/[0.03] border border-white/[0.06]">
                <div className="text-[10px] text-slate-400 uppercase font-bold">Gamer Profile</div>
                <div className="text-sm font-extrabold text-white mt-0.5">{customer.name}</div>
                <div className="text-xs font-mono text-slate-400">+91 {customer.phone} • {customer.visits} visits</div>
              </div>

              <div className="p-3.5 rounded-xl bg-white/[0.03] border border-white/[0.06] flex items-center justify-between">
                <div>
                  <div className="text-[10px] text-slate-400 uppercase font-bold">Prepaid Wallet</div>
                  <div className="text-lg font-extrabold text-cyan-300 font-mono mt-0.5">
                    {formatPaise(customer.walletBalancePaise || 0)}
                  </div>
                </div>
                <Wallet className="w-6 h-6 text-cyan-400 opacity-80" />
              </div>

              <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-between gap-2">
                {membership ? (
                  <>
                    <div className="min-w-0">
                      <div className="text-[10px] text-amber-300 uppercase font-bold flex items-center gap-1">
                        <Crown className="w-3 h-3" />
                        <span>{membership.name}</span>
                      </div>
                      <div className="text-sm font-mono font-extrabold text-white mt-0.5 flex items-center gap-1.5">
                        {membership.verifiedByVipId ? (
                          <>
                            <span>{membership.vipCode}</span>
                            <button
                              type="button"
                              onClick={() => {
                                navigator.clipboard?.writeText(membership.vipCode);
                                toast.success(`Copied ${membership.vipCode}`);
                              }}
                              className="text-amber-300 hover:text-white"
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                          </>
                        ) : (
                          <span className="text-amber-200 flex items-center gap-1 text-xs">
                            <Lock className="w-3 h-3" /> {membership.vipCodeMasked} (Enter VIP ID to reveal)
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-amber-200/80 font-mono">
                        {(membership.remainingMinutes / 60).toFixed(1)} hrs left
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="text-xs text-slate-300">
                    No active VIP Pass yet. Switch to <strong>VIP Pass &amp; Recharge</strong> below to activate one!
                  </div>
                )}
              </div>
            </div>
          )}
        </GlowCard>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setActiveTab("book")}
            className={`px-4 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 transition-all ${
              activeTab === "book"
                ? "bg-gradient-to-r from-violet-600 to-cyan-600 text-white shadow-lg"
                : "bg-white/[0.04] text-slate-400 hover:text-white border border-white/[0.08]"
            }`}
          >
            <Calendar className="w-4 h-4" />
            <span>Book Table From Home (Advance Pay)</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("vip")}
            className={`px-4 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 transition-all ${
              activeTab === "vip"
                ? "bg-gradient-to-r from-amber-500 to-orange-500 text-black shadow-lg"
                : "bg-white/[0.04] text-slate-400 hover:text-white border border-white/[0.08]"
            }`}
          >
            <Crown className="w-4 h-4" />
            <span>VIP Pass Recharge &amp; Wallet</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("history")}
            className={`px-4 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 transition-all ${
              activeTab === "history"
                ? "bg-white/15 text-white border border-white/20"
                : "bg-white/[0.04] text-slate-400 hover:text-white border border-white/[0.08]"
            }`}
          >
            <FileText className="w-4 h-4" />
            <span>My Bookings &amp; Invoices ({bookingsList.length})</span>
          </button>
        </div>

        {loading && !portalData ? (
          <div className="py-16 flex flex-col items-center justify-center gap-3 text-slate-400 text-xs">
            <RefreshCw className="w-6 h-6 text-violet-400 animate-spin" />
            <span>Loading Ps07 Gaming Arena availability...</span>
          </div>
        ) : (
          <>
            {/* TAB 1: BOOK TABLE FROM HOME */}
            {activeTab === "book" && (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                {/* Live Table Selector */}
                <div className="lg:col-span-2 space-y-3">
                  <h2 className="text-sm font-bold text-white flex items-center justify-between">
                    <span>1. Choose Your Table / Console</span>
                    <span className="text-[11px] text-slate-400 font-normal">Live Lounge Status</span>
                  </h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {resources.map((r: any) => {
                      const isSelected = selectedResourceId === r.id;
                      const isMaint = r.status === "maintenance";
                      return (
                        <button
                          key={r.id}
                          type="button"
                          disabled={isMaint}
                          onClick={() => setSelectedResourceId(r.id)}
                          className={`p-4 rounded-2xl border text-left transition-all ${
                            isMaint
                              ? "opacity-45 bg-white/[0.02] border-white/[0.05] cursor-not-allowed"
                              : isSelected
                              ? "bg-violet-600/20 border-violet-500 ring-2 ring-violet-500/40"
                              : "bg-[#0E0E18] border-white/[0.08] hover:border-white/20"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 mb-2">
                            <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-white/[0.06] text-slate-300 font-bold">
                              {r.typeCode.replace("_", " ")}
                            </span>
                            <StatusPill status={r.status} />
                          </div>
                          <div className="text-base font-extrabold text-white">{r.name}</div>
                          <div className="text-sm font-mono font-bold text-amber-400 mt-1">
                            {formatPaise(r.hourlyRatePaise)}
                            <span className="text-xs text-slate-400 font-normal"> / hour</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Advance Booking Checkout Card */}
                <GlowCard className="p-5 h-fit space-y-4">
                  <h2 className="text-sm font-bold text-white flex items-center gap-2">
                    <QrCode className="w-4 h-4 text-cyan-400" />
                    <span>2. Reserve &amp; Pay Advance</span>
                  </h2>

                  <form onSubmit={handleCreateBooking} className="space-y-3 text-xs">
                    <div>
                      <label className="text-slate-300 font-semibold block mb-1">
                        Arrival Date &amp; Time
                      </label>
                      <Input
                        type="datetime-local"
                        value={slotStart}
                        onChange={(e) => setSlotStart(e.target.value)}
                        required
                      />
                    </div>

                    <div>
                      <label className="text-slate-300 font-semibold block mb-1">
                        Duration
                      </label>
                      <div className="grid grid-cols-3 gap-2">
                        {[60, 120, 180].map((mins) => (
                          <button
                            key={mins}
                            type="button"
                            onClick={() => setDurationMinutes(mins)}
                            className={`py-2 rounded-lg font-mono font-bold border ${
                              durationMinutes === mins
                                ? "bg-cyan-600/25 border-cyan-400 text-cyan-300"
                                : "bg-white/[0.03] border-white/10 text-slate-400"
                            }`}
                          >
                            {mins / 60} hr{mins > 60 ? "s" : ""}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label className="text-slate-300 font-semibold block mb-1">
                        Mobile Number (10 digits)
                      </label>
                      <Input
                        type="tel"
                        value={bookingPhone}
                        onChange={(e) => setBookingPhone(e.target.value)}
                        placeholder="e.g. 9811122233"
                        required
                      />
                    </div>

                    <div>
                      <label className="text-slate-300 font-semibold block mb-1">
                        Your Name
                      </label>
                      <Input
                        value={bookingName}
                        onChange={(e) => setBookingName(e.target.value)}
                        placeholder="e.g. Aarav"
                      />
                    </div>

                    <div>
                      <label className="text-slate-300 font-semibold block mb-1">
                        Note (Optional)
                      </label>
                      <Input
                        value={bookingNotes}
                        onChange={(e) => setBookingNotes(e.target.value)}
                        placeholder="e.g. Need 2 cues / FIFA controllers"
                      />
                    </div>

                    <div className="p-3.5 rounded-xl bg-black/40 border border-white/[0.06] space-y-1.5">
                      <div className="flex justify-between text-slate-400">
                        <span>Estimated Session ({durationMinutes}m)</span>
                        <span className="font-mono text-white">{formatPaise(estTotalPaise)}</span>
                      </div>
                      <div className="flex justify-between text-amber-300 font-bold text-sm pt-1 border-t border-white/[0.06]">
                        <span>Pay Now (25% Advance)</span>
                        <span className="font-mono">{formatPaise(estAdvancePaise)}</span>
                      </div>
                    </div>

                    <Button
                      type="submit"
                      disabled={bookingSubmitting || !selectedResource}
                      className="w-full h-11 font-bold gap-2 bg-gradient-to-r from-violet-600 to-cyan-600"
                    >
                      <QrCode className="w-4 h-4" />
                      <span>
                        {bookingSubmitting
                          ? "Generating QR..."
                          : `Pay ${formatPaise(estAdvancePaise)} Advance & Lock Slot`}
                      </span>
                    </Button>
                  </form>
                </GlowCard>
              </div>
            )}

            {/* TAB 2: VIP PASS RECHARGE & PURCHASE & WALLET */}
            {activeTab === "vip" && (
              <div className="space-y-6">
                {membership?.verifiedByVipId ? (
                  <GlowCard className="p-5 border-amber-500/40 bg-amber-950/10">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div>
                        <span className="text-[11px] font-bold uppercase text-amber-400">
                          Active VIP Pass Unlocked ({membership.vipCode})
                        </span>
                        <h3 className="text-lg font-extrabold text-white mt-0.5">
                          {membership.name} — {(membership.remainingMinutes / 60).toFixed(1)} Hours Remaining
                        </h3>
                        <p className="text-xs text-slate-400">
                          Choose any pack below to recharge additional prepaid hours directly onto {membership.vipCode}.
                        </p>
                      </div>
                      <Button
                        onClick={() => handleStartVipOrWalletOrder("recharge", availablePlans[0]?.id)}
                        className="bg-amber-500 hover:bg-amber-400 text-black font-extrabold gap-2 shrink-0"
                      >
                        <Crown className="w-4 h-4" />
                        <span>Quick Recharge {availablePlans[0]?.includedHours}h</span>
                      </Button>
                    </div>
                  </GlowCard>
                ) : (
                  <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/[0.08] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                    <div className="text-slate-300">
                      <strong className="text-amber-300">Already own a VIP Pass?</strong> Sign in above with your{" "}
                      <span className="font-mono text-white">VIP Unique ID</span> to recharge hours onto your existing pass — or buy a brand new pass below (auto-generates your private Unique ID).
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                  {availablePlans.map((plan: any) => (
                    <div
                      key={plan.id}
                      className="p-5 rounded-2xl bg-[#0E0E18] border border-white/[0.08] hover:border-amber-500/40 transition-all flex flex-col justify-between space-y-4"
                    >
                      <div>
                        <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-amber-500/15 text-amber-300">
                          {plan.includedHours} Hours • {plan.validityDays} Days
                        </span>
                        <h3 className="text-base font-extrabold text-white mt-2.5">
                          {plan.name}
                        </h3>
                        <div className="text-2xl font-black font-mono text-amber-400 mt-2">
                          {formatPaise(plan.pricePaise)}
                        </div>
                        <p className="text-[11px] text-slate-400 mt-1">
                          Effective rate: {formatPaise(Math.round(plan.pricePaise / plan.includedHours))}/hr
                        </p>
                      </div>

                      <div className="space-y-2 pt-2">
                        {membership?.verifiedByVipId ? (
                          <Button
                            onClick={() => handleStartVipOrWalletOrder("recharge", plan.id)}
                            className="w-full text-xs font-bold bg-amber-500 hover:bg-amber-400 text-black"
                          >
                            Recharge +{plan.includedHours}h on {membership.vipCode}
                          </Button>
                        ) : (
                          <Button
                            onClick={() => handleStartVipOrWalletOrder("purchase", plan.id)}
                            className="w-full text-xs font-bold bg-violet-600 hover:bg-violet-500"
                          >
                            Buy New VIP Pass
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Prepaid Wallet Top-Up */}
                <GlowCard className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h3 className="text-sm font-bold text-white flex items-center gap-2">
                      <Wallet className="w-4 h-4 text-cyan-400" />
                      <span>Prepaid Gaming Wallet Top-Up</span>
                    </h3>
                    <p className="text-xs text-slate-400 mt-1">
                      Add instant wallet balance for frictionless walk-in checkouts at reception.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {[500, 1000, 2000].map((amt) => (
                      <button
                        key={amt}
                        type="button"
                        onClick={() => setTopupRupees(amt)}
                        className={`px-3 py-2 rounded-xl text-xs font-mono font-bold border ${
                          topupRupees === amt
                            ? "bg-cyan-500/20 border-cyan-400 text-cyan-300"
                            : "bg-white/[0.03] border-white/10 text-slate-300"
                        }`}
                      >
                        ₹{amt}
                      </button>
                    ))}
                    <Button
                      onClick={() => handleStartVipOrWalletOrder("wallet_topup")}
                      className="text-xs font-bold bg-cyan-600 hover:bg-cyan-500 gap-1.5"
                    >
                      <QrCode className="w-3.5 h-3.5" />
                      <span>Pay ₹{topupRupees} via UPI</span>
                    </Button>
                  </div>
                </GlowCard>
              </div>
            )}

            {/* TAB 3: BOOKINGS & INVOICES */}
            {activeTab === "history" && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="space-y-3">
                  <h2 className="text-sm font-bold text-white flex items-center gap-2">
                    <Clock className="w-4 h-4 text-cyan-400" />
                    <span>My Table Bookings ({bookingsList.length})</span>
                  </h2>
                  {bookingsList.length === 0 ? (
                    <div className="p-8 rounded-2xl bg-[#0E0E18] border border-white/[0.08] text-xs text-slate-400 text-center">
                      No table bookings loaded yet. Sign in above or reserve a table to track bookings here.
                    </div>
                  ) : (
                    bookingsList.map((b: any) => (
                      <div
                        key={b.id}
                        className="p-4 rounded-2xl bg-[#0E0E18] border border-white/[0.08] flex items-center justify-between gap-3"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs font-bold text-cyan-300">
                              {b.bookingCode}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                b.status === "confirmed"
                                  ? "bg-emerald-500/15 text-emerald-400"
                                  : b.status === "checked_in"
                                  ? "bg-violet-500/15 text-violet-300"
                                  : "bg-amber-500/15 text-amber-300"
                              }`}
                            >
                              {b.status.replace("_", " ")}
                            </span>
                          </div>
                          <div className="text-sm font-bold text-white mt-1">
                            {b.resourceName} ({b.durationMinutes}m)
                          </div>
                          <div className="text-[11px] text-slate-400 font-mono">
                            {new Date(b.slotStart).toLocaleString("en-IN", {
                              day: "numeric",
                              month: "short",
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </div>
                        </div>
                        <div className="text-right font-mono">
                          <div className="text-xs font-bold text-emerald-400">
                            Adv: {formatPaise(b.advancePaise)}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            Est: {formatPaise(b.totalEstimatePaise)}
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                <div className="space-y-3">
                  <h2 className="text-sm font-bold text-white flex items-center gap-2">
                    <FileText className="w-4 h-4 text-violet-400" />
                    <span>Past Invoices &amp; GST Receipts ({invoicesList.length})</span>
                  </h2>
                  {invoicesList.length === 0 ? (
                    <div className="p-8 rounded-2xl bg-[#0E0E18] border border-white/[0.08] text-xs text-slate-400 text-center">
                      No invoices found for this profile yet.
                    </div>
                  ) : (
                    invoicesList.map((inv: any) => (
                      <div
                        key={inv.id}
                        className="p-4 rounded-2xl bg-[#0E0E18] border border-white/[0.08] flex items-center justify-between gap-3"
                      >
                        <div>
                          <div className="font-mono text-xs font-bold text-white">
                            {inv.invoiceNo}
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            {new Date(inv.issuedAt).toLocaleString("en-IN")} •{" "}
                            <span
                              className={
                                inv.status === "paid" ? "text-emerald-400 font-bold" : "text-amber-400 font-bold"
                              }
                            >
                              {inv.status.toUpperCase()}
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="font-mono text-sm font-bold text-amber-300">
                            {formatPaise(inv.totalPaise)}
                          </span>
                          <a
                            href={`/api/invoices/${inv.id}/pdf`}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            <Button size="sm" variant="outline" className="text-xs gap-1">
                              <FileText className="w-3.5 h-3.5 text-violet-400" />
                              <span>PDF</span>
                            </Button>
                          </a>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </main>

      {/* UPI QR Checkout Modal */}
      {qrModal && (
        <Dialog open={qrModal.open} onOpenChange={(o) => !o && setQrModal(null)}>
          <DialogContent className="bg-[#0E0E18] border border-white/10 text-white max-w-md">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-base">
                <QrCode className="w-5 h-5 text-cyan-400" />
                <span>{qrModal.title}</span>
              </DialogTitle>
            </DialogHeader>

            <div className="space-y-4 py-2 text-center">
              <p className="text-xs text-slate-400">{qrModal.subtitle}</p>
              <div className="text-3xl font-black font-mono text-amber-400">
                {formatPaise(qrModal.amountPaise)}
              </div>

              <div className="p-4 rounded-2xl bg-white inline-flex flex-col items-center shadow-2xl mx-auto">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={qrModal.upiQrDataUrl}
                  alt="Online UPI QR Code"
                  className="w-52 h-52 object-contain"
                />
                <span className="mt-2 text-[11px] font-bold text-slate-800 font-mono">
                  Scan with GPay / PhonePe / Paytm
                </span>
              </div>

              <Button
                onClick={handleConfirmMockOnlinePayment}
                disabled={confirmingPay}
                className="w-full h-11 font-bold bg-emerald-600 hover:bg-emerald-500 gap-2"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>
                  {confirmingPay
                    ? "Confirming Payment..."
                    : "Simulate Instant UPI Payment Success (Demo)"}
                </span>
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

export default function CustomerPortalPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#07070B] flex items-center justify-center text-slate-400 text-xs">
          Loading Ps07 Customer Portal...
        </div>
      }
    >
      <CustomerPortalContent />
    </Suspense>
  );
}

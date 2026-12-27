"use client";

import React, { Suspense, useEffect, useMemo, useState } from "react";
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
  ArrowLeft,
  RefreshCw,
  UtensilsCrossed,
  MapPin,
  Navigation,
  Plus,
  Minus,
  ShoppingBag,
  Building2,
} from "lucide-react";

type PortalFlow = "home" | "book" | "vip" | "food" | "history";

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
  const [activeFlow, setActiveFlow] = useState<PortalFlow>("home");

  // Booking form state
  const [selectedResourceId, setSelectedResourceId] = useState("");
  const [slotStart, setSlotStart] = useState(defaultSlotLocal);
  const [durationMinutes, setDurationMinutes] = useState(60);
  const [bookingPhone, setBookingPhone] = useState(initialPhone);
  const [bookingName, setBookingName] = useState("");
  const [bookingNotes, setBookingNotes] = useState("");
  const [bookingSubmitting, setBookingSubmitting] = useState(false);

  // Society Food Delivery state
  const [foodCategory, setFoodCategory] = useState("All");
  const [foodCart, setFoodCart] = useState<Record<string, number>>({});
  const [flatNo, setFlatNo] = useState("");
  const [societyName, setSocietyName] = useState("");
  const [areaName, setAreaName] = useState("");
  const [landmark, setLandmark] = useState("");
  const [liveLat, setLiveLat] = useState("");
  const [liveLng, setLiveLng] = useState("");
  const [detectingLoc, setDetectingLoc] = useState(false);
  const [foodNotes, setFoodNotes] = useState("");
  const [foodPayMethod, setFoodPayMethod] = useState<"upi" | "cod">("upi");
  const [foodSubmitting, setFoodSubmitting] = useState(false);

  // Payment QR Modal state (Booking Advance, VIP Purchase/Recharge, Wallet Top-Up, Food Online UPI)
  const [qrModal, setQrModal] = useState<{
    open: boolean;
    kind: "booking" | "vip_purchase" | "vip_recharge" | "wallet_topup" | "food_order";
    title: string;
    subtitle: string;
    amountPaise: number;
    upiQrDataUrl: string;
    bookingId?: string;
    invoiceId?: string;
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
          invoiceId: qrModal.invoiceId,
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
        setActiveFlow("history");
      } else if (data.kind === "food_order") {
        toast.success("Food order paid via UPI! Kitchen is preparing your order.");
        setActiveFlow("history");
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

  const handleDetectLocation = () => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      toast.error("Live GPS location is not supported in this browser; please enter your Flat & Society details.");
      return;
    }
    setDetectingLoc(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLiveLat(pos.coords.latitude.toFixed(6));
        setLiveLng(pos.coords.longitude.toFixed(6));
        toast.success("Live GPS coordinates attached for your society rider!");
        setDetectingLoc(false);
      },
      () => {
        toast.error("Location access denied. Your Flat No, Society & Area are enough for delivery.");
        setDetectingLoc(false);
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const handlePlaceSocietyFoodOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (foodCartSummary.lineItems.length === 0) {
      toast.error("Please add at least 1 item to your food bag");
      return;
    }
    const ph = (bookingPhone || phoneInput || portalData?.customer?.phone || "")
      .replace(/\D/g, "")
      .slice(-10);
    const vipCode = portalData?.membership?.vipCode || undefined;
    if (!vipCode && ph.length !== 10) {
      toast.error("Please enter a valid 10-digit mobile number");
      return;
    }
    if (!flatNo.trim() || !societyName.trim() || !areaName.trim()) {
      toast.error("Please enter your Flat No, Society Name, and Area");
      return;
    }

    setFoodSubmitting(true);
    try {
      const res = await fetch("/api/customer/food", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: ph || undefined,
          vipCode,
          customerName: bookingName || portalData?.customer?.name || "Society Resident",
          flatNo: flatNo.trim(),
          societyName: societyName.trim(),
          area: areaName.trim(),
          landmark: landmark.trim() || undefined,
          liveLat: liveLat || undefined,
          liveLng: liveLng || undefined,
          notes: foodNotes.trim() || undefined,
          paymentMethod: foodPayMethod,
          items: foodCartSummary.lineItems.map((l) => ({
            foodItemId: l.item.id,
            qty: l.qty,
          })),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Could not place food order");

      setFoodCart({});
      setFoodNotes("");

      if (foodPayMethod === "upi" && json.upiQrDataUrl) {
        setQrModal({
          open: true,
          kind: "food_order",
          title: `Pay Society Order • ${json.order.kotNo}`,
          subtitle: `Delivery to Flat ${flatNo.trim()}, ${societyName.trim()}`,
          amountPaise: json.invoice.totalPaise,
          upiQrDataUrl: json.upiQrDataUrl,
          invoiceId: json.invoice.id,
          phone: ph || undefined,
        });
      } else {
        toast.success(json.message || `Order ${json.order.kotNo} sent to Kitchen!`);
        const q = ph ? `phone=${encodeURIComponent(ph)}` : activeQuery;
        if (q) {
          setActiveQuery(q);
          await fetchPortal(q, true);
        }
        setActiveFlow("history");
      }
    } catch (err: any) {
      toast.error(err.message || "Food order failed");
    } finally {
      setFoodSubmitting(false);
    }
  };

  const resources = portalData?.resources || [];
  const availablePlans = portalData?.availablePlans || [];
  const foodEnabled = Boolean(portalData?.foodEnabled);
  const foodMenu: any[] = useMemo(() => portalData?.foodMenu || [], [portalData?.foodMenu]);
  const customer = portalData?.customer;
  const membership = portalData?.membership;
  const bookingsList = portalData?.bookings || [];
  const invoicesList = portalData?.invoices || [];
  const foodOrdersList = portalData?.foodOrders || [];

  const foodCategories = useMemo(() => {
    const s = new Set<string>(["All"]);
    foodMenu.forEach((m) => s.add(m.category));
    return Array.from(s);
  }, [foodMenu]);

  const filteredFoodMenu = useMemo(() => {
    if (foodCategory === "All") return foodMenu;
    return foodMenu.filter((m) => m.category === foodCategory);
  }, [foodMenu, foodCategory]);

  const foodCartSummary = useMemo(() => {
    let count = 0;
    let subtotalPaise = 0;
    let taxPaise = 0;
    const lineItems: Array<{ item: any; qty: number }> = [];
    for (const item of foodMenu) {
      const qty = foodCart[item.id] || 0;
      if (qty > 0) {
        count += qty;
        const sub = item.pricePaise * qty;
        const tax = Math.round((sub * item.gstRate) / 100);
        subtotalPaise += sub;
        taxPaise += tax;
        lineItems.push({ item, qty });
      }
    }
    return {
      count,
      subtotalPaise,
      taxPaise,
      totalPaise: subtotalPaise + taxPaise,
      lineItems,
    };
  }, [foodCart, foodMenu]);

  const updateFoodQty = (itemId: string, delta: number) => {
    setFoodCart((prev) => {
      const next = Math.max(0, Math.min(20, (prev[itemId] || 0) + delta));
      const copy = { ...prev };
      if (next === 0) delete copy[itemId];
      else copy[itemId] = next;
      return copy;
    });
  };

  const selectedResource = resources.find((r: any) => r.id === selectedResourceId);
  const estTotalPaise = selectedResource
    ? Math.round(selectedResource.hourlyRatePaise * (durationMinutes / 60))
    : 0;
  const estAdvancePaise = estTotalPaise ? Math.max(5000, Math.round(estTotalPaise * 0.25)) : 0;

  return (
    <div className="min-h-screen bg-[#07070B] text-slate-100 flex flex-col font-[family-name:var(--font-sans)]">
      {/* Compact Header */}
      <header className="sticky top-0 z-40 border-b border-white/[0.08] bg-[#0E0E18]/90 backdrop-blur-xl px-4 sm:px-8 py-3.5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <KhushiLogo size="md" href="/" />
          <div className="hidden sm:flex items-center gap-2 px-3 py-1 rounded-xl bg-cyan-500/10 border border-cyan-500/30 text-xs text-cyan-300 font-semibold">
            <Gamepad2 className="w-3.5 h-3.5" />
            <span>Customer Portal</span>
          </div>
        </div>

        <div className="flex items-center gap-2.5 text-xs">
          <Link href="/login">
            <Button variant="ghost" size="sm" className="text-xs text-slate-300">
              Staff / VIP Sign In &rarr;
            </Button>
          </Link>
        </div>
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto p-4 sm:p-8 space-y-6">
        {/* Compact Profile / Quick Lookup Card */}
        <GlowCard className="p-5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
            <div className="space-y-1.5 max-w-md">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-violet-500/15 border border-violet-500/30 text-violet-300 text-[11px] font-bold">
                <Sparkles className="w-3 h-3" />
                <span>Ps07 Gaming Arena • At-Home Services</span>
              </div>
              <h1 className="text-xl sm:text-2xl font-extrabold text-white tracking-tight">
                {customer ? `Welcome back, ${customer.name}` : "What would you like to do today?"}
              </h1>
              <p className="text-xs text-slate-400">
                Sign in with your VIP Unique ID or Mobile Number to sync your pass, wallet, bookings &amp; orders.
              </p>
            </div>

            <form onSubmit={(e) => handleLookup(e)} className="w-full lg:w-[390px] space-y-2.5">
              <div className="grid grid-cols-2 p-1 rounded-xl bg-white/[0.04] border border-white/10">
                <button
                  type="button"
                  onClick={() => setAuthMode("vip")}
                  className={`py-1.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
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
                  className={`py-1.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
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
                    className="font-mono uppercase text-xs h-9"
                  />
                ) : (
                  <Input
                    type="tel"
                    value={phoneInput}
                    onChange={(e) => setPhoneInput(e.target.value)}
                    placeholder="10-digit Mobile e.g. 9820012345"
                    className="font-mono text-xs h-9"
                  />
                )}
                <Button type="submit" disabled={lookupSubmitting} className="h-9 px-4 text-xs font-bold shrink-0">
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

          {customer && (
            <div className="mt-4 pt-4 border-t border-white/[0.08] grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-white/[0.03] border border-white/[0.06]">
                <div className="text-[10px] text-slate-400 uppercase font-bold">Profile</div>
                <div className="font-bold text-white mt-0.5">{customer.name} • +91 {customer.phone}</div>
              </div>
              <div className="p-3 rounded-xl bg-white/[0.03] border border-white/[0.06] flex items-center justify-between">
                <div>
                  <div className="text-[10px] text-slate-400 uppercase font-bold">Wallet Balance</div>
                  <div className="text-base font-extrabold text-cyan-300 font-mono">
                    {formatPaise(customer.walletBalancePaise || 0)}
                  </div>
                </div>
                <Wallet className="w-5 h-5 text-cyan-400 opacity-80" />
              </div>
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30">
                {membership ? (
                  <div>
                    <div className="text-[10px] text-amber-300 uppercase font-bold flex items-center gap-1">
                      <Crown className="w-3 h-3" />
                      <span>{membership.name}</span>
                    </div>
                    <div className="font-mono font-bold text-white mt-0.5 flex items-center gap-1.5">
                      {membership.verifiedByVipId ? (
                        <>
                          <span>{membership.vipCode}</span>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard?.writeText(membership.vipCode);
                              toast.success(`Copied ${membership.vipCode}`);
                            }}
                            className="text-amber-300"
                          >
                            <Copy className="w-3 h-3" />
                          </button>
                        </>
                      ) : (
                        <span className="text-amber-200 flex items-center gap-1">
                          <Lock className="w-3 h-3" /> {membership.vipCodeMasked}
                        </span>
                      )}
                      <span className="text-amber-300 ml-auto">
                        {(membership.remainingMinutes / 60).toFixed(1)}h left
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="text-slate-300">No active VIP Pass yet</div>
                )}
              </div>
            </div>
          )}
        </GlowCard>

        {loading && !portalData ? (
          <div className="py-16 flex flex-col items-center justify-center gap-3 text-slate-400 text-xs">
            <RefreshCw className="w-6 h-6 text-violet-400 animate-spin" />
            <span>Loading Ps07 Gaming Arena services...</span>
          </div>
        ) : activeFlow === "home" ? (
          /* CLEAN 4-CARD HOME MENU */
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <button
              type="button"
              onClick={() => setActiveFlow("book")}
              className="group p-7 rounded-3xl bg-gradient-to-br from-violet-600/20 via-[#0E0E18] to-cyan-600/10 border border-violet-500/40 hover:border-cyan-400 text-left flex flex-col justify-between gap-6 transition-all hover:-translate-y-0.5 shadow-xl shadow-violet-600/10"
            >
              <div className="flex items-start justify-between">
                <div className="w-13 h-13 p-3.5 rounded-2xl bg-violet-500/20 border border-violet-500/40">
                  <Calendar className="w-6 h-6 text-violet-300" />
                </div>
                <ArrowRight className="w-5 h-5 text-slate-400 group-hover:text-cyan-300 group-hover:translate-x-1 transition-all" />
              </div>
              <div>
                <h2 className="text-xl font-extrabold text-white">Book Table</h2>
                <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
                  Reserve Snooker, Pool, PS5, or Table Tennis slots from home by paying a 25% UPI advance.
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setActiveFlow("vip")}
              className="group p-7 rounded-3xl bg-gradient-to-br from-amber-500/20 via-[#0E0E18] to-orange-600/10 border border-amber-500/40 hover:border-amber-400 text-left flex flex-col justify-between gap-6 transition-all hover:-translate-y-0.5 shadow-xl shadow-amber-500/10"
            >
              <div className="flex items-start justify-between">
                <div className="w-13 h-13 p-3.5 rounded-2xl bg-amber-500/20 border border-amber-500/40">
                  <Crown className="w-6 h-6 text-amber-300" />
                </div>
                <ArrowRight className="w-5 h-5 text-slate-400 group-hover:text-amber-300 group-hover:translate-x-1 transition-all" />
              </div>
              <div>
                <h2 className="text-xl font-extrabold text-white">Recharge VIP Pass &amp; Wallet</h2>
                <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
                  Buy a new VIP Membership Pass, add extra hours onto your Unique VIP ID, or top up prepaid wallet.
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setActiveFlow("food")}
              className="group p-7 rounded-3xl bg-gradient-to-br from-emerald-500/15 via-[#0E0E18] to-cyan-500/10 border border-emerald-500/40 hover:border-emerald-400 text-left flex flex-col justify-between gap-6 transition-all hover:-translate-y-0.5 shadow-xl shadow-emerald-500/10"
            >
              <div className="flex items-start justify-between">
                <div className="w-13 h-13 p-3.5 rounded-2xl bg-emerald-500/20 border border-emerald-500/40">
                  <UtensilsCrossed className="w-6 h-6 text-emerald-300" />
                </div>
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-300">
                  {foodEnabled ? `${foodMenu.length} Items Ready` : "Cafe Paused"}
                  <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-all" />
                </span>
              </div>
              <div>
                <h2 className="text-xl font-extrabold text-white">Order Food (Society Delivery)</h2>
                <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
                  Order fresh coffee, snacks, burgers &amp; combos from home — delivered directly to nearby residential societies.
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setActiveFlow("history")}
              className="group p-7 rounded-3xl bg-gradient-to-br from-cyan-500/15 via-[#0E0E18] to-indigo-600/10 border border-cyan-500/35 hover:border-cyan-400 text-left flex flex-col justify-between gap-6 transition-all hover:-translate-y-0.5"
            >
              <div className="flex items-start justify-between">
                <div className="w-13 h-13 p-3.5 rounded-2xl bg-cyan-500/20 border border-cyan-500/35">
                  <FileText className="w-6 h-6 text-cyan-300" />
                </div>
                <ArrowRight className="w-5 h-5 text-slate-400 group-hover:text-cyan-300 group-hover:translate-x-1 transition-all" />
              </div>
              <div>
                <h2 className="text-xl font-extrabold text-white">My Bookings &amp; Invoices</h2>
                <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
                  Track your table reservations ({bookingsList.length}), home food deliveries ({foodOrdersList.length}), and download GST PDF invoices ({invoicesList.length}).
                </p>
              </div>
            </button>
          </div>
        ) : (
          /* FOCUSED SINGLE-FLOW VIEW WITH BACK BUTTON */
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setActiveFlow("home")}
                className="gap-1.5 text-xs font-bold border-white/15"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Back to Main Menu</span>
              </Button>

              <div className="flex flex-wrap gap-1.5">
                {[
                  { id: "book", label: "Book Table" },
                  { id: "vip", label: "VIP & Wallet" },
                  { id: "food", label: "Order Food" },
                  { id: "history", label: "Bookings & Invoices" },
                ].map((nav) => (
                  <button
                    key={nav.id}
                    type="button"
                    onClick={() => setActiveFlow(nav.id as PortalFlow)}
                    className={`px-3 py-1.5 rounded-xl text-[11px] font-bold transition-colors ${
                      activeFlow === nav.id
                        ? "bg-violet-600 text-white"
                        : "bg-white/[0.04] text-slate-400 hover:text-white"
                    }`}
                  >
                    {nav.label}
                  </button>
                ))}
              </div>
            </div>

            {/* FLOW 1: BOOK TABLE */}
            {activeFlow === "book" && (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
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
                      <label className="text-slate-300 font-semibold block mb-1">Duration</label>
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
                      <label className="text-slate-300 font-semibold block mb-1">Your Name</label>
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

            {/* FLOW 2: VIP PASS & WALLET */}
            {activeFlow === "vip" && (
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
                  <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/[0.08] text-xs text-slate-300">
                    <strong className="text-amber-300">Already own a VIP Pass?</strong> Sign in above with your{" "}
                    <span className="font-mono text-white">VIP Unique ID</span> to recharge hours — or enter your mobile number above to buy a new VIP Pass below.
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
                        <h3 className="text-base font-extrabold text-white mt-2.5">{plan.name}</h3>
                        <div className="text-2xl font-black font-mono text-amber-400 mt-2">
                          {formatPaise(plan.pricePaise)}
                        </div>
                        <p className="text-[11px] text-slate-400 mt-1">
                          Effective rate: {formatPaise(Math.round(plan.pricePaise / plan.includedHours))}/hr
                        </p>
                      </div>

                      <div className="pt-2">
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

                <GlowCard className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h3 className="text-sm font-bold text-white flex items-center gap-2">
                      <Wallet className="w-4 h-4 text-cyan-400" />
                      <span>Prepaid Gaming Wallet Top-Up</span>
                    </h3>
                    <p className="text-xs text-slate-400 mt-1">
                      Add instant wallet balance for frictionless walk-in checkouts.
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

            {/* FLOW 3: ORDER FOOD FOR NEARBY RESIDENTIAL SOCIETIES */}
            {activeFlow === "food" && (
              !foodEnabled ? (
                <GlowCard className="p-10 text-center space-y-2 border-amber-500/30">
                  <UtensilsCrossed className="w-10 h-10 text-amber-400 mx-auto" />
                  <h2 className="text-lg font-bold text-white">Cafe Delivery Currently Paused</h2>
                  <p className="text-xs text-slate-400 max-w-md mx-auto">
                    Online food ordering is temporarily disabled for this studio. Check back shortly!
                  </p>
                </GlowCard>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                  {/* Left 2 cols: Cafe Menu */}
                  <div className="lg:col-span-2 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="text-sm font-bold text-white flex items-center gap-2">
                        <UtensilsCrossed className="w-4 h-4 text-emerald-400" />
                        <span>1. Select Food &amp; Beverages</span>
                      </h2>
                      <div className="flex flex-wrap gap-1.5">
                        {foodCategories.map((cat) => (
                          <button
                            key={cat}
                            type="button"
                            onClick={() => setFoodCategory(cat)}
                            className={`px-3 py-1 rounded-full text-xs font-bold transition-colors ${
                              foodCategory === cat
                                ? "bg-emerald-500 text-black"
                                : "bg-white/[0.04] text-slate-300 hover:bg-white/[0.08]"
                            }`}
                          >
                            {cat}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {filteredFoodMenu.map((item) => {
                        const qty = foodCart[item.id] || 0;
                        return (
                          <div
                            key={item.id}
                            className={`p-4 rounded-2xl border flex flex-col justify-between gap-3 transition-all ${
                              qty > 0
                                ? "bg-emerald-500/10 border-emerald-500/50"
                                : "bg-[#0E0E18] border-white/[0.08]"
                            }`}
                          >
                            <div>
                              <div className="flex items-center justify-between gap-2">
                                <span
                                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                    item.isVeg
                                      ? "bg-emerald-500/15 text-emerald-300"
                                      : "bg-rose-500/15 text-rose-300"
                                  }`}
                                >
                                  {item.isVeg ? "VEG" : "NON-VEG"}
                                </span>
                                <span className="text-[10px] font-mono text-slate-400">
                                  +{item.gstRate}% GST • ~{item.prepMinutes}m
                                </span>
                              </div>
                              <h3 className="text-sm font-bold text-white mt-2">{item.name}</h3>
                              {item.description && (
                                <p className="text-[11px] text-slate-400 mt-1 line-clamp-2">
                                  {item.description}
                                </p>
                              )}
                            </div>

                            <div className="flex items-center justify-between pt-2 border-t border-white/[0.06]">
                              <span className="font-mono text-base font-extrabold text-amber-300">
                                {formatPaise(item.pricePaise)}
                              </span>
                              {qty === 0 ? (
                                <Button
                                  type="button"
                                  size="sm"
                                  onClick={() => updateFoodQty(item.id, 1)}
                                  className="h-8 px-3 bg-emerald-500 hover:bg-emerald-400 text-black font-bold text-xs gap-1"
                                >
                                  <Plus className="w-3.5 h-3.5" /> Add
                                </Button>
                              ) : (
                                <div className="flex items-center gap-1 bg-black/40 border border-emerald-500/40 rounded-lg p-0.5">
                                  <button
                                    type="button"
                                    onClick={() => updateFoodQty(item.id, -1)}
                                    className="w-7 h-7 rounded bg-white/[0.06] flex items-center justify-center text-white"
                                  >
                                    <Minus className="w-3 h-3" />
                                  </button>
                                  <span className="w-6 text-center font-mono text-xs font-bold text-emerald-300">
                                    {qty}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => updateFoodQty(item.id, 1)}
                                    className="w-7 h-7 rounded bg-emerald-500 text-black flex items-center justify-center font-bold"
                                  >
                                    <Plus className="w-3 h-3" />
                                  </button>
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Right col: Society Delivery Address & Live GPS */}
                  <GlowCard className="p-5 h-fit space-y-4 border-emerald-500/30">
                    <h2 className="text-sm font-bold text-white flex items-center gap-2">
                      <Building2 className="w-4 h-4 text-emerald-400" />
                      <span>2. Nearby Society Delivery Details</span>
                    </h2>

                    <form onSubmit={handlePlaceSocietyFoodOrder} className="space-y-3 text-xs">
                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label className="text-slate-300 font-semibold block mb-1">Your Name *</label>
                          <Input
                            value={bookingName}
                            onChange={(e) => setBookingName(e.target.value)}
                            placeholder="e.g. Rohit"
                            required
                          />
                        </div>
                        <div>
                          <label className="text-slate-300 font-semibold block mb-1">Mobile No. *</label>
                          <Input
                            type="tel"
                            value={bookingPhone}
                            onChange={(e) => setBookingPhone(e.target.value)}
                            placeholder="10-digit No."
                            required={!membership?.vipCode}
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label className="text-slate-300 font-semibold block mb-1">
                            Flat / House No. *
                          </label>
                          <Input
                            value={flatNo}
                            onChange={(e) => setFlatNo(e.target.value)}
                            placeholder="e.g. B-402, Tower 3"
                            required
                          />
                        </div>
                        <div>
                          <label className="text-slate-300 font-semibold block mb-1">
                            Area / Sector *
                          </label>
                          <Input
                            value={areaName}
                            onChange={(e) => setAreaName(e.target.value)}
                            placeholder="e.g. Sector 18"
                            required
                          />
                        </div>
                      </div>

                      <div>
                        <label className="text-slate-300 font-semibold block mb-1">
                          Residential Society / Apartment Name *
                        </label>
                        <Input
                          value={societyName}
                          onChange={(e) => setSocietyName(e.target.value)}
                          placeholder="e.g. Lotus Boulevard / Gaur City 2"
                          required
                        />
                      </div>

                      <div>
                        <label className="text-slate-300 font-semibold block mb-1">
                          Nearby Landmark / Gate (Optional)
                        </label>
                        <Input
                          value={landmark}
                          onChange={(e) => setLandmark(e.target.value)}
                          placeholder="e.g. Gate No. 2 / Near Clubhouse"
                        />
                      </div>

                      {/* Optional Live GPS Location Button */}
                      <div className="p-3 rounded-xl bg-white/[0.03] border border-white/[0.08] space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-slate-300 flex items-center gap-1.5">
                            <MapPin className="w-3.5 h-3.5 text-cyan-400" />
                            <span>Live Location Pin (Optional)</span>
                          </span>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={detectingLoc}
                            onClick={handleDetectLocation}
                            className="h-7 text-[11px] border-cyan-500/35 text-cyan-300 gap-1"
                          >
                            <Navigation className="w-3 h-3" />
                            <span>{detectingLoc ? "Detecting..." : "Detect Live GPS"}</span>
                          </Button>
                        </div>
                        {liveLat && liveLng ? (
                          <div className="text-[10px] font-mono text-emerald-300 flex items-center justify-between">
                            <span>Pinned: {liveLat}, {liveLng}</span>
                            <button
                              type="button"
                              onClick={() => {
                                setLiveLat("");
                                setLiveLng("");
                              }}
                              className="text-rose-400 underline"
                            >
                              Clear
                            </button>
                          </div>
                        ) : (
                          <p className="text-[10px] text-slate-500">
                            Tap &quot;Detect Live GPS&quot; if you want to share your exact pin with the delivery rider.
                          </p>
                        )}
                      </div>

                      <div>
                        <label className="text-slate-300 font-semibold block mb-1">
                          Cooking / Delivery Instructions
                        </label>
                        <Input
                          value={foodNotes}
                          onChange={(e) => setFoodNotes(e.target.value)}
                          placeholder="e.g. Ring bell twice / less ice"
                        />
                      </div>

                      {/* Payment Choice */}
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setFoodPayMethod("upi")}
                          className={`py-2 px-2 rounded-xl text-[11px] font-bold border ${
                            foodPayMethod === "upi"
                              ? "bg-emerald-500/20 border-emerald-400 text-emerald-300"
                              : "bg-white/[0.03] border-white/10 text-slate-400"
                          }`}
                        >
                          Pay Now (UPI QR)
                        </button>
                        <button
                          type="button"
                          onClick={() => setFoodPayMethod("cod")}
                          className={`py-2 px-2 rounded-xl text-[11px] font-bold border ${
                            foodPayMethod === "cod"
                              ? "bg-amber-500/20 border-amber-400 text-amber-300"
                              : "bg-white/[0.03] border-white/10 text-slate-400"
                          }`}
                        >
                          Pay on Delivery
                        </button>
                      </div>

                      <div className="p-3.5 rounded-xl bg-black/40 border border-white/[0.06] space-y-1 font-mono">
                        <div className="flex justify-between text-slate-400">
                          <span>Items ({foodCartSummary.count})</span>
                          <span>{formatPaise(foodCartSummary.subtotalPaise)}</span>
                        </div>
                        <div className="flex justify-between text-slate-400">
                          <span>Individual Item GST</span>
                          <span>{formatPaise(foodCartSummary.taxPaise)}</span>
                        </div>
                        <div className="flex justify-between text-sm font-bold text-white pt-1 border-t border-white/[0.08]">
                          <span>Delivery Total</span>
                          <span className="text-emerald-300">{formatPaise(foodCartSummary.totalPaise)}</span>
                        </div>
                      </div>

                      <Button
                        type="submit"
                        disabled={foodSubmitting || foodCartSummary.count === 0}
                        className="w-full h-11 font-bold gap-2 bg-gradient-to-r from-emerald-600 to-cyan-600"
                      >
                        <ShoppingBag className="w-4 h-4" />
                        <span>
                          {foodSubmitting
                            ? "Sending to Kitchen..."
                            : foodPayMethod === "upi"
                            ? `Order & Pay ${formatPaise(foodCartSummary.totalPaise)}`
                            : `Place Society Order (${formatPaise(foodCartSummary.totalPaise)})`}
                        </span>
                      </Button>
                    </form>
                  </GlowCard>
                </div>
              )
            )}

            {/* FLOW 4: MY BOOKINGS, FOOD DELIVERIES & INVOICES */}
            {activeFlow === "history" && (
              <div className="space-y-6">
                {/* Active Home / Society Food Orders */}
                <div className="space-y-3">
                  <h2 className="text-sm font-bold text-white flex items-center gap-2">
                    <UtensilsCrossed className="w-4 h-4 text-emerald-400" />
                    <span>My Society Food Delivery Orders ({foodOrdersList.length})</span>
                  </h2>
                  {foodOrdersList.length === 0 ? (
                    <div className="p-6 rounded-2xl bg-[#0E0E18] border border-white/[0.08] text-xs text-slate-400 text-center">
                      No society delivery food orders yet. Click <strong>Order Food</strong> to order snacks &amp; drinks!
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {foodOrdersList.map((ord: any) => (
                        <div
                          key={ord.id}
                          className="p-4 rounded-2xl bg-[#0E0E18] border border-white/[0.08] space-y-2"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-mono text-xs font-bold text-amber-300">{ord.kotNo}</span>
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-emerald-500/15 text-emerald-300">
                              {ord.status}
                            </span>
                          </div>
                          <div className="text-xs text-slate-200 font-medium">
                            {(ord.items || []).map((i: any) => `${i.qty}x ${i.itemName}`).join(", ")}
                          </div>
                          {ord.deliveryAddressText && (
                            <div className="text-[11px] text-cyan-300">
                              Delivery: {ord.deliveryAddressText}
                            </div>
                          )}
                          <div className="flex justify-between text-[11px] font-mono text-slate-400 pt-1 border-t border-white/[0.06]">
                            <span>{new Date(ord.createdAt).toLocaleString("en-IN")}</span>
                            <span className="text-white font-bold">{formatPaise(ord.totalPaise)}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <div className="space-y-3">
                    <h2 className="text-sm font-bold text-white flex items-center gap-2">
                      <Clock className="w-4 h-4 text-cyan-400" />
                      <span>My Table Bookings ({bookingsList.length})</span>
                    </h2>
                    {bookingsList.length === 0 ? (
                      <div className="p-8 rounded-2xl bg-[#0E0E18] border border-white/[0.08] text-xs text-slate-400 text-center">
                        No table bookings loaded yet.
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
              </div>
            )}
          </div>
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

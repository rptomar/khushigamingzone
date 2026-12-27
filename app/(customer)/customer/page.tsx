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
  Wallet,
  CheckCircle2,
  Copy,
  FileText,
  Gamepad2,
  Clock,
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
  Flame,
  Truck,
  UserCheck,
  ChefHat,
} from "lucide-react";

type PortalFlow = "home" | "book" | "vip" | "food" | "history";
type BookStep = "table" | "details";
type FoodStep = "menu" | "checkout" | "track";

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
  const studioSlug = (searchParams.get("studio") || searchParams.get("tenant") || "").trim();
  const initialVip = searchParams.get("vipCode") || "";
  const initialPhone = searchParams.get("phone") || "";

  // Player identification state (asked only AFTER picking a panel/flow)
  const [identified, setIdentified] = useState<boolean>(Boolean(initialVip || initialPhone));
  const [authMode, setAuthMode] = useState<"vip" | "phone">(
    initialVip ? "vip" : initialPhone ? "phone" : "phone"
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

  // Flow & per-flow step state (completely separated, zero multi-panel tabs!)
  const [activeFlow, setActiveFlow] = useState<PortalFlow>("home");
  const [bookStep, setBookStep] = useState<BookStep>("table");
  const [foodStep, setFoodStep] = useState<FoodStep>("menu");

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
  const [trackedFoodOrderId, setTrackedFoodOrderId] = useState<string | null>(null);
  const [lastPlacedOrderFallback, setLastPlacedOrderFallback] = useState<any | null>(null);

  // Wallet top-up
  const [topupRupees, setTopupRupees] = useState(500);

  // UPI QR Modal
  const [qrModal, setQrModal] = useState<{
    open: boolean;
    kind: "booking" | "vip_purchase" | "vip_recharge" | "wallet_topup" | "food_order";
    title: string;
    subtitle: string;
    amountPaise: number;
    upiQrDataUrl: string;
    bookingId?: string;
    invoiceId?: string;
    foodOrderId?: string;
    planId?: string;
    vipCode?: string;
    phone?: string;
    customerName?: string;
    topupRupees?: number;
  } | null>(null);
  const [confirmingPay, setConfirmingPay] = useState(false);

  const fetchPortal = async (queryStr: string, silent = false) => {
    if (!silent) setLoading(true);
    try {
      const qs = new URLSearchParams(queryStr);
      if (studioSlug && !qs.has("studio")) qs.set("studio", studioSlug);
      const qsStr = qs.toString();
      const url = qsStr ? `/api/customer?${qsStr}` : "/api/customer";
      const res = await fetch(url, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) {
        if (queryStr) toast.error(data.error || "Account not found");
        return false;
      }
      setPortalData(data);
      if (data.customer?.phone) {
        setBookingPhone(data.customer.phone);
        setPhoneInput(data.customer.phone);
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
  }, [activeQuery]);

  // Auto-poll live food delivery status every 4 seconds when tracking an order
  useEffect(() => {
    if (activeFlow !== "food" || foodStep !== "track" || !activeQuery) return;
    const id = setInterval(() => {
      fetchPortal(activeQuery, true);
    }, 4000);
    return () => clearInterval(id);
  }, [activeFlow, foodStep, activeQuery]);

  const openFlow = (flow: PortalFlow) => {
    setActiveFlow(flow);
    if (flow === "book") setBookStep("table");
    if (flow === "food") setFoodStep("menu");
  };

  const handleIdentifySubmit = async (
    e?: React.FormEvent,
    overrideVip?: string,
    overridePhone?: string
  ) => {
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
      setBookingPhone(ph);
    }

    setLookupSubmitting(true);
    const ok = await fetchPortal(nextQuery, true);
    if (ok) {
      setActiveQuery(nextQuery);
      setIdentified(true);
      toast.success("Welcome! Continue with your request.");
    }
    setLookupSubmitting(false);
  };

  const handleSwitchAccount = () => {
    setIdentified(false);
    setActiveQuery("");
    setVipInput("");
    setPhoneInput("");
    setBookingPhone("");
    setBookingName("");
    setTrackedFoodOrderId(null);
    setLastPlacedOrderFallback(null);
  };

  const handleCreateBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    const ph = (bookingPhone || phoneInput).replace(/\D/g, "").slice(-10);
    if (ph.length !== 10) {
      toast.error("Please enter a valid 10-digit mobile number");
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
          studio: studioSlug || portalData?.tenant?.slug || undefined,
          tenantId: portalData?.tenant?.id || undefined,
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
      toast.error("Sign in with your VIP Unique ID to recharge an existing VIP Pass.");
      return;
    }
    if ((action === "purchase" || action === "wallet_topup") && ph.length !== 10) {
      toast.error("Please identify with your 10-digit mobile number first.");
      return;
    }

    try {
      const res = await fetch("/api/customer/vip", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          studio: studioSlug || portalData?.tenant?.slug || undefined,
          tenantId: portalData?.tenant?.id || undefined,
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
        subtitle: `Scan with any UPI app to complete (${data.orderRef})`,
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
          studio: studioSlug || portalData?.tenant?.slug || undefined,
          tenantId: portalData?.tenant?.id || undefined,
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
        toast.success(`Table Confirmed! Booking Code: ${data.booking.bookingCode}`);
        setActiveFlow("history");
      } else if (data.kind === "food_order") {
        toast.success("UPI Payment Confirmed! Tracking your live food delivery.");
        if (qrModal.foodOrderId) setTrackedFoodOrderId(qrModal.foodOrderId);
        setActiveFlow("food");
        setFoodStep("track");
      } else if (data.kind === "vip_purchase" || data.kind === "vip_recharge") {
        const issuedCode = data.vipCode;
        setVipInput(issuedCode);
        setAuthMode("vip");
        setIdentified(true);
        const q = `vipCode=${encodeURIComponent(issuedCode)}`;
        setActiveQuery(q);
        await fetchPortal(q, true);
        toast.success(`VIP Pass Active! Unique ID: ${issuedCode}`, { duration: 7000 });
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
        setIdentified(true);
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
      toast.error("Live GPS is not supported here; your Flat & Society details are enough.");
      return;
    }
    setDetectingLoc(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLiveLat(pos.coords.latitude.toFixed(6));
        setLiveLng(pos.coords.longitude.toFixed(6));
        toast.success("Live GPS coordinates attached!");
        setDetectingLoc(false);
      },
      () => {
        toast.error("Location denied — please fill Flat No., Society & Area.");
        setDetectingLoc(false);
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const handlePlaceSocietyFoodOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (foodCartSummary.lineItems.length === 0) {
      toast.error("Please select at least 1 food item first");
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
      toast.error("Please enter Flat No., Society Name, and Area");
      return;
    }

    setFoodSubmitting(true);
    try {
      const res = await fetch("/api/customer/food", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          studio: studioSlug || portalData?.tenant?.slug || undefined,
          tenantId: portalData?.tenant?.id || undefined,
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
      setTrackedFoodOrderId(json.order.id);
      setLastPlacedOrderFallback(json.order);

      const syncQ = vipCode
        ? `vipCode=${encodeURIComponent(vipCode)}`
        : `phone=${encodeURIComponent(ph)}`;
      setActiveQuery(syncQ);
      setIdentified(true);

      if (foodPayMethod === "upi" && json.upiQrDataUrl) {
        setQrModal({
          open: true,
          kind: "food_order",
          title: `Pay Food Order • ${json.order.kotNo}`,
          subtitle: `Delivery to Flat ${flatNo.trim()}, ${societyName.trim()}`,
          amountPaise: json.invoice.totalPaise,
          upiQrDataUrl: json.upiQrDataUrl,
          invoiceId: json.invoice.id,
          foodOrderId: json.order.id,
          phone: ph || undefined,
        });
      } else {
        toast.success(json.message || `Order ${json.order.kotNo} sent to Kitchen!`);
        await fetchPortal(syncQ, true);
        setFoodStep("track");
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
  const foodOrdersList = useMemo(() => portalData?.foodOrders || [], [portalData?.foodOrders]);

  const trackedOrder = useMemo(() => {
    if (trackedFoodOrderId) {
      const liveMatch = foodOrdersList.find((o: any) => o.id === trackedFoodOrderId);
      if (liveMatch) return liveMatch;
    }
    return lastPlacedOrderFallback || foodOrdersList[0] || null;
  }, [trackedFoodOrderId, foodOrdersList, lastPlacedOrderFallback]);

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

  // Reusable Clean In-Flow Identification Gate (shown only AFTER entering Book, VIP, or History)
  const renderIdentificationGate = (heading: string, subtitle: string) => (
    <GlowCard className="p-5 sm:p-6 max-w-md mx-auto space-y-4">
      <div className="text-center space-y-1">
        <h2 className="text-lg sm:text-xl font-extrabold text-white">{heading}</h2>
        <p className="text-xs text-slate-400">{subtitle}</p>
      </div>

      <form onSubmit={(e) => handleIdentifySubmit(e)} className="space-y-3">
        <div className="grid grid-cols-2 p-1 rounded-xl bg-white/[0.04] border border-white/10">
          <button
            type="button"
            onClick={() => setAuthMode("phone")}
            className={`py-2.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
              authMode === "phone"
                ? "bg-violet-600 text-white shadow"
                : "text-slate-400 hover:text-white"
            }`}
          >
            <Phone className="w-3.5 h-3.5" />
            <span>Mobile Number</span>
          </button>
          <button
            type="button"
            onClick={() => setAuthMode("vip")}
            className={`py-2.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
              authMode === "vip"
                ? "bg-amber-500 text-black shadow"
                : "text-slate-400 hover:text-white"
            }`}
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>VIP Unique ID</span>
          </button>
        </div>

        {authMode === "phone" ? (
          <Input
            type="tel"
            inputMode="numeric"
            value={phoneInput}
            onChange={(e) => setPhoneInput(e.target.value)}
            placeholder="Enter 10-digit Mobile (e.g. 9820012345)"
            className="font-mono text-sm h-12 text-center"
            autoFocus
            required
          />
        ) : (
          <Input
            value={vipInput}
            onChange={(e) => setVipInput(e.target.value.toUpperCase())}
            placeholder="Enter VIP ID (e.g. PS07-VIP-1001)"
            className="font-mono uppercase text-sm h-12 text-center"
            autoFocus
            required
          />
        )}

        <Button
          type="submit"
          disabled={lookupSubmitting}
          className="w-full h-12 text-sm font-bold gap-2 bg-gradient-to-r from-violet-600 to-cyan-600"
        >
          <span>{lookupSubmitting ? "Checking..." : "Continue →"}</span>
        </Button>

        <div className="flex flex-wrap items-center justify-center gap-2 pt-1 text-[11px] text-slate-400">
          <span>Quick Demo:</span>
          <button
            type="button"
            onClick={() => {
              setAuthMode("vip");
              setVipInput("PS07-VIP-1001");
              handleIdentifySubmit(undefined, "PS07-VIP-1001", undefined);
            }}
            className="px-2.5 py-1 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-300 font-mono"
          >
            PS07-VIP-1001
          </button>
          <button
            type="button"
            onClick={() => {
              setAuthMode("phone");
              setPhoneInput("9820012345");
              handleIdentifySubmit(undefined, undefined, "9820012345");
            }}
            className="px-2.5 py-1 rounded-lg bg-white/[0.05] border border-white/10 text-slate-300 font-mono"
          >
            +91 9820012345
          </button>
        </div>
      </form>
    </GlowCard>
  );

  return (
    <div className="min-h-screen bg-[#07070B] text-slate-100 flex flex-col font-[family-name:var(--font-sans)]">
      {/* Minimal Phone-Friendly Header */}
      <header className="sticky top-0 z-40 border-b border-white/[0.08] bg-[#0E0E18]/90 backdrop-blur-xl px-4 sm:px-6 h-14 flex items-center justify-between gap-2">
        <KhushiLogo
          size="sm"
          href={studioSlug ? `/customer?studio=${encodeURIComponent(studioSlug)}` : "/customer"}
          name={portalData?.tenant?.name}
          logoUrl={portalData?.tenant?.logoUrl}
          brandColor={portalData?.tenant?.brandColor}
        />

        <div className="flex items-center gap-2">
          {identified && (
            <button
              type="button"
              onClick={handleSwitchAccount}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/[0.06] border border-white/10 text-[11px] font-medium text-slate-200 hover:bg-white/[0.1]"
              title="Switch Mobile Number / VIP ID"
            >
              <UserCheck className="w-3.5 h-3.5 text-emerald-400" />
              <span className="max-w-[90px] sm:max-w-none truncate">
                {membership?.vipCode || customer?.name || `+91 ${phoneInput}`}
              </span>
              <span className="text-slate-400 text-[10px]">(Switch)</span>
            </button>
          )}
          <Link href="/login">
            <Button variant="ghost" size="sm" className="text-xs px-2.5 text-slate-300">
              Staff Login
            </Button>
          </Link>
        </div>
      </header>

      <main className="flex-1 max-w-3xl w-full mx-auto px-4 py-6 sm:py-8 space-y-6">
        {loading && !portalData ? (
          <div className="py-20 flex flex-col items-center justify-center gap-3 text-slate-400 text-xs">
            <RefreshCw className="w-6 h-6 text-violet-400 animate-spin" />
            <span>Loading gaming studio...</span>
          </div>
        ) : activeFlow === "home" ? (
          /* HOME VIEW: NO UPPER CARD — CLEAN 4-CARD MENU FOR MOBILE & DESKTOP */
          <div className="space-y-6">
            <div className="text-center space-y-1.5 pt-2">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-cyan-500/10 border border-cyan-500/30 text-cyan-300 text-[11px] font-semibold">
                <Gamepad2 className="w-3.5 h-3.5" />
                <span>{portalData?.tenant?.name || "Gaming Studio"}</span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
                What would you like to do?
              </h1>
              <p className="text-xs text-slate-400">
                Tap an option below to start — one simple step at a time.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <button
                type="button"
                onClick={() => openFlow("book")}
                className="group p-6 rounded-3xl bg-gradient-to-br from-violet-600/20 via-[#0E0E18] to-cyan-600/10 border border-violet-500/40 hover:border-cyan-400 text-left flex flex-col justify-between gap-5 transition-all active:scale-[0.98]"
              >
                <div className="flex items-start justify-between">
                  <div className="p-3 rounded-2xl bg-violet-500/20 border border-violet-500/40">
                    <Calendar className="w-6 h-6 text-violet-300" />
                  </div>
                  <ArrowRight className="w-5 h-5 text-slate-400 group-hover:text-cyan-300" />
                </div>
                <div>
                  <h2 className="text-lg font-extrabold text-white">Book Table</h2>
                  <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                    Reserve Snooker, Pool, PS5 or Table Tennis from home with 25% advance UPI.
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => openFlow("vip")}
                className="group p-6 rounded-3xl bg-gradient-to-br from-amber-500/20 via-[#0E0E18] to-orange-600/10 border border-amber-500/40 hover:border-amber-400 text-left flex flex-col justify-between gap-5 transition-all active:scale-[0.98]"
              >
                <div className="flex items-start justify-between">
                  <div className="p-3 rounded-2xl bg-amber-500/20 border border-amber-500/40">
                    <Crown className="w-6 h-6 text-amber-300" />
                  </div>
                  <ArrowRight className="w-5 h-5 text-slate-400 group-hover:text-amber-300" />
                </div>
                <div>
                  <h2 className="text-lg font-extrabold text-white">Recharge VIP Pass &amp; Wallet</h2>
                  <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                    Buy VIP Pass, recharge hours on your Unique ID, or add wallet balance.
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => openFlow("food")}
                className="group p-6 rounded-3xl bg-gradient-to-br from-emerald-500/15 via-[#0E0E18] to-cyan-500/10 border border-emerald-500/40 hover:border-emerald-400 text-left flex flex-col justify-between gap-5 transition-all active:scale-[0.98]"
              >
                <div className="flex items-start justify-between">
                  <div className="p-3 rounded-2xl bg-emerald-500/20 border border-emerald-500/40">
                    <UtensilsCrossed className="w-6 h-6 text-emerald-300" />
                  </div>
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-300">
                    {foodEnabled ? `${foodMenu.length} Items` : "Paused"}
                    <ArrowRight className="w-4 h-4" />
                  </span>
                </div>
                <div>
                  <h2 className="text-lg font-extrabold text-white">Order Food</h2>
                  <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                    Order snacks, coffee &amp; combos delivered straight to your nearby society flat.
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => openFlow("history")}
                className="group p-6 rounded-3xl bg-gradient-to-br from-cyan-500/15 via-[#0E0E18] to-indigo-600/10 border border-cyan-500/35 hover:border-cyan-400 text-left flex flex-col justify-between gap-5 transition-all active:scale-[0.98]"
              >
                <div className="flex items-start justify-between">
                  <div className="p-3 rounded-2xl bg-cyan-500/20 border border-cyan-500/35">
                    <FileText className="w-6 h-6 text-cyan-300" />
                  </div>
                  <ArrowRight className="w-5 h-5 text-slate-400 group-hover:text-cyan-300" />
                </div>
                <div>
                  <h2 className="text-lg font-extrabold text-white">My Bookings &amp; Invoices</h2>
                  <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                    Check table bookings, track society food delivery &amp; download GST PDF receipts.
                  </p>
                </div>
              </button>
            </div>
          </div>
        ) : (
          /* DEDICATED SINGLE FLOW CONTAINER (NO MULTI-PANEL TABS) */
          <div className="space-y-5">
            {/* Simple Back Bar */}
            <div className="flex items-center justify-between gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  if (activeFlow === "food" && foodStep === "checkout") {
                    setFoodStep("menu");
                  } else if (activeFlow === "book" && bookStep === "details") {
                    setBookStep("table");
                  } else {
                    setActiveFlow("home");
                  }
                }}
                className="gap-1.5 text-xs font-bold border-white/15 h-9"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>
                  {activeFlow === "food" && foodStep === "checkout"
                    ? "Back to Menu"
                    : activeFlow === "book" && bookStep === "details"
                    ? "Change Table"
                    : "Home"}
                </span>
              </Button>

              <span className="text-xs font-mono text-slate-400">
                {activeFlow === "book" &&
                  (!identified ? "Step 1 of 3 • Sign In" : bookStep === "table" ? "Step 2 of 3 • Pick Table" : "Step 3 of 3 • Reserve")}
                {activeFlow === "vip" &&
                  (!identified ? "Step 1 of 2 • Sign In" : "Step 2 of 2 • VIP & Wallet")}
                {activeFlow === "food" &&
                  (foodStep === "menu"
                    ? "Step 1 of 3 • Choose Items"
                    : foodStep === "checkout"
                    ? "Step 2 of 3 • Society Address"
                    : "Step 3 of 3 • Track Order")}
                {activeFlow === "history" &&
                  (!identified ? "Step 1 of 2 • Sign In" : "Your Activity & Receipts")}
              </span>
            </div>

            {/* ================= FLOW 1: BOOK TABLE ================= */}
            {activeFlow === "book" && (
              !identified ? (
                renderIdentificationGate(
                  "Book a Table From Home",
                  "First, enter your Mobile Number or VIP Unique ID so reception can reserve your slot."
                )
              ) : bookStep === "table" ? (
                <div className="space-y-4">
                  <div>
                    <h2 className="text-lg font-extrabold text-white">Choose Your Table / Console</h2>
                    <p className="text-xs text-slate-400">Tap any available station to pick your slot time.</p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {resources.map((r: any) => {
                      const isMaint = r.status === "maintenance";
                      const isSel = selectedResourceId === r.id;
                      return (
                        <button
                          key={r.id}
                          type="button"
                          disabled={isMaint}
                          onClick={() => {
                            setSelectedResourceId(r.id);
                            setBookStep("details");
                          }}
                          className={`p-4 rounded-2xl border text-left transition-all active:scale-[0.98] ${
                            isMaint
                              ? "opacity-45 bg-white/[0.02] border-white/[0.05] cursor-not-allowed"
                              : isSel
                              ? "bg-violet-600/20 border-violet-500"
                              : "bg-[#0E0E18] border-white/[0.08] hover:border-violet-400"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 mb-2">
                            <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-white/[0.06] text-slate-300 font-bold">
                              {r.typeCode.replace("_", " ")}
                            </span>
                            <StatusPill status={r.status} />
                          </div>
                          <div className="text-base font-extrabold text-white">{r.name}</div>
                          <div className="flex items-center justify-between mt-2">
                            <span className="text-sm font-mono font-bold text-amber-400">
                              {formatPaise(r.hourlyRatePaise)}
                              <span className="text-xs text-slate-400 font-normal"> / hr</span>
                            </span>
                            {!isMaint && (
                              <span className="text-xs text-cyan-300 font-bold">Select →</span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <GlowCard className="p-5 sm:p-6 max-w-lg mx-auto space-y-4">
                  <div className="p-3 rounded-xl bg-violet-500/10 border border-violet-500/30 flex items-center justify-between">
                    <div>
                      <div className="text-[10px] uppercase font-bold text-violet-300">Selected Station</div>
                      <div className="text-base font-extrabold text-white">{selectedResource?.name}</div>
                    </div>
                    <div className="text-right font-mono text-sm font-bold text-amber-300">
                      {formatPaise(selectedResource?.hourlyRatePaise || 0)}/hr
                    </div>
                  </div>

                  <form onSubmit={handleCreateBooking} className="space-y-4 text-xs">
                    <div>
                      <label className="text-slate-300 font-semibold block mb-1">
                        Arrival Date &amp; Time
                      </label>
                      <Input
                        type="datetime-local"
                        value={slotStart}
                        onChange={(e) => setSlotStart(e.target.value)}
                        className="h-11"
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
                            className={`py-2.5 rounded-xl font-mono font-bold border ${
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

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="text-slate-300 font-semibold block mb-1">Mobile Number</label>
                        <Input
                          type="tel"
                          value={bookingPhone}
                          onChange={(e) => setBookingPhone(e.target.value)}
                          placeholder="10-digit Mobile"
                          className="h-11 font-mono"
                          required
                        />
                      </div>
                      <div>
                        <label className="text-slate-300 font-semibold block mb-1">Your Name</label>
                        <Input
                          value={bookingName}
                          onChange={(e) => setBookingName(e.target.value)}
                          placeholder="e.g. Aarav"
                          className="h-11"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="text-slate-300 font-semibold block mb-1">Note (Optional)</label>
                      <Input
                        value={bookingNotes}
                        onChange={(e) => setBookingNotes(e.target.value)}
                        placeholder="e.g. Need 2 cues / FIFA controllers"
                        className="h-11"
                      />
                    </div>

                    <div className="p-3.5 rounded-xl bg-black/40 border border-white/[0.06] space-y-1.5">
                      <div className="flex justify-between text-slate-400">
                        <span>Estimated Play ({durationMinutes}m)</span>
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
                      className="w-full h-12 font-bold text-sm gap-2 bg-gradient-to-r from-violet-600 to-cyan-600"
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
              )
            )}

            {/* ================= FLOW 2: VIP PASS & WALLET ================= */}
            {activeFlow === "vip" && (
              !identified ? (
                renderIdentificationGate(
                  "VIP Pass & Wallet Recharge",
                  "Enter your VIP Unique ID to recharge hours, or enter your Mobile Number to buy a new pass / top up wallet."
                )
              ) : (
                <div className="space-y-5">
                  {membership?.verifiedByVipId ? (
                    <GlowCard className="p-5 border-amber-500/40 bg-amber-950/10 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="text-[11px] font-bold uppercase text-amber-400">
                            Active VIP Pass ({membership.vipCode})
                          </span>
                          <h3 className="text-lg font-extrabold text-white mt-0.5">
                            {membership.name}
                          </h3>
                        </div>
                        <div className="text-right font-mono">
                          <div className="text-xl font-black text-amber-300">
                            {(membership.remainingMinutes / 60).toFixed(1)} hrs
                          </div>
                          <div className="text-[10px] text-slate-400">remaining</div>
                        </div>
                      </div>
                    </GlowCard>
                  ) : null}

                  <div className="space-y-3">
                    <h2 className="text-base font-extrabold text-white">
                      {membership?.verifiedByVipId ? "Recharge Hours on Your VIP Pass" : "Choose a VIP Pass Pack"}
                    </h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      {availablePlans.map((plan: any) => (
                        <div
                          key={plan.id}
                          className="p-5 rounded-2xl bg-[#0E0E18] border border-white/[0.08] flex flex-col justify-between gap-4"
                        >
                          <div>
                            <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-amber-500/15 text-amber-300">
                              {plan.includedHours} Hours • {plan.validityDays} Days
                            </span>
                            <h3 className="text-base font-extrabold text-white mt-2">{plan.name}</h3>
                            <div className="text-2xl font-black font-mono text-amber-400 mt-1">
                              {formatPaise(plan.pricePaise)}
                            </div>
                          </div>
                          {membership?.verifiedByVipId ? (
                            <Button
                              onClick={() => handleStartVipOrWalletOrder("recharge", plan.id)}
                              className="w-full h-11 text-xs font-bold bg-amber-500 hover:bg-amber-400 text-black"
                            >
                              Recharge +{plan.includedHours}h on {membership.vipCode}
                            </Button>
                          ) : (
                            <Button
                              onClick={() => handleStartVipOrWalletOrder("purchase", plan.id)}
                              className="w-full h-11 text-xs font-bold bg-violet-600 hover:bg-violet-500"
                            >
                              Buy VIP Pass ({formatPaise(plan.pricePaise)})
                            </Button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Wallet Top-Up Card */}
                  <GlowCard className="p-5 space-y-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <h3 className="text-sm font-bold text-white flex items-center gap-2">
                          <Wallet className="w-4 h-4 text-cyan-400" />
                          <span>Prepaid Gaming Wallet</span>
                        </h3>
                        <p className="text-xs text-slate-400 mt-0.5">
                          Current balance:{" "}
                          <strong className="text-cyan-300 font-mono">
                            {formatPaise(customer?.walletBalancePaise || 0)}
                          </strong>
                        </p>
                      </div>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {[500, 1000, 2000].map((amt) => (
                        <button
                          key={amt}
                          type="button"
                          onClick={() => setTopupRupees(amt)}
                          className={`py-2.5 rounded-xl text-xs font-mono font-bold border ${
                            topupRupees === amt
                              ? "bg-cyan-500/20 border-cyan-400 text-cyan-300"
                              : "bg-white/[0.03] border-white/10 text-slate-300"
                          }`}
                        >
                          ₹{amt}
                        </button>
                      ))}
                    </div>
                    <Button
                      onClick={() => handleStartVipOrWalletOrder("wallet_topup")}
                      className="w-full h-11 text-xs font-bold bg-cyan-600 hover:bg-cyan-500 gap-1.5"
                    >
                      <QrCode className="w-4 h-4" />
                      <span>Add ₹{topupRupees} to Wallet via UPI</span>
                    </Button>
                  </GlowCard>
                </div>
              )
            )}

            {/* ================= FLOW 3: ORDER FOOD (STEP 1: MENU -> STEP 2: CHECKOUT/ADDRESS -> STEP 3: TRACK) ================= */}
            {activeFlow === "food" && (
              !foodEnabled ? (
                <GlowCard className="p-10 text-center space-y-2 border-amber-500/30">
                  <UtensilsCrossed className="w-10 h-10 text-amber-400 mx-auto" />
                  <h2 className="text-lg font-bold text-white">Cafe Delivery Currently Paused</h2>
                  <p className="text-xs text-slate-400 max-w-md mx-auto">
                    Food ordering is temporarily disabled for this studio.
                  </p>
                </GlowCard>
              ) : foodStep === "menu" ? (
                <div className="space-y-4 pb-24">
                  <div>
                    <h2 className="text-lg font-extrabold text-white">Step 1: Select Food Items</h2>
                    <p className="text-xs text-slate-400">Add cafe items below, then tap Proceed to enter your society delivery address.</p>
                  </div>

                  {/* Category Chips */}
                  <div className="flex gap-2 overflow-x-auto pb-1">
                    {foodCategories.map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setFoodCategory(cat)}
                        className={`px-4 py-2 rounded-full text-xs font-bold whitespace-nowrap transition-colors ${
                          foodCategory === cat
                            ? "bg-emerald-500 text-black"
                            : "bg-white/[0.05] text-slate-300"
                        }`}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>

                  {/* Mobile-First Menu Items */}
                  <div className="space-y-3">
                    {filteredFoodMenu.map((item) => {
                      const qty = foodCart[item.id] || 0;
                      return (
                        <div
                          key={item.id}
                          className={`p-4 rounded-2xl border flex items-center justify-between gap-3 transition-all ${
                            qty > 0
                              ? "bg-emerald-500/10 border-emerald-500/50"
                              : "bg-[#0E0E18] border-white/[0.08]"
                          }`}
                        >
                          <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-xl overflow-hidden bg-white/[0.04] border border-white/[0.08] flex items-center justify-center shrink-0">
                            {item.imageUrl ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={item.imageUrl}
                                alt={item.name}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <UtensilsCrossed className="w-6 h-6 text-emerald-400/60" />
                            )}
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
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
                            <h3 className="text-sm sm:text-base font-bold text-white mt-1.5">
                              {item.name}
                            </h3>
                            {item.description && (
                              <p className="text-[11px] text-slate-400 mt-0.5 line-clamp-2">
                                {item.description}
                              </p>
                            )}
                            <div className="font-mono text-sm font-extrabold text-amber-300 mt-1.5">
                              {formatPaise(item.pricePaise)}
                            </div>
                          </div>

                          <div className="shrink-0">
                            {qty === 0 ? (
                              <Button
                                type="button"
                                size="sm"
                                onClick={() => updateFoodQty(item.id, 1)}
                                className="h-10 px-4 bg-emerald-500 hover:bg-emerald-400 text-black font-bold text-xs gap-1 rounded-xl"
                              >
                                <Plus className="w-3.5 h-3.5" /> Add
                              </Button>
                            ) : (
                              <div className="flex items-center gap-1 bg-black/50 border border-emerald-500/40 rounded-xl p-1">
                                <button
                                  type="button"
                                  onClick={() => updateFoodQty(item.id, -1)}
                                  className="w-8 h-8 rounded-lg bg-white/[0.06] flex items-center justify-center text-white"
                                >
                                  <Minus className="w-3.5 h-3.5" />
                                </button>
                                <span className="w-6 text-center font-mono text-sm font-bold text-emerald-300">
                                  {qty}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => updateFoodQty(item.id, 1)}
                                  className="w-8 h-8 rounded-lg bg-emerald-500 text-black flex items-center justify-center font-bold"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Sticky Mobile Bottom Checkout Bar */}
                  {foodCartSummary.count > 0 && (
                    <div className="fixed bottom-4 left-4 right-4 z-40 max-w-3xl mx-auto">
                      <Button
                        type="button"
                        onClick={() => setFoodStep("checkout")}
                        className="w-full h-14 rounded-2xl bg-gradient-to-r from-emerald-500 to-cyan-500 hover:from-emerald-400 hover:to-cyan-400 text-black font-extrabold text-sm px-5 flex items-center justify-between shadow-2xl shadow-emerald-500/30"
                      >
                        <div className="flex items-center gap-2 font-mono">
                          <ShoppingBag className="w-4 h-4" />
                          <span>
                            {foodCartSummary.count} item{foodCartSummary.count > 1 ? "s" : ""} •{" "}
                            {formatPaise(foodCartSummary.totalPaise)}
                          </span>
                        </div>
                        <span className="flex items-center gap-1">
                          Proceed to Checkout <ArrowRight className="w-4 h-4" />
                        </span>
                      </Button>
                    </div>
                  )}
                </div>
              ) : foodStep === "checkout" ? (
                /* FOOD STEP 2: DEDICATED CHECKOUT & SOCIETY ADDRESS PAGE */
                <GlowCard className="p-5 sm:p-6 max-w-lg mx-auto space-y-5 border-emerald-500/30">
                  <div>
                    <h2 className="text-lg font-extrabold text-white flex items-center gap-2">
                      <Building2 className="w-5 h-5 text-emerald-400" />
                      <span>Step 2: Delivery Address &amp; Checkout</span>
                    </h2>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Delivered to nearby residential societies around {portalData?.tenant?.name || "our studio"}.
                    </p>
                  </div>

                  {/* Order Items Summary */}
                  <div className="p-3.5 rounded-2xl bg-black/40 border border-white/[0.08] space-y-2 text-xs">
                    {foodCartSummary.lineItems.map(({ item, qty }) => (
                      <div key={item.id} className="flex justify-between text-slate-200">
                        <span>
                          {qty}x {item.name}{" "}
                          <span className="text-[10px] text-slate-400">({item.gstRate}% GST)</span>
                        </span>
                        <span className="font-mono">{formatPaise(item.pricePaise * qty)}</span>
                      </div>
                    ))}
                    <div className="pt-2 border-t border-white/[0.08] space-y-1 font-mono">
                      <div className="flex justify-between text-slate-400 text-[11px]">
                        <span>Food Taxes (GST)</span>
                        <span>{formatPaise(foodCartSummary.taxPaise)}</span>
                      </div>
                      <div className="flex justify-between text-sm font-bold text-emerald-300">
                        <span>Grand Total</span>
                        <span>{formatPaise(foodCartSummary.totalPaise)}</span>
                      </div>
                    </div>
                  </div>

                  <form onSubmit={handlePlaceSocietyFoodOrder} className="space-y-3.5 text-xs">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="text-slate-300 font-semibold block mb-1">Your Name *</label>
                        <Input
                          value={bookingName}
                          onChange={(e) => setBookingName(e.target.value)}
                          placeholder="e.g. Rohit"
                          className="h-11"
                          required
                        />
                      </div>
                      <div>
                        <label className="text-slate-300 font-semibold block mb-1">
                          Mobile Number *
                        </label>
                        <Input
                          type="tel"
                          inputMode="numeric"
                          value={bookingPhone || phoneInput}
                          onChange={(e) => {
                            setBookingPhone(e.target.value);
                            setPhoneInput(e.target.value);
                          }}
                          placeholder="10-digit Mobile No."
                          className="h-11 font-mono"
                          required={!membership?.vipCode}
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="text-slate-300 font-semibold block mb-1">
                          Flat / House No. *
                        </label>
                        <Input
                          value={flatNo}
                          onChange={(e) => setFlatNo(e.target.value)}
                          placeholder="e.g. B-402"
                          className="h-11"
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
                          className="h-11"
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
                        placeholder="e.g. Emerald Heights Society"
                        className="h-11"
                        required
                      />
                    </div>

                    <div>
                      <label className="text-slate-300 font-semibold block mb-1">
                        Landmark / Society Gate (Optional)
                      </label>
                      <Input
                        value={landmark}
                        onChange={(e) => setLandmark(e.target.value)}
                        placeholder="e.g. Gate No. 2 / Near Tower 3"
                        className="h-11"
                      />
                    </div>

                    <div className="p-3.5 rounded-xl bg-white/[0.03] border border-white/[0.08] space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-200 flex items-center gap-1.5">
                          <MapPin className="w-4 h-4 text-cyan-400" />
                          <span>Share Live GPS Pin (Optional)</span>
                        </span>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={detectingLoc}
                          onClick={handleDetectLocation}
                          className="h-8 text-[11px] border-cyan-500/35 text-cyan-300 gap-1"
                        >
                          <Navigation className="w-3 h-3" />
                          <span>{detectingLoc ? "Detecting..." : "Detect Location"}</span>
                        </Button>
                      </div>
                      {liveLat && liveLng && (
                        <div className="text-[11px] font-mono text-emerald-300 flex items-center justify-between">
                          <span>GPS Attached: {liveLat}, {liveLng}</span>
                          <button
                            type="button"
                            onClick={() => {
                              setLiveLat("");
                              setLiveLng("");
                            }}
                            className="text-rose-400 underline"
                          >
                            Remove
                          </button>
                        </div>
                      )}
                    </div>

                    <div>
                      <label className="text-slate-300 font-semibold block mb-1">
                        Cooking / Rider Instructions (Optional)
                      </label>
                      <Input
                        value={foodNotes}
                        onChange={(e) => setFoodNotes(e.target.value)}
                        placeholder="e.g. Less spicy / call on arrival"
                        className="h-11"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => setFoodPayMethod("upi")}
                        className={`py-3 rounded-xl text-xs font-bold border ${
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
                        className={`py-3 rounded-xl text-xs font-bold border ${
                          foodPayMethod === "cod"
                            ? "bg-amber-500/20 border-amber-400 text-amber-300"
                            : "bg-white/[0.03] border-white/10 text-slate-400"
                        }`}
                      >
                        Pay on Delivery
                      </button>
                    </div>

                    <Button
                      type="submit"
                      disabled={foodSubmitting}
                      className="w-full h-12 font-extrabold text-sm gap-2 bg-gradient-to-r from-emerald-500 to-cyan-500 text-black"
                    >
                      <ShoppingBag className="w-4 h-4" />
                      <span>
                        {foodSubmitting
                          ? "Placing Order..."
                          : foodPayMethod === "upi"
                          ? `Place Order & Pay ${formatPaise(foodCartSummary.totalPaise)}`
                          : `Confirm Delivery Order (${formatPaise(foodCartSummary.totalPaise)})`}
                      </span>
                    </Button>
                  </form>
                </GlowCard>
              ) : (
                /* FOOD STEP 3: DEDICATED LIVE ORDER STATUS TRACKER */
                <GlowCard className="p-5 sm:p-6 max-w-lg mx-auto space-y-5 border-emerald-500/35">
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="text-[11px] font-mono font-bold text-amber-300 uppercase">
                        {trackedOrder?.kotNo || "ORDER"}
                      </span>
                      <h2 className="text-xl font-extrabold text-white mt-0.5">
                        Live Order Tracking
                      </h2>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => activeQuery && fetchPortal(activeQuery, true)}
                      className="h-8 text-xs gap-1"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Refresh</span>
                    </Button>
                  </div>

                  {trackedOrder ? (
                    <>
                      {/* 4-Step Delivery Progress Timeline */}
                      {(() => {
                        const steps = [
                          { key: "placed", label: "Order Sent to Kitchen", icon: ShoppingBag },
                          { key: "preparing", label: "Chef Preparing Fresh", icon: Flame },
                          { key: "ready", label: "Packed & Ready for Rider", icon: ChefHat },
                          { key: "delivered", label: "Delivered to Society Flat", icon: Truck },
                        ];
                        const orderIndex =
                          trackedOrder.status === "delivered"
                            ? 3
                            : trackedOrder.status === "ready"
                            ? 2
                            : trackedOrder.status === "preparing"
                            ? 1
                            : 0;
                        return (
                          <div className="space-y-3 p-4 rounded-2xl bg-black/40 border border-white/[0.08]">
                            {trackedOrder.status === "cancelled" ? (
                              <div className="text-xs text-rose-300 font-bold">
                                Order Cancelled: {trackedOrder.cancelReason || "Cancelled by Kitchen"}
                              </div>
                            ) : (
                              steps.map((st, idx) => {
                                const Icon = st.icon;
                                const done = idx <= orderIndex;
                                const current = idx === orderIndex;
                                return (
                                  <div key={st.key} className="flex items-center gap-3">
                                    <div
                                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${
                                        done
                                          ? "bg-emerald-500/20 border-emerald-400 text-emerald-300"
                                          : "bg-white/[0.03] border-white/10 text-slate-500"
                                      } ${current ? "animate-pulse" : ""}`}
                                    >
                                      <Icon className="w-4 h-4" />
                                    </div>
                                    <div className="flex-1">
                                      <div
                                        className={`text-xs font-bold ${
                                          done ? "text-white" : "text-slate-500"
                                        }`}
                                      >
                                        {st.label}
                                      </div>
                                    </div>
                                    {done && <CheckCircle2 className="w-4 h-4 text-emerald-400" />}
                                  </div>
                                );
                              })
                            )}
                          </div>
                        );
                      })()}

                      <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/[0.08] space-y-2 text-xs">
                        {trackedOrder.deliveryAddressText && (
                          <div className="text-cyan-300 font-semibold">
                            Deliver To: {trackedOrder.deliveryAddressText}
                          </div>
                        )}
                        <div className="text-slate-300">
                          {(trackedOrder.items || [])
                            .map((i: any) => `${i.qty}x ${i.itemName}`)
                            .join(", ")}
                        </div>
                        <div className="flex justify-between pt-2 border-t border-white/[0.06] font-mono">
                          <span className="text-slate-400">Total (Incl. GST)</span>
                          <span className="text-amber-300 font-bold">
                            {formatPaise(trackedOrder.totalPaise)}
                          </span>
                        </div>
                      </div>

                      <div className="flex gap-2.5">
                        {trackedOrder.invoiceId && (
                          <a
                            href={`/api/invoices/${trackedOrder.invoiceId}/pdf`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex-1"
                          >
                            <Button variant="outline" className="w-full h-11 text-xs gap-1.5">
                              <FileText className="w-4 h-4 text-violet-400" />
                              <span>Invoice PDF</span>
                            </Button>
                          </a>
                        )}
                        <Button
                          type="button"
                          onClick={() => setFoodStep("menu")}
                          className="flex-1 h-11 text-xs font-bold bg-emerald-600 hover:bg-emerald-500"
                        >
                          Order More Food
                        </Button>
                      </div>
                    </>
                  ) : (
                    <div className="py-8 text-center text-xs text-slate-400">
                      No active food order found yet.
                    </div>
                  )}
                </GlowCard>
              )
            )}

            {/* ================= FLOW 4: MY BOOKINGS, FOOD ORDERS & INVOICES ================= */}
            {activeFlow === "history" && (
              !identified ? (
                renderIdentificationGate(
                  "View Your Bookings & Receipts",
                  "Enter your Mobile Number or VIP Unique ID to load your bookings, food deliveries, and GST PDFs."
                )
              ) : (
                <div className="space-y-6">
                  {/* Food Delivery Orders */}
                  <div className="space-y-3">
                    <h2 className="text-sm font-bold text-white flex items-center gap-2">
                      <UtensilsCrossed className="w-4 h-4 text-emerald-400" />
                      <span>Society Food Orders ({foodOrdersList.length})</span>
                    </h2>
                    {foodOrdersList.length === 0 ? (
                      <div className="p-5 rounded-2xl bg-[#0E0E18] border border-white/[0.08] text-xs text-slate-400 text-center">
                        No society food delivery orders yet.
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {foodOrdersList.map((ord: any) => (
                          <div
                            key={ord.id}
                            className="p-4 rounded-2xl bg-[#0E0E18] border border-white/[0.08] space-y-2"
                          >
                            <div className="flex items-center justify-between">
                              <span className="font-mono text-xs font-bold text-amber-300">
                                {ord.kotNo}
                              </span>
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-emerald-500/15 text-emerald-300">
                                {ord.status}
                              </span>
                            </div>
                            <div className="text-xs text-slate-200 font-medium">
                              {(ord.items || []).map((i: any) => `${i.qty}x ${i.itemName}`).join(", ")}
                            </div>
                            {ord.deliveryAddressText && (
                              <div className="text-[11px] text-cyan-300">
                                {ord.deliveryAddressText}
                              </div>
                            )}
                            <div className="flex items-center justify-between pt-2 border-t border-white/[0.06] text-xs">
                              <span className="font-mono font-bold text-white">
                                {formatPaise(ord.totalPaise)}
                              </span>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  setTrackedFoodOrderId(ord.id);
                                  setActiveFlow("food");
                                  setFoodStep("track");
                                }}
                                className="h-7 text-[11px] border-emerald-500/35 text-emerald-300"
                              >
                                Track Live Status →
                              </Button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Table Bookings */}
                  <div className="space-y-3">
                    <h2 className="text-sm font-bold text-white flex items-center gap-2">
                      <Clock className="w-4 h-4 text-cyan-400" />
                      <span>Table Bookings ({bookingsList.length})</span>
                    </h2>
                    {bookingsList.length === 0 ? (
                      <div className="p-5 rounded-2xl bg-[#0E0E18] border border-white/[0.08] text-xs text-slate-400 text-center">
                        No table bookings found.
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {bookingsList.map((b: any) => (
                          <div
                            key={b.id}
                            className="p-4 rounded-2xl bg-[#0E0E18] border border-white/[0.08] flex items-center justify-between gap-3"
                          >
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="font-mono text-xs font-bold text-cyan-300">
                                  {b.bookingCode}
                                </span>
                                <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-emerald-500/15 text-emerald-400">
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
                        ))}
                      </div>
                    )}
                  </div>

                  {/* GST Invoices */}
                  <div className="space-y-3">
                    <h2 className="text-sm font-bold text-white flex items-center gap-2">
                      <FileText className="w-4 h-4 text-violet-400" />
                      <span>GST Invoices ({invoicesList.length})</span>
                    </h2>
                    {invoicesList.length === 0 ? (
                      <div className="p-5 rounded-2xl bg-[#0E0E18] border border-white/[0.08] text-xs text-slate-400 text-center">
                        No invoices found yet.
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {invoicesList.map((inv: any) => (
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
                                    inv.status === "paid"
                                      ? "text-emerald-400 font-bold"
                                      : "text-amber-400 font-bold"
                                  }
                                >
                                  {inv.status.toUpperCase()}
                                </span>
                              </div>
                            </div>
                            <div className="flex items-center gap-2.5">
                              <span className="font-mono text-sm font-bold text-amber-300">
                                {formatPaise(inv.totalPaise)}
                              </span>
                              <a
                                href={`/api/invoices/${inv.id}/pdf`}
                                target="_blank"
                                rel="noopener noreferrer"
                              >
                                <Button size="sm" variant="outline" className="text-xs gap-1 h-8">
                                  <FileText className="w-3.5 h-3.5 text-violet-400" />
                                  <span>PDF</span>
                                </Button>
                              </a>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )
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
          Loading Customer Portal...
        </div>
      }
    >
      <CustomerPortalContent />
    </Suspense>
  );
}

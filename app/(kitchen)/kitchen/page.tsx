"use client";

import React, { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { useLive } from "@/lib/hooks/useLive";
import { KhushiLogo } from "@/components/premium/KhushiLogo";
import { SessionGuardBar } from "@/components/premium/SessionGuardBar";
import { GlowCard } from "@/components/premium/GlowCard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatPaise } from "@/lib/utils";
import { playAlertChime } from "@/lib/audio/chime";
import { toast } from "sonner";
import {
  ChefHat,
  Flame,
  CheckCircle2,
  Truck,
  XCircle,
  Volume2,
  VolumeX,
  Clock,
  RefreshCw,
  UtensilsCrossed,
  LayoutDashboard,
  Tv,
  AlertTriangle,
  Plus,
  Pencil,
  Trash2,
  Upload,
} from "lucide-react";

interface KitchenOrderItem {
  id: string;
  itemName: string;
  qty: number;
  unitPricePaise: number;
  gstRate: number;
  lineSubtotalPaise: number;
  lineTaxPaise: number;
  lineTotalPaise: number;
}

interface KitchenOrder {
  id: string;
  kotNo: string;
  orderType?: "table" | "home_delivery";
  resourceId: string | null;
  resourceName: string;
  customerName: string;
  customerPhone: string;
  status: "placed" | "preparing" | "ready" | "delivered" | "cancelled";
  subtotalPaise: number;
  taxPaise: number;
  totalPaise: number;
  deliveryFlatNo?: string | null;
  deliverySociety?: string | null;
  deliveryArea?: string | null;
  deliveryLandmark?: string | null;
  deliveryLat?: string | null;
  deliveryLng?: string | null;
  deliveryAddressText?: string | null;
  notes: string | null;
  cancelReason: string | null;
  placedBy: string;
  createdAt: string;
  updatedAt: string;
  items: KitchenOrderItem[];
}

interface KitchenMenuItem {
  id: string;
  name: string;
  category: string;
  pricePaise: number;
  gstRate: number;
  isVeg: boolean;
  inStock: boolean;
  prepMinutes?: number;
  imageUrl?: string | null;
  description?: string | null;
}

const FOOD_CATEGORIES = ["Beverages", "Snacks", "Meals", "Combos"];

export default function KitchenPanelPage() {
  const { data, isLoading, mutate } = useLive<{
    serverTimeMs: number;
    tenant?: {
      id: string;
      name: string;
      slug: string;
      logoUrl?: string | null;
      brandColor?: string | null;
    } | null;
    foodEnabled: boolean;
    orders: KitchenOrder[];
    menu: KitchenMenuItem[];
    summary: { placed: number; preparing: number; ready: number; deliveredToday: number };
  }>("/api/kitchen", { refreshInterval: 3000 });

  const [tab, setTab] = useState<"active" | "completed" | "stock">("active");
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [cancelOrder, setCancelOrder] = useState<KitchenOrder | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [menuModalOpen, setMenuModalOpen] = useState(false);
  const [editingMenuItem, setEditingMenuItem] = useState<KitchenMenuItem | null>(null);
  const [menuSaving, setMenuSaving] = useState(false);
  const [menuImageUploading, setMenuImageUploading] = useState(false);
  const [menuForm, setMenuForm] = useState({
    name: "",
    category: "Snacks",
    priceRupees: "150",
    gstRate: "5",
    isVeg: true,
    inStock: true,
    prepMinutes: "8",
    imageUrl: "",
    description: "",
  });
  const [nowMs, setNowMs] = useState(() => Date.now());
  const prevPlacedIdsRef = useRef<Set<string>>(new Set());
  const initializedRef = useRef(false);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!data?.orders) return;
    const currentPlaced = new Set(
      data.orders.filter((o) => o.status === "placed").map((o) => o.id)
    );
    if (initializedRef.current) {
      let hasNew = false;
      currentPlaced.forEach((id) => {
        if (!prevPlacedIdsRef.current.has(id)) hasNew = true;
      });
      if (hasNew && soundEnabled) {
        playAlertChime();
        toast.info("New Kitchen Order Ticket (KOT) received!", { duration: 4000 });
      }
    } else {
      initializedRef.current = true;
    }
    prevPlacedIdsRef.current = currentPlaced;
  }, [data?.orders, soundEnabled]);

  const handleStatusChange = async (
    orderId: string,
    status: "preparing" | "ready" | "delivered" | "cancelled",
    reason?: string
  ) => {
    setBusyId(orderId);
    try {
      const res = await fetch("/api/kitchen", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "order_status", orderId, status, reason }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Update failed");
      toast.success(`Order ${json.order.kotNo} marked as ${status.toUpperCase()}`);
      setCancelOrder(null);
      setCancelReason("");
      await mutate();
    } catch (err: any) {
      toast.error(err.message || "Failed to update order status");
    } finally {
      setBusyId(null);
    }
  };

  const handleStockToggle = async (item: KitchenMenuItem) => {
    setBusyId(item.id);
    try {
      const res = await fetch("/api/kitchen", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "item_stock",
          itemId: item.id,
          inStock: !item.inStock,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Stock toggle failed");
      toast.success(`${item.name} marked ${!item.inStock ? "In Stock" : "Out of Stock"}`);
      await mutate();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setBusyId(null);
    }
  };

  const openCreateMenuItem = () => {
    setEditingMenuItem(null);
    setMenuForm({
      name: "",
      category: "Snacks",
      priceRupees: "150",
      gstRate: "5",
      isVeg: true,
      inStock: true,
      prepMinutes: "8",
      imageUrl: "",
      description: "",
    });
    setMenuModalOpen(true);
  };

  const openEditMenuItem = (item: KitchenMenuItem) => {
    setEditingMenuItem(item);
    setMenuForm({
      name: item.name,
      category: item.category,
      priceRupees: String(Math.round(item.pricePaise / 100)),
      gstRate: String(item.gstRate),
      isVeg: item.isVeg,
      inStock: item.inStock,
      prepMinutes: String(item.prepMinutes ?? 8),
      imageUrl: item.imageUrl || "",
      description: item.description || "",
    });
    setMenuModalOpen(true);
  };

  const handleUploadMenuImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setMenuImageUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("folder", "food-items");
      const res = await fetch("/api/uploads", { method: "POST", body: fd });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Upload failed");
      if (json.url) {
        setMenuForm((prev) => ({ ...prev, imageUrl: json.url }));
        toast.success("Dish photo uploaded to Cloudinary!");
      }
    } catch (err: any) {
      toast.error(err?.message || "Image upload failed");
    } finally {
      setMenuImageUploading(false);
      e.target.value = "";
    }
  };

  const handleSaveMenuItem = async (e: React.FormEvent) => {
    e.preventDefault();
    const pricePaise = Math.round(Number(menuForm.priceRupees) * 100);
    if (!menuForm.name.trim() || isNaN(pricePaise) || pricePaise < 100) {
      toast.error("Please enter a valid item name and price (min ₹1)");
      return;
    }

    setMenuSaving(true);
    try {
      const payload = editingMenuItem
        ? {
            type: "item_update",
            itemId: editingMenuItem.id,
            name: menuForm.name.trim(),
            category: menuForm.category,
            pricePaise,
            gstRate: Number(menuForm.gstRate) || 5,
            isVeg: menuForm.isVeg,
            inStock: menuForm.inStock,
            prepMinutes: Math.max(1, Number(menuForm.prepMinutes) || 8),
            imageUrl: menuForm.imageUrl.trim() || null,
            description: menuForm.description.trim() || null,
          }
        : {
            name: menuForm.name.trim(),
            category: menuForm.category,
            pricePaise,
            gstRate: Number(menuForm.gstRate) || 5,
            isVeg: menuForm.isVeg,
            inStock: menuForm.inStock,
            prepMinutes: Math.max(1, Number(menuForm.prepMinutes) || 8),
            imageUrl: menuForm.imageUrl.trim() || null,
            description: menuForm.description.trim() || undefined,
          };

      const res = await fetch("/api/kitchen", {
        method: editingMenuItem ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to save item");
      toast.success(editingMenuItem ? "Menu item updated" : "Menu item added to Kitchen & Kiosks!");
      setMenuModalOpen(false);
      await mutate();
    } catch (err: any) {
      toast.error(err?.message || "Failed to save menu item");
    } finally {
      setMenuSaving(false);
    }
  };

  const handleDeleteMenuItem = async (item: KitchenMenuItem) => {
    setBusyId(item.id);
    try {
      const res = await fetch(`/api/kitchen?itemId=${encodeURIComponent(item.id)}`, {
        method: "DELETE",
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Delete failed");
      if (json.deactivated) {
        toast.info(`${item.name} has past invoices so it was marked Out of Stock.`);
      } else {
        toast.success(`${item.name} deleted`);
      }
      await mutate();
    } catch (err: any) {
      toast.error(err?.message || "Delete failed");
    } finally {
      setBusyId(null);
    }
  };

  const orders = data?.orders || [];
  const activeOrders = orders.filter((o) =>
    ["placed", "preparing", "ready"].includes(o.status)
  );
  const completedOrders = orders.filter((o) =>
    ["delivered", "cancelled"].includes(o.status)
  );

  const formatWaitTime = (iso: string) => {
    const diffSec = Math.max(0, Math.floor((nowMs - new Date(iso).getTime()) / 1000));
    const mins = Math.floor(diffSec / 60);
    const secs = diffSec % 60;
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  };

  return (
    <div className="min-h-screen bg-[#07070B] text-slate-100 flex flex-col">
      <header className="sticky top-0 z-30 h-16 border-b border-white/[0.08] bg-[#0B0C12]/90 backdrop-blur-xl px-4 sm:px-6 flex items-center justify-between">
        <div className="flex items-center gap-4">
          <KhushiLogo
            size="sm"
            href="/kitchen"
            name={data?.tenant?.name}
            logoUrl={data?.tenant?.logoUrl}
            brandColor={data?.tenant?.brandColor}
          />
          <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-300 text-xs font-semibold">
            <ChefHat className="w-3.5 h-3.5" />
            Kitchen Display (KDS)
          </span>
        </div>

        <div className="flex items-center gap-2 sm:gap-3">
          <Link
            href="/reception"
            className="hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-xs font-medium text-slate-200 transition-colors"
          >
            <Tv className="w-3.5 h-3.5 text-cyan-400" />
            Reception
          </Link>
          <button
            type="button"
            onClick={() => setTab("stock")}
            className="hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-xs font-medium text-slate-200 transition-colors"
          >
            <LayoutDashboard className="w-3.5 h-3.5 text-violet-400" />
            Menu Builder
          </button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setSoundEnabled(!soundEnabled)}
            className="gap-1.5 text-xs border border-white/[0.08]"
          >
            {soundEnabled ? (
              <>
                <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
                <span className="hidden sm:inline">Chime On</span>
              </>
            ) : (
              <>
                <VolumeX className="w-3.5 h-3.5 text-slate-400" />
                <span className="hidden sm:inline">Muted</span>
              </>
            )}
          </Button>
          <SessionGuardBar expectedPanel="kitchen" />
        </div>
      </header>

      <main className="flex-1 max-w-[1600px] w-full mx-auto p-4 sm:p-6 space-y-6">
        {data && !data.foodEnabled && (
          <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center gap-3 text-amber-200 text-sm">
            <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />
            <div>
              <strong>Food Ordering is currently disabled</strong> for this studio by the Platform Super Admin. Existing KOTs can still be completed below.
            </div>
          </div>
        )}

        {/* KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <GlowCard hoverEffect={false} className="p-4 border-amber-500/30 bg-amber-500/5">
            <p className="text-xs font-semibold uppercase tracking-wider text-amber-300">
              New KOTs (Placed)
            </p>
            <p className="font-mono text-3xl font-bold text-white mt-1">
              {data?.summary.placed ?? 0}
            </p>
          </GlowCard>
          <GlowCard hoverEffect={false} className="p-4 border-violet-500/30 bg-violet-500/5">
            <p className="text-xs font-semibold uppercase tracking-wider text-violet-300">
              Preparing in Kitchen
            </p>
            <p className="font-mono text-3xl font-bold text-white mt-1">
              {data?.summary.preparing ?? 0}
            </p>
          </GlowCard>
          <GlowCard hoverEffect={false} className="p-4 border-cyan-500/30 bg-cyan-500/5">
            <p className="text-xs font-semibold uppercase tracking-wider text-cyan-300">
              Ready to Serve
            </p>
            <p className="font-mono text-3xl font-bold text-white mt-1">
              {data?.summary.ready ?? 0}
            </p>
          </GlowCard>
          <GlowCard hoverEffect={false} className="p-4 border-emerald-500/30 bg-emerald-500/5">
            <p className="text-xs font-semibold uppercase tracking-wider text-emerald-300">
              Delivered Today
            </p>
            <p className="font-mono text-3xl font-bold text-white mt-1">
              {data?.summary.deliveredToday ?? 0}
            </p>
          </GlowCard>
        </div>

        {/* Filter Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 bg-white/[0.03] border border-white/[0.08] p-1 rounded-xl">
            <button
              onClick={() => setTab("active")}
              className={`px-4 py-2 rounded-lg text-xs font-semibold transition-all ${
                tab === "active"
                  ? "bg-amber-500 text-black shadow"
                  : "text-slate-300 hover:text-white"
              }`}
            >
              Active Queue ({activeOrders.length})
            </button>
            <button
              onClick={() => setTab("completed")}
              className={`px-4 py-2 rounded-lg text-xs font-semibold transition-all ${
                tab === "completed"
                  ? "bg-violet-600 text-white shadow"
                  : "text-slate-300 hover:text-white"
              }`}
            >
              Delivered / History ({completedOrders.length})
            </button>
            <button
              onClick={() => setTab("stock")}
              className={`px-4 py-2 rounded-lg text-xs font-semibold transition-all ${
                tab === "stock"
                  ? "bg-cyan-500 text-black shadow"
                  : "text-slate-300 hover:text-white"
              }`}
            >
              Menu Builder &amp; Stock ({data?.menu.length ?? 0})
            </button>
          </div>

          <div className="flex items-center gap-2">
            <Button
              size="sm"
              onClick={openCreateMenuItem}
              className="gap-1.5 text-xs font-bold bg-amber-500 hover:bg-amber-400 text-black"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Menu Item
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => mutate()}
              className="gap-1.5 text-xs"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Sync Queue
            </Button>
          </div>
        </div>

        {/* Active or History Grid */}
        {isLoading && !data ? (
          <div className="py-20 text-center text-slate-400 text-sm">Loading kitchen orders...</div>
        ) : tab === "stock" ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-slate-400">
                Add or edit dishes, upload photos to Cloudinary, and toggle live stock for Table Kiosks &amp; Customer Portal.
              </p>
              <Button size="sm" onClick={openCreateMenuItem} className="gap-1.5 text-xs font-bold">
                <Plus className="w-3.5 h-3.5" /> Add Menu Item
              </Button>
            </div>
            {(data?.menu || []).length === 0 ? (
              <GlowCard hoverEffect={false} className="p-12 text-center space-y-3">
                <UtensilsCrossed className="w-10 h-10 text-slate-500 mx-auto" />
                <p className="text-white font-semibold">No menu items yet</p>
                <Button onClick={openCreateMenuItem} size="sm" className="gap-1.5">
                  <Plus className="w-4 h-4" /> Create First Menu Item
                </Button>
              </GlowCard>
            ) : (
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                {(data?.menu || []).map((item) => (
                  <GlowCard
                    key={item.id}
                    hoverEffect={false}
                    className={`p-4 flex flex-col justify-between gap-3 ${
                      item.inStock ? "border-emerald-500/20" : "border-rose-500/30 opacity-75"
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <div className="w-14 h-14 rounded-xl overflow-hidden bg-white/[0.04] border border-white/[0.08] flex items-center justify-center shrink-0">
                        {item.imageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={item.imageUrl}
                            alt={item.name}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <UtensilsCrossed className="w-5 h-5 text-amber-400/60" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-white/[0.06] text-slate-300">
                            {item.category}
                          </span>
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                              item.isVeg
                                ? "bg-emerald-500/20 text-emerald-300"
                                : "bg-rose-500/20 text-rose-300"
                            }`}
                          >
                            {item.isVeg ? "VEG" : "NON-VEG"}
                          </span>
                        </div>
                        <h3 className="text-sm font-bold text-white mt-1.5 truncate">{item.name}</h3>
                        <p className="text-xs text-slate-400 mt-0.5 font-mono">
                          {formatPaise(item.pricePaise)} + {item.gstRate}% GST
                        </p>
                      </div>
                    </div>
                    <div className="space-y-2 pt-2 border-t border-white/[0.06]">
                      <Button
                        variant={item.inStock ? "secondary" : "default"}
                        size="sm"
                        disabled={busyId === item.id}
                        onClick={() => handleStockToggle(item)}
                        className={
                          item.inStock
                            ? "w-full border-emerald-500/30 text-emerald-300 text-xs"
                            : "w-full bg-rose-600 hover:bg-rose-500 text-white text-xs"
                        }
                      >
                        {item.inStock ? "In Stock (Tap to Mark Out)" : "Out of Stock (Tap to Restock)"}
                      </Button>
                      <div className="flex items-center gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => openEditMenuItem(item)}
                          className="flex-1 gap-1 text-xs h-8"
                        >
                          <Pencil className="w-3 h-3" /> Edit / Image
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={busyId === item.id}
                          onClick={() => handleDeleteMenuItem(item)}
                          className="text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 h-8 px-2"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      </div>
                    </div>
                  </GlowCard>
                ))}
              </div>
            )}
          </div>
        ) : (
          (() => {
            const list = tab === "active" ? activeOrders : completedOrders;
            if (list.length === 0) {
              return (
                <GlowCard hoverEffect={false} className="p-16 text-center space-y-2">
                  <UtensilsCrossed className="w-10 h-10 text-slate-500 mx-auto" />
                  <p className="text-base font-semibold text-white">
                    {tab === "active"
                      ? "Kitchen Queue is Clear"
                      : "No completed or cancelled KOTs yet"}
                  </p>
                  <p className="text-xs text-slate-400">
                    Orders placed from table kiosks appear here automatically within 3 seconds.
                  </p>
                </GlowCard>
              );
            }

            return (
              <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-5">
                {list.map((order) => {
                  const isPlaced = order.status === "placed";
                  const isPreparing = order.status === "preparing";
                  const isReady = order.status === "ready";
                  const borderColor = isPlaced
                    ? "border-amber-500/60 shadow-[0_0_24px_rgba(245,158,11,0.16)]"
                    : isPreparing
                    ? "border-violet-500/50"
                    : isReady
                    ? "border-cyan-500/50"
                    : "border-white/[0.08]";

                  return (
                    <GlowCard key={order.id} hoverEffect={false} className={`p-5 flex flex-col justify-between gap-4 ${borderColor}`}>
                      <div className="space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-mono text-sm font-bold text-amber-300">
                                {order.kotNo}
                              </span>
                              {order.orderType === "home_delivery" && (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase bg-cyan-500/20 text-cyan-300 border border-cyan-500/40">
                                  Society Delivery
                                </span>
                              )}
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                  isPlaced
                                    ? "bg-amber-500/20 text-amber-300 border border-amber-500/40 animate-pulse"
                                    : isPreparing
                                    ? "bg-violet-500/20 text-violet-300 border border-violet-500/40"
                                    : isReady
                                    ? "bg-cyan-500/20 text-cyan-300 border border-cyan-500/40"
                                    : order.status === "delivered"
                                    ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                                    : "bg-slate-500/20 text-slate-300 border border-slate-500/40"
                                }`}
                              >
                                {order.status}
                              </span>
                            </div>
                            <h3 className="text-base font-bold text-white mt-1">
                              {order.resourceName}
                            </h3>
                            <p className="text-xs text-slate-400">
                              {order.customerName || "Gamer"}{" "}
                              {order.customerPhone ? `• ${order.customerPhone}` : ""}
                            </p>
                          </div>

                          <div className="text-right">
                            <div className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/[0.04] border border-white/[0.08] font-mono text-xs text-slate-200">
                              <Clock className="w-3 h-3 text-cyan-400" />
                              {formatWaitTime(order.createdAt)}
                            </div>
                            <p className="font-mono text-xs font-semibold text-emerald-400 mt-1.5">
                              {formatPaise(order.totalPaise)}
                            </p>
                          </div>
                        </div>

                        <div className="bg-black/35 border border-white/[0.06] rounded-xl p-3 space-y-2">
                          {order.items.map((item) => (
                            <div
                              key={item.id}
                              className="flex items-center justify-between text-xs gap-2"
                            >
                              <div className="flex items-center gap-2">
                                <span className="w-6 h-6 rounded-md bg-amber-500/20 text-amber-300 font-mono font-bold flex items-center justify-center shrink-0">
                                  {item.qty}x
                                </span>
                                <span className="text-slate-100 font-medium">{item.itemName}</span>
                              </div>
                              <span className="font-mono text-slate-400 text-[11px] shrink-0">
                                GST {item.gstRate}%
                              </span>
                            </div>
                          ))}
                        </div>

                        {order.orderType === "home_delivery" && (
                          <div className="p-2.5 rounded-xl bg-cyan-500/10 border border-cyan-500/25 text-xs space-y-1">
                            <div className="font-bold text-cyan-200">
                              Deliver To: Flat {order.deliveryFlatNo || "-"}, {order.deliverySociety || "-"}
                            </div>
                            <div className="text-[11px] text-slate-300">
                              Area: {order.deliveryArea || "-"}
                              {order.deliveryLandmark ? ` • Landmark: ${order.deliveryLandmark}` : ""}
                            </div>
                            {order.deliveryLat && order.deliveryLng && (
                              <a
                                href={`https://maps.google.com/?q=${encodeURIComponent(
                                  `${order.deliveryLat},${order.deliveryLng}`
                                )}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-block text-[11px] font-mono text-cyan-300 underline"
                              >
                                Open Live GPS Pin ({order.deliveryLat}, {order.deliveryLng}) &rarr;
                              </a>
                            )}
                          </div>
                        )}

                        {order.notes && (
                          <p className="text-xs text-amber-200/90 bg-amber-500/10 border border-amber-500/20 rounded-lg px-3 py-1.5">
                            Note: {order.notes}
                          </p>
                        )}

                        {order.cancelReason && (
                          <p className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/20 rounded-lg px-3 py-1.5">
                            Cancelled: {order.cancelReason}
                          </p>
                        )}
                      </div>

                      {tab === "active" && (
                        <div className="flex flex-wrap gap-2 pt-2 border-t border-white/[0.06]">
                          {isPlaced && (
                            <Button
                              size="sm"
                              disabled={busyId === order.id}
                              onClick={() => handleStatusChange(order.id, "preparing")}
                              className="flex-1 bg-violet-600 hover:bg-violet-500 text-white gap-1.5"
                            >
                              <Flame className="w-3.5 h-3.5" />
                              Start Preparing
                            </Button>
                          )}
                          {isPreparing && (
                            <Button
                              size="sm"
                              disabled={busyId === order.id}
                              onClick={() => handleStatusChange(order.id, "ready")}
                              className="flex-1 bg-cyan-500 hover:bg-cyan-400 text-black font-bold gap-1.5"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Mark Ready
                            </Button>
                          )}
                          {(isReady || isPreparing || isPlaced) && (
                            <Button
                              size="sm"
                              disabled={busyId === order.id}
                              onClick={() => handleStatusChange(order.id, "delivered")}
                              className="flex-1 bg-emerald-600 hover:bg-emerald-500 text-white font-semibold gap-1.5"
                            >
                              <Truck className="w-3.5 h-3.5" />
                              Mark Delivered
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={busyId === order.id}
                            onClick={() => {
                              setCancelOrder(order);
                              setCancelReason("");
                            }}
                            className="text-rose-400 hover:text-rose-300 hover:bg-rose-500/10"
                            title="Cancel order with audit reason"
                          >
                            <XCircle className="w-4 h-4" />
                          </Button>
                        </div>
                      )}
                    </GlowCard>
                  );
                })}
              </div>
            );
          })()
        )}
      </main>

      <Dialog open={menuModalOpen} onOpenChange={setMenuModalOpen}>
        <DialogContent className="bg-[#0E1018] border-white/[0.12] text-slate-100">
          <DialogHeader>
            <DialogTitle>
              {editingMenuItem ? "Edit Kitchen Menu Item" : "Add Kitchen Menu Item"}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSaveMenuItem} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Item Name</label>
              <Input
                value={menuForm.name}
                onChange={(e) => setMenuForm({ ...menuForm, name: e.target.value })}
                placeholder="e.g. Peri-Peri Loaded Fries"
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Category</label>
                <select
                  value={menuForm.category}
                  onChange={(e) => setMenuForm({ ...menuForm, category: e.target.value })}
                  className="w-full h-10 rounded-xl bg-white/[0.04] border border-white/[0.1] px-3 text-sm text-white"
                >
                  {FOOD_CATEGORIES.map((c) => (
                    <option key={c} value={c} className="bg-[#0E1018]">
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Price (₹ pre-tax)
                </label>
                <Input
                  type="number"
                  min={1}
                  value={menuForm.priceRupees}
                  onChange={(e) => setMenuForm({ ...menuForm, priceRupees: e.target.value })}
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">GST Rate (%)</label>
                <select
                  value={menuForm.gstRate}
                  onChange={(e) => setMenuForm({ ...menuForm, gstRate: e.target.value })}
                  className="w-full h-10 rounded-xl bg-white/[0.04] border border-white/[0.1] px-3 text-sm text-white"
                >
                  <option value="0" className="bg-[#0E1018]">0% Tax Free</option>
                  <option value="5" className="bg-[#0E1018]">5% Restaurant GST</option>
                  <option value="12" className="bg-[#0E1018]">12% Combo GST</option>
                  <option value="18" className="bg-[#0E1018]">18% Beverage GST</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Prep Time (mins)
                </label>
                <Input
                  type="number"
                  min={1}
                  max={120}
                  value={menuForm.prepMinutes}
                  onChange={(e) => setMenuForm({ ...menuForm, prepMinutes: e.target.value })}
                />
              </div>
            </div>

            <div className="flex items-center gap-6 pt-1">
              <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={menuForm.isVeg}
                  onChange={(e) => setMenuForm({ ...menuForm, isVeg: e.target.checked })}
                />
                Vegetarian Item
              </label>
              <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={menuForm.inStock}
                  onChange={(e) => setMenuForm({ ...menuForm, inStock: e.target.checked })}
                />
                Available In Stock
              </label>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Item Image (Upload to Cloudinary or Paste URL)
              </label>
              <div className="flex items-center gap-2">
                {menuForm.imageUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={menuForm.imageUrl}
                    alt="Dish Preview"
                    className="w-11 h-11 rounded-xl object-cover border border-white/15 shrink-0"
                  />
                )}
                <Input
                  value={menuForm.imageUrl}
                  onChange={(e) => setMenuForm({ ...menuForm, imageUrl: e.target.value })}
                  placeholder="https://... or upload dish photo"
                  className="flex-1 min-w-0"
                />
                <label className="inline-flex items-center gap-1.5 px-3 h-10 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-xs font-bold text-amber-200 cursor-pointer shrink-0">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{menuImageUploading ? "Uploading..." : "Upload"}</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleUploadMenuImage}
                    className="hidden"
                  />
                </label>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Description</label>
              <Input
                value={menuForm.description}
                onChange={(e) => setMenuForm({ ...menuForm, description: e.target.value })}
                placeholder="Short description shown on kiosks & customer portal"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="ghost" onClick={() => setMenuModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={menuSaving || menuImageUploading}>
                {menuSaving ? "Saving..." : editingMenuItem ? "Save Changes" : "Add Item"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={!!cancelOrder} onOpenChange={(o) => !o && setCancelOrder(null)}>
        <DialogContent className="bg-[#0E1018] border-white/[0.12] text-slate-100">
          <DialogHeader>
            <DialogTitle>Cancel Kitchen Order {cancelOrder?.kotNo}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-xs text-slate-400">
              Cancelling removes this order from the customer&apos;s final table bill and logs an audit entry.
            </p>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Mandatory Cancellation Reason
              </label>
              <Input
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="e.g. Out of stock / customer requested cancel"
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setCancelOrder(null)}>
                Keep Order
              </Button>
              <Button
                variant="destructive"
                disabled={cancelReason.trim().length < 3 || busyId === cancelOrder?.id}
                onClick={() =>
                  cancelOrder && handleStatusChange(cancelOrder.id, "cancelled", cancelReason.trim())
                }
              >
                Confirm Cancel
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

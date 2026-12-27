"use client";

import React, { useState, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatPaise } from "@/lib/utils";
import { toast } from "sonner";
import {
  X,
  UtensilsCrossed,
  Plus,
  Minus,
  ShoppingBag,
  ChefHat,
  Clock,
  CheckCircle2,
  Flame,
  Send,
} from "lucide-react";

export interface KioskFoodMenuItem {
  id: string;
  name: string;
  category: string;
  pricePaise: number;
  gstRate: number;
  isVeg: boolean;
  inStock: boolean;
  prepMinutes: number;
  imageUrl?: string | null;
  description: string | null;
}

export interface KioskFoodOrder {
  id: string;
  kotNo: string;
  status: "placed" | "preparing" | "ready" | "delivered" | "cancelled";
  subtotalPaise: number;
  taxPaise: number;
  totalPaise: number;
  notes: string | null;
  createdAt: string;
  items: Array<{
    id: string;
    itemName: string;
    qty: number;
    unitPricePaise: number;
    gstRate: number;
    lineTotalPaise: number;
  }>;
}

interface FoodOrderDrawerProps {
  open: boolean;
  onClose: () => void;
  deviceToken: string;
  tableName: string;
  sessionId?: string | null;
  customerPhone?: string | null;
  vipCode?: string | null;
  menu: KioskFoodMenuItem[];
  existingOrders: KioskFoodOrder[];
  onOrderPlaced: () => void;
}

export function FoodOrderDrawer({
  open,
  onClose,
  deviceToken,
  tableName,
  sessionId,
  customerPhone,
  vipCode,
  menu,
  existingOrders,
  onOrderPlaced,
}: FoodOrderDrawerProps) {
  const [activeCategory, setActiveCategory] = useState<string>("All");
  const [cart, setCart] = useState<Record<string, number>>({});
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const categories = useMemo(() => {
    const set = new Set<string>(["All"]);
    menu.forEach((m) => set.add(m.category));
    return Array.from(set);
  }, [menu]);

  const filteredMenu = useMemo(() => {
    if (activeCategory === "All") return menu;
    return menu.filter((m) => m.category === activeCategory);
  }, [menu, activeCategory]);

  const cartSummary = useMemo(() => {
    let count = 0;
    let subtotalPaise = 0;
    let taxPaise = 0;
    const lineItems: Array<{ item: KioskFoodMenuItem; qty: number }> = [];

    for (const item of menu) {
      const qty = cart[item.id] || 0;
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
  }, [cart, menu]);

  if (!open) return null;

  const updateQty = (itemId: string, delta: number) => {
    setCart((prev) => {
      const next = Math.max(0, Math.min(20, (prev[itemId] || 0) + delta));
      const copy = { ...prev };
      if (next === 0) delete copy[itemId];
      else copy[itemId] = next;
      return copy;
    });
  };

  const handlePlaceOrder = async () => {
    if (cartSummary.lineItems.length === 0) {
      toast.error("Please add at least 1 item to your order");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(`/api/kiosk/${deviceToken}/food`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId: sessionId || null,
          customerPhone: customerPhone || null,
          vipCode: vipCode || null,
          notes: notes.trim() || undefined,
          items: cartSummary.lineItems.map((l) => ({
            foodItemId: l.item.id,
            qty: l.qty,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to place food order");

      toast.success(
        `${data.order?.kotNo || "Order"} sent to Kitchen! Will be added to your final table bill.`,
        { duration: 5000 }
      );
      setCart({});
      setNotes("");
      onOrderPlaced();
    } catch (err: any) {
      toast.error(err.message || "Order failed");
    } finally {
      setSubmitting(false);
    }
  };

  const activeTableOrders = existingOrders.filter((o) => o.status !== "cancelled");

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/65 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="flex-1" onClick={onClose} />

      <aside className="relative w-full max-w-md h-full bg-[#0C0E17] border-l border-white/[0.12] shadow-2xl flex flex-col animate-in slide-in-from-right duration-300">
        {/* Drawer Header */}
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between bg-[#101320]">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/35 flex items-center justify-center">
              <UtensilsCrossed className="w-4 h-4 text-amber-400" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-white leading-tight">
                Cafe &amp; Snacks Menu
              </h2>
              <p className="text-[11px] font-mono text-slate-400">
                Delivered directly to {tableName}
              </p>
            </div>
          </div>

          <Button
            variant="ghost"
            size="sm"
            onClick={onClose}
            className="h-9 w-9 p-0 rounded-xl border border-white/10 text-slate-300 hover:text-white"
          >
            <X className="w-4 h-4" />
          </Button>
        </div>

        {/* Category Pills */}
        <div className="px-5 py-3 border-b border-white/[0.06] flex items-center gap-2 overflow-x-auto no-scrollbar">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setActiveCategory(cat)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition-all ${
                activeCategory === cat
                  ? "bg-amber-500 text-black shadow"
                  : "bg-white/[0.05] text-slate-300 hover:bg-white/[0.1]"
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        {/* Menu List + Active Table Orders */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
          {activeTableOrders.length > 0 && (
            <div className="p-3.5 rounded-2xl bg-violet-500/10 border border-violet-500/25 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-violet-200 flex items-center gap-1.5">
                  <ChefHat className="w-3.5 h-3.5 text-amber-400" />
                  Current Table Orders ({activeTableOrders.length})
                </span>
                <span className="font-mono text-[11px] text-emerald-300">
                  Added to final bill
                </span>
              </div>
              <div className="space-y-2">
                {activeTableOrders.map((ord) => (
                  <div
                    key={ord.id}
                    className="p-2.5 rounded-xl bg-black/40 border border-white/[0.06] text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-bold text-amber-300">{ord.kotNo}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase inline-flex items-center gap-1 ${
                          ord.status === "delivered"
                            ? "bg-emerald-500/20 text-emerald-300"
                            : ord.status === "ready"
                            ? "bg-cyan-500/20 text-cyan-300"
                            : ord.status === "preparing"
                            ? "bg-violet-500/20 text-violet-300"
                            : "bg-amber-500/20 text-amber-300"
                        }`}
                      >
                        {ord.status === "preparing" && <Flame className="w-2.5 h-2.5" />}
                        {ord.status === "delivered" && <CheckCircle2 className="w-2.5 h-2.5" />}
                        {ord.status === "placed" && <Clock className="w-2.5 h-2.5" />}
                        {ord.status}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-300">
                      {ord.items.map((i) => `${i.qty}x ${i.itemName}`).join(", ")}
                    </div>
                    <div className="text-[10px] font-mono text-slate-400">
                      Total incl. GST: {formatPaise(ord.totalPaise)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {filteredMenu.length === 0 ? (
            <div className="py-12 text-center text-slate-400 text-xs">
              No food items available in this category right now.
            </div>
          ) : (
            <div className="space-y-3">
              {filteredMenu.map((item) => {
                const qty = cart[item.id] || 0;
                return (
                  <div
                    key={item.id}
                    className={`p-3.5 rounded-2xl border transition-all flex items-center justify-between gap-3 ${
                      qty > 0
                        ? "bg-amber-500/10 border-amber-500/45"
                        : "bg-white/[0.03] border-white/[0.08]"
                    }`}
                  >
                    <div className="w-16 h-16 rounded-xl overflow-hidden bg-white/[0.04] border border-white/[0.08] flex items-center justify-center shrink-0">
                      {item.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={item.imageUrl}
                          alt={item.name}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <UtensilsCrossed className="w-6 h-6 text-amber-400/70" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span
                          className={`w-2.5 h-2.5 rounded-sm border flex items-center justify-center shrink-0 ${
                            item.isVeg ? "border-emerald-400" : "border-rose-400"
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              item.isVeg ? "bg-emerald-400" : "bg-rose-400"
                            }`}
                          />
                        </span>
                        <h4 className="text-sm font-bold text-white truncate">{item.name}</h4>
                      </div>

                      {item.description && (
                        <p className="text-[11px] text-slate-400 mt-1 line-clamp-2">
                          {item.description}
                        </p>
                      )}

                      <div className="flex items-center gap-2 mt-1.5 text-xs font-mono">
                        <span className="font-bold text-amber-300">
                          {formatPaise(item.pricePaise)}
                        </span>
                        <span className="text-[10px] text-slate-400">
                          +{item.gstRate}% GST • ~{item.prepMinutes}m
                        </span>
                      </div>
                    </div>

                    {/* Touch Quantity Steppers */}
                    <div className="shrink-0">
                      {qty === 0 ? (
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => updateQty(item.id, 1)}
                          className="h-10 px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-extrabold text-xs gap-1"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Add
                        </Button>
                      ) : (
                        <div className="flex items-center gap-1 bg-black/50 border border-amber-500/40 rounded-xl p-1">
                          <button
                            type="button"
                            onClick={() => updateQty(item.id, -1)}
                            className="w-8 h-8 rounded-lg bg-white/[0.06] hover:bg-white/[0.15] flex items-center justify-center text-white"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="w-6 text-center font-mono text-sm font-bold text-amber-300">
                            {qty}
                          </span>
                          <button
                            type="button"
                            onClick={() => updateQty(item.id, 1)}
                            className="w-8 h-8 rounded-lg bg-amber-500 text-black flex items-center justify-center font-bold"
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
          )}
        </div>

        {/* Cart Summary & Submit Footer */}
        <div className="p-5 border-t border-white/[0.1] bg-[#101320] space-y-3">
          {cartSummary.count > 0 ? (
            <>
              <Input
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Kitchen note (optional, e.g. less ice, extra spicy)"
                className="h-9 text-xs bg-black/40 border-white/10"
              />
              <div className="space-y-1 text-xs font-mono">
                <div className="flex justify-between text-slate-400">
                  <span>Food Subtotal ({cartSummary.count} items)</span>
                  <span>{formatPaise(cartSummary.subtotalPaise)}</span>
                </div>
                <div className="flex justify-between text-slate-400">
                  <span>Item GST (5% / 12% / 18%)</span>
                  <span>{formatPaise(cartSummary.taxPaise)}</span>
                </div>
                <div className="flex justify-between text-sm font-bold text-white pt-1 border-t border-white/[0.08]">
                  <span>Order Total (Added to Bill)</span>
                  <span className="text-amber-300">{formatPaise(cartSummary.totalPaise)}</span>
                </div>
              </div>
              <Button
                type="button"
                size="lg"
                disabled={submitting}
                onClick={handlePlaceOrder}
                className="w-full h-12 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-black font-extrabold text-sm gap-2 shadow-lg shadow-amber-500/25"
              >
                <Send className="w-4 h-4" />
                <span>
                  {submitting
                    ? "Sending to Kitchen..."
                    : `Place Kitchen Order (${formatPaise(cartSummary.totalPaise)})`}
                </span>
              </Button>
            </>
          ) : (
            <div className="flex items-center justify-center gap-2 text-xs text-slate-400 py-1">
              <ShoppingBag className="w-4 h-4 text-slate-500" />
              <span>Tap &quot;Add&quot; on items above to place a kitchen order</span>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}

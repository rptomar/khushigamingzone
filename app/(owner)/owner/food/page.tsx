"use client";

import React, { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { GlowCard } from "@/components/premium/GlowCard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatPaise } from "@/lib/utils";
import { toast } from "sonner";
import {
  UtensilsCrossed,
  Plus,
  Pencil,
  Trash2,
  ChefHat,
  CheckCircle2,
  AlertTriangle,
  ExternalLink,
  Upload,
} from "lucide-react";

interface FoodItem {
  id: string;
  name: string;
  category: string;
  pricePaise: number;
  gstRate: number;
  isVeg: boolean;
  inStock: boolean;
  prepMinutes: number;
  imageUrl: string | null;
  description: string | null;
}

const CATEGORIES = ["Beverages", "Snacks", "Meals", "Combos"];

export default function OwnerFoodMenuPage() {
  const [foodEnabled, setFoodEnabled] = useState(true);
  const [items, setItems] = useState<FoodItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<FoodItem | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploadingImg, setUploadingImg] = useState(false);

  const [form, setForm] = useState({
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

  const loadData = useCallback(async () => {
    try {
      const res = await fetch("/api/owner/food", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load menu");
      setFoodEnabled(Boolean(data.foodEnabled));
      setItems(data.items || []);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openCreate = () => {
    setEditing(null);
    setForm({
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
    setModalOpen(true);
  };

  const openEdit = (item: FoodItem) => {
    setEditing(item);
    setForm({
      name: item.name,
      category: item.category,
      priceRupees: String(Math.round(item.pricePaise / 100)),
      gstRate: String(item.gstRate),
      isVeg: item.isVeg,
      inStock: item.inStock,
      prepMinutes: String(item.prepMinutes),
      imageUrl: item.imageUrl || "",
      description: item.description || "",
    });
    setModalOpen(true);
  };

  const handleUploadFoodImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingImg(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("folder", "food-items");
      const res = await fetch("/api/uploads", { method: "POST", body: fd });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Upload failed");
      if (json.url) {
        setForm((prev) => ({ ...prev, imageUrl: json.url }));
        toast.success("Item image uploaded to Cloudinary!");
      }
    } catch (err: any) {
      toast.error(err?.message || "Image upload failed");
    } finally {
      setUploadingImg(false);
      e.target.value = "";
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const pricePaise = Math.round(Number(form.priceRupees) * 100);
    if (!form.name.trim() || isNaN(pricePaise) || pricePaise < 100) {
      toast.error("Please enter a valid item name and price (min ₹1)");
      return;
    }

    setSaving(true);
    try {
      const payload = {
        ...(editing ? { id: editing.id } : {}),
        name: form.name.trim(),
        category: form.category,
        pricePaise,
        gstRate: Number(form.gstRate) || 5,
        isVeg: form.isVeg,
        inStock: form.inStock,
        prepMinutes: Math.max(1, Number(form.prepMinutes) || 8),
        imageUrl: form.imageUrl.trim() || null,
        description: form.description.trim() || undefined,
      };
      const res = await fetch("/api/owner/food", {
        method: editing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to save item");
      toast.success(editing ? "Menu item updated" : "Menu item added");
      setModalOpen(false);
      await loadData();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (item: FoodItem) => {
    try {
      const res = await fetch(`/api/owner/food?id=${encodeURIComponent(item.id)}`, {
        method: "DELETE",
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Delete failed");
      if (json.deactivated) {
        toast.info(`${item.name} has past invoices so it was marked Out of Stock.`);
      } else {
        toast.success(`${item.name} deleted`);
      }
      await loadData();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleToggleStock = async (item: FoodItem) => {
    try {
      const res = await fetch("/api/owner/food", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: item.id, inStock: !item.inStock }),
      });
      if (!res.ok) throw new Error("Failed to toggle stock");
      await loadData();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold font-display text-white flex items-center gap-2.5">
            <UtensilsCrossed className="w-6 h-6 text-amber-400" />
            Cafe &amp; Food Menu Builder
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Configure cafe items, per-item GST rates (5% prepared / 18% beverages), and stock for table kiosks.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Link href="/kitchen">
            <Button variant="secondary" size="sm" className="gap-1.5">
              <ChefHat className="w-4 h-4 text-amber-400" />
              Open Kitchen KDS
              <ExternalLink className="w-3 h-3" />
            </Button>
          </Link>
          <Button onClick={openCreate} size="sm" className="gap-1.5">
            <Plus className="w-4 h-4" />
            Add Menu Item
          </Button>
        </div>
      </div>

      {!foodEnabled ? (
        <GlowCard hoverEffect={false} className="p-4 border-amber-500/30 bg-amber-500/5 flex items-center gap-3">
          <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />
          <p className="text-xs text-amber-200">
            Food Ordering is currently <strong>disabled</strong> for your gaming zone by the Super Admin. You can still configure your menu here; once Super Admin turns Food System ON, it will appear on all table kiosks immediately.
          </p>
        </GlowCard>
      ) : (
        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs font-semibold">
          <CheckCircle2 className="w-3.5 h-3.5" />
          Food &amp; Kitchen System is ACTIVE for your Studio
        </div>
      )}

      {loading ? (
        <div className="py-16 text-center text-slate-400 text-sm">Loading cafe menu...</div>
      ) : items.length === 0 ? (
        <GlowCard hoverEffect={false} className="p-12 text-center space-y-3">
          <UtensilsCrossed className="w-10 h-10 text-slate-500 mx-auto" />
          <p className="text-white font-semibold">No menu items yet</p>
          <Button onClick={openCreate} size="sm" className="gap-1.5">
            <Plus className="w-4 h-4" /> Add First Cafe Item
          </Button>
        </GlowCard>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {items.map((item) => (
            <GlowCard
              key={item.id}
              hoverEffect={false}
              className={`p-4 flex flex-col justify-between gap-4 ${
                item.inStock ? "border-white/[0.1]" : "border-rose-500/25 opacity-75"
              }`}
            >
              <div>
                <div className="flex items-start gap-3">
                  <div className="w-16 h-16 rounded-xl overflow-hidden bg-white/[0.04] border border-white/[0.08] flex items-center justify-center shrink-0">
                    {item.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={item.imageUrl}
                        alt={item.name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <UtensilsCrossed className="w-6 h-6 text-amber-400/60" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-white/[0.06] text-slate-300">
                        {item.category}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                            item.isVeg
                              ? "bg-emerald-500/15 text-emerald-300"
                              : "bg-rose-500/15 text-rose-300"
                          }`}
                        >
                          {item.isVeg ? "VEG" : "NON-VEG"}
                        </span>
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-300">
                          GST {item.gstRate}%
                        </span>
                      </div>
                    </div>
                    <h3 className="text-base font-bold text-white mt-2 truncate">{item.name}</h3>
                    {item.description && (
                      <p className="text-xs text-slate-400 mt-1 line-clamp-2">{item.description}</p>
                    )}
                  </div>
                </div>
              </div>

              <div className="space-y-3 pt-2 border-t border-white/[0.06]">
                <div className="flex items-center justify-between">
                  <div>
                    <span className="font-mono text-lg font-bold text-amber-300">
                      {formatPaise(item.pricePaise)}
                    </span>
                    <span className="text-[10px] text-slate-400 ml-1.5">
                      (~{item.prepMinutes}m prep)
                    </span>
                  </div>
                  <button
                    onClick={() => handleToggleStock(item)}
                    className={`text-[11px] font-semibold px-2.5 py-1 rounded-lg border transition-colors ${
                      item.inStock
                        ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-300"
                        : "bg-rose-500/15 border-rose-500/30 text-rose-300"
                    }`}
                  >
                    {item.inStock ? "In Stock" : "Out of Stock"}
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => openEdit(item)}
                    className="flex-1 gap-1.5 text-xs"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    Edit
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => handleDelete(item)}
                    className="text-rose-400 hover:text-rose-300 hover:bg-rose-500/10"
                  >
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </div>
              </div>
            </GlowCard>
          ))}
        </div>
      )}

      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="bg-[#0E1018] border-white/[0.12] text-slate-100">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit Menu Item" : "Add Cafe Menu Item"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSave} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Item Name</label>
              <Input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="e.g. Classic Cold Coffee"
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Category</label>
                <select
                  value={form.category}
                  onChange={(e) => setForm({ ...form, category: e.target.value })}
                  className="w-full h-10 rounded-xl bg-white/[0.04] border border-white/[0.1] px-3 text-sm text-white"
                >
                  {CATEGORIES.map((c) => (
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
                  value={form.priceRupees}
                  onChange={(e) => setForm({ ...form, priceRupees: e.target.value })}
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">GST Rate (%)</label>
                <select
                  value={form.gstRate}
                  onChange={(e) => setForm({ ...form, gstRate: e.target.value })}
                  className="w-full h-10 rounded-xl bg-white/[0.04] border border-white/[0.1] px-3 text-sm text-white"
                >
                  <option value="0" className="bg-[#0E1018]">0% Tax Free</option>
                  <option value="5" className="bg-[#0E1018]">5% Restaurant GST</option>
                  <option value="12" className="bg-[#0E1018]">12% Combo GST</option>
                  <option value="18" className="bg-[#0E1018]">18% Packaged Beverage GST</option>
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
                  value={form.prepMinutes}
                  onChange={(e) => setForm({ ...form, prepMinutes: e.target.value })}
                />
              </div>
            </div>

            <div className="flex items-center gap-6 pt-1">
              <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.isVeg}
                  onChange={(e) => setForm({ ...form, isVeg: e.target.checked })}
                />
                Vegetarian Item
              </label>
              <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.inStock}
                  onChange={(e) => setForm({ ...form, inStock: e.target.checked })}
                />
                Available In Stock
              </label>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Item Image (Upload to Cloudinary or Paste URL)
              </label>
              <div className="flex items-center gap-2">
                {form.imageUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={form.imageUrl}
                    alt="Item Preview"
                    className="w-11 h-11 rounded-xl object-cover border border-white/15 shrink-0"
                  />
                )}
                <Input
                  value={form.imageUrl}
                  onChange={(e) => setForm({ ...form, imageUrl: e.target.value })}
                  placeholder="https://... or upload dish photo"
                  className="flex-1 min-w-0"
                />
                <label className="inline-flex items-center gap-1.5 px-3 h-10 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-xs font-bold text-amber-200 cursor-pointer shrink-0">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploadingImg ? "Uploading..." : "Upload"}</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleUploadFoodImage}
                    className="hidden"
                  />
                </label>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Description</label>
              <Input
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                placeholder="Short tasting description shown on table kiosk"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="ghost" onClick={() => setModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? "Saving..." : editing ? "Save Changes" : "Add Item"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

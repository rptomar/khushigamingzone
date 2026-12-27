"use client";

import React, { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { GlowCard } from "@/components/premium/GlowCard";
import { KhushiLogo } from "@/components/premium/KhushiLogo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { StatusPill } from "@/components/premium/StatusPill";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { formatPaise } from "@/lib/utils";
import { toast } from "sonner";
import {
  QrCode,
  Copy,
  Plus,
  ExternalLink,
  Save,
  Percent,
  DollarSign,
  Tablet,
  Gamepad2,
  Wrench,
  Pencil,
  Trash2,
  AlertTriangle,
  KeyRound,
  Upload,
} from "lucide-react";

export default function OwnerSettingsPage() {
  const router = useRouter();
  const [resources, setResources] = useState<any[]>([]);
  const [plans, setPlans] = useState<any[]>([]);

  // Add Table dialog state
  const [newTableName, setNewTableName] = useState("");
  const [newTableType, setNewTableType] = useState<string>("snooker");
  const [newTableRate, setNewTableRate] = useState<string>("300");
  const [dialogOpen, setDialogOpen] = useState(false);

  // Edit / Delete Table dialog states
  const [editingResource, setEditingResource] = useState<any | null>(null);
  const [editTableName, setEditTableName] = useState("");
  const [editTableType, setEditTableType] = useState("snooker");
  const [editTableRate, setEditTableRate] = useState("300");
  const [editTableStatus, setEditTableStatus] = useState("available");
  const [savingTableEdit, setSavingTableEdit] = useState(false);

  const [deletingResource, setDeletingResource] = useState<any | null>(null);
  const [isDeletingTable, setIsDeletingTable] = useState(false);

  // Active QR preview dialog
  const [qrModalData, setQrModalData] = useState<{ url: string; qr: string; name: string } | null>(null);

  // Business Profile & White-Label Brand Settings
  const [studioName, setStudioName] = useState("");
  const [studioSlug, setStudioSlug] = useState("");
  const [logoUrl, setLogoUrl] = useState("");
  const [brandColor, setBrandColor] = useState("#8B5CF6");
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [upiVpa, setUpiVpa] = useState("ps07gaming@upi");
  const [gstin, setGstin] = useState("27AAACK1234F1Z5");
  const [invoicePrefix, setInvoicePrefix] = useState("PS07");
  const [kioskPin, setKioskPin] = useState("123456");
  const [kioskPairingVersion, setKioskPairingVersion] = useState(1);
  const [rotatingPin, setRotatingPin] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);

  const fetchSettingsData = async () => {
    try {
      const [resResources, resPlans, resTenant] = await Promise.all([
        fetch("/api/resources").then((r) => r.json()),
        fetch("/api/pricing").then((r) => r.json()),
        fetch("/api/owner/settings").then((r) => r.json()),
      ]);

      if (resResources.resources) setResources(resResources.resources);
      if (resPlans.plans) setPlans(resPlans.plans);
      if (resTenant.tenant) {
        setStudioName(resTenant.tenant.name || "");
        setStudioSlug(resTenant.tenant.slug || "");
        setLogoUrl(resTenant.tenant.logoUrl || "");
        setBrandColor(resTenant.tenant.brandColor || "#8B5CF6");
        setUpiVpa(resTenant.tenant.upiVpa || "ps07gaming@upi");
        setGstin(resTenant.tenant.gstin || "");
        setInvoicePrefix(resTenant.tenant.invoicePrefix || "PS07");
        setKioskPin(resTenant.tenant.kioskPin || "123456");
        setKioskPairingVersion(resTenant.tenant.kioskPairingVersion || 1);
      }
    } catch {
      toast.error("Failed to load settings data");
    }
  };

  useEffect(() => {
    fetchSettingsData();
  }, []);

  const handleRotateKioskPin = async () => {
    setRotatingPin(true);
    try {
      const res = await fetch("/api/owner/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "rotate_kiosk_pin" }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to rotate PIN");
      setKioskPin(json.kioskPin);
      setKioskPairingVersion(json.kioskPairingVersion);
      toast.success(`New Kiosk Pairing PIN: ${json.kioskPin}. Unpaired & remote browsers locked out!`);
    } catch (err: any) {
      toast.error(err.message || "Failed to rotate PIN");
    } finally {
      setRotatingPin(false);
    }
  };

  const handleAddTable = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await fetch("/api/resources", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newTableName,
          typeCode: newTableType,
          hourlyRatePaise: Math.round(parseFloat(newTableRate) * 100),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);

      toast.success("New table added successfully!");
      setDialogOpen(false);
      setNewTableName("");
      fetchSettingsData();
    } catch (err: any) {
      toast.error(err.message || "Failed to add table");
    }
  };

  const handleOpenQr = async (token: string, name: string) => {
    try {
      const res = await fetch(`/api/devices/qr?token=${token}`);
      const data = await res.json();
      setQrModalData({
        url: data.fullKioskUrl,
        qr: data.qrDataUrl,
        name,
      });
    } catch {
      toast.error("Failed to generate QR code");
    }
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    toast.success("Kiosk link copied to clipboard!");
  };

  const handleToggleMaintenance = async (resObj: any) => {
    const nextStatus = resObj.status === "maintenance" ? "available" : "maintenance";
    try {
      const res = await fetch("/api/resources", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: resObj.id, status: nextStatus }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      toast.success(
        nextStatus === "maintenance"
          ? `${resObj.name} placed in Maintenance`
          : `${resObj.name} marked Available`
      );
      fetchSettingsData();
    } catch (err: any) {
      toast.error(err.message || "Failed to update station status");
    }
  };

  const openEditTable = (resObj: any) => {
    setEditingResource(resObj);
    setEditTableName(resObj.name);
    setEditTableType(resObj.typeCode || "snooker");
    setEditTableRate(String(Math.round((resObj.hourlyRatePaise || 30000) / 100)));
    setEditTableStatus(
      resObj.status === "maintenance" ? "maintenance" : "available"
    );
  };

  const handleSaveTableEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingResource) return;
    setSavingTableEdit(true);
    try {
      const res = await fetch("/api/resources", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: editingResource.id,
          name: editTableName,
          typeCode: editTableType,
          hourlyRatePaise: Math.round(parseFloat(editTableRate) * 100),
          status:
            editingResource.status === "available" ||
            editingResource.status === "maintenance"
              ? editTableStatus
              : undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to update table");
      toast.success(`Updated '${editTableName}'!`);
      setEditingResource(null);
      fetchSettingsData();
    } catch (err: any) {
      toast.error(err.message || "Failed to update table");
    } finally {
      setSavingTableEdit(false);
    }
  };

  const handleConfirmDeleteTable = async () => {
    if (!deletingResource) return;
    setIsDeletingTable(true);
    try {
      const res = await fetch(
        `/api/resources?id=${encodeURIComponent(deletingResource.id)}`,
        { method: "DELETE" }
      );
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to delete table");
      toast.success(`Deleted '${deletingResource.name}'`);
      setDeletingResource(null);
      fetchSettingsData();
    } catch (err: any) {
      toast.error(err.message || "Could not delete table");
    } finally {
      setIsDeletingTable(false);
    }
  };

  const handleUploadLogo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingLogo(true);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("folder", "logos");
      const res = await fetch("/api/uploads", { method: "POST", body: form });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Upload failed");
      if (json.url) {
        setLogoUrl(json.url);
        toast.success("Logo uploaded! Click Save Studio & Billing Settings to apply everywhere.");
      }
    } catch (err: any) {
      toast.error(err?.message || "Failed to upload logo");
    } finally {
      setUploadingLogo(false);
      e.target.value = "";
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const res = await fetch("/api/owner/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: studioName.trim() || undefined,
          logoUrl: logoUrl.trim() || null,
          brandColor: brandColor.trim() || "#8B5CF6",
          upiVpa,
          gstin,
          invoicePrefix,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to save settings");
      toast.success("Studio branding & billing settings saved!");
      router.refresh();
    } catch (err: any) {
      toast.error(err.message || "Failed to save settings");
    } finally {
      setSavingSettings(false);
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white font-[family-name:var(--font-display)]">
          Gaming Zone Management & Configuration
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          Configure game tables, pair tablet kiosk screens with QR codes, set pricing plans & peak surge hours.
        </p>
      </div>

      <Tabs defaultValue="tables" className="w-full">
        <TabsList className="grid grid-cols-4 w-full max-w-xl h-11 bg-white/[0.04] p-1 border border-white/[0.08]">
          <TabsTrigger value="tables" className="gap-2">
            <Gamepad2 className="w-4 h-4" />
            <span className="hidden sm:inline">Tables & Stations</span>
            <span className="sm:hidden">Tables</span>
          </TabsTrigger>
          <TabsTrigger value="kiosks" className="gap-2">
            <Tablet className="w-4 h-4" />
            <span className="hidden sm:inline">Kiosk Screens</span>
            <span className="sm:hidden">Kiosks</span>
          </TabsTrigger>
          <TabsTrigger value="pricing" className="gap-2">
            <DollarSign className="w-4 h-4" />
            <span className="hidden sm:inline">Pricing & Surge</span>
            <span className="sm:hidden">Pricing</span>
          </TabsTrigger>
          <TabsTrigger value="billing" className="gap-2">
            <Percent className="w-4 h-4" />
            <span className="hidden sm:inline">Brand &amp; Billing</span>
            <span className="sm:hidden">Billing</span>
          </TabsTrigger>
        </TabsList>

        {/* TAB 1: Tables & Stations */}
        <TabsContent value="tables" className="mt-6 space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold text-slate-300">
              Active Gaming Resources ({resources.length})
            </span>

            <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
              <DialogTrigger asChild>
                <Button size="sm" className="gap-1.5 font-bold">
                  <Plus className="w-4 h-4" />
                  <span>Add New Table</span>
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Add Table or Console Station</DialogTitle>
                </DialogHeader>
                <form onSubmit={handleAddTable} className="space-y-4 mt-2">
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Table / Station Name
                    </label>
                    <Input
                      value={newTableName}
                      onChange={(e) => setNewTableName(e.target.value)}
                      placeholder="e.g., Snooker Table 3 (VIP Room)"
                      required
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-300 mb-1">
                        Game Type
                      </label>
                      <select
                        value={newTableType}
                        onChange={(e) => setNewTableType(e.target.value)}
                        className="w-full h-11 rounded-xl bg-white/[0.05] border border-white/10 px-3 text-sm text-white focus:outline-none"
                      >
                        <option value="snooker" className="bg-[#0E0E18]">Snooker</option>
                        <option value="pool" className="bg-[#0E0E18]">Pool</option>
                        <option value="ps5" className="bg-[#0E0E18]">PlayStation 5</option>
                        <option value="table_tennis" className="bg-[#0E0E18]">Table Tennis</option>
                        <option value="carrom" className="bg-[#0E0E18]">Carrom</option>
                        <option value="arcade" className="bg-[#0E0E18]">Arcade</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-300 mb-1">
                        Hourly Rate (₹)
                      </label>
                      <Input
                        type="number"
                        value={newTableRate}
                        onChange={(e) => setNewTableRate(e.target.value)}
                        placeholder="300"
                        required
                      />
                    </div>
                  </div>

                  <Button type="submit" className="w-full mt-2 font-bold">
                    Create Resource & Generate Kiosk Token
                  </Button>
                </form>
              </DialogContent>
            </Dialog>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {resources.map((res) => (
              <GlowCard key={res.id} className="flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-mono px-2 py-0.5 rounded bg-white/[0.06] text-slate-400 uppercase">
                      {res.typeCode}
                    </span>
                    <StatusPill status={res.status} />
                  </div>

                  <h3 className="mt-3 font-bold text-base text-white">
                    {res.name}
                  </h3>

                  <div className="mt-2 text-xl font-extrabold text-transparent bg-clip-text bg-gradient-to-r from-amber-300 to-yellow-500 font-[family-name:var(--font-mono)]">
                    {formatPaise(res.hourlyRatePaise)}/hr
                  </div>
                </div>

                <div className="mt-5 pt-4 border-t border-white/[0.06] flex items-center justify-between text-xs gap-2">
                  <span className="text-slate-400 font-mono truncate">
                    Token: {res.deviceToken}
                  </span>
                  <div className="flex items-center gap-2.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEditTable(res)}
                      className="text-cyan-400 hover:text-cyan-300 flex items-center gap-1 font-medium"
                      title="Edit Table Name, Category or Hourly Rate"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>Edit</span>
                    </button>
                    {(res.status === "available" || res.status === "maintenance") && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleToggleMaintenance(res)}
                          className="text-amber-400 hover:text-amber-300 flex items-center gap-1 font-medium"
                          title={res.status === "maintenance" ? "Restore to Available" : "Set Maintenance Mode"}
                        >
                          <Wrench className="w-3.5 h-3.5" />
                          <span>{res.status === "maintenance" ? "Restore" : "Maint."}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeletingResource(res)}
                          className="text-rose-400 hover:text-rose-300 flex items-center gap-1 font-medium"
                          title="Delete Table"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => handleOpenQr(res.deviceToken, res.name)}
                      className="text-violet-400 hover:text-violet-300 flex items-center gap-1 font-semibold"
                    >
                      <QrCode className="w-3.5 h-3.5" />
                      <span>QR</span>
                    </button>
                  </div>
                </div>
              </GlowCard>
            ))}
          </div>
        </TabsContent>

        {/* TAB 2: Tablet Kiosk Screens & QR Pairing */}
        <TabsContent value="kiosks" className="mt-6 space-y-4">
          <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <KeyRound className="w-5 h-5 text-amber-400 mt-0.5 flex-shrink-0" />
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-bold text-white text-sm">Studio Kiosk Pairing PIN:</span>
                  <span className="px-2.5 py-0.5 rounded-lg bg-black/50 border border-amber-500/40 font-mono text-base font-extrabold text-amber-300 tracking-widest">
                    {kioskPin}
                  </span>
                  <span className="text-[11px] font-mono text-slate-400">
                    (Lock v{kioskPairingVersion})
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-300">
                  Table kiosks stay locked in Incognito and on unverified phones until paired once using this PIN or staff login.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => copyToClipboard(kioskPin)}
                className="gap-1.5 text-xs border-amber-500/30 text-amber-200"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Copy PIN</span>
              </Button>
              <Button
                type="button"
                size="sm"
                variant="destructive"
                disabled={rotatingPin}
                onClick={handleRotateKioskPin}
                className="text-xs font-bold"
              >
                {rotatingPin ? "Rotating..." : "Rotate PIN & Lock All"}
              </Button>
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-violet-600/10 border border-violet-500/20 text-sm text-slate-300 flex items-start gap-3">
            <QrCode className="w-5 h-5 text-violet-400 mt-0.5 flex-shrink-0" />
            <div>
              <span className="font-bold text-white">How Kiosk Pairing Works:</span>
              <p className="mt-1 text-slate-400">
                Each tablet screen mounted on a pool table or PS5 booth runs on a single locked URL with its unique device token. Scan the QR code with your tablet’s camera or open the URL in Chrome/Safari kiosk mode.
              </p>
            </div>
          </div>

          <div className="space-y-3">
            {resources.map((res) => (
              <GlowCard key={res.id} hoverEffect={false} className="p-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <h4 className="font-bold text-white">{res.name}</h4>
                      <StatusPill status={res.status} />
                    </div>
                    <div className="mt-1 flex items-center gap-2 text-xs font-mono text-slate-400">
                      <span>Token: {res.deviceToken}</span>
                      <span>•</span>
                      <span className="text-emerald-400">Ready for Kiosk</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleOpenQr(res.deviceToken, res.name)}
                      className="gap-1.5 text-xs font-semibold"
                    >
                      <QrCode className="w-3.5 h-3.5 text-violet-400" />
                      <span>Pairing QR</span>
                    </Button>

                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        copyToClipboard(`${window.location.origin}/kiosk/${res.deviceToken}`)
                      }
                      className="gap-1.5 text-xs"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy Link</span>
                    </Button>

                    <a
                      href={`/kiosk/${res.deviceToken}`}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <Button size="sm" className="gap-1.5 text-xs font-bold">
                        <span>Launch Kiosk</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </Button>
                    </a>
                  </div>
                </div>
              </GlowCard>
            ))}
          </div>
        </TabsContent>

        {/* TAB 3: Pricing & Peak Surge */}
        <TabsContent value="pricing" className="mt-6 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {plans.map((plan) => (
              <GlowCard key={plan.id} className="p-5">
                <div className="flex items-center justify-between">
                  <h3 className="font-bold text-white text-base">{plan.name}</h3>
                  <span className="text-xs font-mono px-2 py-0.5 rounded bg-white/10 text-violet-300 uppercase">
                    {plan.type}
                  </span>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-3 text-xs">
                  <div className="p-3 rounded-xl bg-white/[0.03] border border-white/[0.06]">
                    <span className="text-slate-400">Standard Rate</span>
                    <div className="text-base font-bold text-amber-400 font-mono mt-0.5">
                      {formatPaise(plan.ratePaise)}/hr
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-white/[0.03] border border-white/[0.06]">
                    <span className="text-slate-400">Min Charge</span>
                    <div className="text-base font-bold text-white font-mono mt-0.5">
                      {formatPaise(plan.minChargePaise)}
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-white/[0.03] border border-white/[0.06]">
                    <span className="text-slate-400">Billing Increment</span>
                    <div className="text-sm font-semibold text-white font-mono mt-0.5">
                      {plan.billingIncrementMin} mins ({plan.rounding})
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-white/[0.03] border border-white/[0.06]">
                    <span className="text-slate-400">Grace Period</span>
                    <div className="text-sm font-semibold text-emerald-400 font-mono mt-0.5">
                      {plan.graceMin} mins free
                    </div>
                  </div>
                </div>

                {/* Peak rules status */}
                <div className="mt-4 pt-3 border-t border-white/[0.06] flex items-center justify-between text-xs">
                  <span className="text-slate-400">Peak Hour Surge:</span>
                  {plan.peakRules?.enabled ? (
                    <span className="font-mono text-cyan-400 font-bold">
                      {plan.peakRules.peakMultiplier}x Surge (Fri-Sun, {plan.peakRules.startHour}:00 - {plan.peakRules.endHour}:00)
                    </span>
                  ) : (
                    <span className="text-slate-500 font-mono">Surge Disabled</span>
                  )}
                </div>
              </GlowCard>
            ))}
          </div>
        </TabsContent>

        {/* TAB 4: STUDIO BRANDING, UPI & GST */}
        <TabsContent value="billing" className="mt-6 max-w-2xl space-y-4">
          <GlowCard className="p-6">
            <form onSubmit={handleSaveProfile} className="space-y-5">
              <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/[0.08] space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-bold uppercase tracking-wider text-violet-300">
                      Studio White-Label Branding
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Shown across all Table Kiosks, Reception, Kitchen Display, Customer Portal &amp; GST Invoices.
                    </div>
                  </div>
                  <div className="px-3 py-2 rounded-xl bg-black/50 border border-white/10">
                    <KhushiLogo
                      size="sm"
                      href=""
                      name={studioName || "Gaming Studio"}
                      logoUrl={logoUrl}
                      brandColor={brandColor}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Studio Display Name
                    </label>
                    <Input
                      value={studioName}
                      onChange={(e) => setStudioName(e.target.value)}
                      placeholder="e.g. Velocity Cue Sports Club"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Brand Accent Color
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={brandColor}
                        onChange={(e) => setBrandColor(e.target.value)}
                        className="h-10 w-12 rounded-xl bg-black/40 border border-white/10 p-1 cursor-pointer"
                      />
                      <Input
                        value={brandColor}
                        onChange={(e) => setBrandColor(e.target.value)}
                        className="font-mono"
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Studio Logo (Upload PNG/JPG or paste Image URL)
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    <Input
                      value={logoUrl}
                      onChange={(e) => setLogoUrl(e.target.value)}
                      placeholder="https://... or upload logo image"
                      className="flex-1 min-w-[200px]"
                    />
                    <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] border border-white/10 text-xs font-semibold text-white cursor-pointer">
                      <Upload className="w-3.5 h-3.5 text-cyan-400" />
                      <span>{uploadingLogo ? "Uploading..." : "Upload Logo"}</span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleUploadLogo}
                        className="hidden"
                      />
                    </label>
                    {logoUrl && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setLogoUrl("")}
                        className="text-xs text-rose-400"
                      >
                        Reset
                      </Button>
                    )}
                  </div>
                </div>

                {studioSlug && typeof window !== "undefined" && (
                  <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-cyan-500/10 border border-cyan-500/25 text-[11px]">
                    <span className="text-cyan-200 truncate">
                      Branded Customer Portal: <code className="text-white font-mono">{window.location.origin}/customer?studio={studioSlug}</code>
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => copyToClipboard(`${window.location.origin}/customer?studio=${studioSlug}`)}
                      className="h-7 text-[11px] text-cyan-300 shrink-0 gap-1"
                    >
                      <Copy className="w-3 h-3" />
                      <span>Copy</span>
                    </Button>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Gaming Zone UPI VPA (For Dynamic QR Code Generation)
                </label>
                <Input
                  value={upiVpa}
                  onChange={(e) => setUpiVpa(e.target.value)}
                  placeholder="merchant@upi"
                  required
                />
                <span className="text-[11px] text-slate-500 mt-1 block">
                  All table kiosks generate UPI payment QR deep links directly to this VPA.
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    GSTIN
                  </label>
                  <Input
                    value={gstin}
                    onChange={(e) => setGstin(e.target.value)}
                    placeholder="27AAACK1234F1Z5"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Invoice Prefix
                  </label>
                  <Input
                    value={invoicePrefix}
                    onChange={(e) => setInvoicePrefix(e.target.value)}
                    placeholder="KGZ"
                    required
                  />
                </div>
              </div>

              <div className="p-3 rounded-xl bg-white/[0.03] border border-white/[0.06] text-xs text-slate-400">
                <span className="font-bold text-white">GST Calculation:</span> Invoices automatically calculate 18% GST (CGST 9% + SGST 9%) on total play time according to Indian taxation standards.
              </div>

              <Button type="submit" disabled={savingSettings} className="w-full gap-2 font-bold mt-2">
                <Save className="w-4 h-4" />
                <span>{savingSettings ? "Saving..." : "Save Invoicing Configuration"}</span>
              </Button>
            </form>
          </GlowCard>
        </TabsContent>
      </Tabs>

      {/* QR Code Modal for Pairing */}
      {qrModalData && (
        <Dialog open={!!qrModalData} onOpenChange={() => setQrModalData(null)}>
          <DialogContent className="max-w-sm text-center">
            <DialogHeader>
              <DialogTitle className="text-center">{qrModalData.name}</DialogTitle>
            </DialogHeader>
            <div className="flex flex-col items-center py-4">
              <div className="p-3 rounded-2xl bg-white shadow-xl">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={qrModalData.qr}
                  alt="Kiosk QR"
                  className="w-56 h-56 object-contain"
                />
              </div>

              <p className="mt-4 text-xs text-slate-400 max-w-xs">
                Point the tablet camera at this QR code to instantly launch this table’s locked kiosk screen.
              </p>

              <div className="mt-4 w-full flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => copyToClipboard(qrModalData.url)}
                  className="flex-1 gap-1 text-xs"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy URL</span>
                </Button>

                <a
                  href={qrModalData.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1"
                >
                  <Button size="sm" className="w-full gap-1 text-xs font-bold">
                    <span>Open</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </Button>
                </a>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}

      {/* Edit Existing Table Modal */}
      {editingResource && (
        <Dialog open={!!editingResource} onOpenChange={(o) => !o && setEditingResource(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Edit Table / Station</DialogTitle>
            </DialogHeader>
            <form onSubmit={handleSaveTableEdit} className="space-y-4 mt-2">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Table / Station Name
                </label>
                <Input
                  value={editTableName}
                  onChange={(e) => setEditTableName(e.target.value)}
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Game Type
                  </label>
                  <select
                    value={editTableType}
                    onChange={(e) => setEditTableType(e.target.value)}
                    className="w-full h-11 rounded-xl bg-white/[0.05] border border-white/10 px-3 text-sm text-white focus:outline-none"
                  >
                    <option value="snooker" className="bg-[#0E0E18]">Snooker</option>
                    <option value="pool" className="bg-[#0E0E18]">Pool</option>
                    <option value="ps5" className="bg-[#0E0E18]">PlayStation 5</option>
                    <option value="table_tennis" className="bg-[#0E0E18]">Table Tennis</option>
                    <option value="carrom" className="bg-[#0E0E18]">Carrom</option>
                    <option value="arcade" className="bg-[#0E0E18]">Arcade</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Hourly Rate (₹)
                  </label>
                  <Input
                    type="number"
                    min="10"
                    value={editTableRate}
                    onChange={(e) => setEditTableRate(e.target.value)}
                    required
                  />
                </div>
              </div>

              {(editingResource.status === "available" ||
                editingResource.status === "maintenance") && (
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Operational Status
                  </label>
                  <select
                    value={editTableStatus}
                    onChange={(e) => setEditTableStatus(e.target.value)}
                    className="w-full h-11 rounded-xl bg-white/[0.05] border border-white/10 px-3 text-sm text-white focus:outline-none"
                  >
                    <option value="available" className="bg-[#0E0E18]">Available</option>
                    <option value="maintenance" className="bg-[#0E0E18]">Under Maintenance</option>
                  </select>
                </div>
              )}

              <div className="flex gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setEditingResource(null)}
                  className="flex-1"
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={savingTableEdit} className="flex-1 font-bold">
                  {savingTableEdit ? "Saving..." : "Save Changes"}
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      )}

      {/* Confirm Delete Table Modal */}
      {deletingResource && (
        <Dialog open={!!deletingResource} onOpenChange={(o) => !o && setDeletingResource(null)}>
          <DialogContent className="max-w-sm">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-rose-400">
                <AlertTriangle className="w-5 h-5" />
                <span>Delete Table?</span>
              </DialogTitle>
            </DialogHeader>
            <div className="space-y-4 text-xs text-slate-300 pt-1">
              <p>
                Are you sure you want to delete <strong className="text-white">{deletingResource.name}</strong>? Its kiosk screen (<span className="font-mono text-violet-300">{deletingResource.deviceToken}</span>) will be deactivated, while past financial invoices remain safely preserved.
              </p>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  onClick={() => setDeletingResource(null)}
                  className="flex-1"
                >
                  Cancel
                </Button>
                <Button
                  variant="destructive"
                  disabled={isDeletingTable}
                  onClick={handleConfirmDeleteTable}
                  className="flex-1 font-bold"
                >
                  {isDeletingTable ? "Deleting..." : "Yes, Delete Table"}
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

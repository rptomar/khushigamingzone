"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useLive } from "@/lib/hooks/useLive";
import { KhushiLogo } from "@/components/premium/KhushiLogo";
import { formatPaise } from "@/lib/utils";
import {
  Layers,
  Building2,
  Tv,
  Plus,
  TrendingUp,
  ShieldCheck,
  Search,
  ExternalLink,
  Power,
  RefreshCw,
  Globe,
  Sparkles,
  CheckCircle2,
  UserCheck,
  Users,
  Gamepad2,
  Crown,
  AlertTriangle,
  MapPin,
  UtensilsCrossed,
  KeyRound,
  Copy,
  Upload,
  MessageCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { toast } from "sonner";

export default function PlatformResellerPage() {
  const [search, setSearch] = useState("");
  const [onboardModalOpen, setOnboardModalOpen] = useState(false);
  const [inspectModalOpen, setInspectModalOpen] = useState(false);
  const [inspectData, setInspectData] = useState<any | null>(null);
  const [inspectLoading, setInspectLoading] = useState(false);
  const [inspectTab, setInspectTab] = useState<"overview" | "tables" | "games" | "users" | "customers">("overview");
  const [isSubmitting, setIsSubmitting] = useState(false);

  // New Tenant Form State
  const [tenantName, setTenantName] = useState("");
  const [slug, setSlug] = useState("");
  const [logoUrl, setLogoUrl] = useState("");
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [brandColor, setBrandColor] = useState("#8B5CF6");
  const [city, setCity] = useState("New Delhi");
  const [outletsCount, setOutletsCount] = useState(1);
  const [tablesCount, setTablesCount] = useState(6);
  const [selectedPlan, setSelectedPlan] = useState("Professional");
  const [ownerEmail, setOwnerEmail] = useState("");
  const [ownerPhone, setOwnerPhone] = useState("");
  const [foodEnabled, setFoodEnabled] = useState(true);
  const [provisionedCreds, setProvisionedCreds] = useState<{
    studioName: string;
    slug: string;
    kioskPin: string;
    loginUrl: string;
    accounts: Array<{ role: string; label: string; email: string; password: string; panelUrl: string }>;
    kioskUrls: Array<{ tableName: string; url: string }>;
  } | null>(null);
  const [credActionBusy, setCredActionBusy] = useState<string | null>(null);
  const [resetPasswordsMap, setResetPasswordsMap] = useState<Record<string, string>>({});
  const [inspectLogoUploading, setInspectLogoUploading] = useState(false);

  const { data, isLoading, mutate } = useLive<any>("/api/platform/tenants", {
    refreshInterval: 5000,
  });

  const tenants = data?.tenants || [];
  const metrics = data?.metrics || {
    totalTenants: 5,
    activeTenants: 4,
    totalOutlets: 7,
    totalTables: 35,
    mrrPaise: 1699700,
    arrPaise: 20396400,
  };

  const filteredTenants = tenants.filter(
    (t: any) =>
      t.name.toLowerCase().includes(search.toLowerCase()) ||
      t.city.toLowerCase().includes(search.toLowerCase()) ||
      t.slug.toLowerCase().includes(search.toLowerCase())
  );

  const handleToggleStatus = async (tenant: any) => {
    const nextStatus = tenant.status === "active" ? "suspended" : "active";
    try {
      const res = await fetch("/api/platform/tenants", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tenantId: tenant.id,
          status: nextStatus,
        }),
      });

      if (!res.ok) throw new Error("Failed to update status");

      toast.success(
        `Tenant '${tenant.name}' is now ${nextStatus.toUpperCase()}`
      );
      mutate();
    } catch (err: any) {
      toast.error(err.message || "Failed to update tenant status");
    }
  };

  const handleToggleFood = async (tenant: any) => {
    const nextVal = !tenant.foodEnabled;
    try {
      const res = await fetch("/api/platform/tenants", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tenantId: tenant.id,
          foodEnabled: nextVal,
        }),
      });
      if (!res.ok) throw new Error("Failed to toggle Food System");
      toast.success(
        `Food & Kitchen system ${nextVal ? "ENABLED" : "DISABLED"} for '${tenant.name}'`
      );
      mutate();
      if (inspectData?.tenant?.id === tenant.id) {
        setInspectData({
          ...inspectData,
          tenant: { ...inspectData.tenant, foodEnabled: nextVal },
        });
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to toggle Food System");
    }
  };

  const handleImpersonate = async (tenant: any) => {
    setInspectModalOpen(true);
    setInspectLoading(true);
    setInspectTab("overview");
    setInspectData(null);
    try {
      const res = await fetch(
        `/api/platform/tenants?inspectTenantId=${encodeURIComponent(tenant.id)}`
      );
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to inspect tenant");
      setInspectData(json.inspection);
    } catch (err: any) {
      toast.error(err.message || "Failed to load remote tenant telemetry");
      setInspectModalOpen(false);
    } finally {
      setInspectLoading(false);
    }
  };

  const handleUploadOnboardLogo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingLogo(true);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("folder", "logos");
      const res = await fetch("/api/uploads", { method: "POST", body: form });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Logo upload failed");
      if (json.url) {
        setLogoUrl(json.url);
        toast.success("Studio logo uploaded to Cloudinary!");
      }
    } catch (err: any) {
      toast.error(err?.message || "Failed to upload logo");
    } finally {
      setUploadingLogo(false);
      e.target.value = "";
    }
  };

  const handleOnboardSubmit = async () => {
    if (!tenantName || !slug) {
      toast.error("Please enter a business name and slug");
      return;
    }

    setIsSubmitting(true);
    try {
      const feeRupees = selectedPlan === "Enterprise" ? 8999 : selectedPlan === "Professional" ? 4999 : 2999;
      const res = await fetch("/api/platform/tenants", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: tenantName,
          slug: slug.toLowerCase().replace(/[^a-z0-9]/g, "-"),
          logoUrl: logoUrl.trim() || undefined,
          brandColor: brandColor.trim() || "#8B5CF6",
          city,
          outletsCount,
          tablesCount,
          planName: `${selectedPlan} (₹${feeRupees.toLocaleString("en-IN")}/mo)`,
          monthlyFeeRupees: feeRupees,
          ownerEmail: ownerEmail || `contact@${slug.toLowerCase()}.com`,
          ownerPhone: ownerPhone || "9876543210",
          foodEnabled,
        }),
      });

      if (!res.ok) throw new Error("Onboarding failed");
      const json = await res.json();

      toast.success("Gaming Zone Onboarded!", {
        description: `'${tenantName}' provisioned with 4 panel logins and a Kiosk Pairing PIN.`,
      });

      setOnboardModalOpen(false);
      setTenantName("");
      setSlug("");
      setLogoUrl("");
      setBrandColor("#8B5CF6");
      setOwnerEmail("");
      setOwnerPhone("");
      setFoodEnabled(true);
      if (json.credentials) {
        setProvisionedCreds(json.credentials);
      }
      mutate();
    } catch (err: any) {
      toast.error(err.message || "Failed to onboard gaming lounge");
    } finally {
      setIsSubmitting(false);
    }
  };

  const copyText = (text: string, label = "Copied to clipboard") => {
    navigator.clipboard.writeText(text);
    toast.success(label);
  };

  const shareOnWhatsApp = (text: string, rawPhone?: string | null) => {
    const digits = (rawPhone || "").replace(/\D/g, "").slice(-10);
    const waTarget = digits.length === 10 ? `https://wa.me/91${digits}` : "https://wa.me/";
    const url = `${waTarget}?text=${encodeURIComponent(text)}`;
    window.open(url, "_blank", "noopener,noreferrer");
  };

  const buildStudioCredentialsMessage = (inspection: any) => {
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    const t = inspection.tenant;
    const usersList = inspection.users || [];
    const lines = [
      `*${t.name}* — Staff Access & Setup Credentials`,
      ``,
      `Staff Login Portal: ${origin}/login`,
      `Customer Portal: ${origin}/customer?studio=${t.slug}`,
      `Studio Kiosk Pairing PIN: ${t.kioskPin || "123456"}`,
      ``,
      `*Staff Panel Credentials:*`,
      ...usersList.map((u: any) => {
        const pw = resetPasswordsMap[u.id] || u.password || "(click Reset Password to set)";
        const route =
          u.role === "kitchen"
            ? "/kitchen"
            : u.role === "receptionist"
            ? "/reception"
            : u.role === "super_admin" || u.role === "reseller"
            ? "/platform"
            : "/owner";
        return `• ${u.role.toUpperCase()} (${route})\n  Email: ${u.email}\n  Password: ${pw}`;
      }),
    ];
    if (inspection.resources?.length > 0) {
      lines.push(``);
      lines.push(`*Table Kiosk Screens (Requires PIN ${t.kioskPin || "123456"}):*`);
      inspection.resources.forEach((r: any) => {
        lines.push(`• ${r.name}: ${origin}/kiosk/${r.deviceToken}`);
      });
    }
    return lines.join("\n");
  };

  const handleInspectLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !inspectData?.tenant?.id) return;
    setInspectLogoUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("folder", "logos");
      const upRes = await fetch("/api/uploads", { method: "POST", body: fd });
      const upJson = await upRes.json();
      if (!upRes.ok) throw new Error(upJson.error || "Logo upload failed");

      const patchRes = await fetch("/api/platform/tenants", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tenantId: inspectData.tenant.id,
          logoUrl: upJson.url,
        }),
      });
      const patchJson = await patchRes.json();
      if (!patchRes.ok) throw new Error(patchJson.error || "Failed to save studio logo");

      setInspectData({
        ...inspectData,
        tenant: { ...inspectData.tenant, logoUrl: patchJson.tenant?.logoUrl || upJson.url },
      });
      toast.success("Studio logo uploaded to Cloudinary and applied!");
      mutate();
    } catch (err: any) {
      toast.error(err?.message || "Failed to update studio logo");
    } finally {
      setInspectLogoUploading(false);
      e.target.value = "";
    }
  };

  const handleInspectBrandingPatch = async (patch: { logoUrl?: string | null; brandColor?: string }) => {
    if (!inspectData?.tenant?.id) return;
    try {
      const res = await fetch("/api/platform/tenants", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tenantId: inspectData.tenant.id, ...patch }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Branding update failed");
      setInspectData({
        ...inspectData,
        tenant: {
          ...inspectData.tenant,
          ...(patch.logoUrl !== undefined ? { logoUrl: json.tenant?.logoUrl ?? patch.logoUrl } : {}),
          ...(patch.brandColor !== undefined ? { brandColor: json.tenant?.brandColor ?? patch.brandColor } : {}),
        },
      });
      toast.success("Studio branding updated!");
      mutate();
    } catch (err: any) {
      toast.error(err?.message || "Failed to update branding");
    }
  };

  const handleRevealMissingPasswords = async (tenant: any) => {
    setCredActionBusy("reveal_missing");
    try {
      const res = await fetch("/api/platform/tenants/credentials", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reset_missing_passwords", tenantId: tenant.id }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to generate passwords");
      if (Array.isArray(json.credentials) && json.credentials.length > 0) {
        const nextMap: Record<string, string> = {};
        for (const c of json.credentials) {
          nextMap[c.userId] = c.password;
        }
        setResetPasswordsMap((prev) => ({ ...prev, ...nextMap }));
        toast.success(`Generated & revealed ${json.credentials.length} staff password(s)!`);
        handleImpersonate(tenant);
      } else {
        toast.info("All staff passwords are already visible below.");
      }
    } catch (err: any) {
      toast.error(err?.message || "Failed to reveal passwords");
    } finally {
      setCredActionBusy(null);
    }
  };

  const handleResetUserPassword = async (tenantId: string, userId: string) => {
    setCredActionBusy(userId);
    try {
      const res = await fetch("/api/platform/tenants/credentials", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reset_user_password", tenantId, userId }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Reset failed");
      setResetPasswordsMap((prev) => ({
        ...prev,
        [userId]: json.credential.password,
      }));
      toast.success(`Password reset for ${json.credential.email}! Copy it now.`);
    } catch (err: any) {
      toast.error(err.message || "Failed to reset password");
    } finally {
      setCredActionBusy(null);
    }
  };

  const handleRotateStudioKioskPin = async (tenantId: string) => {
    setCredActionBusy("rotate_pin");
    try {
      const res = await fetch("/api/platform/tenants/credentials", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "rotate_kiosk_pin", tenantId }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "PIN rotation failed");
      if (inspectData?.tenant?.id === tenantId) {
        setInspectData({
          ...inspectData,
          tenant: {
            ...inspectData.tenant,
            kioskPin: json.kioskPin,
            kioskPairingVersion: json.kioskPairingVersion,
          },
        });
      }
      toast.success(`New Kiosk PIN: ${json.kioskPin}. Unpaired tablets locked out!`);
    } catch (err: any) {
      toast.error(err.message || "Failed to rotate Kiosk PIN");
    } finally {
      setCredActionBusy(null);
    }
  };

  const handleProvisionMissingRoles = async (tenant: any) => {
    setCredActionBusy("provision_roles");
    try {
      const res = await fetch("/api/platform/tenants/credentials", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "provision_missing_roles", tenantId: tenant.id }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Provision failed");
      if (json.createdAccounts?.length > 0) {
        setProvisionedCreds({
          studioName: tenant.name,
          slug: tenant.slug,
          kioskPin: json.kioskPin || tenant.kioskPin || "123456",
          loginUrl: "/login",
          accounts: json.createdAccounts,
          kioskUrls: (inspectData?.resources || []).map((r: any) => ({
            tableName: r.name,
            url: `/kiosk/${r.deviceToken}`,
          })),
        });
        toast.success(`Created ${json.createdAccounts.length} new staff account(s)!`);
        handleImpersonate(tenant);
      } else {
        toast.info("All 4 panel roles (Owner, Manager, Reception, Kitchen) already exist!");
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to provision staff roles");
    } finally {
      setCredActionBusy(null);
    }
  };

  return (
    <div className="space-y-8 pb-16">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
              SaaS Tenant Fleet & Reseller Network
            </h1>
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-cyan-500/10 text-cyan-400 border border-cyan-500/30">
              Ps07 Gaming Reseller
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-1 max-w-2xl">
            My client (Ps07 Gaming Arena) operates as Tenant #1 and Master Reseller, provisioning autonomous gaming zone instances across malls and clubs.
          </p>
        </div>

        <Button
          onClick={() => setOnboardModalOpen(true)}
          size="sm"
          className="gap-2 bg-gradient-to-r from-cyan-600 to-violet-600 hover:from-cyan-500 hover:to-violet-500 text-white font-bold text-xs"
        >
          <Plus className="w-4 h-4" />
          <span>Onboard New Gaming Lounge</span>
        </Button>
      </div>

      {/* Reseller KPI Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 rounded-2xl bg-[#0E0E18] border border-white/[0.08]">
          <div className="text-xs text-slate-400 mb-1">Onboarded Gaming Zones</div>
          <div className="text-2xl sm:text-3xl font-black font-mono text-white">
            {metrics.totalTenants}
          </div>
          <p className="text-[11px] text-emerald-400 mt-2 font-medium">
            {metrics.activeTenants} Active Subscriptions
          </p>
        </div>

        <div className="p-5 rounded-2xl bg-[#0E0E18] border border-white/[0.08]">
          <div className="text-xs text-slate-400 mb-1">Stations & Tables Managed</div>
          <div className="text-2xl sm:text-3xl font-black font-mono text-cyan-400">
            {metrics.totalTables} <span className="text-xs text-slate-400 font-sans">tables</span>
          </div>
          <p className="text-[11px] text-slate-500 mt-2">
            Across {metrics.totalOutlets} mall branches
          </p>
        </div>

        <div className="p-5 rounded-2xl bg-[#0E0E18] border border-white/[0.08]">
          <div className="text-xs text-slate-400 mb-1">SaaS Recurring Revenue (MRR)</div>
          <div className="text-2xl sm:text-3xl font-black font-mono text-emerald-400">
            {formatPaise(metrics.mrrPaise)}
          </div>
          <p className="text-[11px] text-slate-500 mt-2">Earned monthly by Ps07 Reseller</p>
        </div>

        <div className="p-5 rounded-2xl bg-[#0E0E18] border border-white/[0.08]">
          <div className="text-xs text-slate-400 mb-1">Annual Run Rate (ARR)</div>
          <div className="text-2xl sm:text-3xl font-black font-mono text-violet-400">
            {formatPaise(metrics.arrPaise)}
          </div>
          <p className="text-[11px] text-slate-500 mt-2">Projected annual platform yield</p>
        </div>
      </div>

      {/* Search Input */}
      <div className="relative bg-[#0E0E18] p-3 rounded-2xl border border-white/[0.08]">
        <Search className="w-4 h-4 text-slate-400 absolute left-6 top-1/2 -translate-y-1/2" />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Filter tenants by name, city, or subdomain slug..."
          className="pl-10 bg-black/40 border-white/10 text-xs h-9 text-white placeholder:text-slate-500 rounded-xl"
        />
      </div>

      {/* Tenants Table */}
      <div className="rounded-2xl bg-[#0E0E18] border border-white/[0.08] overflow-hidden">
        {isLoading && !data ? (
          <div className="py-20 flex flex-col items-center justify-center gap-3">
            <RefreshCw className="w-6 h-6 text-cyan-400 animate-spin" />
            <p className="text-xs text-slate-400">Loading reseller fleet...</p>
          </div>
        ) : filteredTenants.length === 0 ? (
          <div className="py-20 text-center text-slate-400 text-sm">
            No gaming zones match your search criteria.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-white/[0.02] border-b border-white/[0.08] text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                <tr>
                  <th className="py-3.5 px-4">Gaming Zone Name</th>
                  <th className="py-3.5 px-4">Location / Slug</th>
                  <th className="py-3.5 px-4">Capacity</th>
                  <th className="py-3.5 px-4">Subscription Plan</th>
                  <th className="py-3.5 px-4">Food System</th>
                  <th className="py-3.5 px-4">Status</th>
                  <th className="py-3.5 px-4 text-center">Remote Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {filteredTenants.map((t: any) => {
                  const isActive = t.status === "active";
                  const isTrial = t.status === "trial";
                  const isMaster = t.id === "tenant-kgz-001";

                  return (
                    <tr key={t.id} className="hover:bg-white/[0.02] transition-colors">
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-white flex items-center gap-2">
                          {t.name}
                          {isMaster && (
                            <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-violet-500/20 text-violet-300 border border-violet-500/40">
                              HQ / Reseller
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-400 mt-0.5 font-mono">
                          {t.ownerEmail} • +91 {t.ownerPhone}
                        </div>
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="text-slate-300 font-medium">{t.city}</div>
                        <div className="font-mono text-cyan-400 text-[10px]">
                          app.ps07gaming.com/{t.slug}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 font-mono text-slate-200">
                        <div>{t.tablesCount} Tables</div>
                        <div className="text-[10px] text-slate-500">
                          {t.outletsCount} {t.outletsCount === 1 ? "branch" : "branches"}
                        </div>
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-slate-200">{t.planName}</div>
                        <div className="font-mono text-emerald-400 font-bold text-[11px]">
                          {t.monthlyFeePaise > 0 ? formatPaise(t.monthlyFeePaise) + "/mo" : "Master License"}
                        </div>
                      </td>

                      <td className="py-3.5 px-4">
                        <button
                          type="button"
                          onClick={() => handleToggleFood(t)}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold border transition-colors ${t.foodEnabled
                              ? "bg-amber-500/15 text-amber-300 border-amber-500/40 hover:bg-amber-500/25"
                              : "bg-white/[0.04] text-slate-400 border-white/10 hover:bg-white/[0.08]"
                            }`}
                          title="Click to toggle Food Ordering & Kitchen Panel for this studio"
                        >
                          <UtensilsCrossed className="w-3 h-3" />
                          <span>{t.foodEnabled ? "FOOD ON" : "FOOD OFF"}</span>
                        </button>
                      </td>

                      <td className="py-3.5 px-4">
                        <span
                          className={`inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase ${isActive
                              ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/30"
                              : isTrial
                                ? "bg-amber-500/10 text-amber-300 border border-amber-500/30"
                                : "bg-rose-500/10 text-rose-400 border border-rose-500/30"
                            }`}
                        >
                          {t.status}
                        </span>
                      </td>

                      <td className="py-3.5 px-4 text-center">
                        <div className="flex items-center justify-center gap-2">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleImpersonate(t)}
                            className="gap-1 text-[11px] h-7 border-white/10 hover:bg-cyan-600/20 text-cyan-300"
                          >
                            <ExternalLink className="w-3 h-3" />
                            <span>Inspect</span>
                          </Button>

                          {!isMaster && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => handleToggleStatus(t)}
                              className={`gap-1 text-[11px] h-7 ${isActive
                                  ? "border-rose-500/30 text-rose-400 hover:bg-rose-500/10"
                                  : "border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/10"
                                }`}
                            >
                              <Power className="w-3 h-3" />
                              <span>{isActive ? "Suspend" : "Resume"}</span>
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Multi-Tenancy Scoping Architecture Card */}
      <div className="p-6 rounded-2xl bg-gradient-to-r from-cyan-950/20 via-[#0E0E18] to-violet-950/20 border border-white/[0.08]">
        <h3 className="text-base font-bold text-white mb-2 flex items-center gap-2">
          <ShieldCheck className="w-5 h-5 text-cyan-400" />
          Strict Row-Level Multi-Tenant Scoping Guarantee
        </h3>
        <p className="text-xs text-slate-400 max-w-3xl leading-relaxed">
          Every query in Ps07 Gaming Arena OS is routed through <code className="text-cyan-300 bg-white/[0.05] px-1.5 py-0.5 rounded">lib/db/scoped.ts</code> with a cryptographically verified tenant ID. Independent gaming zones can never leak customer data, table revenues, or telemetry to each other, ensuring full enterprise confidentiality.
        </p>
      </div>

      {/* Onboard Modal */}
      <Dialog open={onboardModalOpen} onOpenChange={setOnboardModalOpen}>
        <DialogContent className="bg-[#0E0E18] border border-white/10 text-white max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Building2 className="w-5 h-5 text-cyan-400" />
              Onboard Client Gaming Zone
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4 py-2 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-slate-300 font-semibold block mb-1">
                  Gaming Lounge Name
                </label>
                <Input
                  value={tenantName}
                  onChange={(e) => {
                    setTenantName(e.target.value);
                    if (!slug) setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9]/g, "-"));
                  }}
                  placeholder="e.g. Royal Cue Lounge"
                  className="bg-black/40 border-white/10 text-white h-9"
                />
              </div>

              <div>
                <label className="text-slate-300 font-semibold block mb-1">
                  URL Subdomain Slug
                </label>
                <Input
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                  placeholder="e.g. royal-cue"
                  className="bg-black/40 border-white/10 text-white font-mono h-9"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="text-slate-300 font-semibold block mb-1">City / Region</label>
                <Input
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="e.g. Mumbai"
                  className="bg-black/40 border-white/10 text-white h-9"
                />
              </div>

              <div>
                <label className="text-slate-300 font-semibold block mb-1">Outlets</label>
                <Input
                  type="number"
                  min="1"
                  value={outletsCount}
                  onChange={(e) => setOutletsCount(parseInt(e.target.value) || 1)}
                  className="bg-black/40 border-white/10 text-white font-mono h-9"
                />
              </div>

              <div>
                <label className="text-slate-300 font-semibold block mb-1">Tables</label>
                <Input
                  type="number"
                  min="1"
                  value={tablesCount}
                  onChange={(e) => setTablesCount(parseInt(e.target.value) || 1)}
                  className="bg-black/40 border-white/10 text-white font-mono h-9"
                />
              </div>
            </div>

            <div>
              <label className="text-slate-300 font-semibold block mb-1">
                SaaS Subscription Plan
              </label>
              <select
                value={selectedPlan}
                onChange={(e) => setSelectedPlan(e.target.value)}
                className="w-full bg-black/40 border border-white/10 text-white text-xs rounded-xl p-2.5 h-10 focus:outline-none focus:border-cyan-500"
              >
                <option value="Starter" className="bg-[#0E0E18]">
                  Starter Arena (Up to 5 tables) — ₹2,999/month
                </option>
                <option value="Professional" className="bg-[#0E0E18]">
                  Professional Arena (Up to 10 tables) — ₹4,999/month (Recommended)
                </option>
                <option value="Enterprise" className="bg-[#0E0E18]">
                  Enterprise Arena (Unlimited tables & multi-outlet) — ₹8,999/month
                </option>
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-slate-300 font-semibold block mb-1">
                  Studio Logo (Upload to Cloudinary or Paste URL)
                </label>
                <div className="flex items-center gap-2">
                  {logoUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={logoUrl}
                      alt="Studio Logo Preview"
                      className="w-9 h-9 rounded-lg object-cover border border-white/15 shrink-0"
                    />
                  )}
                  <Input
                    value={logoUrl}
                    onChange={(e) => setLogoUrl(e.target.value)}
                    placeholder="https://... or upload logo"
                    className="bg-black/40 border-white/10 text-white h-9 flex-1 min-w-0"
                  />
                  <label className="inline-flex items-center gap-1 px-2.5 h-9 rounded-lg bg-cyan-600/20 hover:bg-cyan-600/30 border border-cyan-500/40 text-cyan-200 font-bold cursor-pointer shrink-0">
                    <Upload className="w-3.5 h-3.5" />
                    <span>{uploadingLogo ? "..." : "Upload"}</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleUploadOnboardLogo}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              <div>
                <label className="text-slate-300 font-semibold block mb-1">
                  Studio Brand Color
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={brandColor}
                    onChange={(e) => setBrandColor(e.target.value)}
                    className="h-9 w-11 rounded-lg bg-black/40 border border-white/10 p-1 cursor-pointer"
                  />
                  <Input
                    value={brandColor}
                    onChange={(e) => setBrandColor(e.target.value)}
                    className="bg-black/40 border-white/10 text-white font-mono h-9"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-slate-300 font-semibold block mb-1">
                  Owner Email
                </label>
                <Input
                  type="email"
                  value={ownerEmail}
                  onChange={(e) => setOwnerEmail(e.target.value)}
                  placeholder="owner@lounge.com"
                  className="bg-black/40 border-white/10 text-white h-9"
                />
              </div>

              <div>
                <label className="text-slate-300 font-semibold block mb-1">
                  Owner Phone (+91)
                </label>
                <Input
                  value={ownerPhone}
                  onChange={(e) => setOwnerPhone(e.target.value)}
                  placeholder="9876543210"
                  className="bg-black/40 border-white/10 text-white font-mono h-9"
                />
              </div>
            </div>

            <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 cursor-pointer">
              <div>
                <div className="font-bold text-amber-200 flex items-center gap-1.5">
                  <UtensilsCrossed className="w-3.5 h-3.5 text-amber-400" />
                  Enable Food &amp; Kitchen Ordering System
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  Activates Cafe Menu on Table Kiosks, live Kitchen KDS (/kitchen), and combined tax billing.
                </div>
              </div>
              <input
                type="checkbox"
                checked={foodEnabled}
                onChange={(e) => setFoodEnabled(e.target.checked)}
                className="w-4 h-4 accent-amber-500"
              />
            </label>
          </div>

          <DialogFooter>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setOnboardModalOpen(false)}
              className="text-xs text-slate-400"
            >
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={handleOnboardSubmit}
              disabled={isSubmitting || !tenantName || !slug}
              className="bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold gap-1.5"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Complete Onboarding</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Isolated Remote Tenant Telemetry Inspector Modal */}
      <Dialog open={inspectModalOpen} onOpenChange={setInspectModalOpen}>
        <DialogContent className="bg-[#0E0E18] border border-white/10 text-white max-w-4xl max-h-[88vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Building2 className="w-5 h-5 text-cyan-400" />
              Remote Studio Inspector — Complete Tenant Data
            </DialogTitle>
          </DialogHeader>

          {inspectLoading ? (
            <div className="py-12 flex flex-col items-center gap-3 text-xs text-slate-400">
              <RefreshCw className="w-5 h-5 text-cyan-400 animate-spin" />
              <span>Querying studio tables, games, staff users &amp; revenue from Neon Postgres...</span>
            </div>
          ) : inspectData ? (
            <div className="space-y-4 text-xs">
              {/* Top Studio Identity, White-Label Logo Upload & Revenue Banner */}
              <div className="p-4 rounded-xl bg-white/[0.03] border border-white/[0.08] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <KhushiLogo
                      size="md"
                      href=""
                      name={inspectData.tenant.name}
                      logoUrl={inspectData.tenant.logoUrl}
                      brandColor={inspectData.tenant.brandColor}
                    />
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${inspectData.tenant.status === "active"
                              ? "bg-emerald-500/15 text-emerald-400"
                              : "bg-rose-500/15 text-rose-400"
                            }`}
                        >
                          {inspectData.tenant.status}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleToggleFood(inspectData.tenant)}
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${inspectData.tenant.foodEnabled
                              ? "bg-amber-500/15 text-amber-300 border-amber-500/40"
                              : "bg-white/[0.04] text-slate-400 border-white/10"
                            }`}
                        >
                          {inspectData.tenant.foodEnabled ? "FOOD SYSTEM ON" : "FOOD SYSTEM OFF"}
                        </button>
                      </div>
                      <div className="text-[11px] font-mono text-cyan-400 mt-1">
                        /{inspectData.tenant.slug} • UPI: {inspectData.tenant.upiVpa || "N/A"} • Prefix: {inspectData.tenant.invoicePrefix || "PS07"} • GST: {inspectData.tenant.gstRate ?? 18}%
                      </div>
                      {inspectData.tenant.gstin && (
                        <div className="text-[10px] font-mono text-slate-400 mt-0.5">
                          GSTIN: {inspectData.tenant.gstin}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="text-right">
                    <div className="text-[10px] uppercase text-slate-400">Total Studio Revenue</div>
                    <div className="text-2xl font-black font-mono text-emerald-400">
                      {formatPaise(inspectData.totalRevenuePaise || 0)}
                    </div>
                    <div className="text-[10px] font-mono text-slate-400">
                      Today: <span className="text-cyan-300">{formatPaise(inspectData.todayRevenuePaise || 0)}</span>
                    </div>
                  </div>
                </div>

                {/* Studio Logo Upload (Cloudinary) & Brand Color for Already-Onboarded Studios */}
                <div className="pt-3 border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-600/20 hover:bg-cyan-600/30 border border-cyan-500/40 text-cyan-200 font-bold text-[11px] cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      <span>{inspectLogoUploading ? "Uploading to Cloudinary..." : inspectData.tenant.logoUrl ? "Change Studio Logo" : "Upload Studio Logo"}</span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleInspectLogoUpload}
                        className="hidden"
                      />
                    </label>
                    {inspectData.tenant.logoUrl && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => handleInspectBrandingPatch({ logoUrl: null })}
                        className="h-7 text-[11px] text-rose-400 hover:text-rose-300"
                      >
                        Reset Logo
                      </Button>
                    )}
                    <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/[0.04] border border-white/10 text-[11px] text-slate-300 cursor-pointer">
                      <span>Accent:</span>
                      <input
                        type="color"
                        value={inspectData.tenant.brandColor || "#8B5CF6"}
                        onChange={(e) => handleInspectBrandingPatch({ brandColor: e.target.value })}
                        className="w-5 h-5 rounded bg-transparent border-0 cursor-pointer p-0"
                      />
                    </label>
                  </div>

                  {typeof window !== "undefined" && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        copyText(
                          `${window.location.origin}/customer?studio=${inspectData.tenant.slug}`,
                          "Studio Customer Portal link copied!"
                        )
                      }
                      className="h-7 text-[11px] border-white/15 text-slate-200 gap-1"
                    >
                      <Copy className="w-3 h-3 text-cyan-400" />
                      <span>Copy Customer Portal Link</span>
                    </Button>
                  )}
                </div>
              </div>

              {/* KPI Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                <div className="p-3 rounded-xl bg-black/40 border border-white/10">
                  <div className="text-[10px] text-slate-400">Tables</div>
                  <div className="text-lg font-bold font-mono text-white">
                    {inspectData.resources?.length || 0}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-black/40 border border-white/10">
                  <div className="text-[10px] text-slate-400">Active Games</div>
                  <div className="text-lg font-bold font-mono text-cyan-400">
                    {inspectData.activeSessionsCount || 0}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-black/40 border border-white/10">
                  <div className="text-[10px] text-slate-400">Total Sessions</div>
                  <div className="text-lg font-bold font-mono text-violet-300">
                    {inspectData.totalSessionsCount || 0}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-black/40 border border-white/10">
                  <div className="text-[10px] text-slate-400">Staff Users</div>
                  <div className="text-lg font-bold font-mono text-white">
                    {inspectData.users?.length || 0}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-black/40 border border-white/10">
                  <div className="text-[10px] text-slate-400">Gamers / VIP</div>
                  <div className="text-lg font-bold font-mono text-amber-300">
                    {inspectData.customersTotalCount || 0} / {inspectData.memberships?.length || 0}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-black/40 border border-white/10">
                  <div className="text-[10px] text-slate-400">Open Alerts</div>
                  <div className="text-lg font-bold font-mono text-rose-400">
                    {inspectData.unresolvedAlertsCount || 0}
                  </div>
                </div>
              </div>

              {/* Inspector Tabs */}
              <div className="flex flex-wrap gap-1.5 border-b border-white/[0.08] pb-2">
                {[
                  { id: "overview", label: "Revenue & Activity" },
                  { id: "tables", label: `Tables (${inspectData.resources?.length || 0})` },
                  { id: "games", label: `Games (${inspectData.games?.length || 0})` },
                  { id: "users", label: `Users & Staff (${inspectData.users?.length || 0})` },
                  { id: "customers", label: `Customers & VIP (${inspectData.customersTotalCount || 0})` },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setInspectTab(t.id as any)}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-colors ${inspectTab === t.id
                        ? "bg-cyan-600 text-white"
                        : "bg-white/[0.04] text-slate-400 hover:text-white"
                      }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {/* TAB 1: REVENUE & ACTIVITY */}
              {inspectTab === "overview" && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="p-3.5 rounded-xl bg-white/[0.02] border border-white/[0.06]">
                      <div className="text-[10px] text-slate-400 uppercase">UPI Collection</div>
                      <div className="text-base font-bold font-mono text-cyan-400 mt-1">
                        {formatPaise(inspectData.upiRevenuePaise || 0)}
                      </div>
                    </div>
                    <div className="p-3.5 rounded-xl bg-white/[0.02] border border-white/[0.06]">
                      <div className="text-[10px] text-slate-400 uppercase">Cash Collection</div>
                      <div className="text-base font-bold font-mono text-amber-400 mt-1">
                        {formatPaise(inspectData.cashRevenuePaise || 0)}
                      </div>
                    </div>
                    <div className="p-3.5 rounded-xl bg-white/[0.02] border border-white/[0.06]">
                      <div className="text-[10px] text-slate-400 uppercase">
                        Unpaid Invoices ({inspectData.unpaidInvoicesCount || 0} / {inspectData.totalInvoicesCount || 0})
                      </div>
                      <div className="text-base font-bold font-mono text-rose-400 mt-1">
                        {formatPaise(inspectData.outstandingPaise || 0)}
                      </div>
                    </div>
                  </div>

                  {/* Outlets */}
                  {inspectData.outlets?.length > 0 && (
                    <div className="space-y-2">
                      <div className="text-[11px] font-bold text-slate-300 flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-cyan-400" />
                        <span>Outlets &amp; Branches ({inspectData.outlets.length})</span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {inspectData.outlets.map((o: any) => (
                          <div key={o.id} className="p-3 rounded-xl bg-white/[0.02] border border-white/[0.06]">
                            <div className="font-bold text-white">{o.name}</div>
                            <div className="text-[11px] text-slate-400">{o.address || "Main Outlet"} • {o.phone || "N/A"}</div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Alerts & Recent Sessions */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="space-y-2">
                      <div className="text-[11px] font-bold text-slate-300 flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
                        <span>Active Alerts ({inspectData.alerts?.length || 0})</span>
                      </div>
                      <div className="max-h-48 overflow-y-auto space-y-1.5">
                        {(!inspectData.alerts || inspectData.alerts.length === 0) ? (
                          <div className="p-3 rounded-xl bg-emerald-500/5 border border-emerald-500/20 text-emerald-400 text-[11px]">
                            Zero unresolved anti-theft alerts.
                          </div>
                        ) : (
                          inspectData.alerts.map((a: any) => (
                            <div key={a.id} className="p-2.5 rounded-xl bg-rose-950/20 border border-rose-500/30">
                              <div className="text-[10px] font-mono uppercase text-rose-300 font-bold">
                                {a.severity} • {a.type}
                              </div>
                              <div className="text-[11px] text-slate-200 mt-0.5">{a.message}</div>
                            </div>
                          ))
                        )}
                      </div>
                    </div>

                    <div className="space-y-2">
                      <div className="text-[11px] font-bold text-slate-300">Recent Sessions</div>
                      <div className="max-h-48 overflow-y-auto space-y-1.5">
                        {(!inspectData.recentSessions || inspectData.recentSessions.length === 0) ? (
                          <div className="p-3 rounded-xl bg-white/[0.02] border border-white/[0.06] text-slate-400 text-[11px]">
                            No sessions recorded yet.
                          </div>
                        ) : (
                          inspectData.recentSessions.map((s: any) => (
                            <div key={s.id} className="p-2.5 rounded-xl bg-white/[0.02] border border-white/[0.06] flex items-center justify-between">
                              <div>
                                <div className="font-semibold text-white">{s.tableName}</div>
                                <div className="text-[10px] text-slate-400">
                                  {s.customerName} (+91 {s.customerPhone}) • {s.status}
                                </div>
                              </div>
                              <div className="text-right font-mono">
                                <div className="text-emerald-400 font-bold">{formatPaise(s.amountPaise || 0)}</div>
                                <div className="text-[9px] text-slate-500 uppercase">{s.startedBy}</div>
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2: TABLES */}
              {inspectTab === "tables" && (
                <div className="max-h-72 overflow-y-auto space-y-2">
                  {inspectData.resources.map((r: any) => (
                    <div
                      key={r.id}
                      className="p-3 rounded-xl bg-white/[0.02] border border-white/[0.06] flex items-center justify-between"
                    >
                      <div>
                        <div className="font-semibold text-white">{r.name}</div>
                        <div className="text-[10px] font-mono text-slate-400">
                          Game: {r.typeCode.toUpperCase()} • Rate: {formatPaise(r.hourlyRatePaise)}/hr • Kiosk: /kiosk/{r.deviceToken}
                        </div>
                      </div>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-white/[0.06] text-slate-300">
                        {r.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {/* TAB 3: GAMES BREAKDOWN */}
              {inspectTab === "games" && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-72 overflow-y-auto">
                  {(!inspectData.games || inspectData.games.length === 0) ? (
                    <div className="col-span-2 p-6 text-center text-slate-400">No game categories configured.</div>
                  ) : (
                    inspectData.games.map((g: any) => (
                      <div key={g.code} className="p-3.5 rounded-xl bg-white/[0.02] border border-white/[0.08] flex items-center justify-between">
                        <div>
                          <div className="font-bold text-white flex items-center gap-1.5">
                            <Gamepad2 className="w-3.5 h-3.5 text-violet-400" />
                            <span>{g.name}</span>
                          </div>
                          <div className="text-[11px] font-mono text-slate-400 mt-1">
                            {g.tablesCount} table(s) • {g.sessionsCount} session(s)
                          </div>
                        </div>
                        <div className="font-mono font-bold text-emerald-400 text-sm">
                          {formatPaise(g.revenuePaise || 0)}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {/* TAB 4: USERS, CREDENTIALS & KIOSK LOCK */}
              {inspectTab === "users" && (
                <div className="space-y-3 max-h-96 overflow-y-auto pr-1">
                  {/* Kiosk Pairing PIN Card */}
                  <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-[11px] font-bold text-amber-200 flex items-center gap-1.5">
                        <KeyRound className="w-3.5 h-3.5 text-amber-400" />
                        <span>Studio Kiosk Tablet Pairing PIN (Required on Incognito / New Tablets)</span>
                      </div>
                      <div className="flex items-center gap-2 mt-1">
                        <span className="px-2.5 py-0.5 rounded bg-black/60 border border-amber-500/40 font-mono text-sm font-extrabold text-amber-300 tracking-widest">
                          {inspectData.tenant.kioskPin || "123456"}
                        </span>
                        <span className="text-[10px] font-mono text-slate-400">
                          Lock Version v{inspectData.tenant.kioskPairingVersion || 1}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => copyText(inspectData.tenant.kioskPin || "123456", "Kiosk PIN copied")}
                        className="h-7 text-[11px] border-amber-500/30 text-amber-200 gap-1"
                      >
                        <Copy className="w-3 h-3" />
                        <span>Copy PIN</span>
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={credActionBusy === "rotate_pin"}
                        onClick={() => handleRotateStudioKioskPin(inspectData.tenant.id)}
                        className="h-7 text-[11px] border-rose-500/40 text-rose-300 hover:bg-rose-500/10"
                      >
                        {credActionBusy === "rotate_pin" ? "Rotating..." : "Rotate PIN"}
                      </Button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-slate-300">
                      Provisioned Studio Panel Logins ({inspectData.users?.length || 0})
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(inspectData.users || []).some((u: any) => !resetPasswordsMap[u.id] && !u.password) && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={credActionBusy === "reveal_missing"}
                          onClick={() => handleRevealMissingPasswords(inspectData.tenant)}
                          className="h-7 text-[11px] border-amber-500/40 text-amber-300 hover:bg-amber-500/10 gap-1"
                        >
                          <KeyRound className="w-3 h-3" />
                          <span>
                            {credActionBusy === "reveal_missing" ? "Generating..." : "Generate & Reveal Missing Passwords"}
                          </span>
                        </Button>
                      )}
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          copyText(
                            buildStudioCredentialsMessage(inspectData),
                            "All studio logins, passwords & Kiosk PIN copied!"
                          )
                        }
                        className="h-7 text-[11px] border-white/15 text-slate-200 gap-1"
                      >
                        <Copy className="w-3 h-3 text-cyan-400" />
                        <span>Copy All Credentials</span>
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => {
                          const ownerPhoneVal =
                            inspectData.users?.find((u: any) => u.role === "owner")?.phone ||
                            inspectData.outlets?.[0]?.phone;
                          shareOnWhatsApp(buildStudioCredentialsMessage(inspectData), ownerPhoneVal);
                        }}
                        className="h-7 text-[11px] bg-emerald-600 hover:bg-emerald-500 text-white font-bold gap-1"
                      >
                        <MessageCircle className="w-3 h-3" />
                        <span>Share via WhatsApp</span>
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={credActionBusy === "provision_roles"}
                        onClick={() => handleProvisionMissingRoles(inspectData.tenant)}
                        className="h-7 text-[11px] border-cyan-500/30 text-cyan-300 hover:bg-cyan-500/10 gap-1"
                      >
                        <Plus className="w-3 h-3" />
                        <span>
                          {credActionBusy === "provision_roles" ? "Provisioning..." : "Ensure 4 Panels"}
                        </span>
                      </Button>
                    </div>
                  </div>

                  {(!inspectData.users || inspectData.users.length === 0) ? (
                    <div className="p-6 text-center text-slate-400">No staff users found for this studio.</div>
                  ) : (
                    inspectData.users.map((u: any) => {
                      const visiblePass = resetPasswordsMap[u.id] || u.password || null;
                      const panelRoute =
                        u.role === "kitchen"
                          ? "/kitchen"
                          : u.role === "receptionist"
                          ? "/reception"
                          : u.role === "super_admin" || u.role === "reseller"
                          ? "/platform"
                          : "/owner";
                      const loginOrigin = typeof window !== "undefined" ? window.location.origin : "";
                      const singleShareText = `${inspectData.tenant.name} — ${u.role.toUpperCase()} Panel Login\nLogin URL: ${loginOrigin}/login\nPanel: ${panelRoute}\nEmail: ${u.email}\nPassword: ${visiblePass || "(reset password to generate)"}`;

                      return (
                        <div
                          key={u.id}
                          className="p-3 rounded-xl bg-white/[0.02] border border-white/[0.06] flex flex-col gap-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <div className="font-bold text-white flex items-center gap-2 flex-wrap">
                                <Users className="w-3.5 h-3.5 text-cyan-400" />
                                <span>{u.name}</span>
                                <span className="px-2 py-0.5 rounded bg-violet-500/15 text-violet-300 text-[10px] font-mono uppercase">
                                  {u.role} → {panelRoute}
                                </span>
                              </div>
                              <div className="text-[11px] font-mono text-slate-400 mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                                <span>
                                  Email: <span className="text-slate-100 select-all">{u.email}</span>
                                </span>
                                <span>•</span>
                                <span>
                                  Password:{" "}
                                  {visiblePass ? (
                                    <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 font-bold select-all">
                                      {visiblePass}
                                    </span>
                                  ) : (
                                    <span className="text-amber-300/90">Hidden legacy hash (click Reset)</span>
                                  )}
                                </span>
                                <span>• Phone: {u.phone || "N/A"}</span>
                              </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              {visiblePass && (
                                <>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    onClick={() => copyText(singleShareText, `${u.role} credentials copied!`)}
                                    className="h-7 text-[11px] text-cyan-300 hover:bg-cyan-500/10 gap-1"
                                  >
                                    <Copy className="w-3 h-3" />
                                    <span>Copy</span>
                                  </Button>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    onClick={() => shareOnWhatsApp(singleShareText, u.phone)}
                                    className="h-7 text-[11px] text-emerald-300 hover:bg-emerald-500/10 gap-1"
                                    title="Send this login on WhatsApp"
                                  >
                                    <MessageCircle className="w-3 h-3" />
                                    <span>WhatsApp</span>
                                  </Button>
                                </>
                              )}
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={credActionBusy === u.id}
                                onClick={() => handleResetUserPassword(inspectData.tenant.id, u.id)}
                                className="h-7 text-[11px] border-amber-500/35 text-amber-300 hover:bg-amber-500/10 gap-1"
                              >
                                <KeyRound className="w-3 h-3" />
                                <span>{credActionBusy === u.id ? "Resetting..." : visiblePass ? "Reset" : "Set Password"}</span>
                              </Button>
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${u.active ? "bg-emerald-500/15 text-emerald-400" : "bg-rose-500/15 text-rose-400"
                                  }`}
                              >
                                {u.active ? "Active" : "Inactive"}
                              </span>
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}

              {/* TAB 5: CUSTOMERS & VIP PASSES */}
              {inspectTab === "customers" && (
                <div className="space-y-3 max-h-72 overflow-y-auto">
                  {inspectData.memberships?.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-bold text-amber-300 flex items-center gap-1.5">
                        <Crown className="w-3.5 h-3.5" />
                        <span>VIP Passes ({inspectData.memberships.length})</span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {inspectData.memberships.map((m: any) => (
                          <div key={m.id} className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 flex justify-between">
                            <div>
                              <div className="font-mono font-bold text-amber-300">{m.vipCode || "VIP"}</div>
                              <div className="text-[10px] text-slate-300">{m.name}</div>
                            </div>
                            <div className="text-right font-mono text-[11px] text-white">
                              {(m.remainingMinutes / 60).toFixed(1)}h left
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <div className="text-[11px] font-bold text-slate-300">
                      Registered Customers ({inspectData.customersTotalCount || 0})
                    </div>
                    {(!inspectData.customers || inspectData.customers.length === 0) ? (
                      <div className="p-4 rounded-xl bg-white/[0.02] border border-white/[0.06] text-slate-400">
                        No customers registered in this studio yet.
                      </div>
                    ) : (
                      inspectData.customers.map((c: any) => (
                        <div key={c.id} className="p-2.5 rounded-xl bg-white/[0.02] border border-white/[0.06] flex items-center justify-between">
                          <div>
                            <div className="font-bold text-white">{c.name}</div>
                            <div className="text-[10px] font-mono text-slate-400">
                              +91 {c.phone} • {c.visits} visit(s)
                            </div>
                          </div>
                          <div className="font-mono font-bold text-emerald-400">
                            {formatPaise(c.totalSpentPaise || 0)}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Provisioned Credentials & Kiosk Locks One-Time Modal */}
      <Dialog open={!!provisionedCreds} onOpenChange={(o) => !o && setProvisionedCreds(null)}>
        <DialogContent className="bg-[#0E0E18] border border-emerald-500/35 text-white max-w-2xl max-h-[88vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-emerald-300">
              <KeyRound className="w-5 h-5 text-amber-400" />
              Studio Credentials &amp; Kiosk Locks — {provisionedCreds?.studioName}
            </DialogTitle>
          </DialogHeader>

          {provisionedCreds && (
            <div className="space-y-4 text-xs">
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 flex items-center justify-between gap-3">
                <div>
                  <div className="font-bold">Save &amp; Share These Credentials Now</div>
                  <div className="text-[11px] text-slate-300 mt-0.5">
                    Passwords are stored hashed in Neon PostgreSQL. Sign in at <code className="text-cyan-300">/login</code> for each studio panel.
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-[10px] uppercase text-amber-300">Kiosk Pairing PIN</div>
                  <div className="font-mono text-xl font-black text-white tracking-widest">
                    {provisionedCreds.kioskPin}
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <div className="font-bold text-slate-200">Studio Staff Panel Logins</div>
                {provisionedCreds.accounts.map((acc) => (
                  <div
                    key={acc.email}
                    className="p-3 rounded-xl bg-white/[0.03] border border-white/[0.08] flex flex-wrap items-center justify-between gap-2"
                  >
                    <div>
                      <div className="font-bold text-white">
                        {acc.label}{" "}
                        <span className="ml-1 px-2 py-0.5 rounded bg-violet-500/20 text-violet-300 font-mono text-[10px]">
                          {acc.panelUrl}
                        </span>
                      </div>
                      <div className="font-mono text-[11px] text-slate-300 mt-1">
                        Email: <span className="text-cyan-300">{acc.email}</span> • Password:{" "}
                        <span className="text-emerald-300 font-bold select-all">{acc.password}</span>
                      </div>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        copyText(
                          `${acc.label} (${acc.panelUrl})\nEmail: ${acc.email}\nPassword: ${acc.password}`,
                          `${acc.label} credentials copied`
                        )
                      }
                      className="h-7 text-[11px] gap-1"
                    >
                      <Copy className="w-3 h-3" />
                      <span>Copy</span>
                    </Button>
                  </div>
                ))}
              </div>

              {provisionedCreds.kioskUrls.length > 0 && (
                <div className="space-y-1.5">
                  <div className="font-bold text-slate-200">Locked Kiosk Tablet URLs (Require PIN {provisionedCreds.kioskPin})</div>
                  <div className="max-h-32 overflow-y-auto space-y-1 p-2.5 rounded-xl bg-black/40 border border-white/[0.06] font-mono text-[11px] text-slate-300">
                    {provisionedCreds.kioskUrls.map((k) => (
                      <div key={k.url} className="flex justify-between">
                        <span>{k.tableName}</span>
                        <span className="text-cyan-400">{k.url}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <DialogFooter className="gap-2 flex-wrap">
                <Button
                  type="button"
                  onClick={() => {
                    const text = [
                      `*${provisionedCreds.studioName}* — Staff Access & Setup Credentials`,
                      `Login URL: ${window.location.origin}/login`,
                      `Customer Portal: ${window.location.origin}/customer?studio=${provisionedCreds.slug}`,
                      `Studio Kiosk Pairing PIN: ${provisionedCreds.kioskPin}`,
                      "",
                      ...provisionedCreds.accounts.map(
                        (a) => `${a.label} (${a.panelUrl}): ${a.email} / ${a.password}`
                      ),
                      "",
                      ...provisionedCreds.kioskUrls.map(
                        (k) => `${k.tableName}: ${window.location.origin}${k.url}`
                      ),
                    ].join("\n");
                    copyText(text, "All studio credentials & Kiosk PIN copied!");
                  }}
                  variant="outline"
                  className="border-white/20 text-white font-bold gap-1.5"
                >
                  <Copy className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Copy All Credentials &amp; PIN</span>
                </Button>
                <Button
                  type="button"
                  onClick={() => {
                    const text = [
                      `*${provisionedCreds.studioName}* — Staff Access & Setup Credentials`,
                      `Login URL: ${window.location.origin}/login`,
                      `Customer Portal: ${window.location.origin}/customer?studio=${provisionedCreds.slug}`,
                      `Studio Kiosk Pairing PIN: ${provisionedCreds.kioskPin}`,
                      "",
                      ...provisionedCreds.accounts.map(
                        (a) => `${a.label} (${a.panelUrl}): ${a.email} / ${a.password}`
                      ),
                      "",
                      ...provisionedCreds.kioskUrls.map(
                        (k) => `${k.tableName}: ${window.location.origin}${k.url}`
                      ),
                    ].join("\n");
                    shareOnWhatsApp(text);
                  }}
                  className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold gap-1.5"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>Share via WhatsApp</span>
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}


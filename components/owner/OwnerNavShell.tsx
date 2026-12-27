"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { KhushiLogo } from "@/components/premium/KhushiLogo";
import { SessionGuardBar } from "@/components/premium/SessionGuardBar";
import { Button } from "@/components/ui/button";
import {
  LayoutDashboard,
  Tv,
  AlertTriangle,
  History,
  Settings,
  ExternalLink,
  ChevronDown,
  Layers,
  Banknote,
  Users,
  Crown,
  UtensilsCrossed,
} from "lucide-react";

interface OwnerNavShellProps {
  children: React.ReactNode;
  tenant?: {
    id: string;
    name: string;
    slug?: string;
    logoUrl?: string | null;
    brandColor?: string | null;
  } | null;
  outletName?: string | null;
}

export function OwnerNavShell({
  children,
  tenant,
  outletName,
}: OwnerNavShellProps) {
  const pathname = usePathname();

  const navItems = [
    { label: "Overview", href: "/owner", icon: LayoutDashboard },
    { label: "Live Desk", href: "/reception", icon: Tv, external: true },
    { label: "Sessions", href: "/owner/sessions", icon: History },
    { label: "VIP Passes", href: "/owner/memberships", icon: Crown },
    { label: "Customers", href: "/owner/customers", icon: Users },
    { label: "Cafe Menu", href: "/owner/food", icon: UtensilsCrossed },
    { label: "Alerts", href: "/owner/alerts", icon: AlertTriangle },
    { label: "Cash Audit", href: "/owner/reconciliation", icon: Banknote },
    { label: "Settings", href: "/owner/settings", icon: Settings },
  ];

  return (
    <div className="min-h-screen bg-[#07070B] text-slate-100 flex flex-col">
      <header className="sticky top-0 z-40 w-full border-b border-white/[0.08] bg-[#0E0E18]/80 backdrop-blur-xl">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center gap-8">
            <KhushiLogo
              size="md"
              href="/owner"
              name={tenant?.name}
              logoUrl={tenant?.logoUrl}
              brandColor={tenant?.brandColor}
            />

            <div className="hidden md:flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white/[0.04] border border-white/[0.08] text-xs font-medium text-slate-300">
              <span className="w-2 h-2 rounded-full bg-emerald-400" />
              <span>{outletName || "Main Arena Branch"}</span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
            </div>
          </div>

          <nav className="hidden lg:flex items-center gap-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = pathname === item.href;

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold transition-all ${
                    isActive
                      ? "bg-violet-600/20 text-violet-300 border border-violet-500/30 shadow-sm"
                      : "text-slate-400 hover:text-white hover:bg-white/[0.05]"
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{item.label}</span>
                  {item.external && (
                    <ExternalLink className="w-3 h-3 text-slate-500" />
                  )}
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-3">
            <Link href="/platform" className="hidden sm:inline-flex">
              <Button variant="outline" size="sm" className="gap-1.5 text-xs text-cyan-300 border-cyan-500/30 hover:bg-cyan-500/10">
                <Layers className="w-3.5 h-3.5 text-cyan-400" />
                <span>Reseller Portal</span>
              </Button>
            </Link>

            <SessionGuardBar expectedPanel="owner" />
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {children}
      </main>

      <div className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#0E0E18]/95 backdrop-blur-xl border-t border-white/[0.08] px-2 py-2 flex items-center justify-around">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = pathname === item.href;

          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex flex-col items-center gap-1 p-2 rounded-xl text-[10px] font-medium transition-all ${
                isActive ? "text-violet-400 font-bold" : "text-slate-400"
              }`}
            >
              <Icon className="w-5 h-5" />
              <span>{item.label.split(" ")[0]}</span>
            </Link>
          );
        })}
      </div>
    </div>
  );
}

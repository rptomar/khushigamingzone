"use client";

import React, { useEffect, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { LogOut, ShieldAlert, UserCheck, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";

interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: string;
  tenantId?: string;
}

const PANEL_ALLOWED_ROLES: Record<"reception" | "owner" | "platform" | "kitchen", string[]> = {
  reception: ["super_admin", "owner", "manager", "receptionist"],
  owner: ["super_admin", "owner", "manager"],
  platform: ["super_admin", "reseller"],
  kitchen: ["super_admin", "owner", "manager", "receptionist", "kitchen"],
};

const ROLE_HOME: Record<string, { label: string; href: string }> = {
  super_admin: { label: "Reseller Platform", href: "/platform" },
  reseller: { label: "Reseller Platform", href: "/platform" },
  owner: { label: "Owner Hub", href: "/owner" },
  manager: { label: "Owner Hub", href: "/owner" },
  receptionist: { label: "Reception Desk", href: "/reception" },
  kitchen: { label: "Kitchen KDS", href: "/kitchen" },
};

export function broadcastAuthChange() {
  try {
    if (typeof BroadcastChannel !== "undefined") {
      const ch = new BroadcastChannel("ps07_auth_sync");
      ch.postMessage({ type: "auth_changed", at: Date.now() });
      ch.close();
    }
  } catch {
    // Ignore if BroadcastChannel is unavailable
  }
}

export function SessionGuardBar({
  expectedPanel,
  showLogout = true,
}: {
  expectedPanel: "reception" | "owner" | "platform" | "kitchen";
  showLogout?: boolean;
}) {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [checked, setChecked] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const checkSession = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/me", { cache: "no-store" });
      const data = await res.json();
      setUser(data.user || null);
    } catch {
      // Keep prior state on transient offline blip
    } finally {
      setChecked(true);
    }
  }, []);

  useEffect(() => {
    checkSession();

    const onFocus = () => checkSession();
    window.addEventListener("focus", onFocus);

    let ch: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== "undefined") {
        ch = new BroadcastChannel("ps07_auth_sync");
        ch.onmessage = () => checkSession();
      }
    } catch {
      // ignore
    }

    return () => {
      window.removeEventListener("focus", onFocus);
      ch?.close();
    };
  }, [checkSession]);

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      broadcastAuthChange();
      toast.success("Signed out successfully");
      router.push("/login");
    } catch {
      router.push("/login");
    } finally {
      setLoggingOut(false);
    }
  };

  const allowed = user ? PANEL_ALLOWED_ROLES[expectedPanel].includes(user.role) : true;
  const isSignedOut = checked && !user;
  const isRoleMismatch = checked && user && !allowed;
  const home = user ? ROLE_HOME[user.role] || { label: "Login", href: "/login" } : null;

  useEffect(() => {
    if (isSignedOut) {
      router.replace(`/login?from=/${expectedPanel}`);
    }
  }, [isSignedOut, expectedPanel, router]);

  return (
    <>
      <div className="flex items-center gap-2.5">
        {user && (
          <div
            className="hidden md:flex items-center gap-2 px-2.5 py-1 rounded-xl bg-white/[0.04] border border-white/[0.08] text-[11px]"
            title={`Signed in as ${user.email} (${user.role})`}
          >
            <UserCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span className="text-slate-200 font-medium max-w-[130px] truncate">{user.name}</span>
            <span className="px-1.5 py-0.5 rounded bg-violet-500/20 text-violet-300 font-mono text-[10px] uppercase">
              {user.role.replace("_", " ")}
            </span>
          </div>
        )}

        {showLogout && (
          <Button
            variant="ghost"
            size="sm"
            onClick={handleLogout}
            disabled={loggingOut}
            className="text-xs text-slate-400 hover:text-rose-400 gap-1.5 h-9"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Logout</span>
          </Button>
        )}
      </div>

      {/* Cross-tab session change / permission mismatch guard modal */}
      {(isSignedOut || isRoleMismatch) && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
          <div className="max-w-md w-full rounded-2xl bg-[#0E0E18] border border-amber-500/40 p-6 space-y-4 shadow-2xl">
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-xl bg-amber-500/15 text-amber-400">
                <ShieldAlert className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-base font-bold text-white">
                  {isSignedOut ? "Session Signed Out" : "Browser Session Switched"}
                </h3>
                <p className="text-xs text-slate-400">
                  {isSignedOut
                    ? "Your account was signed out in another tab."
                    : `Active browser login is now ${user?.name} (${user?.role}).`}
                </p>
              </div>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed bg-white/[0.03] p-3 rounded-xl border border-white/[0.06]">
              {isSignedOut
                ? "Please sign in again to continue viewing live data on this panel."
                : "Browser tabs share authentication cookies. To open Super Admin, Owner, and Reception panels in the same browser simultaneously, sign in with Platform Super Admin (or use an Incognito window for a separate staff role)."}
            </p>

            <div className="flex items-center gap-2 pt-1">
              <a href={`/login?from=/${expectedPanel}`} className="flex-1">
                <Button size="sm" className="w-full text-xs font-bold">
                  Switch / Sign In
                </Button>
              </a>
              {isRoleMismatch && home && (
                <a href={home.href} className="flex-1">
                  <Button variant="outline" size="sm" className="w-full text-xs gap-1.5">
                    <span>Go to {home.label}</span>
                    <ExternalLink className="w-3 h-3" />
                  </Button>
                </a>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

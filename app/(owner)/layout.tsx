import React from "react";
import { redirect } from "next/navigation";
import { getAuthSession } from "@/lib/auth/session";
import { OwnerNavShell } from "@/components/owner/OwnerNavShell";

export const dynamic = "force-dynamic";

export default async function OwnerLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getAuthSession();
  if (!session) {
    redirect("/login?from=/owner");
  }

  if (
    session.role !== "super_admin" &&
    session.role !== "owner" &&
    session.role !== "manager"
  ) {
    if (session.role === "kitchen") redirect("/kitchen");
    if (session.role === "receptionist") redirect("/reception");
    redirect("/login?from=/owner");
  }

  return <OwnerNavShell>{children}</OwnerNavShell>;
}

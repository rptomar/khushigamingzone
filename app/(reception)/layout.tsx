import React from "react";
import { redirect } from "next/navigation";
import { getAuthSession } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function ReceptionLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getAuthSession();
  if (!session) {
    redirect("/login?from=/reception");
  }

  if (
    session.role !== "super_admin" &&
    session.role !== "owner" &&
    session.role !== "manager" &&
    session.role !== "receptionist"
  ) {
    if (session.role === "kitchen") redirect("/kitchen");
    redirect("/login?from=/reception");
  }

  return <>{children}</>;
}

import React from "react";
import { redirect } from "next/navigation";
import { getAuthSession } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function KitchenLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getAuthSession();
  if (!session) {
    redirect("/login?from=/kitchen");
  }

  if (
    session.role !== "super_admin" &&
    session.role !== "owner" &&
    session.role !== "manager" &&
    session.role !== "receptionist" &&
    session.role !== "kitchen"
  ) {
    redirect("/login?from=/kitchen");
  }

  return <>{children}</>;
}

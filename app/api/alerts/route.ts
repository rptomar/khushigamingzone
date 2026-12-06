import { NextRequest, NextResponse } from "next/server";
import { getScopedDb } from "@/lib/db/scoped";
import { requireAuthSession } from "@/lib/auth/session";

export const runtime = "nodejs";

export async function GET() {
  try {
    const auth = await requireAuthSession("view:owner_dashboard");
    if (auth.errorResponse) return auth.errorResponse;

    const scoped = getScopedDb(auth.tenantId);
    await scoped.checkBreakAndOverdueAnomalies();
    const alertList = await scoped.getAlerts();

    return NextResponse.json({ alerts: alertList });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const auth = await requireAuthSession("view:owner_dashboard");
    if (auth.errorResponse) return auth.errorResponse;

    const body = await req.json();
    const { alertId, notes } = body;

    if (!alertId) {
      return NextResponse.json({ error: "alertId is required" }, { status: 400 });
    }

    const scoped = getScopedDb(auth.tenantId);
    const updated = await scoped.resolveAlert(alertId, auth.session.name, notes);

    if (!updated) {
      return NextResponse.json({ error: "Alert not found" }, { status: 404 });
    }

    return NextResponse.json({ success: true, alert: updated });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

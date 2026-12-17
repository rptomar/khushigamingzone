export type FoodOrderStatus = "placed" | "preparing" | "ready" | "delivered" | "cancelled";

export const FOOD_ORDER_TRANSITIONS: Record<FoodOrderStatus, FoodOrderStatus[]> = {
  placed: ["preparing", "ready", "delivered", "cancelled"],
  preparing: ["ready", "delivered", "cancelled"],
  ready: ["delivered", "cancelled"],
  delivered: [],
  cancelled: [],
};

export function validateFoodStatusTransition(from: FoodOrderStatus, to: FoodOrderStatus): void {
  const allowed = FOOD_ORDER_TRANSITIONS[from] || [];
  if (!allowed.includes(to)) {
    throw new Error(`Illegal KOT order transition from '${from}' to '${to}'`);
  }
}

export interface ComputedFoodLine {
  foodItemId: string;
  itemName: string;
  qty: number;
  unitPricePaise: number;
  gstRate: number;
  lineSubtotalPaise: number;
  lineTaxPaise: number;
  lineTotalPaise: number;
}

/**
 * Computes exact integer-paise subtotal, individual item GST, and line total.
 */
export function computeFoodLineItem(params: {
  foodItemId: string;
  itemName: string;
  qty: number;
  unitPricePaise: number;
  gstRate: number;
}): ComputedFoodLine {
  const safeQty = Math.max(1, Math.floor(params.qty));
  const safeUnitPrice = Math.max(0, Math.round(params.unitPricePaise));
  const safeGstRate = Math.max(0, Math.min(28, Math.round(params.gstRate)));

  const lineSubtotalPaise = safeQty * safeUnitPrice;
  const lineTaxPaise = Math.round((lineSubtotalPaise * safeGstRate) / 100);
  const lineTotalPaise = lineSubtotalPaise + lineTaxPaise;

  return {
    foodItemId: params.foodItemId,
    itemName: params.itemName,
    qty: safeQty,
    unitPricePaise: safeUnitPrice,
    gstRate: safeGstRate,
    lineSubtotalPaise,
    lineTaxPaise,
    lineTotalPaise,
  };
}

export function computeFoodOrderTotals(lines: Array<{
  lineSubtotalPaise: number;
  lineTaxPaise: number;
  lineTotalPaise: number;
}>) {
  let subtotalPaise = 0;
  let taxPaise = 0;
  let totalPaise = 0;
  for (const line of lines) {
    subtotalPaise += line.lineSubtotalPaise;
    taxPaise += line.lineTaxPaise;
    totalPaise += line.lineTotalPaise;
  }
  return { subtotalPaise, taxPaise, totalPaise };
}

export function computeCombinedSessionInvoice(params: {
  gamingSubtotalPaise: number;
  gamingGstRate: number;
  foodOrders: Array<{
    id: string;
    status: string;
    subtotalPaise: number;
    taxPaise: number;
  }>;
}) {
  const gamingSubtotalPaise = Math.max(0, Math.round(params.gamingSubtotalPaise));
  const gamingGstPaise = Math.round((gamingSubtotalPaise * Math.max(0, params.gamingGstRate)) / 100);

  const billableOrders = params.foodOrders.filter((o) => o.status !== "cancelled");
  let foodSubtotalPaise = 0;
  let foodGstPaise = 0;
  for (const o of billableOrders) {
    foodSubtotalPaise += Math.max(0, Math.round(o.subtotalPaise));
    foodGstPaise += Math.max(0, Math.round(o.taxPaise));
  }

  const subtotalPaise = gamingSubtotalPaise + foodSubtotalPaise;
  const gstPaise = gamingGstPaise + foodGstPaise;
  const totalPaise = subtotalPaise + gstPaise;

  return {
    gamingSubtotalPaise,
    gamingGstPaise,
    foodSubtotalPaise,
    foodGstPaise,
    subtotalPaise,
    gstPaise,
    totalPaise,
    foodOrderIds: billableOrders.map((o) => o.id),
  };
}

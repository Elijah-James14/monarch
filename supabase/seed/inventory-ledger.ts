import type Decimal from "decimal.js";
import { d, round2, round4, toMoneyString, toUnitCostString, ZERO } from "../../src/lib/finance/precision";

export type InventoryMovementType =
  | "initial_stock"
  | "purchase_receipt"
  | "sale_deduction"
  | "return_restock"
  | "warehouse_writeoff"
  | "stock_adjustment";

export type InventoryReferenceType =
  | "receipt_item"
  | "order_item"
  | "refund_item"
  | "warehouse_writeoff"
  | "seed_init";

export interface VariantStockState {
  variantId: string;
  sku: string;
  onHandQty: number;
  movingAvgCost: Decimal;
  inventoryValue: Decimal;
  reorderPoint: number;
}

export interface InventoryMovementRow {
  variantId: string;
  movementType: InventoryMovementType;
  qtyDelta: number;
  qtyAfter: number;
  unitCostApplied: string;
  totalCostDelta: string;
  inventoryValueAfter: string;
  movingAvgCostAfter: string;
  referenceType: InventoryReferenceType;
  referenceId: string | null;
  occurredAt: string;
  occurredDateWat: string;
  notes: string | null;
}

/**
 * Deterministic Moving Weighted Average Cost (WAC) engine maintaining exact
 * variant balances and immutable ledger movements.
 */
export class InventoryWacLedger {
  private readonly states = new Map<string, VariantStockState>();
  readonly movements: InventoryMovementRow[] = [];

  registerVariant(params: {
    variantId: string;
    sku: string;
    reorderPoint: number;
  }): void {
    this.states.set(params.variantId, {
      variantId: params.variantId,
      sku: params.sku,
      onHandQty: 0,
      movingAvgCost: ZERO,
      inventoryValue: ZERO,
      reorderPoint: params.reorderPoint,
    });
  }

  getState(variantId: string): VariantStockState {
    const state = this.states.get(variantId);
    if (!state) {
      throw new Error(`Unknown variantId in InventoryWacLedger: ${variantId}`);
    }
    return state;
  }

  getAllStates(): VariantStockState[] {
    return Array.from(this.states.values());
  }

  applyInitialStock(params: {
    variantId: string;
    qty: number;
    unitCostExVat: Decimal.Value;
    occurredAt: string;
    occurredDateWat: string;
  }): void {
    const state = this.getState(params.variantId);
    if (params.qty <= 0 || state.onHandQty !== 0) {
      throw new Error(`Invalid initial stock call for ${state.sku}`);
    }
    const unitCost = round4(params.unitCostExVat);
    const totalCost = round2(unitCost.mul(params.qty));

    state.onHandQty = params.qty;
    state.inventoryValue = totalCost;
    state.movingAvgCost = round4(totalCost.div(params.qty));

    this.movements.push({
      variantId: state.variantId,
      movementType: "initial_stock",
      qtyDelta: params.qty,
      qtyAfter: state.onHandQty,
      unitCostApplied: toUnitCostString(unitCost),
      totalCostDelta: toMoneyString(totalCost),
      inventoryValueAfter: toMoneyString(state.inventoryValue),
      movingAvgCostAfter: toUnitCostString(state.movingAvgCost),
      referenceType: "seed_init",
      referenceId: null,
      occurredAt: params.occurredAt,
      occurredDateWat: params.occurredDateWat,
      notes: "Opening synthetic stock capitalization",
    });
  }

  applyPurchaseReceipt(params: {
    variantId: string;
    qtyReceived: number;
    netCapitalizedCost: Decimal.Value;
    receiptItemId: string;
    occurredAt: string;
    occurredDateWat: string;
    notes?: string;
  }): { unitCapitalizedCost: string } {
    if (params.qtyReceived <= 0) {
      throw new RangeError("qtyReceived must be positive");
    }
    const state = this.getState(params.variantId);
    const costDelta = round2(params.netCapitalizedCost);
    const unitCost = round4(costDelta.div(params.qtyReceived));

    const newQty = state.onHandQty + params.qtyReceived;
    const newValue = state.inventoryValue.plus(costDelta);
    const newWac = round4(newValue.div(newQty));

    state.onHandQty = newQty;
    state.inventoryValue = newValue;
    state.movingAvgCost = newWac;

    this.movements.push({
      variantId: state.variantId,
      movementType: "purchase_receipt",
      qtyDelta: params.qtyReceived,
      qtyAfter: newQty,
      unitCostApplied: toUnitCostString(unitCost),
      totalCostDelta: toMoneyString(costDelta),
      inventoryValueAfter: toMoneyString(newValue),
      movingAvgCostAfter: toUnitCostString(newWac),
      referenceType: "receipt_item",
      referenceId: params.receiptItemId,
      occurredAt: params.occurredAt,
      occurredDateWat: params.occurredDateWat,
      notes: params.notes ?? null,
    });

    return { unitCapitalizedCost: toUnitCostString(unitCost) };
  }

  applySaleDeduction(params: {
    variantId: string;
    qtySold: number;
    orderItemId: string;
    occurredAt: string;
    occurredDateWat: string;
  }): { unitCostSnapshot: string; lineCogsTotal: string } {
    if (params.qtySold <= 0) {
      throw new RangeError("qtySold must be positive");
    }
    const state = this.getState(params.variantId);
    if (state.onHandQty < params.qtySold) {
      throw new Error(
        `Insufficient stock for ${state.sku}: requested ${params.qtySold}, on hand ${state.onHandQty}`
      );
    }

    const unitCostSnapshot = state.movingAvgCost;
    const remainingQty = state.onHandQty - params.qtySold;

    // Clear accumulated 4-decimal rounding residue when final unit leaves stock
    const lineCogs =
      remainingQty === 0
        ? state.inventoryValue
        : round2(unitCostSnapshot.mul(params.qtySold));

    const clampedCogs = lineCogs.gt(state.inventoryValue) ? state.inventoryValue : lineCogs;
    const newValue = state.inventoryValue.minus(clampedCogs);
    const newWac = remainingQty === 0 ? ZERO : round4(newValue.div(remainingQty));

    state.onHandQty = remainingQty;
    state.inventoryValue = newValue;
    state.movingAvgCost = newWac;

    this.movements.push({
      variantId: state.variantId,
      movementType: "sale_deduction",
      qtyDelta: -params.qtySold,
      qtyAfter: remainingQty,
      unitCostApplied: toUnitCostString(unitCostSnapshot),
      totalCostDelta: toMoneyString(clampedCogs.negated()),
      inventoryValueAfter: toMoneyString(newValue),
      movingAvgCostAfter: toUnitCostString(newWac),
      referenceType: "order_item",
      referenceId: params.orderItemId,
      occurredAt: params.occurredAt,
      occurredDateWat: params.occurredDateWat,
      notes: null,
    });

    return {
      unitCostSnapshot: toUnitCostString(unitCostSnapshot),
      lineCogsTotal: toMoneyString(clampedCogs),
    };
  }

  /**
   * Restores sellable stock at the original order_item historical cost snapshot.
   */
  applyReturnRestock(params: {
    variantId: string;
    qtyReturned: number;
    originalUnitCostSnapshot: Decimal.Value;
    cogsReversedAmount: Decimal.Value;
    refundItemId: string;
    occurredAt: string;
    occurredDateWat: string;
  }): void {
    if (params.qtyReturned <= 0) {
      throw new RangeError("qtyReturned must be positive for restock");
    }
    const state = this.getState(params.variantId);
    const origUnitCost = round4(params.originalUnitCostSnapshot);
    const costRestored = round2(params.cogsReversedAmount);

    const newQty = state.onHandQty + params.qtyReturned;
    const newValue = state.inventoryValue.plus(costRestored);
    const newWac = round4(newValue.div(newQty));

    state.onHandQty = newQty;
    state.inventoryValue = newValue;
    state.movingAvgCost = newWac;

    this.movements.push({
      variantId: state.variantId,
      movementType: "return_restock",
      qtyDelta: params.qtyReturned,
      qtyAfter: newQty,
      unitCostApplied: toUnitCostString(origUnitCost),
      totalCostDelta: toMoneyString(costRestored),
      inventoryValueAfter: toMoneyString(newValue),
      movingAvgCostAfter: toUnitCostString(newWac),
      referenceType: "refund_item",
      referenceId: params.refundItemId,
      occurredAt: params.occurredAt,
      occurredDateWat: params.occurredDateWat,
      notes: "Restocked customer return at original historical unit cost snapshot",
    });
  }

  /**
   * Writes down or disposes of previously capitalized unsold warehouse stock.
   * Never invoked for damaged_non_restock customer returns (COGS already unreversed).
   */
  applyWarehouseWriteoff(params: {
    variantId: string;
    qtyWrittenOff: number;
    expenseId: string;
    occurredAt: string;
    occurredDateWat: string;
    notes: string;
  }): { writeoffAmount: string } {
    if (params.qtyWrittenOff <= 0) {
      throw new RangeError("qtyWrittenOff must be positive");
    }
    const state = this.getState(params.variantId);
    if (state.onHandQty < params.qtyWrittenOff) {
      throw new Error(
        `Cannot write off ${params.qtyWrittenOff} of ${state.sku}; only ${state.onHandQty} on hand`
      );
    }

    const unitCost = state.movingAvgCost;
    const remainingQty = state.onHandQty - params.qtyWrittenOff;
    const writeoffAmount =
      remainingQty === 0
        ? state.inventoryValue
        : round2(unitCost.mul(params.qtyWrittenOff));

    const clampedWriteoff = writeoffAmount.gt(state.inventoryValue)
      ? state.inventoryValue
      : writeoffAmount;
    const newValue = state.inventoryValue.minus(clampedWriteoff);
    const newWac = remainingQty === 0 ? ZERO : round4(newValue.div(remainingQty));

    state.onHandQty = remainingQty;
    state.inventoryValue = newValue;
    state.movingAvgCost = newWac;

    this.movements.push({
      variantId: state.variantId,
      movementType: "warehouse_writeoff",
      qtyDelta: -params.qtyWrittenOff,
      qtyAfter: remainingQty,
      unitCostApplied: toUnitCostString(unitCost),
      totalCostDelta: toMoneyString(clampedWriteoff.negated()),
      inventoryValueAfter: toMoneyString(newValue),
      movingAvgCostAfter: toUnitCostString(newWac),
      referenceType: "warehouse_writeoff",
      referenceId: params.expenseId,
      occurredAt: params.occurredAt,
      occurredDateWat: params.occurredDateWat,
      notes: params.notes,
    });

    return { writeoffAmount: toMoneyString(clampedWriteoff) };
  }
}

import type {
  Ingredient,
  InventoryMovement,
  Menu,
  Order,
  PurchaseOrder,
  RasaState,
  Recipe,
  Supplier,
  SupplierProduct,
  Unit,
} from '@/types/rasa';

export type UnitConversionResult =
  | { ok: true; value: number; factor: number }
  | { ok: false; reason: 'INCOMPATIBLE_UNIT'; message: string };

const CONVERSION_MAP: Record<string, number> = {
  'g->kg': 0.001,
  'kg->g': 1000,
  'ml->L': 0.001,
  'L->ml': 1000,
};

export function roundQty(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export function convertUnit(qty: number, fromUnit: Unit, toUnit: Unit): UnitConversionResult {
  if (fromUnit === toUnit) {
    return { ok: true, value: roundQty(qty), factor: 1 };
  }
  const key = `${fromUnit}->${toUnit}`;
  const factor = CONVERSION_MAP[key];
  if (factor === undefined) {
    return {
      ok: false,
      reason: 'INCOMPATIBLE_UNIT',
      message: `Satuan "${fromUnit}" belum memiliki aturan konversi eksplisit ke "${toUnit}".`,
    };
  }
  return { ok: true, value: roundQty(qty * factor), factor };
}

export function getCompatibleUnits(baseUnit: Unit): Unit[] {
  if (baseUnit === 'kg' || baseUnit === 'g') return ['kg', 'g'];
  if (baseUnit === 'L' || baseUnit === 'ml') return ['L', 'ml'];
  return [baseUnit];
}

export function diffDays(fromIsoDate: string, toIsoDate: string): number {
  const from = new Date(`${fromIsoDate.slice(0, 10)}T00:00:00`);
  const to = new Date(`${toIsoDate.slice(0, 10)}T00:00:00`);
  return Math.round((to.getTime() - from.getTime()) / (1000 * 60 * 60 * 24));
}

export function isPriceStale(
  priceEffectiveDate: string,
  referenceDate: string,
  maxAgeDays = 30
): { stale: boolean; ageDays: number } {
  const ageDays = Math.max(0, diffDays(priceEffectiveDate, referenceDate));
  return { stale: ageDays > maxAgeDays, ageDays };
}

export interface CalculationException {
  code:
    | 'MISSING_RECIPE'
    | 'MISSING_INGREDIENT'
    | 'INCOMPATIBLE_UNIT'
    | 'STALE_PRICE'
    | 'MISSING_SUPPLIER'
    | 'LEAD_TIME_EXCEEDS_SCHEDULE'
    | 'UNCONFIRMED_AVAILABILITY'
    | 'NEEDS_PHYSICAL_CHECK';
  severity: 'error' | 'warning';
  message: string;
  orderId?: string;
  menuId?: string;
  ingredientId?: string;
  supplierId?: string;
}

export interface OrderIngredientLine {
  orderId: string;
  menuId: string;
  menuName: string;
  orderPortions: number;
  servingBasis: number;
  ingredientId: string;
  ingredientName: string;
  recipeQty: number;
  recipeUnit: Unit;
  convertedQty: number;
  baseUnit: Unit;
  formulaLabel: string;
}

export interface OrderIngredientBreakdown {
  orderId: string;
  lines: OrderIngredientLine[];
  aggregatedByIngredient: Record<string, { ingredientId: string; totalQty: number; baseUnit: Unit }>;
  exceptions: CalculationException[];
}

export function calculateOrderIngredientBreakdown(
  order: Order,
  menus: Menu[],
  recipes: Recipe[],
  ingredients: Ingredient[]
): OrderIngredientBreakdown {
  const lines: OrderIngredientLine[] = [];
  const aggregatedByIngredient: Record<string, { ingredientId: string; totalQty: number; baseUnit: Unit }> = {};
  const exceptions: CalculationException[] = [];

  for (const orderItem of order.items) {
    const menu = menus.find((m) => m.id === orderItem.menuId);
    const menuName = menu?.name ?? orderItem.menuId;
    const recipe = recipes.find((r) => r.menuId === orderItem.menuId && r.status === 'active');

    if (!recipe || recipe.items.length === 0) {
      exceptions.push({
        code: 'MISSING_RECIPE',
        severity: 'error',
        orderId: order.id,
        menuId: orderItem.menuId,
        message: `Menu "${menuName}" belum memiliki resep/BOM aktif untuk pesanan ${order.id}.`,
      });
      continue;
    }

    for (const rItem of recipe.items) {
      const ing = ingredients.find((i) => i.id === rItem.ingredientId);
      if (!ing) {
        exceptions.push({
          code: 'MISSING_INGREDIENT',
          severity: 'error',
          orderId: order.id,
          menuId: orderItem.menuId,
          ingredientId: rItem.ingredientId,
          message: `Bahan dengan ID "${rItem.ingredientId}" pada resep "${menuName}" tidak ditemukan di master bahan.`,
        });
        continue;
      }

      const rawRequired = (rItem.quantity / recipe.servingBasis) * orderItem.quantity;
      const converted = convertUnit(rawRequired, rItem.unit, ing.baseUnit);

      if (!converted.ok) {
        exceptions.push({
          code: 'INCOMPATIBLE_UNIT',
          severity: 'error',
          orderId: order.id,
          menuId: orderItem.menuId,
          ingredientId: ing.id,
          message: `${ing.name} pada "${menuName}": ${converted.message}`,
        });
        continue;
      }

      const formulaLabel = `(${rItem.quantity} ${rItem.unit} / ${recipe.servingBasis} porsi) × ${orderItem.quantity} porsi = ${roundQty(converted.value)} ${ing.baseUnit}`;

      lines.push({
        orderId: order.id,
        menuId: orderItem.menuId,
        menuName,
        orderPortions: orderItem.quantity,
        servingBasis: recipe.servingBasis,
        ingredientId: ing.id,
        ingredientName: ing.name,
        recipeQty: rItem.quantity,
        recipeUnit: rItem.unit,
        convertedQty: converted.value,
        baseUnit: ing.baseUnit,
        formulaLabel,
      });

      const current = aggregatedByIngredient[ing.id];
      aggregatedByIngredient[ing.id] = {
        ingredientId: ing.id,
        totalQty: roundQty((current?.totalQty ?? 0) + converted.value),
        baseUnit: ing.baseUnit,
      };
    }
  }

  return { orderId: order.id, lines, aggregatedByIngredient, exceptions };
}

export interface StockReservationEntry {
  orderId: string;
  customerName: string;
  productionDate: string;
  requiredQty: number;
  allocatedQty: number;
  shortageQty: number;
  baseUnit: Unit;
}

export interface IngredientStockSnapshot {
  ingredient: Ingredient;
  physicalStock: number;
  unusableStock: number;
  allocatableStock: number;
  reservedStock: number;
  usableStock: number;
  confirmedDemand: number;
  shortfall: number;
  isLowStock: boolean;
  isDeficit: boolean;
  status: 'safe' | 'low' | 'deficit' | 'check_needed';
  reservations: StockReservationEntry[];
}

export interface InventorySnapshot {
  byIngredientId: Record<string, IngredientStockSnapshot>;
  list: IngredientStockSnapshot[];
  exceptions: CalculationException[];
  lowStockCount: number;
  deficitCount: number;
  reservedItemCount: number;
  expiringSoonCount: number;
}

export function calculateInventorySnapshot(
  ingredients: Ingredient[],
  movements: InventoryMovement[],
  orders: Order[],
  menus: Menu[],
  recipes: Recipe[],
  referenceDate: string
): InventorySnapshot {
  const byIngredientId: Record<string, IngredientStockSnapshot> = {};
  const exceptions: CalculationException[] = [];

  // Only confirmed orders automatically reserve stock (FIFO by productionDate).
  const confirmedOrders = orders
    .filter((o) => o.status === 'confirmed')
    .slice()
    .sort((a, b) => a.productionDate.localeCompare(b.productionDate) || a.id.localeCompare(b.id));

  const demandByIngredient: Record<
    string,
    Array<{ order: Order; requiredQty: number; baseUnit: Unit }>
  > = {};

  for (const order of confirmedOrders) {
    const breakdown = calculateOrderIngredientBreakdown(order, menus, recipes, ingredients);
    exceptions.push(...breakdown.exceptions);
    for (const agg of Object.values(breakdown.aggregatedByIngredient)) {
      if (!demandByIngredient[agg.ingredientId]) {
        demandByIngredient[agg.ingredientId] = [];
      }
      demandByIngredient[agg.ingredientId].push({
        order,
        requiredQty: agg.totalQty,
        baseUnit: agg.baseUnit,
      });
    }
  }

  let lowStockCount = 0;
  let deficitCount = 0;
  let reservedItemCount = 0;
  let expiringSoonCount = 0;

  for (const ing of ingredients) {
    const ingMovements = movements.filter((m) => m.ingredientId === ing.id);
    let physicalStock = 0;
    for (const m of ingMovements) {
      const converted = convertUnit(m.quantityDelta, m.unit, ing.baseUnit);
      if (converted.ok) {
        physicalStock += converted.value;
      }
    }
    physicalStock = roundQty(Math.max(0, physicalStock));
    const unusableStock = roundQty(Math.max(0, ing.unusableStock ?? 0));
    const allocatableStock = roundQty(Math.max(0, physicalStock - unusableStock));

    let remaining = allocatableStock;
    let reservedStock = 0;
    let confirmedDemand = 0;
    const reservations: StockReservationEntry[] = [];

    for (const entry of demandByIngredient[ing.id] ?? []) {
      confirmedDemand = roundQty(confirmedDemand + entry.requiredQty);
      const allocatedQty = roundQty(Math.min(remaining, entry.requiredQty));
      const shortageQty = roundQty(Math.max(0, entry.requiredQty - allocatedQty));
      remaining = roundQty(Math.max(0, remaining - allocatedQty));
      reservedStock = roundQty(reservedStock + allocatedQty);

      reservations.push({
        orderId: entry.order.id,
        customerName: entry.order.customerName,
        productionDate: entry.order.productionDate,
        requiredQty: entry.requiredQty,
        allocatedQty,
        shortageQty,
        baseUnit: ing.baseUnit,
      });
    }

    const usableStock = roundQty(Math.max(0, allocatableStock - reservedStock));
    const shortfall = roundQty(Math.max(0, confirmedDemand - allocatableStock));
    const isDeficit = shortfall > 0;
    const isLowStock = usableStock < ing.minStockThreshold;

    let status: IngredientStockSnapshot['status'] = 'safe';
    if (isDeficit) status = 'deficit';
    else if (ing.needsPhysicalCheck) status = 'check_needed';
    else if (isLowStock) status = 'low';

    if (isDeficit) deficitCount += 1;
    if (isLowStock || isDeficit) lowStockCount += 1;
    if (reservedStock > 0) reservedItemCount += 1;
    if (ing.nearestExpiryDate) {
      const daysLeft = diffDays(referenceDate, ing.nearestExpiryDate);
      if (daysLeft <= 3) expiringSoonCount += 1;
    }

    if (ing.needsPhysicalCheck) {
      exceptions.push({
        code: 'NEEDS_PHYSICAL_CHECK',
        severity: 'warning',
        ingredientId: ing.id,
        message: `${ing.name} ditandai perlu verifikasi stok fisik${ing.physicalCheckNote ? `: ${ing.physicalCheckNote}` : '.'}`,
      });
    }

    byIngredientId[ing.id] = {
      ingredient: ing,
      physicalStock,
      unusableStock,
      allocatableStock,
      reservedStock,
      usableStock,
      confirmedDemand,
      shortfall,
      isLowStock,
      isDeficit,
      status,
      reservations,
    };
  }

  return {
    byIngredientId,
    list: ingredients.map((i) => byIngredientId[i.id]),
    exceptions,
    lowStockCount,
    deficitCount,
    reservedItemCount,
    expiringSoonCount,
  };
}

export interface EvaluatedSupplierOption {
  supplierProduct: SupplierProduct;
  supplier: Supplier;
  baseUnit: Unit;
  unitPriceInBaseUnit: number;
  moqInBaseUnit: number;
  recommendedQty: number;
  estimatedCost: number;
  daysUntilDeadline: number;
  fitsSchedule: boolean;
  isStalePrice: boolean;
  priceAgeDays: number;
  isEligible: boolean;
  flags: Array<'LEAD_TIME_EXCEEDS_SCHEDULE' | 'STALE_PRICE' | 'UNCONFIRMED_AVAILABILITY' | 'LIMITED_AVAILABILITY' | 'MOQ_ADJUSTED' | 'INCOMPATIBLE_UNIT'>;
  disqualificationReason?: string;
}

export interface ProcurementPlanItem {
  ingredient: Ingredient;
  totalRequired: number;
  confirmedRequired: number;
  draftProvisionalRequired: number;
  physicalStock: number;
  reservedStock: number;
  usableStock: number;
  allocatableStock: number;
  safetyStockApplied: number;
  netRequirement: number;
  alreadyOnOpenPOQty: number;
  openPoIds: string[];
  earliestProductionDate: string;
  daysUntilDeadline: number;
  contributingOrders: Array<{
    orderId: string;
    customerName: string;
    productionDate: string;
    status: Order['status'];
    quantity: number;
    formulaLines: string[];
  }>;
  supplierOptions: EvaluatedSupplierOption[];
  selectedOption: EvaluatedSupplierOption | null;
  recommendedPurchaseQty: number;
  estimatedTotalCost: number | null;
  exceptions: CalculationException[];
}

export interface ProcurementPlan {
  items: ProcurementPlanItem[];
  totalEstimatedCost: number;
  itemsNeedingPurchase: number;
  itemsWithoutValidSupplier: number;
  stalePriceWarnings: number;
  leadTimeConflicts: number;
  exceptions: CalculationException[];
  includeDraftSimulation: boolean;
  includeSafetyStock: boolean;
}

export function getOrderReadiness(
  order: Order,
  inventorySnapshot: InventorySnapshot,
  menus: Menu[],
  recipes: Recipe[],
  ingredients: Ingredient[]
): { status: 'ready' | 'shortage' | 'missing_recipe' | 'provisional' | 'done'; missingCount: number; message: string } {
  if (order.status === 'completed' || order.status === 'cancelled') {
    return { status: 'done', missingCount: 0, message: order.status === 'completed' ? 'Selesai' : 'Dibatalkan' };
  }
  const breakdown = calculateOrderIngredientBreakdown(order, menus, recipes, ingredients);
  if (breakdown.exceptions.some((e) => e.code === 'MISSING_RECIPE' || e.code === 'INCOMPATIBLE_UNIT')) {
    return { status: 'missing_recipe', missingCount: breakdown.exceptions.length, message: 'Resep/Satuan Belum Lengkap' };
  }

  if (order.status === 'confirmed') {
    let shortageItems = 0;
    for (const agg of Object.values(breakdown.aggregatedByIngredient)) {
      const snap = inventorySnapshot.byIngredientId[agg.ingredientId];
      const entry = snap?.reservations.find((r) => r.orderId === order.id);
      if (entry && entry.shortageQty > 0) shortageItems += 1;
    }
    if (shortageItems > 0) {
      return { status: 'shortage', missingCount: shortageItems, message: `Kurang ${shortageItems} bahan` };
    }
    return { status: 'ready', missingCount: 0, message: 'Stok Teralokasi Lengkap' };
  }

  // Draft / In production check
  let shortageDraft = 0;
  for (const agg of Object.values(breakdown.aggregatedByIngredient)) {
    const snap = inventorySnapshot.byIngredientId[agg.ingredientId];
    if (!snap || snap.usableStock < agg.totalQty) shortageDraft += 1;
  }
  if (order.status === 'draft') {
    return {
      status: 'provisional',
      missingCount: shortageDraft,
      message: shortageDraft > 0 ? `Provisional: kurang ${shortageDraft} bahan` : 'Provisional: stok cukup',
    };
  }
  return { status: 'ready', missingCount: 0, message: 'Dalam Produksi' };
}

export function getOpenPOQtyForIngredient(purchaseOrders: PurchaseOrder[], ingredientId: string): { qty: number; poIds: string[] } {
  const openStatuses: PurchaseOrder['status'][] = [
    'draft',
    'pending_approval',
    'approved',
    'sent_to_supplier',
    'partially_received',
  ];
  let qty = 0;
  const poIds: string[] = [];

  for (const po of purchaseOrders) {
    if (!openStatuses.includes(po.status)) continue;
    const item = po.items.find((i) => i.ingredientId === ingredientId);
    if (!item) continue;
    const remaining = Math.max(0, item.orderedQty - item.receivedQty);
    if (remaining > 0) {
      qty = roundQty(qty + remaining);
      poIds.push(po.id);
    }
  }
  return { qty, poIds };
}

export function calculateProcurementPlan(
  state: Pick<
    RasaState,
    | 'referenceDate'
    | 'ingredients'
    | 'inventoryMovements'
    | 'orders'
    | 'menus'
    | 'recipes'
    | 'suppliers'
    | 'supplierProducts'
    | 'purchaseOrders'
    | 'selectedSupplierOverrides'
  >,
  options: { includeDraftSimulation?: boolean; includeSafetyStock?: boolean } = {}
): ProcurementPlan {
  const includeDraftSimulation = options.includeDraftSimulation ?? false;
  const includeSafetyStock = options.includeSafetyStock ?? false;

  const inventorySnapshot = calculateInventorySnapshot(
    state.ingredients,
    state.inventoryMovements,
    state.orders,
    state.menus,
    state.recipes,
    state.referenceDate
  );

  const planningOrders = state.orders
    .filter((o) =>
      includeDraftSimulation
        ? o.status === 'confirmed' || o.status === 'draft'
        : o.status === 'confirmed'
    )
    .slice()
    .sort((a, b) => a.productionDate.localeCompare(b.productionDate));

  const exceptions: CalculationException[] = [];
  const demandMap: Record<
    string,
    {
      confirmedRequired: number;
      draftProvisionalRequired: number;
      earliestProductionDate: string;
      contributingOrders: ProcurementPlanItem['contributingOrders'];
    }
  > = {};

  for (const order of planningOrders) {
    const breakdown = calculateOrderIngredientBreakdown(
      order,
      state.menus,
      state.recipes,
      state.ingredients
    );
    exceptions.push(...breakdown.exceptions);

    for (const [ingId, agg] of Object.entries(breakdown.aggregatedByIngredient)) {
      if (!demandMap[ingId]) {
        demandMap[ingId] = {
          confirmedRequired: 0,
          draftProvisionalRequired: 0,
          earliestProductionDate: order.productionDate,
          contributingOrders: [],
        };
      }
      const entry = demandMap[ingId];
      if (order.status === 'confirmed') {
        entry.confirmedRequired = roundQty(entry.confirmedRequired + agg.totalQty);
      } else {
        entry.draftProvisionalRequired = roundQty(entry.draftProvisionalRequired + agg.totalQty);
      }
      if (order.productionDate < entry.earliestProductionDate) {
        entry.earliestProductionDate = order.productionDate;
      }
      const orderLines = breakdown.lines
        .filter((l) => l.ingredientId === ingId)
        .map((l) => `${l.menuName}: ${l.formulaLabel}`);

      entry.contributingOrders.push({
        orderId: order.id,
        customerName: order.customerName,
        productionDate: order.productionDate,
        status: order.status,
        quantity: agg.totalQty,
        formulaLines: orderLines,
      });
    }
  }

  const items: ProcurementPlanItem[] = [];
  let totalEstimatedCost = 0;
  let itemsWithoutValidSupplier = 0;
  let stalePriceWarnings = 0;
  let leadTimeConflicts = 0;

  for (const ing of state.ingredients) {
    const demand = demandMap[ing.id];
    const snap = inventorySnapshot.byIngredientId[ing.id];
    if (!demand && !includeSafetyStock) continue;

    const confirmedRequired = demand?.confirmedRequired ?? 0;
    const draftProvisionalRequired = demand?.draftProvisionalRequired ?? 0;
    const totalRequired = roundQty(confirmedRequired + draftProvisionalRequired);
    const safetyStockApplied = includeSafetyStock ? ing.minStockThreshold : 0;

    const netRequirement = roundQty(
      Math.max(0, totalRequired + safetyStockApplied - snap.allocatableStock)
    );
    if (netRequirement <= 0) continue;

    const earliestProductionDate = demand?.earliestProductionDate ?? state.referenceDate;
    const daysUntilDeadline = Math.max(0, diffDays(state.referenceDate, earliestProductionDate));
    const openPO = getOpenPOQtyForIngredient(state.purchaseOrders, ing.id);

    const candidateProducts = state.supplierProducts.filter((sp) => {
      if (sp.ingredientId !== ing.id) return false;
      const sup = state.suppliers.find((s) => s.id === sp.supplierId);
      return Boolean(sup?.isActive);
    });

    const itemExceptions: CalculationException[] = [];
    const supplierOptions: EvaluatedSupplierOption[] = [];

    for (const sp of candidateProducts) {
      const supplier = state.suppliers.find((s) => s.id === sp.supplierId)!;
      const priceAge = isPriceStale(sp.priceEffectiveDate, state.referenceDate, 30);
      const flags: EvaluatedSupplierOption['flags'] = [];

      const qtyConv = convertUnit(1, ing.baseUnit, sp.unit);
      if (!qtyConv.ok) {
        flags.push('INCOMPATIBLE_UNIT');
        supplierOptions.push({
          supplierProduct: sp,
          supplier,
          baseUnit: ing.baseUnit,
          unitPriceInBaseUnit: 0,
          moqInBaseUnit: 0,
          recommendedQty: netRequirement,
          estimatedCost: 0,
          daysUntilDeadline,
          fitsSchedule: false,
          isStalePrice: priceAge.stale,
          priceAgeDays: priceAge.ageDays,
          isEligible: false,
          flags,
          disqualificationReason: `Satuan harga supplier (${sp.unit}) tidak kompatibel dengan satuan dasar (${ing.baseUnit}).`,
        });
        continue;
      }

      const unitPriceInBaseUnit = Math.round(sp.pricePerUnit * qtyConv.factor);
      const moqConv = convertUnit(sp.moq, sp.unit, ing.baseUnit);
      const moqInBaseUnit = moqConv.ok ? moqConv.value : sp.moq;
      const recommendedQty = roundQty(Math.max(netRequirement, moqInBaseUnit));
      if (recommendedQty > netRequirement) flags.push('MOQ_ADJUSTED');

      const fitsSchedule = sp.leadTimeDays <= daysUntilDeadline;
      if (!fitsSchedule) {
        flags.push('LEAD_TIME_EXCEEDS_SCHEDULE');
        leadTimeConflicts += 1;
      }
      if (priceAge.stale) {
        flags.push('STALE_PRICE');
        stalePriceWarnings += 1;
      }
      if (sp.availability === 'unconfirmed') flags.push('UNCONFIRMED_AVAILABILITY');
      if (sp.availability === 'limited') flags.push('LIMITED_AVAILABILITY');

      const isEligible = fitsSchedule && sp.availability !== 'unconfirmed';
      let disqualificationReason: string | undefined;
      if (!fitsSchedule) {
        disqualificationReason = `Lead time ${sp.leadTimeDays} hari melewati jadwal produksi (${daysUntilDeadline} hari lagi).`;
      } else if (sp.availability === 'unconfirmed') {
        disqualificationReason = 'Ketersediaan produk di supplier belum dikonfirmasi.';
      }

      supplierOptions.push({
        supplierProduct: sp,
        supplier,
        baseUnit: ing.baseUnit,
        unitPriceInBaseUnit,
        moqInBaseUnit,
        recommendedQty,
        estimatedCost: Math.round(recommendedQty * unitPriceInBaseUnit),
        daysUntilDeadline,
        fitsSchedule,
        isStalePrice: priceAge.stale,
        priceAgeDays: priceAge.ageDays,
        isEligible,
        flags,
        disqualificationReason,
      });
    }

    // Sort deterministically: eligible first, fresh price preferred, then lowest total cost, then shortest lead time.
    supplierOptions.sort((a, b) => {
      if (a.isEligible !== b.isEligible) return a.isEligible ? -1 : 1;
      if (a.fitsSchedule !== b.fitsSchedule) return a.fitsSchedule ? -1 : 1;
      if (a.isStalePrice !== b.isStalePrice) return a.isStalePrice ? 1 : -1;
      if (a.estimatedCost !== b.estimatedCost) return a.estimatedCost - b.estimatedCost;
      return a.supplierProduct.leadTimeDays - b.supplierProduct.leadTimeDays;
    });

    const overrideSupplierId = state.selectedSupplierOverrides[ing.id];
    const overriddenOption = overrideSupplierId
      ? supplierOptions.find((o) => o.supplier.id === overrideSupplierId)
      : undefined;

    const selectedOption = overriddenOption ?? supplierOptions[0] ?? null;

    if (!selectedOption) {
      itemsWithoutValidSupplier += 1;
      itemExceptions.push({
        code: 'MISSING_SUPPLIER',
        severity: 'error',
        ingredientId: ing.id,
        message: `Belum ada supplier aktif untuk ${ing.name}.`,
      });
    } else {
      if (!selectedOption.fitsSchedule) {
        itemExceptions.push({
          code: 'LEAD_TIME_EXCEEDS_SCHEDULE',
          severity: 'error',
          ingredientId: ing.id,
          supplierId: selectedOption.supplier.id,
          message: `Lead time ${selectedOption.supplier.name} (${selectedOption.supplierProduct.leadTimeDays} hari) melewati produksi ${earliestProductionDate}.`,
        });
      }
      if (selectedOption.isStalePrice) {
        itemExceptions.push({
          code: 'STALE_PRICE',
          severity: 'warning',
          ingredientId: ing.id,
          supplierId: selectedOption.supplier.id,
          message: `Harga ${selectedOption.supplier.name} untuk ${ing.name} berumur ${selectedOption.priceAgeDays} hari (>30 hari). Mohon verifikasi sebelum menyetujui PO.`,
        });
      }
      if (selectedOption.supplierProduct.availability === 'unconfirmed') {
        itemExceptions.push({
          code: 'UNCONFIRMED_AVAILABILITY',
          severity: 'warning',
          ingredientId: ing.id,
          supplierId: selectedOption.supplier.id,
          message: `Ketersediaan ${ing.name} di ${selectedOption.supplier.name} belum dikonfirmasi.`,
        });
      }
    }

    const recommendedPurchaseQty = selectedOption?.recommendedQty ?? netRequirement;
    const estimatedTotalCost = selectedOption ? selectedOption.estimatedCost : null;
    if (estimatedTotalCost !== null) totalEstimatedCost += estimatedTotalCost;

    exceptions.push(...itemExceptions);

    items.push({
      ingredient: ing,
      totalRequired,
      confirmedRequired,
      draftProvisionalRequired,
      physicalStock: snap.physicalStock,
      reservedStock: snap.reservedStock,
      usableStock: snap.usableStock,
      allocatableStock: snap.allocatableStock,
      safetyStockApplied,
      netRequirement,
      alreadyOnOpenPOQty: openPO.qty,
      openPoIds: openPO.poIds,
      earliestProductionDate,
      daysUntilDeadline,
      contributingOrders: demand?.contributingOrders ?? [],
      supplierOptions,
      selectedOption,
      recommendedPurchaseQty,
      estimatedTotalCost,
      exceptions: itemExceptions,
    });
  }

  // Sort urgent deficits first (shortest deadline, then highest estimated cost)
  items.sort((a, b) => {
    if (a.daysUntilDeadline !== b.daysUntilDeadline) return a.daysUntilDeadline - b.daysUntilDeadline;
    return (b.estimatedTotalCost ?? 0) - (a.estimatedTotalCost ?? 0);
  });

  return {
    items,
    totalEstimatedCost: Math.round(totalEstimatedCost),
    itemsNeedingPurchase: items.length,
    itemsWithoutValidSupplier,
    stalePriceWarnings,
    leadTimeConflicts,
    exceptions,
    includeDraftSimulation,
    includeSafetyStock,
  };
}

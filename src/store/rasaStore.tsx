'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { createSeedState, DEFAULT_SEED_DATE } from '@/data/seedData';
import { getTodayIso } from '@/lib/format';
import {
  calculateInventorySnapshot,
  calculateProcurementPlan,
  type InventorySnapshot,
  type ProcurementPlan,
} from '@/lib/engine/calculations';
import {
  ROLE_LABELS,
  type AgentExecutionLog,
  type Ingredient,
  type InventoryMovement,
  type InventoryMovementType,
  type Menu,
  type Order,
  type OrderItem,
  type OrderStatus,
  type PurchaseOrder,
  type PurchaseOrderItem,
  type RasaState,
  type Recipe,
  type RecipeItem,
  type Supplier,
  type SupplierProduct,
  type Unit,
  type UserRole,
  type WalkthroughStepId,
  type WasteRecord,
} from '@/types/rasa';

const STORAGE_KEY = 'rasa_mvp_state_v1';

interface CreateOrderInput {
  customerName: string;
  customerId?: string;
  orderDate: string;
  productionDate: string;
  deliveryDateTime: string;
  items: OrderItem[];
  notes: string;
  status?: OrderStatus;
  source?: 'manual' | 'ai_extracted_draft';
}

interface RecordMovementInput {
  ingredientId: string;
  type: InventoryMovementType;
  quantity: number; // Always positive; sign inferred from type (or explicit signed for manual_adjustment)
  isNegativeAdjustment?: boolean;
  unit: Unit;
  reason: string;
  referenceId?: string;
  wasteReason?: WasteRecord['reason'];
}

interface RasaContextValue {
  state: RasaState;
  hydrated: boolean;
  inventorySnapshot: InventorySnapshot;
  defaultProcurementPlan: ProcurementPlan;
  pendingApprovalCount: number;
  actorName: string;
  setActiveRole: (role: UserRole) => void;
  resetDemoData: () => void;
  setWalkthroughOpen: (open: boolean) => void;
  markWalkthroughStep: (step: WalkthroughStepId) => void;
  // Orders
  createOrder: (input: CreateOrderInput) => Order;
  updateOrder: (orderId: string, patch: Partial<Omit<Order, 'id' | 'createdAt'>>) => void;
  changeOrderStatus: (orderId: string, nextStatus: OrderStatus, reason?: string) => void;
  // Menus & Recipes
  createMenu: (menu: Omit<Menu, 'id'>) => Menu;
  updateMenu: (menuId: string, patch: Partial<Omit<Menu, 'id'>>) => void;
  saveRecipe: (params: {
    menuId: string;
    servingBasis: number;
    items: RecipeItem[];
    notes: string;
    status: 'active' | 'inactive';
    summary: string;
  }) => { ok: boolean; error?: string };
  // Inventory
  createIngredient: (input: Omit<Ingredient, 'id'> & { openingStock?: number }) => Ingredient;
  updateIngredient: (ingredientId: string, patch: Partial<Omit<Ingredient, 'id'>>) => void;
  recordStockMovement: (input: RecordMovementInput) => { ok: boolean; error?: string };
  // Suppliers
  createSupplier: (input: Omit<Supplier, 'id'>) => Supplier;
  updateSupplier: (supplierId: string, patch: Partial<Omit<Supplier, 'id'>>) => void;
  upsertSupplierProduct: (input: Omit<SupplierProduct, 'id'> & { id?: string }) => SupplierProduct;
  // Procurement
  setSupplierOverride: (ingredientId: string, supplierId: string) => void;
  generateDraftPOs: (
    selectedItems: Array<{
      ingredientId: string;
      ingredientName: string;
      supplierId: string;
      supplierName: string;
      orderedQty: number;
      unit: Unit;
      unitPrice: number;
      requestedDeliveryDate: string;
      sourceOrderIds: string[];
    }>
  ) => { createdPoIds: string[]; skippedDuplicates: string[] };
  // Purchase Orders
  updatePurchaseOrder: (
    poId: string,
    patch: { items?: PurchaseOrderItem[]; requestedDeliveryDate?: string; notes?: string }
  ) => { ok: boolean; requiredReApproval?: boolean; error?: string };
  submitPOForApproval: (poId: string) => { ok: boolean; error?: string };
  approvePO: (poId: string, note?: string) => { ok: boolean; error?: string };
  rejectPO: (poId: string, reason: string) => { ok: boolean; error?: string };
  markPOSent: (poId: string, note?: string) => { ok: boolean; error?: string };
  cancelPO: (poId: string, reason: string) => { ok: boolean; error?: string };
  recordGoodsReceived: (
    poId: string,
    receipts: Array<{ ingredientId: string; receivedDelta: number; note?: string }>
  ) => { ok: boolean; error?: string };
  acknowledgeOutdatedPO: (poId: string) => void;
  // Agent logs
  appendAgentLog: (log: Omit<AgentExecutionLog, 'id' | 'timestamp'>) => void;
}

const RasaContext = createContext<RasaContextValue | null>(null);

function nextId(prefix: string, existingIds: string[], pad = 3): string {
  let maxNum = 0;
  for (const id of existingIds) {
    const parts = id.split('-');
    const tail = Number(parts[parts.length - 1]);
    if (!Number.isNaN(tail) && tail > maxNum) maxNum = tail;
  }
  return `${prefix}-${String(maxNum + 1).padStart(pad, '0')}`;
}

export function RasaStoreProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<RasaState>(() => createSeedState(DEFAULT_SEED_DATE));
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as RasaState;
          if (parsed && Array.isArray(parsed.ingredients) && Array.isArray(parsed.orders)) {
            setState(parsed);
          }
        } else {
          const today = getTodayIso();
          if (today !== DEFAULT_SEED_DATE) {
            setState(createSeedState(today));
          }
        }
      } catch {
        // Ignore corrupted local storage and keep seed state
      } finally {
        setHydrated(true);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota errors
    }
  }, [state, hydrated]);

  const inventorySnapshot = useMemo(
    () =>
      calculateInventorySnapshot(
        state.ingredients,
        state.inventoryMovements,
        state.orders,
        state.menus,
        state.recipes,
        state.referenceDate
      ),
    [state.ingredients, state.inventoryMovements, state.orders, state.menus, state.recipes, state.referenceDate]
  );

  const defaultProcurementPlan = useMemo(
    () => calculateProcurementPlan(state),
    [state]
  );

  const pendingApprovalCount = useMemo(
    () => state.purchaseOrders.filter((p) => p.status === 'pending_approval').length,
    [state.purchaseOrders]
  );

  const actorName = ROLE_LABELS[state.activeRole].actorName;

  const setActiveRole = useCallback((role: UserRole) => {
    setState((prev) => ({ ...prev, activeRole: role }));
  }, []);

  const resetDemoData = useCallback(() => {
    const fresh = createSeedState(getTodayIso());
    setState(fresh);
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
  }, []);

  const setWalkthroughOpen = useCallback((open: boolean) => {
    setState((prev) => ({ ...prev, walkthroughOpen: open }));
  }, []);

  const markWalkthroughStep = useCallback((step: WalkthroughStepId) => {
    setState((prev) => {
      if (prev.walkthroughCompleted[step]) return prev;
      return {
        ...prev,
        walkthroughCompleted: { ...prev.walkthroughCompleted, [step]: true },
      };
    });
  }, []);

  const appendAgentLog = useCallback((log: Omit<AgentExecutionLog, 'id' | 'timestamp'>) => {
    setState((prev) => ({
      ...prev,
      agentLogs: [
        {
          ...log,
          id: nextId('LOG', prev.agentLogs.map((l) => l.id)),
          timestamp: new Date().toISOString(),
        },
        ...prev.agentLogs,
      ].slice(0, 50),
    }));
  }, []);

  const markAffectedDraftPOsOutdated = (
    purchaseOrders: PurchaseOrder[],
    reason: string,
    actorRole: UserRole,
    currentActorName: string,
    filterFn?: (po: PurchaseOrder) => boolean
  ): PurchaseOrder[] => {
    const now = new Date().toISOString();
    return purchaseOrders.map((po) => {
      if (!['draft', 'pending_approval'].includes(po.status)) return po;
      if (filterFn && !filterFn(po)) return po;
      return {
        ...po,
        isOutdated: true,
        outdatedReason: reason,
        auditHistory: [
          ...po.auditHistory,
          {
            id: nextId('AUD', po.auditHistory.map((a) => a.id)),
            action: 'marked_outdated',
            actorRole,
            actorName: currentActorName,
            timestamp: now,
            note: reason,
          },
        ],
      };
    });
  };

  const createOrder = useCallback((input: CreateOrderInput): Order => {
    const now = new Date().toISOString();
    let created!: Order;

    setState((prev) => {
      const id = nextId('ORD-2027', prev.orders.map((o) => o.id));
      let customerId = input.customerId;
      let customers = prev.customers;
      if (!customerId) {
        const existing = prev.customers.find(
          (c) => c.name.toLowerCase() === input.customerName.trim().toLowerCase()
        );
        if (existing) {
          customerId = existing.id;
        } else {
          customerId = nextId('CUST', prev.customers.map((c) => c.id), 2);
          customers = [
            ...customers,
            {
              id: customerId,
              name: input.customerName.trim(),
              contactPerson: input.customerName.trim(),
              phone: '-',
              organization: input.customerName.trim(),
            },
          ];
        }
      }

      created = {
        id,
        customerId,
        customerName: input.customerName.trim(),
        orderDate: input.orderDate,
        productionDate: input.productionDate,
        deliveryDateTime: input.deliveryDateTime,
        items: input.items,
        notes: input.notes,
        status: input.status ?? 'draft',
        createdBy: prev.activeRole,
        source: input.source ?? 'manual',
        createdAt: now,
        updatedAt: now,
      };

      const purchaseOrders =
        created.status === 'confirmed'
          ? markAffectedDraftPOsOutdated(
              prev.purchaseOrders,
              `Pesanan baru ${id} dikonfirmasi — kebutuhan bahan mungkin berubah.`,
              prev.activeRole,
              ROLE_LABELS[prev.activeRole].actorName
            )
          : prev.purchaseOrders;

      return {
        ...prev,
        customers,
        orders: [created, ...prev.orders],
        purchaseOrders,
        walkthroughCompleted: {
          ...prev.walkthroughCompleted,
          confirm_or_extract_order:
            prev.walkthroughCompleted.confirm_or_extract_order ||
            input.source === 'ai_extracted_draft' ||
            created.status === 'confirmed',
        },
      };
    });

    return created;
  }, []);

  const updateOrder = useCallback((orderId: string, patch: Partial<Omit<Order, 'id' | 'createdAt'>>) => {
    const now = new Date().toISOString();
    setState((prev) => {
      const target = prev.orders.find((o) => o.id === orderId);
      if (!target) return prev;
      const updated = prev.orders.map((o) =>
        o.id === orderId ? { ...o, ...patch, updatedAt: now } : o
      );
      const purchaseOrders =
        target.status === 'confirmed' || patch.status === 'confirmed'
          ? markAffectedDraftPOsOutdated(
              prev.purchaseOrders,
              `Pesanan ${orderId} diperbarui — mohon tinjau ulang rekomendasi/draft PO terkait.`,
              prev.activeRole,
              ROLE_LABELS[prev.activeRole].actorName
            )
          : prev.purchaseOrders;
      return { ...prev, orders: updated, purchaseOrders };
    });
  }, []);

  const changeOrderStatus = useCallback((orderId: string, nextStatus: OrderStatus, reason?: string) => {
    const now = new Date().toISOString();
    setState((prev) => {
      const target = prev.orders.find((o) => o.id === orderId);
      if (!target) return prev;
      const orders = prev.orders.map((o) =>
        o.id === orderId
          ? {
              ...o,
              status: nextStatus,
              cancellationReason: nextStatus === 'cancelled' ? reason : o.cancellationReason,
              updatedAt: now,
            }
          : o
      );

      let purchaseOrders = prev.purchaseOrders;
      if (
        (target.status === 'draft' && nextStatus === 'confirmed') ||
        (target.status === 'confirmed' && nextStatus === 'cancelled')
      ) {
        const msg =
          nextStatus === 'confirmed'
            ? `Pesanan ${orderId} dikonfirmasi — stok otomatis dialokasikan ulang.`
            : `Pesanan ${orderId} dibatalkan (${reason ?? 'tanpa alasan'}) — alokasi stok dilepas.`;
        purchaseOrders = markAffectedDraftPOsOutdated(
          prev.purchaseOrders,
          msg,
          prev.activeRole,
          ROLE_LABELS[prev.activeRole].actorName
        );
      }

      return {
        ...prev,
        orders,
        purchaseOrders,
        walkthroughCompleted: {
          ...prev.walkthroughCompleted,
          confirm_or_extract_order:
            prev.walkthroughCompleted.confirm_or_extract_order || nextStatus === 'confirmed',
        },
      };
    });
  }, []);

  const createMenu = useCallback((menu: Omit<Menu, 'id'>): Menu => {
    let created!: Menu;
    setState((prev) => {
      created = { ...menu, id: nextId('MNU', prev.menus.map((m) => m.id), 2) };
      return { ...prev, menus: [...prev.menus, created] };
    });
    return created;
  }, []);

  const updateMenu = useCallback((menuId: string, patch: Partial<Omit<Menu, 'id'>>) => {
    setState((prev) => ({
      ...prev,
      menus: prev.menus.map((m) => (m.id === menuId ? { ...m, ...patch } : m)),
    }));
  }, []);

  const saveRecipe: RasaContextValue['saveRecipe'] = useCallback(
    ({ menuId, servingBasis, items, notes, status, summary }) => {
      if (servingBasis <= 0) {
        return { ok: false, error: 'Basis porsi (yield) harus lebih besar dari 0.' };
      }
      if (items.some((i) => i.quantity <= 0)) {
        return { ok: false, error: 'Semua kuantitas bahan pada resep harus lebih besar dari 0.' };
      }
      const now = new Date().toISOString();
      setState((prev) => {
        const existing = prev.recipes.find((r) => r.menuId === menuId);
        const currentActor = ROLE_LABELS[prev.activeRole].actorName;
        let recipes: Recipe[];
        if (existing) {
          const nextVer = (existing.revisions[existing.revisions.length - 1]?.version ?? 0) + 1;
          recipes = prev.recipes.map((r) =>
            r.menuId === menuId
              ? {
                  ...r,
                  servingBasis,
                  items,
                  notes,
                  status,
                  revisions: [
                    ...r.revisions,
                    { version: nextVer, updatedAt: now, updatedBy: currentActor, summary },
                  ],
                }
              : r
          );
        } else {
          recipes = [
            ...prev.recipes,
            {
              id: nextId('RCP', prev.recipes.map((r) => r.id), 2),
              menuId,
              servingBasis,
              items,
              notes,
              status,
              revisions: [
                { version: 1, updatedAt: now, updatedBy: currentActor, summary: summary || 'Resep awal dibuat.' },
              ],
            },
          ];
        }

        const menuName = prev.menus.find((m) => m.id === menuId)?.name ?? menuId;
        const purchaseOrders = markAffectedDraftPOsOutdated(
          prev.purchaseOrders,
          `Resep "${menuName}" diperbarui — kebutuhan bahan pesanan aktif dihitung ulang.`,
          prev.activeRole,
          currentActor
        );

        return { ...prev, recipes, purchaseOrders };
      });
      return { ok: true };
    },
    []
  );

  const createIngredient = useCallback(
    (input: Omit<Ingredient, 'id'> & { openingStock?: number }): Ingredient => {
      const now = new Date().toISOString();
      let created!: Ingredient;
      setState((prev) => {
        const { openingStock, ...ingFields } = input;
        created = {
          ...ingFields,
          id: nextId('ING', prev.ingredients.map((i) => i.id), 2),
        };
        const movements =
          openingStock && openingStock > 0
            ? [
                {
                  id: nextId('MOV', prev.inventoryMovements.map((m) => m.id)),
                  ingredientId: created.id,
                  type: 'opening_stock' as const,
                  quantityDelta: openingStock,
                  unit: created.baseUnit,
                  reason: 'Stok awal saat registrasi bahan baru',
                  createdBy: prev.activeRole,
                  createdByName: ROLE_LABELS[prev.activeRole].actorName,
                  createdAt: now,
                },
                ...prev.inventoryMovements,
              ]
            : prev.inventoryMovements;
        return {
          ...prev,
          ingredients: [...prev.ingredients, created],
          inventoryMovements: movements,
        };
      });
      return created;
    },
    []
  );

  const updateIngredient = useCallback((ingredientId: string, patch: Partial<Omit<Ingredient, 'id'>>) => {
    setState((prev) => ({
      ...prev,
      ingredients: prev.ingredients.map((i) => (i.id === ingredientId ? { ...i, ...patch } : i)),
    }));
  }, []);

  const recordStockMovement: RasaContextValue['recordStockMovement'] = useCallback((input) => {
    if (input.quantity <= 0) {
      return { ok: false, error: 'Kuantitas pergerakan stok harus lebih besar dari 0.' };
    }
    if (!input.reason.trim()) {
      return { ok: false, error: 'Alasan pergerakan/penyesuaian stok wajib diisi untuk jejak audit.' };
    }

    const isDecrease =
      input.type === 'production_consumption' ||
      input.type === 'damaged_expired' ||
      (input.type === 'manual_adjustment' && input.isNegativeAdjustment);
    const delta = isDecrease ? -Math.abs(input.quantity) : Math.abs(input.quantity);
    const now = new Date().toISOString();

    setState((prev) => {
      const currentActor = ROLE_LABELS[prev.activeRole].actorName;
      const newMove: InventoryMovement = {
        id: nextId('MOV', prev.inventoryMovements.map((m) => m.id)),
        ingredientId: input.ingredientId,
        type: input.type,
        quantityDelta: delta,
        unit: input.unit,
        referenceId: input.referenceId,
        reason: input.reason.trim(),
        createdBy: prev.activeRole,
        createdByName: currentActor,
        createdAt: now,
      };

      const wasteRecords =
        input.type === 'damaged_expired'
          ? [
              {
                id: nextId('WST', prev.wasteRecords.map((w) => w.id)),
                ingredientId: input.ingredientId,
                quantity: Math.abs(input.quantity),
                unit: input.unit,
                reason: input.wasteReason ?? 'damaged',
                notes: input.reason.trim(),
                recordedAt: now,
                recordedBy: currentActor,
              },
              ...prev.wasteRecords,
            ]
          : prev.wasteRecords;

      const ingredients =
        input.type === 'manual_adjustment'
          ? prev.ingredients.map((i) =>
              i.id === input.ingredientId ? { ...i, needsPhysicalCheck: false, physicalCheckNote: undefined } : i
            )
          : prev.ingredients;

      const ingName = prev.ingredients.find((i) => i.id === input.ingredientId)?.name ?? input.ingredientId;
      const purchaseOrders = markAffectedDraftPOsOutdated(
        prev.purchaseOrders,
        `Stok ${ingName} diperbarui (${delta > 0 ? `+${delta}` : delta} ${input.unit}).`,
        prev.activeRole,
        currentActor,
        (po) => po.items.some((item) => item.ingredientId === input.ingredientId)
      );

      return {
        ...prev,
        ingredients,
        inventoryMovements: [newMove, ...prev.inventoryMovements],
        wasteRecords,
        purchaseOrders,
      };
    });

    return { ok: true };
  }, []);

  const createSupplier = useCallback((input: Omit<Supplier, 'id'>): Supplier => {
    let created!: Supplier;
    setState((prev) => {
      created = { ...input, id: nextId('SUP', prev.suppliers.map((s) => s.id), 2) };
      return { ...prev, suppliers: [...prev.suppliers, created] };
    });
    return created;
  }, []);

  const updateSupplier = useCallback((supplierId: string, patch: Partial<Omit<Supplier, 'id'>>) => {
    setState((prev) => ({
      ...prev,
      suppliers: prev.suppliers.map((s) => (s.id === supplierId ? { ...s, ...patch } : s)),
    }));
  }, []);

  const upsertSupplierProduct = useCallback(
    (input: Omit<SupplierProduct, 'id'> & { id?: string }): SupplierProduct => {
      let saved!: SupplierProduct;
      setState((prev) => {
        const currentActor = ROLE_LABELS[prev.activeRole].actorName;
        let supplierProducts: SupplierProduct[];
        if (input.id) {
          saved = { ...input, id: input.id };
          supplierProducts = prev.supplierProducts.map((sp) => (sp.id === input.id ? saved : sp));
        } else {
          saved = { ...input, id: nextId('SP', prev.supplierProducts.map((sp) => sp.id), 2) };
          supplierProducts = [...prev.supplierProducts, saved];
        }

        const ingName = prev.ingredients.find((i) => i.id === input.ingredientId)?.name ?? input.ingredientId;
        const purchaseOrders = markAffectedDraftPOsOutdated(
          prev.purchaseOrders,
          `Harga/ketentuan supplier untuk ${ingName} berubah — tinjau ulang Draft PO.`,
          prev.activeRole,
          currentActor,
          (po) =>
            po.supplierId === input.supplierId &&
            po.items.some((item) => item.ingredientId === input.ingredientId)
        );

        return { ...prev, supplierProducts, purchaseOrders };
      });
      return saved;
    },
    []
  );

  const setSupplierOverride = useCallback((ingredientId: string, supplierId: string) => {
    setState((prev) => ({
      ...prev,
      selectedSupplierOverrides: { ...prev.selectedSupplierOverrides, [ingredientId]: supplierId },
    }));
  }, []);

  const generateDraftPOs: RasaContextValue['generateDraftPOs'] = useCallback((selectedItems) => {
    const createdPoIds: string[] = [];
    const skippedDuplicates: string[] = [];
    const now = new Date().toISOString();

    setState((prev) => {
      const grouped: Record<string, typeof selectedItems> = {};
      for (const item of selectedItems) {
        if (!grouped[item.supplierId]) grouped[item.supplierId] = [];
        grouped[item.supplierId].push(item);
      }

      const newPOs: PurchaseOrder[] = [];
      const allIds = prev.purchaseOrders.map((p) => p.id);
      const currentActor = ROLE_LABELS[prev.activeRole].actorName;

      for (const [supplierId, items] of Object.entries(grouped)) {
        const supplierName = items[0].supplierName;
        // Idempotency guard: avoid creating duplicate Draft/Pending PO for exact same supplier & ingredients
        const duplicatePO = prev.purchaseOrders.find(
          (po) =>
            po.supplierId === supplierId &&
            ['draft', 'pending_approval'].includes(po.status) &&
            items.every((i) => po.items.some((pi) => pi.ingredientId === i.ingredientId))
        );
        if (duplicatePO) {
          skippedDuplicates.push(`${supplierName} (sudah ada ${duplicatePO.id})`);
          continue;
        }

        const poId = nextId('PO-2027', [...allIds, ...newPOs.map((p) => p.id)]);
        const earliestDate = items
          .map((i) => i.requestedDeliveryDate)
          .sort()[0];
        const sourceOrderIds = Array.from(new Set(items.flatMap((i) => i.sourceOrderIds)));

        const po: PurchaseOrder = {
          id: poId,
          supplierId,
          supplierName,
          createdAt: now,
          requestedDeliveryDate: earliestDate,
          items: items.map((i) => ({
            ingredientId: i.ingredientId,
            ingredientName: i.ingredientName,
            orderedQty: i.orderedQty,
            receivedQty: 0,
            unit: i.unit,
            unitPrice: i.unitPrice,
          })),
          notes: 'Draft dibuat dari rekomendasi Procurement Intelligence — wajib tinjauan & persetujuan manusia.',
          status: 'draft',
          createdBy: prev.activeRole,
          isOutdated: false,
          sourceOrderIds,
          auditHistory: [
            {
              id: 'AUD-001',
              action: 'created',
              actorRole: prev.activeRole,
              actorName: currentActor,
              timestamp: now,
              note: `Draft PO dibuat otomatis dari ${items.length} kebutuhan bahan pada Intelijen Pengadaan.`,
            },
          ],
        };
        newPOs.push(po);
        createdPoIds.push(poId);
      }

      if (newPOs.length === 0) return prev;
      return {
        ...prev,
        purchaseOrders: [...newPOs, ...prev.purchaseOrders],
      };
    });

    return { createdPoIds, skippedDuplicates };
  }, []);

  const updatePurchaseOrder: RasaContextValue['updatePurchaseOrder'] = useCallback((poId, patch) => {
    let result: { ok: boolean; requiredReApproval?: boolean; error?: string } = { ok: true };
    const now = new Date().toISOString();

    setState((prev) => {
      const po = prev.purchaseOrders.find((p) => p.id === poId);
      if (!po) {
        result = { ok: false, error: 'Purchase Order tidak ditemukan.' };
        return prev;
      }
      if (['received', 'cancelled', 'rejected'].includes(po.status)) {
        result = { ok: false, error: 'Purchase Order yang sudah selesai/dibatalkan tidak dapat diubah.' };
        return prev;
      }

      const requiredReApproval = po.status === 'approved' || po.status === 'sent_to_supplier';
      result = { ok: true, requiredReApproval };
      const currentActor = ROLE_LABELS[prev.activeRole].actorName;

      const updatedPOs = prev.purchaseOrders.map((p) => {
        if (p.id !== poId) return p;
        const newAudit = [
          ...p.auditHistory,
          {
            id: nextId('AUD', p.auditHistory.map((a) => a.id)),
            action: (requiredReApproval ? 're_approval_required' : 'edited') as 're_approval_required' | 'edited',
            actorRole: prev.activeRole,
            actorName: currentActor,
            timestamp: now,
            note: requiredReApproval
              ? 'Item/harga/jadwal diubah setelah PO disetujui — status dikembalikan ke Pending Approval.'
              : 'Rincian draft PO diperbarui sebelum persetujuan.',
          },
        ];
        return {
          ...p,
          items: patch.items ?? p.items,
          requestedDeliveryDate: patch.requestedDeliveryDate ?? p.requestedDeliveryDate,
          notes: patch.notes ?? p.notes,
          status: requiredReApproval ? ('pending_approval' as const) : p.status,
          approvedByName: requiredReApproval ? undefined : p.approvedByName,
          approvedAt: requiredReApproval ? undefined : p.approvedAt,
          isOutdated: false,
          outdatedReason: undefined,
          auditHistory: newAudit,
        };
      });

      return { ...prev, purchaseOrders: updatedPOs };
    });

    return result;
  }, []);

  const submitPOForApproval: RasaContextValue['submitPOForApproval'] = useCallback((poId) => {
    const now = new Date().toISOString();
    setState((prev) => ({
      ...prev,
      purchaseOrders: prev.purchaseOrders.map((p) => {
        if (p.id !== poId) return p;
        return {
          ...p,
          status: 'pending_approval',
          auditHistory: [
            ...p.auditHistory,
            {
              id: nextId('AUD', p.auditHistory.map((a) => a.id)),
              action: 'submitted_for_approval',
              actorRole: prev.activeRole,
              actorName: ROLE_LABELS[prev.activeRole].actorName,
              timestamp: now,
              note: 'Diajukan kepada Owner / Manager untuk persetujuan pembelian.',
            },
          ],
        };
      }),
    }));
    return { ok: true };
  }, []);

  const approvePO: RasaContextValue['approvePO'] = useCallback((poId, note) => {
    let result: { ok: boolean; error?: string } = { ok: true };
    const now = new Date().toISOString();
    setState((prev) => {
      if (prev.activeRole !== 'owner') {
        result = { ok: false, error: 'Hanya Owner / Manager yang berwenang menyetujui Purchase Order.' };
        return prev;
      }
      const currentActor = ROLE_LABELS[prev.activeRole].actorName;
      return {
        ...prev,
        purchaseOrders: prev.purchaseOrders.map((p) => {
          if (p.id !== poId) return p;
          return {
            ...p,
            status: 'approved',
            approvedByName: currentActor,
            approvedAt: now,
            isOutdated: false,
            outdatedReason: undefined,
            auditHistory: [
              ...p.auditHistory,
              {
                id: nextId('AUD', p.auditHistory.map((a) => a.id)),
                action: 'approved',
                actorRole: prev.activeRole,
                actorName: currentActor,
                timestamp: now,
                note: note?.trim() || 'Disetujui oleh Owner / Manager.',
              },
            ],
          };
        }),
        walkthroughCompleted: { ...prev.walkthroughCompleted, create_and_approve_po: true },
      };
    });
    return result;
  }, []);

  const rejectPO: RasaContextValue['rejectPO'] = useCallback((poId, reason) => {
    if (!reason.trim()) {
      return { ok: false, error: 'Alasan penolakan wajib diisi.' };
    }
    let result: { ok: boolean; error?: string } = { ok: true };
    const now = new Date().toISOString();
    setState((prev) => {
      if (prev.activeRole !== 'owner') {
        result = { ok: false, error: 'Hanya Owner / Manager yang berwenang menolak Purchase Order.' };
        return prev;
      }
      const currentActor = ROLE_LABELS[prev.activeRole].actorName;
      return {
        ...prev,
        purchaseOrders: prev.purchaseOrders.map((p) => {
          if (p.id !== poId) return p;
          return {
            ...p,
            status: 'rejected',
            rejectedReason: reason.trim(),
            auditHistory: [
              ...p.auditHistory,
              {
                id: nextId('AUD', p.auditHistory.map((a) => a.id)),
                action: 'rejected',
                actorRole: prev.activeRole,
                actorName: currentActor,
                timestamp: now,
                note: `Ditolak: ${reason.trim()}`,
              },
            ],
          };
        }),
      };
    });
    return result;
  }, []);

  const markPOSent: RasaContextValue['markPOSent'] = useCallback((poId, note) => {
    const now = new Date().toISOString();
    setState((prev) => ({
      ...prev,
      purchaseOrders: prev.purchaseOrders.map((p) => {
        if (p.id !== poId) return p;
        return {
          ...p,
          status: 'sent_to_supplier',
          auditHistory: [
            ...p.auditHistory,
            {
              id: nextId('AUD', p.auditHistory.map((a) => a.id)),
              action: 'sent_to_supplier',
              actorRole: prev.activeRole,
              actorName: ROLE_LABELS[prev.activeRole].actorName,
              timestamp: now,
              note: note?.trim() || 'PO telah dikirim secara manual ke supplier di luar sistem.',
            },
          ],
        };
      }),
    }));
    return { ok: true };
  }, []);

  const cancelPO: RasaContextValue['cancelPO'] = useCallback((poId, reason) => {
    const now = new Date().toISOString();
    setState((prev) => ({
      ...prev,
      purchaseOrders: prev.purchaseOrders.map((p) => {
        if (p.id !== poId) return p;
        return {
          ...p,
          status: 'cancelled',
          auditHistory: [
            ...p.auditHistory,
            {
              id: nextId('AUD', p.auditHistory.map((a) => a.id)),
              action: 'cancelled',
              actorRole: prev.activeRole,
              actorName: ROLE_LABELS[prev.activeRole].actorName,
              timestamp: now,
              note: `Dibatalkan: ${reason.trim() || 'Dibatalkan pengguna.'}`,
            },
          ],
        };
      }),
    }));
    return { ok: true };
  }, []);

  const recordGoodsReceived: RasaContextValue['recordGoodsReceived'] = useCallback((poId, receipts) => {
    const valid = receipts.filter((r) => r.receivedDelta > 0);
    if (valid.length === 0) {
      return { ok: false, error: 'Masukkan minimal satu kuantitas barang diterima lebih dari 0.' };
    }
    const now = new Date().toISOString();
    setState((prev) => {
      const po = prev.purchaseOrders.find((p) => p.id === poId);
      if (!po) return prev;
      const currentActor = ROLE_LABELS[prev.activeRole].actorName;

      const updatedItems = po.items.map((item) => {
        const rec = valid.find((r) => r.ingredientId === item.ingredientId);
        if (!rec) return item;
        return {
          ...item,
          receivedQty: Math.round((item.receivedQty + rec.receivedDelta) * 1000) / 1000,
        };
      });

      const allComplete = updatedItems.every((i) => i.receivedQty >= i.orderedQty);
      const nextStatus: PurchaseOrder['status'] = allComplete ? 'received' : 'partially_received';

      const newMovements: InventoryMovement[] = [];
      let existingMoveIds = prev.inventoryMovements.map((m) => m.id);
      const summaryParts: string[] = [];

      for (const rec of valid) {
        const item = po.items.find((i) => i.ingredientId === rec.ingredientId);
        if (!item) continue;
        const moveId = nextId('MOV', existingMoveIds);
        existingMoveIds = [moveId, ...existingMoveIds];
        newMovements.push({
          id: moveId,
          ingredientId: item.ingredientId,
          type: 'purchase_received',
          quantityDelta: rec.receivedDelta,
          unit: item.unit,
          referenceId: poId,
          reason: `Penerimaan ${poId} (${po.supplierName})${rec.note ? ` — ${rec.note}` : ''}`,
          createdBy: prev.activeRole,
          createdByName: currentActor,
          createdAt: now,
        });
        const diff = item.orderedQty - (item.receivedQty + rec.receivedDelta);
        summaryParts.push(
          `${item.receivedQty + rec.receivedDelta}/${item.orderedQty} ${item.unit} ${item.ingredientName}${diff > 0 ? ` (sisa ${diff})` : ''}`
        );
      }

      const purchaseOrders = prev.purchaseOrders.map((p) => {
        if (p.id !== poId) return p;
        return {
          ...p,
          items: updatedItems,
          status: nextStatus,
          auditHistory: [
            ...p.auditHistory,
            {
              id: nextId('AUD', p.auditHistory.map((a) => a.id)),
              action: 'goods_received' as const,
              actorRole: prev.activeRole,
              actorName: currentActor,
              timestamp: now,
              note: `Penerimaan barang dicatat (${nextStatus === 'received' ? 'Penuh' : 'Parsial'}): ${summaryParts.join(', ')}. Stok diperbarui otomatis.`,
            },
          ],
        };
      });

      return {
        ...prev,
        purchaseOrders,
        inventoryMovements: [...newMovements, ...prev.inventoryMovements],
        walkthroughCompleted: { ...prev.walkthroughCompleted, record_goods_received: true },
      };
    });
    return { ok: true };
  }, []);

  const acknowledgeOutdatedPO = useCallback((poId: string) => {
    setState((prev) => ({
      ...prev,
      purchaseOrders: prev.purchaseOrders.map((p) =>
        p.id === poId ? { ...p, isOutdated: false, outdatedReason: undefined } : p
      ),
    }));
  }, []);

  const value = useMemo<RasaContextValue>(
    () => ({
      state,
      hydrated,
      inventorySnapshot,
      defaultProcurementPlan,
      pendingApprovalCount,
      actorName,
      setActiveRole,
      resetDemoData,
      setWalkthroughOpen,
      markWalkthroughStep,
      createOrder,
      updateOrder,
      changeOrderStatus,
      createMenu,
      updateMenu,
      saveRecipe,
      createIngredient,
      updateIngredient,
      recordStockMovement,
      createSupplier,
      updateSupplier,
      upsertSupplierProduct,
      setSupplierOverride,
      generateDraftPOs,
      updatePurchaseOrder,
      submitPOForApproval,
      approvePO,
      rejectPO,
      markPOSent,
      cancelPO,
      recordGoodsReceived,
      acknowledgeOutdatedPO,
      appendAgentLog,
    }),
    [
      state,
      hydrated,
      inventorySnapshot,
      defaultProcurementPlan,
      pendingApprovalCount,
      actorName,
      setActiveRole,
      resetDemoData,
      setWalkthroughOpen,
      markWalkthroughStep,
      createOrder,
      updateOrder,
      changeOrderStatus,
      createMenu,
      updateMenu,
      saveRecipe,
      createIngredient,
      updateIngredient,
      recordStockMovement,
      createSupplier,
      updateSupplier,
      upsertSupplierProduct,
      setSupplierOverride,
      generateDraftPOs,
      updatePurchaseOrder,
      submitPOForApproval,
      approvePO,
      rejectPO,
      markPOSent,
      cancelPO,
      recordGoodsReceived,
      acknowledgeOutdatedPO,
      appendAgentLog,
    ]
  );

  return <RasaContext.Provider value={value}>{children}</RasaContext.Provider>;
}

export function useRasaStore() {
  const ctx = useContext(RasaContext);
  if (!ctx) throw new Error('useRasaStore must be used inside RasaStoreProvider');
  return ctx;
}

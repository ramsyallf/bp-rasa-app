export type UserRole = 'owner' | 'staff';

export type Unit = 'kg' | 'g' | 'L' | 'ml' | 'butir' | 'pcs' | 'ikat';

export type IngredientCategory =
  | 'Protein'
  | 'Karbohidrat'
  | 'Bahan Masak'
  | 'Bumbu'
  | 'Bumbu Segar'
  | 'Bahan Kering'
  | 'Sayur Segar';

export type OrderStatus =
  | 'draft'
  | 'confirmed'
  | 'in_production'
  | 'completed'
  | 'cancelled';

export type InventoryMovementType =
  | 'opening_stock'
  | 'purchase_received'
  | 'production_consumption'
  | 'manual_adjustment'
  | 'damaged_expired'
  | 'return';

export type SupplierAvailability = 'available' | 'limited' | 'unconfirmed';

export type PurchaseOrderStatus =
  | 'draft'
  | 'pending_approval'
  | 'approved'
  | 'rejected'
  | 'sent_to_supplier'
  | 'partially_received'
  | 'received'
  | 'cancelled';

export type WalkthroughStepId =
  | 'confirm_or_extract_order'
  | 'check_inventory_allocation'
  | 'review_procurement_plan'
  | 'create_and_approve_po'
  | 'record_goods_received';

export interface Customer {
  id: string;
  name: string;
  contactPerson: string;
  phone: string;
  organization?: string;
}

export interface Ingredient {
  id: string;
  name: string;
  category: IngredientCategory;
  baseUnit: Unit;
  minStockThreshold: number;
  storageLocation: string;
  nearestExpiryDate?: string; // ISO YYYY-MM-DD
  expiryBatchQty?: number;
  needsPhysicalCheck: boolean;
  physicalCheckNote?: string;
  preferredSupplierId?: string;
  unusableStock?: number;
  isActive: boolean;
}

export interface InventoryMovement {
  id: string;
  ingredientId: string;
  type: InventoryMovementType;
  /** Signed delta applied to physical stock (positive = in, negative = out). */
  quantityDelta: number;
  unit: Unit;
  referenceId?: string; // Order ID or PO ID
  reason: string;
  createdBy: UserRole;
  createdByName: string;
  createdAt: string; // ISO datetime
}

export interface Menu {
  id: string;
  name: string;
  category: string;
  description: string;
  isActive: boolean;
}

export interface RecipeItem {
  ingredientId: string;
  quantity: number;
  unit: Unit;
  notes?: string;
}

export interface RecipeRevision {
  version: number;
  updatedAt: string;
  updatedBy: string;
  summary: string;
}

export interface Recipe {
  id: string;
  menuId: string;
  servingBasis: number; // Yield in portions
  items: RecipeItem[];
  notes: string;
  status: 'active' | 'inactive';
  revisions: RecipeRevision[];
}

export interface OrderItem {
  menuId: string;
  quantity: number; // Portions
}

export interface Order {
  id: string;
  customerId: string;
  customerName: string;
  orderDate: string; // ISO YYYY-MM-DD
  productionDate: string; // ISO YYYY-MM-DD
  deliveryDateTime: string; // ISO datetime or YYYY-MM-DDTHH:mm
  items: OrderItem[];
  notes: string;
  status: OrderStatus;
  cancellationReason?: string;
  createdBy: UserRole;
  source: 'manual' | 'ai_extracted_draft';
  createdAt: string;
  updatedAt: string;
}

export interface Supplier {
  id: string;
  name: string;
  contactPerson: string;
  phone: string;
  serviceArea: string;
  reliabilityNote: string;
  isActive: boolean;
}

export interface SupplierProduct {
  id: string;
  supplierId: string;
  ingredientId: string;
  pricePerUnit: number;
  unit: Unit;
  priceEffectiveDate: string; // ISO YYYY-MM-DD
  leadTimeDays: number;
  moq: number;
  availability: SupplierAvailability;
  notes?: string;
}

export interface PurchaseOrderItem {
  ingredientId: string;
  ingredientName: string;
  orderedQty: number;
  receivedQty: number;
  unit: Unit;
  unitPrice: number;
  notes?: string;
}

export interface POAuditEntry {
  id: string;
  action:
    | 'created'
    | 'edited'
    | 'submitted_for_approval'
    | 'approved'
    | 'rejected'
    | 're_approval_required'
    | 'sent_to_supplier'
    | 'goods_received'
    | 'cancelled'
    | 'marked_outdated';
  actorRole: UserRole;
  actorName: string;
  timestamp: string;
  note: string;
}

export interface PurchaseOrder {
  id: string;
  supplierId: string;
  supplierName: string;
  createdAt: string;
  requestedDeliveryDate: string; // ISO YYYY-MM-DD
  items: PurchaseOrderItem[];
  notes: string;
  status: PurchaseOrderStatus;
  createdBy: UserRole;
  approvedByName?: string;
  approvedAt?: string;
  rejectedReason?: string;
  isOutdated: boolean;
  outdatedReason?: string;
  sourceOrderIds: string[];
  auditHistory: POAuditEntry[];
}

export interface WasteRecord {
  id: string;
  ingredientId: string;
  quantity: number;
  unit: Unit;
  reason: 'expired' | 'damaged' | 'spoiled' | 'overprep' | 'other';
  notes: string;
  recordedAt: string;
  recordedBy: string;
}

export interface AgentExecutionLog {
  id: string;
  agent: 'order_intelligence' | 'inventory_intelligence' | 'procurement_intelligence' | 'waste_intelligence';
  mode: 'simulated_rule_preview' | 'live_llm';
  summary: string;
  referenceIds: string[];
  timestamp: string;
}

export interface RasaState {
  businessName: string;
  activeRole: UserRole;
  referenceDate: string; // ISO YYYY-MM-DD
  customers: Customer[];
  ingredients: Ingredient[];
  inventoryMovements: InventoryMovement[];
  menus: Menu[];
  recipes: Recipe[];
  orders: Order[];
  suppliers: Supplier[];
  supplierProducts: SupplierProduct[];
  purchaseOrders: PurchaseOrder[];
  wasteRecords: WasteRecord[];
  agentLogs: AgentExecutionLog[];
  /** Optional user-overridden supplier choice per ingredient ID on /procurement */
  selectedSupplierOverrides: Record<string, string>;
  /** Tracks interactive 5-step walkthrough progress */
  walkthroughCompleted: Record<WalkthroughStepId, boolean>;
  walkthroughOpen: boolean;
}

export const ROLE_LABELS: Record<UserRole, { label: string; actorName: string; description: string }> = {
  owner: {
    label: 'Owner / Manager',
    actorName: 'Bu Rina (Owner)',
    description: 'Akses penuh termasuk persetujuan/penolakan Purchase Order & perubahan resep.',
  },
  staff: {
    label: 'Operational Staff',
    actorName: 'Dimas (Staf Operasional)',
    description: 'Input pesanan, cek resep, mutasi stok, ajukan draft PO & terima barang (tanpa hak approve PO).',
  },
};

export const UNIT_OPTIONS: Unit[] = ['kg', 'g', 'L', 'ml', 'butir', 'pcs', 'ikat'];

export const INGREDIENT_CATEGORIES: IngredientCategory[] = [
  'Protein',
  'Karbohidrat',
  'Bahan Masak',
  'Bumbu',
  'Bumbu Segar',
  'Bahan Kering',
  'Sayur Segar',
];

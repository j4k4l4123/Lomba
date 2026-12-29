export type BatchStatus = 'fresh' | 'expiring_soon' | 'expired';

export type IngredientAuditStatus =
  | 'aman'
  | 'segera_kedaluwarsa'
  | 'kritis'
  | 'kedaluwarsa';

export interface Ingredient {
  id: string;
  name: string;
  unit: string;
  shelf_life_days: number;
  safety_stock: number;
  created_at?: string;
  updated_at?: string;
}

export interface InventoryBatch {
  id: string;
  ingredient_id: string;
  quantity: number;
  unit_cost?: number | null;
  expires_at: string; // YYYY-MM-DD
  storage_location: string;
  notes?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface ClassifiedBatch extends InventoryBatch {
  status: BatchStatus;
  daysUntilExpiry: number;
}

export interface InventoryAuditItem {
  ingredient: Ingredient;
  usableStock: number;
  expiringSoonStock: number;
  expiredStock: number;
  totalStock: number;
  isBelowSafetyStock: boolean;
  status: IngredientAuditStatus;
  batches: ClassifiedBatch[];
}

export interface InventoryAuditSummary {
  referenceDate: string;
  totalIngredients: number;
  usableBatchesCount: number;
  expiringSoonBatchesCount: number;
  expiredBatchesCount: number;
  criticalIngredientsCount: number;
}

export interface Menu {
  id: string;
  name: string;
  description?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface RecipeItem {
  id: string;
  menu_id: string;
  ingredient_id: string;
  quantity_per_portion: number;
}

export interface MenuWithRecipe extends Menu {
  recipe_items: Array<
    RecipeItem & {
      ingredient?: Ingredient;
    }
  >;
}

export interface PortionPlanInput {
  menuId: string;
  portions: number;
}

export interface BomMenuContribution {
  menuId: string;
  menuName: string;
  portions: number;
  quantityPerPortion: number;
  subtotalRequired: number;
}

export interface BomIngredientBreakdown {
  ingredientId: string;
  ingredientName: string;
  unit: string;
  totalRequired: number;
  usableStock: number;
  expiredStockIgnored: number;
  netPurchaseNeeded: number;
  projectedRemaining: number;
  safetyStock: number;
  contributions: BomMenuContribution[];
}

export interface BomCalculationResult {
  referenceDate: string;
  totalMenusPlanned: number;
  totalPortionsPlanned: number;
  items: BomIngredientBreakdown[];
}

export type ChatSessionStatus = 'open' | 'closed';

export type ChatSenderRole = 'client' | 'admin';

export interface ChatSession {
  id: string;
  client_name: string;
  client_contact?: string | null;
  topic: string;
  status: ChatSessionStatus;
  last_message_at: string;
  created_at?: string;
  updated_at?: string;
}

export interface ChatMessage {
  id: string;
  session_id: string;
  sender_role: ChatSenderRole;
  sender_name: string;
  content: string;
  created_at: string;
}

export interface ChatSessionWithPreview extends ChatSession {
  last_message?: ChatMessage | null;
  message_count: number;
}

export type ReturnItemCategory = 'bahan' | 'barang' | 'alat';

export type ReturnReason =
  | 'rusak'
  | 'kedaluwarsa'
  | 'hampir_basi'
  | 'tidak_sesuai'
  | 'kelebihan_kirim'
  | 'cacat_produksi'
  | 'lainnya';

export type SupplierReturnStatus =
  | 'draft'
  | 'diajukan'
  | 'disetujui'
  | 'dikirim'
  | 'selesai'
  | 'ditolak';

export type ReturnResolutionType =
  | 'penggantian_barang'
  | 'potong_tagihan'
  | 'refund_dana';

export interface Supplier {
  id: string;
  name: string;
  contact_name?: string | null;
  phone?: string | null;
  contact_phone?: string | null;
  email?: string | null;
  address?: string | null;
  notes?: string | null;
  estimated_delivery_time?: string | null;
  priority_rank?: number;
  api_status?: 'online' | 'offline' | 'degraded';
  is_active?: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface SupplierReturnItem {
  id: string;
  return_id: string;
  item_category: ReturnItemCategory;
  ingredient_id?: string | null;
  inventory_batch_id?: string | null;
  item_name: string;
  unit: string;
  quantity: number;
  unit_price: number;
  reason: ReturnReason;
  condition_notes?: string | null;
  deduct_on_submit?: boolean;
  deducted_from_batch: boolean;
  created_at?: string;
}

export interface SupplierReturn {
  id: string;
  return_number: string;
  supplier_id: string;
  return_date: string;
  status: SupplierReturnStatus;
  resolution_type: ReturnResolutionType;
  notes?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface SupplierReturnWithDetails extends SupplierReturn {
  supplier?: Supplier;
  items: SupplierReturnItem[];
  totalEstimatedValue: number;
  totalItemsCount: number;
}

export interface ReturnCandidateBatch {
  batchId: string;
  ingredientId: string;
  ingredientName: string;
  unit: string;
  quantity: number;
  expiresAt: string;
  daysUntilExpiry: number;
  storageLocation: string;
  batchStatus: 'expired' | 'expiring_soon';
  suggestedReason: ReturnReason;
}

export interface SupplierReturnSummary {
  totalReturns: number;
  activeReturnsCount: number;
  completedReturnsCount: number;
  totalEstimatedClaimValue: number;
  categoryCounts: Record<ReturnItemCategory, number>;
}

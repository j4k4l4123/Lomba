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

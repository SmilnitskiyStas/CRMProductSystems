// Matches ItemDto from the backend API
export interface Product {
  id: string;
  barcodes: string[];          // було: barcode: string | null
  name: string;
  categoryId: string | null;
  categoryName: string | null;
  segmentId: string | null;
  segmentName: string | null;
  unit: string;
  managementType: string;
  itemType: string;
  isOwnProduction?: boolean;
  canUseInProduction?: boolean;
  minStock: number;
  maxStock: number;
  safetyBuffer: number;
  storageTempMin: number | null;
  storageTempMax: number | null;
  shelfLifeDays: number | null;
  defaultSupplierId: string | null;
  defaultSupplierName: string | null;
  vatRate: number;
  pricePurchase: number | null;
  priceRetail: number | null;
  imageUrl: string | null;
  isActive: boolean;
  createdAt: string;
  manufacturer: string | null;    // НОВЕ
  countryOrigin: string | null;   // НОВЕ
  perishabilityClass: string;     // НОВЕ
  // Slice 3 — promo highlight on the catalog table. null unless the item has a running or
  // near-future promo (populated only by the paged catalog list).
  promoState: "active" | "upcoming" | null;
  promoStartsAt: string | null;
  promoDiscountPercent: number | null;
  // Slice 5 — real order-formula forecast (×K) for the product-page banner, from an applied
  // PromoCannibalization row. Populated (like the 3 promo fields above) by both the catalog list
  // and single-item GET; often null even when promoState is set — most promos never go through
  // the manual cannibalization-suggestion review.
  promoOrderCoefficient: number | null;
  // Slice 4c — the nightly replenishment engine's suggestion (MAX across the tenant's stores).
  // null until the engine has produced a buffer for the item; populated only by the paged
  // catalog list, same as the promo fields. The product form only *offers* these — never writes
  // them automatically.
  suggestedMinStock: number | null;
  suggestedMaxStock: number | null;
  suggestedSafetyBuffer: number | null;
  suggestedAduEffective: number | null;
  bufferCalculatedAt: string | null;
  // TASK-717 — flattened zone tags (see ItemZone below) for the catalog table's Zones column.
  // Populated only by the paged catalog list (GET /api/items), same as the promo/suggested*
  // fields above; null/absent on the single-item GET.
  zoneNames: string[] | null;
}

// Mirrors ItemZoneDto (TASK-714 backend) — a product↔zone tag. A product can carry several,
// across one or more locations (TASK-715). `zoneType` is a LocationZoneDto.type value (shelf/
// fridge/freezer/display/production/warehouse), translatable via Dashboard.locations.zoneTypes.
export interface ItemZone {
  id: string;
  itemId: string;
  zoneId: string;
  zoneName: string;
  zoneType: string;
  locationId: string;
  locationName: string;
  createdAt: string;
}

export interface BarcodeProductLookup {
  name: string;
  barcodes: string[];
  brand: string | null;
  manufacturer: string | null;
  countryOrigin: string | null;
  imageUrl: string | null;
  shelfLifeDays: number | null;
  unit: string | null;
}

export interface CreateProductPayload {
  name: string;
  barcodes?: string[];           // було: barcode?: string
  categoryId?: string;
  segmentId?: string;
  unit: string;
  managementType: string;
  itemType?: string;
  isOwnProduction?: boolean;
  canUseInProduction?: boolean;
  minStock: number;
  maxStock: number;
  safetyBuffer: number;
  storageTempMin?: number;
  storageTempMax?: number;
  shelfLifeDays?: number;
  defaultSupplierId?: string;
  vatRate: number;
  pricePurchase?: number;
  priceRetail?: number;
  imageUrl?: string;
  manufacturer?: string;         // НОВЕ
  countryOrigin?: string;        // НОВЕ
  perishabilityClass?: string;   // НОВЕ
}

export interface UpdateProductPayload extends CreateProductPayload {
  isActive: boolean;
}

/** Item-attribute defaults the product form pre-fills when this category is picked (Slice 2). */
export interface CategoryDefaults {
  vatRate: number | null;
  perishabilityClass: string | null;
  managementType: string | null;
  itemType: string | null;
  shelfLifeDays: number | null;
}

export interface CategoryDto {
  id: string;
  name: string;
  parentId: string | null;
  /** null when the category defines no defaults. */
  defaults?: CategoryDefaults | null;
}

// Opaque sort keys passed straight through to GET /api/items's `sortBy` query param — must
// match the backend contract's sort-key strings exactly (categories/sortBy backend task, run
// in parallel with this frontend task — confirm against its task log under `.claude/logs/tasks/`
// if the strings ever drift).
export type ProductSortBy =
  | "name"
  | "barcode"
  | "category"
  | "purchaseprice"
  | "retailprice"
  | "minstock"
  | "maxstock";

/** One photo of a product (different sides). `isPrimary` one is mirrored into item.imageUrl. */
export interface ItemImage {
  id: string;
  url: string;
  label: string | null;
  sortOrder: number;
  isPrimary: boolean;
  createdAt: string;
}

export interface UpdateItemImagePayload {
  label?: string;
  isPrimary?: boolean;
  sortOrder?: number;
}

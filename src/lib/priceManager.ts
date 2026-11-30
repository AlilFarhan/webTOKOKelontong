export type PriceStatus = 'normal' | 'naik' | 'turun' | 'diskon';
export type CatalogFilter = 'all' | 'diskon' | 'changed';

export interface CatalogProduct {
  readonly id: string;
  readonly name: string;
  readonly category: string;
  readonly unit: string;
  readonly basePrice: number;
}

export interface PriceOverride {
  normalPrice: number;
  discountActive: boolean;
  discountPrice: number | null;
  note: string;
  updatedAt: string;
}

export interface PriceStore {
  overrides: Record<string, PriceOverride>;
  lastUpdatedAt: string | null;
}

export interface ComputedPricing {
  status: PriceStatus;
  basePrice: number;
  normalPrice: number;
  activePrice: number;
  comparePrice: number | null;
  diffFromBase: number;
  discountPercent: number | null;
  savingsAmount: number;
  hasChange: boolean;
  note: string;
  updatedAt: string | null;
}

export interface PriceFormInput {
  basePrice: number;
  normalPriceRaw: string | number;
  discountActive: boolean;
  discountPriceRaw: string | number;
  noteRaw?: string;
  nowIso?: string;
}

export type ValidationResult =
  | {
      ok: true;
      isDefault: boolean;
      override: PriceOverride | null;
    }
  | {
      ok: false;
      field: 'normalPrice' | 'discountPrice';
      error: string;
    };

export const PRICE_STORAGE_KEY = 'seulanga_price_overrides_v1';

export const MIN_PRICE_RP = 500;
export const MAX_PRICE_RP = 100_000_000;
export const MAX_NOTE_LENGTH = 48;

export const CATALOG_PRODUCTS: readonly CatalogProduct[] = [
  {
    id: 'beras-premium',
    name: 'Beras Premium',
    category: 'Sembako',
    unit: '5 Kg',
    basePrice: 72000,
  },
  {
    id: 'minyak-goreng',
    name: 'Minyak Goreng Kemasan',
    category: 'Sembako',
    unit: '2 Liter',
    basePrice: 34000,
  },
  {
    id: 'telur-ayam',
    name: 'Telur Ayam Ras',
    category: 'Sembako',
    unit: '1 Papan (30 Butir)',
    basePrice: 52000,
  },
  {
    id: 'gula-pasir',
    name: 'Gula Pasir Putih',
    category: 'Sembako',
    unit: '1 Kg',
    basePrice: 17500,
  },
  {
    id: 'gas-lpg',
    name: 'Gas LPG 3 Kg',
    category: 'Energi & Air',
    unit: 'Isi Ulang',
    basePrice: 22000,
  },
  {
    id: 'air-galon',
    name: 'Air Mineral Galon',
    category: 'Energi & Air',
    unit: 'Isi Ulang',
    basePrice: 6000,
  },
  {
    id: 'detergen-cair',
    name: 'Detergen Cair',
    category: 'Kebutuhan Rumah',
    unit: '800 ml',
    basePrice: 18000,
  },
  {
    id: 'kopi-aceh',
    name: 'Kopi Bubuk Aceh Khas',
    category: 'Minuman',
    unit: '250 gr',
    basePrice: 25000,
  },
] as const;

const VALID_PRODUCT_IDS = new Set(CATALOG_PRODUCTS.map((item) => item.id));

export function getCatalogProductById(id: string): CatalogProduct | undefined {
  return CATALOG_PRODUCTS.find((item) => item.id === id);
}

export function formatRupiah(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(Math.abs(amount)) : 0;
  const formatted = String(safe).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return amount < 0 ? `-Rp ${formatted}` : `Rp ${formatted}`;
}

export function formatSignedRupiah(diff: number): string {
  if (!Number.isFinite(diff) || Math.round(diff) === 0) {
    return 'Rp 0';
  }
  const rounded = Math.round(diff);
  const absFormatted = formatRupiah(Math.abs(rounded));
  return rounded > 0 ? `+${absFormatted}` : `-${absFormatted}`;
}

export function parseRupiahInput(raw: string | number | null | undefined): number | null {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw <= 0) return null;
    return Math.round(raw);
  }
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('-')) return null;
  const digitsOnly = trimmed.replace(/[^0-9]/g, '');
  if (!digitsOnly) return null;
  const parsed = Number.parseInt(digitsOnly, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return parsed;
}

export function calcDiscountPriceFromPercent(normalPrice: number, percent: number): number {
  if (!Number.isFinite(normalPrice) || normalPrice <= 0) return 0;
  const clampedPercent = Math.min(95, Math.max(1, percent));
  const raw = Math.round((normalPrice * (100 - clampedPercent)) / 100);
  return Math.max(MIN_PRICE_RP, Math.min(normalPrice - 100, raw));
}

export function calcDiscountPercentFromPrice(normalPrice: number, discountPrice: number): number {
  if (!Number.isFinite(normalPrice) || normalPrice <= 0) return 0;
  if (!Number.isFinite(discountPrice) || discountPrice <= 0 || discountPrice >= normalPrice) return 0;
  const pct = Math.round(((normalPrice - discountPrice) / normalPrice) * 100);
  return Math.max(1, Math.min(99, pct));
}

export function computeProductPricing(
  basePrice: number,
  override?: PriceOverride | null
): ComputedPricing {
  const safeBase = Math.max(MIN_PRICE_RP, Math.round(basePrice));
  if (!override) {
    return {
      status: 'normal',
      basePrice: safeBase,
      normalPrice: safeBase,
      activePrice: safeBase,
      comparePrice: null,
      diffFromBase: 0,
      discountPercent: null,
      savingsAmount: 0,
      hasChange: false,
      note: '',
      updatedAt: null,
    };
  }

  const normalPrice = Math.max(MIN_PRICE_RP, Math.round(override.normalPrice));
  const diffFromBase = normalPrice - safeBase;
  const note = (override.note || '').trim().slice(0, MAX_NOTE_LENGTH);

  if (
    override.discountActive &&
    typeof override.discountPrice === 'number' &&
    Number.isFinite(override.discountPrice) &&
    override.discountPrice >= MIN_PRICE_RP &&
    override.discountPrice < normalPrice
  ) {
    const discountPrice = Math.round(override.discountPrice);
    const savingsAmount = normalPrice - discountPrice;
    const discountPercent = calcDiscountPercentFromPrice(normalPrice, discountPrice);
    return {
      status: 'diskon',
      basePrice: safeBase,
      normalPrice,
      activePrice: discountPrice,
      comparePrice: normalPrice,
      diffFromBase,
      discountPercent,
      savingsAmount,
      hasChange: true,
      note,
      updatedAt: override.updatedAt || null,
    };
  }

  if (diffFromBase > 0) {
    return {
      status: 'naik',
      basePrice: safeBase,
      normalPrice,
      activePrice: normalPrice,
      comparePrice: safeBase,
      diffFromBase,
      discountPercent: null,
      savingsAmount: 0,
      hasChange: true,
      note,
      updatedAt: override.updatedAt || null,
    };
  }

  if (diffFromBase < 0) {
    return {
      status: 'turun',
      basePrice: safeBase,
      normalPrice,
      activePrice: normalPrice,
      comparePrice: safeBase,
      diffFromBase,
      discountPercent: null,
      savingsAmount: Math.abs(diffFromBase),
      hasChange: true,
      note,
      updatedAt: override.updatedAt || null,
    };
  }

  return {
    status: 'normal',
    basePrice: safeBase,
    normalPrice: safeBase,
    activePrice: safeBase,
    comparePrice: null,
    diffFromBase: 0,
    discountPercent: null,
    savingsAmount: 0,
    hasChange: false,
    note,
    updatedAt: override.updatedAt || null,
  };
}

export function validatePriceForm(input: PriceFormInput): ValidationResult {
  const normalPrice = parseRupiahInput(input.normalPriceRaw);
  if (normalPrice === null) {
    return {
      ok: false,
      field: 'normalPrice',
      error: 'Masukkan harga normal yang valid (angka lebih dari 0).',
    };
  }
  if (normalPrice < MIN_PRICE_RP) {
    return {
      ok: false,
      field: 'normalPrice',
      error: `Harga minimal adalah ${formatRupiah(MIN_PRICE_RP)}.`,
    };
  }
  if (normalPrice > MAX_PRICE_RP) {
    return {
      ok: false,
      field: 'normalPrice',
      error: `Harga maksimal adalah ${formatRupiah(MAX_PRICE_RP)}.`,
    };
  }

  const note = (input.noteRaw || '').trim().slice(0, MAX_NOTE_LENGTH);
  let discountPrice: number | null = null;

  if (input.discountActive) {
    const parsedDiscount = parseRupiahInput(input.discountPriceRaw);
    if (parsedDiscount === null) {
      return {
        ok: false,
        field: 'discountPrice',
        error: 'Masukkan harga diskon yang valid atau atur persen diskon.',
      };
    }
    if (parsedDiscount < MIN_PRICE_RP) {
      return {
        ok: false,
        field: 'discountPrice',
        error: `Harga diskon minimal ${formatRupiah(MIN_PRICE_RP)}.`,
      };
    }
    if (parsedDiscount >= normalPrice) {
      return {
        ok: false,
        field: 'discountPrice',
        error: `Harga diskon harus lebih rendah dari harga normal (${formatRupiah(normalPrice)}).`,
      };
    }
    discountPrice = parsedDiscount;
  }

  const isDefault =
    normalPrice === Math.round(input.basePrice) && !input.discountActive && note.length === 0;

  if (isDefault) {
    return {
      ok: true,
      isDefault: true,
      override: null,
    };
  }

  return {
    ok: true,
    isDefault: false,
    override: {
      normalPrice,
      discountActive: Boolean(input.discountActive),
      discountPrice,
      note,
      updatedAt: input.nowIso || new Date().toISOString(),
    },
  };
}

export function matchesCatalogFilter(pricing: ComputedPricing, filter: CatalogFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'diskon') return pricing.status === 'diskon';
  if (filter === 'changed') return pricing.hasChange;
  return true;
}

export function countCatalogStates(overrides: Record<string, PriceOverride>): {
  total: number;
  diskon: number;
  changed: number;
  naik: number;
  turun: number;
} {
  let diskon = 0;
  let changed = 0;
  let naik = 0;
  let turun = 0;

  for (const product of CATALOG_PRODUCTS) {
    const pricing = computeProductPricing(product.basePrice, overrides[product.id]);
    if (pricing.hasChange) changed += 1;
    if (pricing.status === 'diskon') diskon += 1;
    if (pricing.status === 'naik') naik += 1;
    if (pricing.status === 'turun') turun += 1;
  }

  return {
    total: CATALOG_PRODUCTS.length,
    diskon,
    changed,
    naik,
    turun,
  };
}

export function createEmptyPriceStore(): PriceStore {
  return {
    overrides: {},
    lastUpdatedAt: null,
  };
}

export function serializePriceStore(store: PriceStore): string {
  return JSON.stringify({
    overrides: store.overrides,
    lastUpdatedAt: store.lastUpdatedAt,
  });
}

export function deserializePriceStore(raw: string | null | undefined): PriceStore {
  if (!raw || typeof raw !== 'string') {
    return createEmptyPriceStore();
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') {
      return createEmptyPriceStore();
    }
    const candidate = parsed as { overrides?: unknown; lastUpdatedAt?: unknown };
    const cleanOverrides: Record<string, PriceOverride> = {};
    if (candidate.overrides && typeof candidate.overrides === 'object') {
      for (const [id, entry] of Object.entries(candidate.overrides as Record<string, unknown>)) {
        if (!VALID_PRODUCT_IDS.has(id) || !entry || typeof entry !== 'object') continue;
        const item = entry as Partial<PriceOverride>;
        if (
          typeof item.normalPrice !== 'number' ||
          !Number.isFinite(item.normalPrice) ||
          item.normalPrice < MIN_PRICE_RP ||
          item.normalPrice > MAX_PRICE_RP
        ) {
          continue;
        }
        const normalPrice = Math.round(item.normalPrice);
        const discountActive = Boolean(item.discountActive);
        const discountPrice =
          discountActive &&
          typeof item.discountPrice === 'number' &&
          Number.isFinite(item.discountPrice) &&
          item.discountPrice >= MIN_PRICE_RP &&
          item.discountPrice < normalPrice
            ? Math.round(item.discountPrice)
            : null;
        cleanOverrides[id] = {
          normalPrice,
          discountActive: discountActive && discountPrice !== null,
          discountPrice,
          note: typeof item.note === 'string' ? item.note.trim().slice(0, MAX_NOTE_LENGTH) : '',
          updatedAt:
            typeof item.updatedAt === 'string' && item.updatedAt.trim()
              ? item.updatedAt
              : new Date().toISOString(),
        };
      }
    }
    const lastUpdatedAt =
      typeof candidate.lastUpdatedAt === 'string' && Object.keys(cleanOverrides).length > 0
        ? candidate.lastUpdatedAt
        : null;
    return {
      overrides: cleanOverrides,
      lastUpdatedAt,
    };
  } catch {
    return createEmptyPriceStore();
  }
}

export function formatIndonesianTimestamp(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  try {
    return new Intl.DateTimeFormat('id-ID', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  } catch {
    return iso.slice(0, 16).replace('T', ' ');
  }
}

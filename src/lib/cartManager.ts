import {
  CATALOG_PRODUCTS,
  CatalogProduct,
  ComputedPricing,
  PriceOverride,
  computeProductPricing,
  formatRupiah,
  getCatalogProductById,
} from './priceManager';

export type CartItems = Record<string, number>;
export type DeliveryMethod = 'antar' | 'ambil';
export type PaymentMethod = 'tunai' | 'qris' | 'transfer';

export interface CartLineItem {
  product: CatalogProduct;
  pricing: ComputedPricing;
  quantity: number;
  lineTotal: number;
  lineCompareTotal: number;
  lineSavings: number;
}

export interface CartSummary {
  items: CartLineItem[];
  itemCount: number;
  subtotal: number;
  totalSavings: number;
  freeDeliveryThreshold: number;
  qualifiesFreeDelivery: boolean;
  remainingForFreeDelivery: number;
  deliveryFee: number;
  grandTotal: number;
}

export interface CheckoutFormInput {
  customerName: string;
  customerPhone: string;
  deliveryMethod: DeliveryMethod;
  address: string;
  paymentMethod: PaymentMethod;
  notes?: string;
}

export type CheckoutValidationResult =
  | {
      ok: true;
      data: {
        customerName: string;
        customerPhone: string;
        deliveryMethod: DeliveryMethod;
        address: string;
        paymentMethod: PaymentMethod;
        notes: string;
      };
    }
  | {
      ok: false;
      field: 'cart' | 'customerName' | 'customerPhone' | 'address';
      error: string;
    };

export interface ConfirmedOrder {
  orderNumber: string;
  createdAt: string;
  customerName: string;
  customerPhone: string;
  deliveryMethod: DeliveryMethod;
  address: string;
  paymentMethod: PaymentMethod;
  notes: string;
  summary: CartSummary;
  whatsappUrl: string;
}

export const CART_STORAGE_KEY = 'seulanga_cart_v1';
export const FREE_DELIVERY_THRESHOLD = 50000;
export const LOCAL_DELIVERY_FEE = 5000;
export const MAX_ITEM_QTY = 99;
export const STORE_WHATSAPP_NUMBER = '6281269001234';

const VALID_PRODUCT_IDS = new Set(CATALOG_PRODUCTS.map((p) => p.id));

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  tunai: 'Tunai (Cash / COD)',
  qris: 'QRIS (E-Wallet & M-Banking)',
  transfer: 'Transfer Bank (BSI / Bank Aceh)',
};

export const DELIVERY_METHOD_LABELS: Record<DeliveryMethod, string> = {
  antar: 'Antar ke Rumah (Radius 2 km)',
  ambil: 'Ambil Langsung di Toko',
};

export function addCartItem(items: CartItems, productId: string, delta = 1): CartItems {
  if (!VALID_PRODUCT_IDS.has(productId)) return { ...items };
  const current = items[productId] || 0;
  return setCartItemQuantity(items, productId, current + delta);
}

export function setCartItemQuantity(items: CartItems, productId: string, quantity: number): CartItems {
  if (!VALID_PRODUCT_IDS.has(productId)) return { ...items };
  const next: CartItems = { ...items };
  const safeQty = Math.floor(quantity);
  if (!Number.isFinite(safeQty) || safeQty <= 0) {
    delete next[productId];
    return next;
  }
  next[productId] = Math.min(MAX_ITEM_QTY, safeQty);
  return next;
}

export function removeCartItem(items: CartItems, productId: string): CartItems {
  if (!(productId in items)) return { ...items };
  const next: CartItems = { ...items };
  delete next[productId];
  return next;
}

export function getCartTotalCount(items: CartItems): number {
  let total = 0;
  for (const [id, qty] of Object.entries(items)) {
    if (VALID_PRODUCT_IDS.has(id) && Number.isFinite(qty) && qty > 0) {
      total += Math.min(MAX_ITEM_QTY, Math.floor(qty));
    }
  }
  return total;
}

export function computeCartSummary(
  items: CartItems,
  overrides: Record<string, PriceOverride>,
  deliveryMethod: DeliveryMethod = 'antar'
): CartSummary {
  const lineItems: CartLineItem[] = [];
  let itemCount = 0;
  let subtotal = 0;
  let totalSavings = 0;

  for (const product of CATALOG_PRODUCTS) {
    const qty = items[product.id];
    if (!qty || !Number.isFinite(qty) || qty <= 0) continue;

    const safeQty = Math.min(MAX_ITEM_QTY, Math.floor(qty));
    const pricing = computeProductPricing(product.basePrice, overrides[product.id]);
    const lineTotal = pricing.activePrice * safeQty;
    const compareUnit = pricing.comparePrice !== null && pricing.comparePrice > pricing.activePrice
      ? pricing.comparePrice
      : pricing.activePrice;
    const lineCompareTotal = compareUnit * safeQty;
    const lineSavings = Math.max(0, lineCompareTotal - lineTotal);

    lineItems.push({
      product,
      pricing,
      quantity: safeQty,
      lineTotal,
      lineCompareTotal,
      lineSavings,
    });

    itemCount += safeQty;
    subtotal += lineTotal;
    totalSavings += lineSavings;
  }

  const qualifiesFreeDelivery = subtotal >= FREE_DELIVERY_THRESHOLD;
  const remainingForFreeDelivery = Math.max(0, FREE_DELIVERY_THRESHOLD - subtotal);
  const deliveryFee =
    itemCount === 0 || deliveryMethod === 'ambil' || qualifiesFreeDelivery ? 0 : LOCAL_DELIVERY_FEE;
  const grandTotal = subtotal + deliveryFee;

  return {
    items: lineItems,
    itemCount,
    subtotal,
    totalSavings,
    freeDeliveryThreshold: FREE_DELIVERY_THRESHOLD,
    qualifiesFreeDelivery,
    remainingForFreeDelivery,
    deliveryFee,
    grandTotal,
  };
}

export function validateCheckoutForm(
  input: CheckoutFormInput,
  itemCount: number
): CheckoutValidationResult {
  if (itemCount <= 0) {
    return {
      ok: false,
      field: 'cart',
      error: 'Keranjang belanja masih kosong. Tambahkan minimal 1 produk terlebih dahulu.',
    };
  }

  const customerName = (input.customerName || '').trim();
  if (customerName.length < 2) {
    return {
      ok: false,
      field: 'customerName',
      error: 'Masukkan nama lengkap penerima (minimal 2 karakter).',
    };
  }

  const rawPhone = (input.customerPhone || '').trim();
  const digits = rawPhone.replace(/[^0-9]/g, '');
  if (digits.length < 9 || digits.length > 15) {
    return {
      ok: false,
      field: 'customerPhone',
      error: 'Masukkan nomor WhatsApp/HP yang valid (9–15 digit angka).',
    };
  }

  const deliveryMethod: DeliveryMethod = input.deliveryMethod === 'ambil' ? 'ambil' : 'antar';
  const address = (input.address || '').trim();
  if (deliveryMethod === 'antar' && address.length < 6) {
    return {
      ok: false,
      field: 'address',
      error: 'Masukkan alamat lengkap pengantaran (nama jalan/gang dan nomor rumah).',
    };
  }

  const paymentMethod: PaymentMethod =
    input.paymentMethod === 'qris' || input.paymentMethod === 'transfer'
      ? input.paymentMethod
      : 'tunai';

  const notes = (input.notes || '').trim().slice(0, 120);

  return {
    ok: true,
    data: {
      customerName,
      customerPhone: rawPhone,
      deliveryMethod,
      address: deliveryMethod === 'antar' ? address : 'Ambil langsung di Toko Kelontong Seulanga',
      paymentMethod,
      notes,
    },
  };
}

export function generateOrderNumber(date = new Date()): string {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  const suffix = String((date.getMilliseconds() % 90) + 10);
  return `SLG-${hh}${mm}${ss.slice(-1)}${suffix.slice(0, 1)}`;
}

export function buildWhatsAppOrderMessage(order: Omit<ConfirmedOrder, 'whatsappUrl'>): string {
  const lines: string[] = [
    `Halo Toko Kelontong Seulanga, saya ingin memesan:`,
    `No. Pesanan: #${order.orderNumber}`,
    '',
    'Daftar Belanja:',
  ];

  order.summary.items.forEach((line, index) => {
    lines.push(
      `${index + 1}. ${line.product.name} (${line.product.unit}) x${line.quantity} — ${formatRupiah(line.lineTotal)}`
    );
  });

  lines.push('');
  lines.push(`Subtotal: ${formatRupiah(order.summary.subtotal)}`);
  if (order.summary.totalSavings > 0) {
    lines.push(`Total Hemat: ${formatRupiah(order.summary.totalSavings)}`);
  }
  lines.push(
    `Ongkir: ${order.summary.deliveryFee === 0 ? 'Gratis' : formatRupiah(order.summary.deliveryFee)}`
  );
  lines.push(`Total Bayar: ${formatRupiah(order.summary.grandTotal)}`);
  lines.push('');
  lines.push(`Nama: ${order.customerName}`);
  lines.push(`No. HP/WA: ${order.customerPhone}`);
  lines.push(`Pengiriman: ${DELIVERY_METHOD_LABELS[order.deliveryMethod]}`);
  if (order.deliveryMethod === 'antar') {
    lines.push(`Alamat: ${order.address}`);
  }
  lines.push(`Pembayaran: ${PAYMENT_METHOD_LABELS[order.paymentMethod]}`);
  if (order.notes) {
    lines.push(`Catatan: ${order.notes}`);
  }

  return lines.join('\n');
}

export function buildWhatsAppOrderUrl(order: Omit<ConfirmedOrder, 'whatsappUrl'>): string {
  const text = buildWhatsAppOrderMessage(order);
  return `https://wa.me/${STORE_WHATSAPP_NUMBER}?text=${encodeURIComponent(text)}`;
}

export function serializeCart(items: CartItems): string {
  return JSON.stringify(items);
}

export function deserializeCart(raw: string | null | undefined): CartItems {
  if (!raw || typeof raw !== 'string') return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const clean: CartItems = {};
    for (const [id, qty] of Object.entries(parsed as Record<string, unknown>)) {
      if (!getCatalogProductById(id)) continue;
      if (typeof qty !== 'number' || !Number.isFinite(qty) || qty <= 0) continue;
      clean[id] = Math.min(MAX_ITEM_QTY, Math.floor(qty));
    }
    return clean;
  } catch {
    return {};
  }
}

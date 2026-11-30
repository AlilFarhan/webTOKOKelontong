import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FREE_DELIVERY_THRESHOLD,
  LOCAL_DELIVERY_FEE,
  addCartItem,
  buildWhatsAppOrderMessage,
  buildWhatsAppOrderUrl,
  computeCartSummary,
  deserializeCart,
  getCartTotalCount,
  removeCartItem,
  serializeCart,
  setCartItemQuantity,
  validateCheckoutForm,
} from './cartManager';

test('cart item add, update quantity, remove, and count handle boundaries cleanly', () => {
  let cart = addCartItem({}, 'beras-premium', 1);
  cart = addCartItem(cart, 'beras-premium', 2);
  cart = addCartItem(cart, 'minyak-goreng', 1);
  cart = addCartItem(cart, 'unknown-product', 5);

  assert.equal(cart['beras-premium'], 3);
  assert.equal(cart['minyak-goreng'], 1);
  assert.equal(cart['unknown-product'], undefined);
  assert.equal(getCartTotalCount(cart), 4);

  cart = setCartItemQuantity(cart, 'beras-premium', 0);
  assert.equal(cart['beras-premium'], undefined);
  assert.equal(getCartTotalCount(cart), 1);

  cart = removeCartItem(cart, 'minyak-goreng');
  assert.equal(getCartTotalCount(cart), 0);
});

test('computeCartSummary reflects live price overrides, discounts, and free delivery threshold', () => {
  const overrides = {
    'minyak-goreng': {
      normalPrice: 34000,
      discountActive: true,
      discountPrice: 28900,
      note: 'Promo Akhir Pekan',
      updatedAt: '2026-11-29T10:00:00.000Z',
    },
    'air-galon': {
      normalPrice: 7000,
      discountActive: false,
      discountPrice: null,
      note: '',
      updatedAt: '2026-11-29T10:01:00.000Z',
    },
  };

  // Below threshold Rp 50.000 with 'antar' -> adds Rp 5.000 local fee
  const underCart = { 'minyak-goreng': 1, 'air-galon': 1 };
  const underSummary = computeCartSummary(underCart, overrides, 'antar');
  assert.equal(underSummary.itemCount, 2);
  assert.equal(underSummary.subtotal, 28900 + 7000);
  assert.equal(underSummary.totalSavings, 5100);
  assert.equal(underSummary.qualifiesFreeDelivery, false);
  assert.equal(underSummary.remainingForFreeDelivery, FREE_DELIVERY_THRESHOLD - 35900);
  assert.equal(underSummary.deliveryFee, LOCAL_DELIVERY_FEE);
  assert.equal(underSummary.grandTotal, 35900 + LOCAL_DELIVERY_FEE);

  // Same cart with 'ambil' -> delivery fee is 0
  const pickupSummary = computeCartSummary(underCart, overrides, 'ambil');
  assert.equal(pickupSummary.deliveryFee, 0);
  assert.equal(pickupSummary.grandTotal, 35900);

  // Over threshold Rp 50.000 -> Gratis Ongkir!
  const freeCart = { 'minyak-goreng': 2 };
  const freeSummary = computeCartSummary(freeCart, overrides, 'antar');
  assert.equal(freeSummary.subtotal, 57800);
  assert.equal(freeSummary.totalSavings, 10200);
  assert.equal(freeSummary.qualifiesFreeDelivery, true);
  assert.equal(freeSummary.remainingForFreeDelivery, 0);
  assert.equal(freeSummary.deliveryFee, 0);
  assert.equal(freeSummary.grandTotal, 57800);
});

test('validateCheckoutForm enforces required customer fields and conditional address', () => {
  const emptyCart = validateCheckoutForm(
    {
      customerName: 'Rina',
      customerPhone: '081234567890',
      deliveryMethod: 'antar',
      address: 'Jl. Teuku Nyak Arief No. 12',
      paymentMethod: 'qris',
    },
    0
  );
  assert.equal(emptyCart.ok, false);
  if (!emptyCart.ok) assert.equal(emptyCart.field, 'cart');

  const shortPhone = validateCheckoutForm(
    {
      customerName: 'Rina Safitri',
      customerPhone: '0812',
      deliveryMethod: 'antar',
      address: 'Jl. Teuku Nyak Arief No. 12',
      paymentMethod: 'qris',
    },
    2
  );
  assert.equal(shortPhone.ok, false);
  if (!shortPhone.ok) assert.equal(shortPhone.field, 'customerPhone');

  const missingAddressForDelivery = validateCheckoutForm(
    {
      customerName: 'Rina Safitri',
      customerPhone: '081234567890',
      deliveryMethod: 'antar',
      address: '',
      paymentMethod: 'tunai',
    },
    2
  );
  assert.equal(missingAddressForDelivery.ok, false);
  if (!missingAddressForDelivery.ok) assert.equal(missingAddressForDelivery.field, 'address');

  // Pickup ('ambil') does not require an address
  const validPickup = validateCheckoutForm(
    {
      customerName: 'Rina Safitri',
      customerPhone: '0812-3456-7890',
      deliveryMethod: 'ambil',
      address: '',
      paymentMethod: 'qris',
      notes: 'Siapkan sebelum maghrib',
    },
    2
  );
  assert.equal(validPickup.ok, true);
  if (validPickup.ok) {
    assert.equal(validPickup.data.paymentMethod, 'qris');
    assert.equal(validPickup.data.notes, 'Siapkan sebelum maghrib');
  }
});

test('WhatsApp order message and storage round-trip work reliably', () => {
  const cart = { 'beras-premium': 1, 'telur-ayam': 1 };
  const summary = computeCartSummary(cart, {}, 'antar');
  const orderBase = {
    orderNumber: 'SLG-1042',
    createdAt: '2026-11-29T12:00:00.000Z',
    customerName: 'Rina Safitri',
    customerPhone: '081234567890',
    deliveryMethod: 'antar' as const,
    address: 'Jl. Teuku Nyak Arief Gg. Melati No. 12',
    paymentMethod: 'qris' as const,
    notes: 'Telur jangan pecah',
    summary,
  };

  const msg = buildWhatsAppOrderMessage(orderBase);
  assert.match(msg, /#SLG-1042/);
  assert.match(msg, /Beras Premium \(5 Kg\) x1 — Rp 72\.000/);
  assert.match(msg, /Ongkir: Gratis/);
  assert.match(msg, /Total Bayar: Rp 124\.000/);

  const url = buildWhatsAppOrderUrl(orderBase);
  assert.ok(url.startsWith('https://wa.me/6281269001234?text='));

  const restored = deserializeCart(serializeCart(cart));
  assert.deepEqual(restored, cart);

  const sanitized = deserializeCart('{"beras-premium":2,"bad":9,"telur-ayam":-3}');
  assert.deepEqual(sanitized, { 'beras-premium': 2 });
});

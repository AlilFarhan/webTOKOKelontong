import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CATALOG_PRODUCTS,
  calcDiscountPercentFromPrice,
  calcDiscountPriceFromPercent,
  computeProductPricing,
  countCatalogStates,
  deserializePriceStore,
  formatRupiah,
  formatSignedRupiah,
  matchesCatalogFilter,
  parseRupiahInput,
  serializePriceStore,
  validatePriceForm,
} from './priceManager';

test('formatRupiah and formatSignedRupiah format Indonesian currency accurately', () => {
  assert.equal(formatRupiah(72000), 'Rp 72.000');
  assert.equal(formatRupiah(6000), 'Rp 6.000');
  assert.equal(formatRupiah(1250000), 'Rp 1.250.000');
  assert.equal(formatSignedRupiah(4000), '+Rp 4.000');
  assert.equal(formatSignedRupiah(-3500), '-Rp 3.500');
  assert.equal(formatSignedRupiah(0), 'Rp 0');
});

test('parseRupiahInput parses formatted Rupiah strings and rejects invalid input', () => {
  assert.equal(parseRupiahInput('76000'), 76000);
  assert.equal(parseRupiahInput('Rp 76.000'), 76000);
  assert.equal(parseRupiahInput('  34.500  '), 34500);
  assert.equal(parseRupiahInput(''), null);
  assert.equal(parseRupiahInput('0'), null);
  assert.equal(parseRupiahInput('-5000'), null);
  assert.equal(parseRupiahInput('abc'), null);
});

test('computeProductPricing classifies normal, naik, turun, and diskon states', () => {
  const normal = computeProductPricing(72000, null);
  assert.equal(normal.status, 'normal');
  assert.equal(normal.activePrice, 72000);
  assert.equal(normal.comparePrice, null);
  assert.equal(normal.hasChange, false);

  const naik = computeProductPricing(72000, {
    normalPrice: 76000,
    discountActive: false,
    discountPrice: null,
    note: 'Harga supplier naik',
    updatedAt: '2026-11-29T10:00:00.000Z',
  });
  assert.equal(naik.status, 'naik');
  assert.equal(naik.activePrice, 76000);
  assert.equal(naik.comparePrice, 72000);
  assert.equal(naik.diffFromBase, 4000);
  assert.equal(naik.hasChange, true);

  const turun = computeProductPricing(52000, {
    normalPrice: 48000,
    discountActive: false,
    discountPrice: null,
    note: '',
    updatedAt: '2026-11-29T10:05:00.000Z',
  });
  assert.equal(turun.status, 'turun');
  assert.equal(turun.activePrice, 48000);
  assert.equal(turun.comparePrice, 52000);
  assert.equal(turun.diffFromBase, -4000);
  assert.equal(turun.savingsAmount, 4000);
  assert.equal(turun.hasChange, true);

  const diskon = computeProductPricing(34000, {
    normalPrice: 34000,
    discountActive: true,
    discountPrice: 28900,
    note: 'Promo Akhir Pekan',
    updatedAt: '2026-11-29T10:10:00.000Z',
  });
  assert.equal(diskon.status, 'diskon');
  assert.equal(diskon.activePrice, 28900);
  assert.equal(diskon.comparePrice, 34000);
  assert.equal(diskon.discountPercent, 15);
  assert.equal(diskon.savingsAmount, 5100);
  assert.equal(diskon.note, 'Promo Akhir Pekan');
  assert.equal(diskon.hasChange, true);
});

test('discount percent and price helpers stay synchronized', () => {
  const discounted = calcDiscountPriceFromPercent(34000, 15);
  assert.equal(discounted, 28900);
  assert.equal(calcDiscountPercentFromPrice(34000, discounted), 15);
});

test('validatePriceForm enforces required price bounds and discount strictly below normal price', () => {
  const emptyNormal = validatePriceForm({
    basePrice: 72000,
    normalPriceRaw: '',
    discountActive: false,
    discountPriceRaw: '',
  });
  assert.equal(emptyNormal.ok, false);
  if (!emptyNormal.ok) assert.equal(emptyNormal.field, 'normalPrice');

  const invalidDiscount = validatePriceForm({
    basePrice: 34000,
    normalPriceRaw: '34000',
    discountActive: true,
    discountPriceRaw: '35000',
  });
  assert.equal(invalidDiscount.ok, false);
  if (!invalidDiscount.ok) assert.equal(invalidDiscount.field, 'discountPrice');

  const sameAsDefault = validatePriceForm({
    basePrice: 72000,
    normalPriceRaw: '72000',
    discountActive: false,
    discountPriceRaw: '',
    noteRaw: '   ',
  });
  assert.equal(sameAsDefault.ok, true);
  if (sameAsDefault.ok) {
    assert.equal(sameAsDefault.isDefault, true);
    assert.equal(sameAsDefault.override, null);
  }

  const validDiscount = validatePriceForm({
    basePrice: 34000,
    normalPriceRaw: '36000',
    discountActive: true,
    discountPriceRaw: '30000',
    noteRaw: 'Promo Jumat Berkah',
    nowIso: '2026-11-29T12:00:00.000Z',
  });
  assert.equal(validDiscount.ok, true);
  if (validDiscount.ok && validDiscount.override) {
    assert.equal(validDiscount.isDefault, false);
    assert.equal(validDiscount.override.normalPrice, 36000);
    assert.equal(validDiscount.override.discountActive, true);
    assert.equal(validDiscount.override.discountPrice, 30000);
    assert.equal(validDiscount.override.note, 'Promo Jumat Berkah');
  }
});

test('filtering, state counts, and storage round-trip ignore corrupt entries', () => {
  const store = {
    overrides: {
      'beras-premium': {
        normalPrice: 76000,
        discountActive: false,
        discountPrice: null,
        note: '',
        updatedAt: '2026-11-29T12:00:00.000Z',
      },
      'telur-ayam': {
        normalPrice: 48000,
        discountActive: false,
        discountPrice: null,
        note: '',
        updatedAt: '2026-11-29T12:01:00.000Z',
      },
      'minyak-goreng': {
        normalPrice: 34000,
        discountActive: true,
        discountPrice: 28900,
        note: 'Promo Akhir Pekan',
        updatedAt: '2026-11-29T12:02:00.000Z',
      },
    },
    lastUpdatedAt: '2026-11-29T12:02:00.000Z',
  };

  const counts = countCatalogStates(store.overrides);
  assert.equal(counts.total, CATALOG_PRODUCTS.length);
  assert.equal(counts.naik, 1);
  assert.equal(counts.turun, 1);
  assert.equal(counts.diskon, 1);
  assert.equal(counts.changed, 3);

  const berasPricing = computeProductPricing(72000, store.overrides['beras-premium']);
  const minyakPricing = computeProductPricing(34000, store.overrides['minyak-goreng']);
  const gulaPricing = computeProductPricing(17500, null);

  assert.equal(matchesCatalogFilter(minyakPricing, 'diskon'), true);
  assert.equal(matchesCatalogFilter(berasPricing, 'diskon'), false);
  assert.equal(matchesCatalogFilter(berasPricing, 'changed'), true);
  assert.equal(matchesCatalogFilter(gulaPricing, 'changed'), false);
  assert.equal(matchesCatalogFilter(gulaPricing, 'all'), true);

  const roundTrip = deserializePriceStore(serializePriceStore(store));
  assert.deepEqual(roundTrip, store);

  const corrupt = deserializePriceStore('{"overrides":{"unknown":{"normalPrice":1000},"beras-premium":{"normalPrice":-5}}}');
  assert.deepEqual(corrupt.overrides, {});
  assert.equal(corrupt.lastUpdatedAt, null);
});

import {
  CATALOG_PRODUCTS,
  CatalogFilter,
  CatalogProduct,
  ComputedPricing,
  MIN_PRICE_RP,
  PRICE_STORAGE_KEY,
  PriceStore,
  calcDiscountPercentFromPrice,
  calcDiscountPriceFromPercent,
  computeProductPricing,
  countCatalogStates,
  createEmptyPriceStore,
  deserializePriceStore,
  formatIndonesianTimestamp,
  formatRupiah,
  formatSignedRupiah,
  getCatalogProductById,
  matchesCatalogFilter,
  parseRupiahInput,
  serializePriceStore,
  validatePriceForm,
} from './lib/priceManager';

function createArrowIcon(direction: 'up' | 'down' | 'tag'): SVGSVGElement {
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('width', '14');
  svg.setAttribute('height', '14');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2.4');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');

  if (direction === 'up') {
    const polyline = document.createElementNS(svgNS, 'polyline');
    polyline.setAttribute('points', '18 15 12 9 6 15');
    svg.appendChild(polyline);
  } else if (direction === 'down') {
    const polyline = document.createElementNS(svgNS, 'polyline');
    polyline.setAttribute('points', '6 9 12 15 18 9');
    svg.appendChild(polyline);
  } else {
    const path = document.createElementNS(svgNS, 'path');
    path.setAttribute(
      'd',
      'M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z'
    );
    const line = document.createElementNS(svgNS, 'line');
    line.setAttribute('x1', '7');
    line.setAttribute('y1', '7');
    line.setAttribute('x2', '7.01');
    line.setAttribute('y2', '7');
    svg.appendChild(path);
    svg.appendChild(line);
  }
  return svg;
}

function buildStatusLabelText(pricing: ComputedPricing): string {
  if (pricing.status === 'naik') {
    return `Harga Naik · ${formatSignedRupiah(pricing.diffFromBase)}`;
  }
  if (pricing.status === 'turun') {
    return `Harga Turun · ${formatSignedRupiah(pricing.diffFromBase)}`;
  }
  if (pricing.status === 'diskon') {
    return `Diskon ${pricing.discountPercent}% · Hemat ${formatRupiah(pricing.savingsAmount)}`;
  }
  return 'Harga Normal';
}

function buildShortStatusText(pricing: ComputedPricing): string {
  if (pricing.status === 'naik') return `Naik ${formatSignedRupiah(pricing.diffFromBase)}`;
  if (pricing.status === 'turun') return `Turun ${formatSignedRupiah(pricing.diffFromBase)}`;
  if (pricing.status === 'diskon') return `Diskon ${pricing.discountPercent}%`;
  return 'Normal';
}

function renderStatusElement(container: HTMLElement, pricing: ComputedPricing): void {
  container.textContent = '';
  container.className = 'product-price-status';

  if (pricing.status === 'normal') {
    container.hidden = true;
    return;
  }

  container.hidden = false;
  container.classList.add(`is-${pricing.status}`);

  const iconDir = pricing.status === 'naik' ? 'up' : pricing.status === 'turun' ? 'down' : 'tag';
  container.appendChild(createArrowIcon(iconDir));

  const wrapper = document.createElement('span');
  const prefix = document.createElement('span');
  const amount = document.createElement('span');
  amount.className = 'price-status-amount';

  if (pricing.status === 'naik') {
    prefix.textContent = 'Harga Naik · ';
    amount.textContent = formatSignedRupiah(pricing.diffFromBase);
  } else if (pricing.status === 'turun') {
    prefix.textContent = 'Harga Turun · ';
    amount.textContent = formatSignedRupiah(pricing.diffFromBase);
  } else {
    prefix.textContent = `Diskon ${pricing.discountPercent}% · `;
    amount.textContent = `Hemat ${formatRupiah(pricing.savingsAmount)}`;
  }

  wrapper.appendChild(prefix);
  wrapper.appendChild(amount);
  container.appendChild(wrapper);
}

function loadStore(): PriceStore {
  try {
    return deserializePriceStore(window.localStorage.getItem(PRICE_STORAGE_KEY));
  } catch {
    return createEmptyPriceStore();
  }
}

function saveStore(store: PriceStore): void {
  try {
    if (Object.keys(store.overrides).length === 0) {
      window.localStorage.removeItem(PRICE_STORAGE_KEY);
    } else {
      window.localStorage.setItem(PRICE_STORAGE_KEY, serializePriceStore(store));
    }
  } catch {
    // Ignore storage quota / private mode failures silently
  }
  window.dispatchEvent(new CustomEvent('seulanga:prices-updated'));
}

export function initPriceManager(): void {
  const catalogGrid = document.getElementById('catalog-grid');
  const openModalBtn = document.getElementById('open-price-manager-btn');
  const filterBtns = Array.from(
    document.querySelectorAll<HTMLButtonElement>('.catalog-filter-btn')
  );
  const updatedMetaEl = document.getElementById('catalog-updated-meta');
  const emptyStateEl = document.getElementById('catalog-empty-state');
  const emptyResetFilterBtn = document.getElementById('catalog-empty-reset-btn');
  const emptyOpenManagerBtn = document.getElementById('catalog-empty-open-btn');

  const modalBackdrop = document.getElementById('price-manager-modal');
  const modalCloseBtn = document.getElementById('pm-close-btn');
  const modalDoneBtn = document.getElementById('pm-done-btn');
  const productListEl = document.getElementById('pm-product-list');

  const editorCategoryEl = document.getElementById('pm-editor-category');
  const editorNameEl = document.getElementById('pm-editor-name');
  const editorBasePriceEl = document.getElementById('pm-editor-base-price');

  const form = document.getElementById('price-editor-form') as HTMLFormElement | null;
  const normalPriceInput = document.getElementById('pm-normal-price') as HTMLInputElement | null;
  const discountToggle = document.getElementById('pm-discount-toggle') as HTMLInputElement | null;
  const discountFieldsEl = document.getElementById('pm-discount-fields');
  const discountPercentInput = document.getElementById(
    'pm-discount-percent'
  ) as HTMLInputElement | null;
  const discountPriceInput = document.getElementById(
    'pm-discount-price'
  ) as HTMLInputElement | null;
  const noteInput = document.getElementById('pm-note') as HTMLInputElement | null;

  const errorEl = document.getElementById('pm-error');
  const feedbackEl = document.getElementById('pm-feedback');
  const previewPriceEl = document.getElementById('pm-preview-price');
  const previewCompareEl = document.getElementById('pm-preview-compare');
  const previewStatusEl = document.getElementById('pm-preview-status');
  const previewNoteEl = document.getElementById('pm-preview-note');

  const resetSingleBtn = document.getElementById('pm-reset-single-btn') as HTMLButtonElement | null;
  const footerSummaryEl = document.getElementById('pm-footer-summary');
  const resetAllBtn = document.getElementById('pm-reset-all-btn') as HTMLButtonElement | null;
  const resetAllConfirmWrap = document.getElementById('pm-reset-all-confirm');
  const resetAllYesBtn = document.getElementById('pm-reset-all-yes') as HTMLButtonElement | null;
  const resetAllCancelBtn = document.getElementById(
    'pm-reset-all-cancel'
  ) as HTMLButtonElement | null;

  if (
    !catalogGrid ||
    !modalBackdrop ||
    !productListEl ||
    !form ||
    !normalPriceInput ||
    !discountToggle ||
    !discountFieldsEl ||
    !discountPercentInput ||
    !discountPriceInput ||
    !noteInput
  ) {
    return;
  }

  const gridEl: HTMLElement = catalogGrid;
  const backdropEl: HTMLElement = modalBackdrop;
  const listEl: HTMLElement = productListEl;
  const editorForm: HTMLFormElement = form;
  const normalInput: HTMLInputElement = normalPriceInput;
  const discToggle: HTMLInputElement = discountToggle;
  const discFieldsEl: HTMLElement = discountFieldsEl;
  const discPctInput: HTMLInputElement = discountPercentInput;
  const discPriceInput: HTMLInputElement = discountPriceInput;
  const noteField: HTMLInputElement = noteInput;

  let store: PriceStore = loadStore();
  let activeFilter: CatalogFilter = 'all';
  let selectedProductId: string = CATALOG_PRODUCTS[0].id;
  let lastTriggerEl: HTMLElement | null = null;
  let lastDiscountDriver: 'percent' | 'price' = 'percent';

  function getSelectedProduct(): CatalogProduct {
    return getCatalogProductById(selectedProductId) || CATALOG_PRODUCTS[0];
  }

  function showError(message: string | null): void {
    if (!errorEl) return;
    if (!message) {
      errorEl.textContent = '';
      errorEl.hidden = true;
      return;
    }
    errorEl.textContent = message;
    errorEl.hidden = false;
  }

  function showFeedback(message: string | null): void {
    if (!feedbackEl) return;
    if (!message) {
      feedbackEl.textContent = '';
      feedbackEl.hidden = true;
      return;
    }
    feedbackEl.textContent = message;
    feedbackEl.hidden = false;
  }

  function hideResetAllConfirmation(): void {
    if (resetAllConfirmWrap) resetAllConfirmWrap.hidden = true;
    if (resetAllBtn) resetAllBtn.hidden = false;
  }

  function renderCatalogCards(): void {
    const counts = countCatalogStates(store.overrides);

    filterBtns.forEach((btn) => {
      const filterKey = (btn.getAttribute('data-filter') || 'all') as CatalogFilter;
      const isActive = filterKey === activeFilter;
      btn.classList.toggle('is-active', isActive);
      btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');

      const countSpan = btn.querySelector('.catalog-filter-count');
      if (countSpan) {
        if (filterKey === 'all') countSpan.textContent = String(counts.total);
        else if (filterKey === 'diskon') countSpan.textContent = String(counts.diskon);
        else if (filterKey === 'changed') countSpan.textContent = String(counts.changed);
      }
    });

    if (updatedMetaEl) {
      if (counts.changed > 0) {
        const parts: string[] = [];
        if (counts.diskon > 0) parts.push(`${counts.diskon} diskon`);
        if (counts.naik > 0) parts.push(`${counts.naik} naik`);
        if (counts.turun > 0) parts.push(`${counts.turun} turun`);
        const ts = formatIndonesianTimestamp(store.lastUpdatedAt);
        const detail = parts.length > 0 ? ` (${parts.join(', ')})` : '';
        updatedMetaEl.textContent = ts
          ? `${counts.changed} produk diperbarui${detail} · Terakhir diperbarui ${ts}`
          : `${counts.changed} produk diperbarui${detail}`;
        updatedMetaEl.hidden = false;
      } else {
        updatedMetaEl.textContent = '';
        updatedMetaEl.hidden = true;
      }
    }

    let visibleCount = 0;

    CATALOG_PRODUCTS.forEach((product) => {
      const card = gridEl.querySelector<HTMLElement>(
        `.product-card[data-product-id="${product.id}"]`
      );
      if (!card) return;

      const pricing = computeProductPricing(product.basePrice, store.overrides[product.id]);
      const visible = matchesCatalogFilter(pricing, activeFilter);
      card.hidden = !visible;
      card.setAttribute('data-price-status', pricing.status);
      if (visible) visibleCount += 1;

      const priceEl = card.querySelector<HTMLElement>('.product-price');
      const compareEl = card.querySelector<HTMLElement>('.product-price-compare');
      const statusEl = card.querySelector<HTMLElement>('.product-price-status');
      const noteEl = card.querySelector<HTMLElement>('.product-price-note');

      if (priceEl) {
        priceEl.textContent = formatRupiah(pricing.activePrice);
        priceEl.classList.toggle('is-discount', pricing.status === 'diskon');
        priceEl.classList.toggle('is-turun', pricing.status === 'turun');
        priceEl.classList.toggle('is-naik', pricing.status === 'naik');
      }

      if (compareEl) {
        if (pricing.comparePrice !== null) {
          compareEl.textContent = formatRupiah(pricing.comparePrice);
          compareEl.hidden = false;
        } else {
          compareEl.textContent = '';
          compareEl.hidden = true;
        }
      }

      if (statusEl) {
        renderStatusElement(statusEl, pricing);
      }

      if (noteEl) {
        if (pricing.note) {
          noteEl.textContent = pricing.note;
          noteEl.hidden = false;
        } else {
          noteEl.textContent = '';
          noteEl.hidden = true;
        }
      }
    });

    if (emptyStateEl) {
      emptyStateEl.hidden = visibleCount > 0;
      const emptyMsg = emptyStateEl.querySelector<HTMLElement>('.catalog-empty-text');
      if (emptyMsg && visibleCount === 0) {
        emptyMsg.textContent =
          activeFilter === 'diskon'
            ? 'Belum ada produk yang sedang diskon saat ini.'
            : 'Belum ada perubahan harga produk saat ini.';
      }
    }
  }

  function renderModalProductList(): void {
    listEl.textContent = '';

    CATALOG_PRODUCTS.forEach((product) => {
      const pricing = computeProductPricing(product.basePrice, store.overrides[product.id]);
      const isSelected = product.id === selectedProductId;

      const itemBtn = document.createElement('button');
      itemBtn.type = 'button';
      itemBtn.className = 'pm-product-item' + (isSelected ? ' is-selected' : '');
      itemBtn.setAttribute('data-product-id', product.id);
      if (isSelected) {
        itemBtn.setAttribute('aria-current', 'true');
      }

      const leftCol = document.createElement('span');
      leftCol.className = 'pm-product-item-info';

      const nameEl = document.createElement('span');
      nameEl.className = 'pm-product-item-name';
      nameEl.textContent = product.name;

      const unitEl = document.createElement('span');
      unitEl.className = 'pm-product-item-unit';
      unitEl.textContent = product.unit;

      leftCol.appendChild(nameEl);
      leftCol.appendChild(unitEl);

      const rightCol = document.createElement('span');
      rightCol.className = 'pm-product-item-pricing';

      const priceEl = document.createElement('span');
      priceEl.className = 'pm-product-item-price';
      priceEl.textContent = formatRupiah(pricing.activePrice);
      rightCol.appendChild(priceEl);

      if (pricing.status !== 'normal') {
        const statusText = document.createElement('span');
        statusText.className = `pm-product-item-status is-${pricing.status}`;
        statusText.textContent = buildShortStatusText(pricing);
        rightCol.appendChild(statusText);
      }

      itemBtn.appendChild(leftCol);
      itemBtn.appendChild(rightCol);

      itemBtn.addEventListener('click', () => {
        selectedProductId = product.id;
        showError(null);
        showFeedback(null);
        populateEditorFromProduct(product);
        renderModalProductList();
      });

      listEl.appendChild(itemBtn);
    });

    const counts = countCatalogStates(store.overrides);
    if (footerSummaryEl) {
      footerSummaryEl.textContent =
        counts.changed > 0
          ? `${counts.changed} dari ${counts.total} produk diubah`
          : 'Semua produk menggunakan harga awal';
    }
    if (resetAllBtn) {
      resetAllBtn.disabled = counts.changed === 0;
    }
    if (counts.changed === 0) {
      hideResetAllConfirmation();
    }
  }

  function updateLivePreview(): void {
    const product = getSelectedProduct();
    const normalParsed = parseRupiahInput(normalInput.value);
    const discountActive = discToggle.checked;
    const discountParsed = parseRupiahInput(discPriceInput.value);
    const noteText = noteField.value.trim();

    if (normalParsed === null || normalParsed < MIN_PRICE_RP) {
      if (previewPriceEl) previewPriceEl.textContent = '—';
      if (previewCompareEl) {
        previewCompareEl.textContent = '';
        previewCompareEl.hidden = true;
      }
      if (previewStatusEl) {
        previewStatusEl.textContent = 'Masukkan harga valid untuk melihat pratinjau';
        previewStatusEl.className = 'product-price-status is-neutral';
        previewStatusEl.hidden = false;
      }
      if (previewNoteEl) {
        previewNoteEl.textContent = '';
        previewNoteEl.hidden = true;
      }
      return;
    }

    const previewPricing = computeProductPricing(product.basePrice, {
      normalPrice: normalParsed,
      discountActive:
        discountActive && discountParsed !== null && discountParsed >= MIN_PRICE_RP && discountParsed < normalParsed,
      discountPrice:
        discountActive && discountParsed !== null && discountParsed >= MIN_PRICE_RP && discountParsed < normalParsed
          ? discountParsed
          : null,
      note: noteText,
      updatedAt: '',
    });

    if (previewPriceEl) {
      previewPriceEl.textContent = formatRupiah(previewPricing.activePrice);
      previewPriceEl.classList.toggle('is-discount', previewPricing.status === 'diskon');
      previewPriceEl.classList.toggle('is-turun', previewPricing.status === 'turun');
      previewPriceEl.classList.toggle('is-naik', previewPricing.status === 'naik');
    }

    if (previewCompareEl) {
      if (previewPricing.comparePrice !== null) {
        previewCompareEl.textContent = formatRupiah(previewPricing.comparePrice);
        previewCompareEl.hidden = false;
      } else {
        previewCompareEl.textContent = '';
        previewCompareEl.hidden = true;
      }
    }

    if (previewStatusEl) {
      if (previewPricing.status === 'normal') {
        previewStatusEl.textContent = 'Harga Normal (sama dengan harga awal)';
        previewStatusEl.className = 'product-price-status is-neutral';
        previewStatusEl.hidden = false;
      } else {
        renderStatusElement(previewStatusEl, previewPricing);
      }
    }

    if (previewNoteEl) {
      if (previewPricing.note) {
        previewNoteEl.textContent = previewPricing.note;
        previewNoteEl.hidden = false;
      } else {
        previewNoteEl.textContent = '';
        previewNoteEl.hidden = true;
      }
    }
  }

  function populateEditorFromProduct(product: CatalogProduct): void {
    const override = store.overrides[product.id];
    const pricing = computeProductPricing(product.basePrice, override);

    if (editorCategoryEl) editorCategoryEl.textContent = `${product.category} · ${product.unit}`;
    if (editorNameEl) editorNameEl.textContent = product.name;
    if (editorBasePriceEl) {
      editorBasePriceEl.textContent = `Harga awal: ${formatRupiah(product.basePrice)}`;
    }

    normalInput.value = String(pricing.normalPrice);
    const hasDiscount = pricing.status === 'diskon' && pricing.discountPercent !== null;
    discToggle.checked = hasDiscount;
    discFieldsEl.hidden = !hasDiscount;

    if (hasDiscount) {
      discPctInput.value = String(pricing.discountPercent);
      discPriceInput.value = String(pricing.activePrice);
    } else {
      discPctInput.value = '10';
      discPriceInput.value = String(calcDiscountPriceFromPercent(pricing.normalPrice, 10));
    }

    noteField.value = pricing.note;
    lastDiscountDriver = 'percent';

    if (resetSingleBtn) {
      resetSingleBtn.disabled = !override;
    }

    updateLivePreview();
  }

  function openModal(productId?: string, triggerEl?: HTMLElement | null): void {
    lastTriggerEl = triggerEl || (document.activeElement as HTMLElement | null);
    if (productId && getCatalogProductById(productId)) {
      selectedProductId = productId;
    }
    showError(null);
    showFeedback(null);
    hideResetAllConfirmation();
    populateEditorFromProduct(getSelectedProduct());
    renderModalProductList();

    backdropEl.hidden = false;
    document.body.classList.add('is-modal-open');

    window.requestAnimationFrame(() => {
      normalInput.focus();
      normalInput.select();
    });
  }

  function closeModal(): void {
    backdropEl.hidden = true;
    document.body.classList.remove('is-modal-open');
    hideResetAllConfirmation();
    if (lastTriggerEl && typeof lastTriggerEl.focus === 'function') {
      lastTriggerEl.focus();
    }
  }

  // Event wiring: Catalog toolbar & card edit triggers
  if (openModalBtn) {
    openModalBtn.addEventListener('click', () => {
      openModal(selectedProductId, openModalBtn);
    });
  }

  catalogGrid.addEventListener('click', (event) => {
    const target = event.target as HTMLElement | null;
    if (!target) return;
    const editBtn = target.closest<HTMLButtonElement>('.product-edit-btn');
    if (!editBtn) return;
    const productId = editBtn.getAttribute('data-product-id') || undefined;
    openModal(productId, editBtn);
  });

  filterBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const filterKey = (btn.getAttribute('data-filter') || 'all') as CatalogFilter;
      activeFilter = filterKey;
      renderCatalogCards();
    });
  });

  if (emptyResetFilterBtn) {
    emptyResetFilterBtn.addEventListener('click', () => {
      activeFilter = 'all';
      renderCatalogCards();
    });
  }

  if (emptyOpenManagerBtn) {
    emptyOpenManagerBtn.addEventListener('click', () => {
      openModal(CATALOG_PRODUCTS[0].id, emptyOpenManagerBtn);
    });
  }

  // Modal close triggers
  if (modalCloseBtn) modalCloseBtn.addEventListener('click', closeModal);
  if (modalDoneBtn) modalDoneBtn.addEventListener('click', closeModal);

  modalBackdrop.addEventListener('click', (event) => {
    if (event.target === modalBackdrop) {
      closeModal();
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !modalBackdrop.hidden) {
      closeModal();
    }
  });

  // Quick price steppers (-5000, -2000, -1000, +1000, +2000, +5000)
  form.addEventListener('click', (event) => {
    const target = event.target as HTMLElement | null;
    if (!target) return;

    const stepBtn = target.closest<HTMLButtonElement>('.pm-step-btn');
    if (stepBtn) {
      const delta = Number.parseInt(stepBtn.getAttribute('data-step') || '0', 10);
      if (!Number.isFinite(delta) || delta === 0) return;
      const product = getSelectedProduct();
      const current = parseRupiahInput(normalPriceInput.value) ?? product.basePrice;
      const next = Math.max(MIN_PRICE_RP, current + delta);
      normalPriceInput.value = String(next);

      if (discountToggle.checked) {
        const pct = Number.parseInt(discountPercentInput.value, 10);
        if (lastDiscountDriver === 'percent' && Number.isFinite(pct) && pct >= 1 && pct <= 95) {
          discountPriceInput.value = String(calcDiscountPriceFromPercent(next, pct));
        }
      }
      showError(null);
      showFeedback(null);
      updateLivePreview();
      return;
    }

    const pctPresetBtn = target.closest<HTMLButtonElement>('.pm-pct-btn');
    if (pctPresetBtn) {
      const pct = Number.parseInt(pctPresetBtn.getAttribute('data-pct') || '0', 10);
      if (!Number.isFinite(pct) || pct <= 0) return;
      const product = getSelectedProduct();
      const normal = parseRupiahInput(normalPriceInput.value) ?? product.basePrice;
      discountPercentInput.value = String(pct);
      discountPriceInput.value = String(calcDiscountPriceFromPercent(normal, pct));
      lastDiscountDriver = 'percent';
      showError(null);
      showFeedback(null);
      updateLivePreview();
    }
  });

  // Live input synchronization
  normalPriceInput.addEventListener('input', () => {
    showError(null);
    showFeedback(null);
    const normal = parseRupiahInput(normalPriceInput.value);
    if (discountToggle.checked && normal !== null && normal > MIN_PRICE_RP) {
      if (lastDiscountDriver === 'percent') {
        const pct = Number.parseInt(discountPercentInput.value, 10);
        if (Number.isFinite(pct) && pct >= 1 && pct <= 95) {
          discountPriceInput.value = String(calcDiscountPriceFromPercent(normal, pct));
        }
      } else {
        const disc = parseRupiahInput(discountPriceInput.value);
        if (disc !== null && disc < normal) {
          discountPercentInput.value = String(calcDiscountPercentFromPrice(normal, disc));
        }
      }
    }
    updateLivePreview();
  });

  discountToggle.addEventListener('change', () => {
    const active = discountToggle.checked;
    discountFieldsEl.hidden = !active;
    showError(null);
    showFeedback(null);

    if (active) {
      const product = getSelectedProduct();
      const normal = parseRupiahInput(normalPriceInput.value) ?? product.basePrice;
      const pct = Number.parseInt(discountPercentInput.value, 10);
      const safePct = Number.isFinite(pct) && pct >= 1 && pct <= 95 ? pct : 10;
      discountPercentInput.value = String(safePct);
      discountPriceInput.value = String(calcDiscountPriceFromPercent(normal, safePct));
      lastDiscountDriver = 'percent';
    }
    updateLivePreview();
  });

  discountPercentInput.addEventListener('input', () => {
    showError(null);
    showFeedback(null);
    lastDiscountDriver = 'percent';
    const pct = Number.parseInt(discountPercentInput.value, 10);
    const normal = parseRupiahInput(normalPriceInput.value);
    if (normal !== null && Number.isFinite(pct) && pct >= 1 && pct <= 95) {
      discountPriceInput.value = String(calcDiscountPriceFromPercent(normal, pct));
    }
    updateLivePreview();
  });

  discountPriceInput.addEventListener('input', () => {
    showError(null);
    showFeedback(null);
    lastDiscountDriver = 'price';
    const normal = parseRupiahInput(normalPriceInput.value);
    const disc = parseRupiahInput(discountPriceInput.value);
    if (normal !== null && disc !== null && disc > 0 && disc < normal) {
      discountPercentInput.value = String(calcDiscountPercentFromPrice(normal, disc));
    }
    updateLivePreview();
  });

  noteInput.addEventListener('input', () => {
    showFeedback(null);
    updateLivePreview();
  });

  // Form submit
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const product = getSelectedProduct();
    const result = validatePriceForm({
      basePrice: product.basePrice,
      normalPriceRaw: normalPriceInput.value,
      discountActive: discountToggle.checked,
      discountPriceRaw: discountPriceInput.value,
      noteRaw: noteInput.value,
    });

    if (!result.ok) {
      showError(result.error);
      showFeedback(null);
      if (result.field === 'discountPrice') {
        discountPriceInput.focus();
      } else {
        normalPriceInput.focus();
      }
      return;
    }

    showError(null);

    if (result.isDefault || !result.override) {
      delete store.overrides[product.id];
      store.lastUpdatedAt =
        Object.keys(store.overrides).length > 0 ? new Date().toISOString() : null;
      saveStore(store);
      renderCatalogCards();
      populateEditorFromProduct(product);
      renderModalProductList();
      showFeedback(`Harga ${product.name} dikembalikan ke harga awal.`);
      return;
    }

    store.overrides[product.id] = result.override;
    store.lastUpdatedAt = result.override.updatedAt;
    saveStore(store);

    const pricing = computeProductPricing(product.basePrice, result.override);
    renderCatalogCards();
    populateEditorFromProduct(product);
    renderModalProductList();
    showFeedback(
      `${product.name} diperbarui menjadi ${formatRupiah(pricing.activePrice)} (${buildShortStatusText(pricing)}).`
    );
  });

  // Reset single product
  if (resetSingleBtn) {
    resetSingleBtn.addEventListener('click', () => {
      const product = getSelectedProduct();
      if (!store.overrides[product.id]) return;
      delete store.overrides[product.id];
      store.lastUpdatedAt =
        Object.keys(store.overrides).length > 0 ? new Date().toISOString() : null;
      saveStore(store);
      renderCatalogCards();
      populateEditorFromProduct(product);
      renderModalProductList();
      showError(null);
      showFeedback(`Harga ${product.name} dikembalikan ke ${formatRupiah(product.basePrice)}.`);
    });
  }

  // Reset all with inline confirmation (no window.confirm)
  if (resetAllBtn && resetAllConfirmWrap && resetAllYesBtn && resetAllCancelBtn) {
    resetAllBtn.addEventListener('click', () => {
      resetAllBtn.hidden = true;
      resetAllConfirmWrap.hidden = false;
      resetAllYesBtn.focus();
    });

    resetAllCancelBtn.addEventListener('click', () => {
      hideResetAllConfirmation();
      resetAllBtn.focus();
    });

    resetAllYesBtn.addEventListener('click', () => {
      store = createEmptyPriceStore();
      saveStore(store);
      activeFilter = 'all';
      hideResetAllConfirmation();
      renderCatalogCards();
      populateEditorFromProduct(getSelectedProduct());
      renderModalProductList();
      showError(null);
      showFeedback('Semua produk telah dikembalikan ke harga awal.');
    });
  }

  // Initial hydration on load
  renderCatalogCards();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initPriceManager);
} else {
  initPriceManager();
}

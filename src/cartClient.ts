import {
  CART_STORAGE_KEY,
  CartItems,
  ConfirmedOrder,
  DELIVERY_METHOD_LABELS,
  DeliveryMethod,
  FREE_DELIVERY_THRESHOLD,
  PAYMENT_METHOD_LABELS,
  PaymentMethod,
  addCartItem,
  buildWhatsAppOrderUrl,
  computeCartSummary,
  deserializeCart,
  generateOrderNumber,
  getCartTotalCount,
  removeCartItem,
  serializeCart,
  setCartItemQuantity,
  validateCheckoutForm,
} from './lib/cartManager';
import {
  CATALOG_PRODUCTS,
  PRICE_STORAGE_KEY,
  PriceOverride,
  deserializePriceStore,
  formatRupiah,
  getCatalogProductById,
} from './lib/priceManager';

type DrawerStep = 'cart' | 'checkout' | 'receipt';

function loadCart(): CartItems {
  try {
    return deserializeCart(window.localStorage.getItem(CART_STORAGE_KEY));
  } catch {
    return {};
  }
}

function saveCart(items: CartItems): void {
  try {
    if (Object.keys(items).length === 0) {
      window.localStorage.removeItem(CART_STORAGE_KEY);
    } else {
      window.localStorage.setItem(CART_STORAGE_KEY, serializeCart(items));
    }
  } catch {
    // Ignore storage quota / private mode errors
  }
}

function loadPriceOverrides(): Record<string, PriceOverride> {
  try {
    return deserializePriceStore(window.localStorage.getItem(PRICE_STORAGE_KEY)).overrides;
  } catch {
    return {};
  }
}

function getProductImageSrc(productId: string): string {
  const card = document.querySelector<HTMLElement>(`.product-card[data-product-id="${productId}"]`);
  const img = card?.querySelector<HTMLImageElement>('.product-media img');
  return img?.getAttribute('src') || '';
}

export function initCartManager(): void {
  const catalogGrid = document.getElementById('catalog-grid');
  const drawerBackdrop = document.getElementById('cart-drawer-backdrop');
  const drawerTitleEl = document.getElementById('cart-drawer-title');
  const drawerCloseBtn = document.getElementById('cart-close-btn');

  const openTriggers = Array.from(
    document.querySelectorAll<HTMLButtonElement>('[data-open-cart]')
  );
  const countBadges = Array.from(
    document.querySelectorAll<HTMLElement>('[data-cart-count]')
  );

  const viewCartEl = document.getElementById('cart-view-items');
  const viewCheckoutEl = document.getElementById('cart-view-checkout');
  const viewReceiptEl = document.getElementById('cart-view-receipt');

  const cartEmptyEl = document.getElementById('cart-empty-box');
  const cartEmptyBrowseBtn = document.getElementById('cart-empty-browse-btn');
  const cartItemsListEl = document.getElementById('cart-items-list');
  const cartFreeDeliveryBox = document.getElementById('cart-free-delivery-box');
  const cartFreeDeliveryText = document.getElementById('cart-free-delivery-text');
  const cartFreeDeliveryBar = document.getElementById('cart-free-delivery-fill');

  const cartFooterEl = document.getElementById('cart-view-footer');
  const cartSubtotalEl = document.getElementById('cart-subtotal-val');
  const cartSavingsRowEl = document.getElementById('cart-savings-row');
  const cartSavingsEl = document.getElementById('cart-savings-val');
  const proceedCheckoutBtn = document.getElementById('cart-proceed-btn') as HTMLButtonElement | null;
  const clearCartBtn = document.getElementById('cart-clear-btn') as HTMLButtonElement | null;
  const clearConfirmWrap = document.getElementById('cart-clear-confirm');
  const clearConfirmYesBtn = document.getElementById('cart-clear-yes') as HTMLButtonElement | null;
  const clearConfirmCancelBtn = document.getElementById('cart-clear-cancel') as HTMLButtonElement | null;

  const checkoutBackBtn = document.getElementById('checkout-back-btn');
  const checkoutForm = document.getElementById('checkout-form') as HTMLFormElement | null;
  const deliveryRadios = Array.from(
    document.querySelectorAll<HTMLInputElement>('input[name="deliveryMethod"]')
  );
  const paymentRadios = Array.from(
    document.querySelectorAll<HTMLInputElement>('input[name="paymentMethod"]')
  );
  const addressFieldWrap = document.getElementById('checkout-address-wrap');
  const nameInput = document.getElementById('checkout-name') as HTMLInputElement | null;
  const phoneInput = document.getElementById('checkout-phone') as HTMLInputElement | null;
  const addressInput = document.getElementById('checkout-address') as HTMLTextAreaElement | null;
  const notesInput = document.getElementById('checkout-notes') as HTMLInputElement | null;
  const checkoutErrorEl = document.getElementById('checkout-error');

  const checkoutSubtotalEl = document.getElementById('checkout-subtotal-val');
  const checkoutDeliveryEl = document.getElementById('checkout-delivery-val');
  const checkoutSavingsRowEl = document.getElementById('checkout-savings-row');
  const checkoutSavingsEl = document.getElementById('checkout-savings-val');
  const checkoutGrandTotalEl = document.getElementById('checkout-grand-total-val');
  const checkoutItemCountEl = document.getElementById('checkout-item-count');

  const receiptOrderIdEl = document.getElementById('receipt-order-id');
  const receiptItemsListEl = document.getElementById('receipt-items-list');
  const receiptCustomerEl = document.getElementById('receipt-customer-info');
  const receiptDeliveryEl = document.getElementById('receipt-delivery-info');
  const receiptPaymentEl = document.getElementById('receipt-payment-info');
  const receiptTotalEl = document.getElementById('receipt-total-val');
  const receiptWaLink = document.getElementById('receipt-wa-link') as HTMLAnchorElement | null;
  const receiptShopAgainBtn = document.getElementById('receipt-shop-again-btn');

  const toastEl = document.getElementById('cart-toast');
  const toastTextEl = document.getElementById('cart-toast-text');
  const toastOpenBtn = document.getElementById('cart-toast-open-btn');

  if (
    !catalogGrid ||
    !drawerBackdrop ||
    !viewCartEl ||
    !viewCheckoutEl ||
    !viewReceiptEl ||
    !cartItemsListEl ||
    !checkoutForm ||
    !nameInput ||
    !phoneInput ||
    !addressInput ||
    !notesInput
  ) {
    return;
  }

  const gridEl: HTMLElement = catalogGrid;
  const backdropEl: HTMLElement = drawerBackdrop;
  const cartView: HTMLElement = viewCartEl;
  const checkoutView: HTMLElement = viewCheckoutEl;
  const receiptView: HTMLElement = viewReceiptEl;
  const itemsListEl: HTMLElement = cartItemsListEl;
  const formEl: HTMLFormElement = checkoutForm;
  const custNameInput: HTMLInputElement = nameInput;
  const custPhoneInput: HTMLInputElement = phoneInput;
  const custAddressInput: HTMLTextAreaElement = addressInput;
  const custNotesInput: HTMLInputElement = notesInput;

  let cart: CartItems = loadCart();
  let currentStep: DrawerStep = 'cart';
  let lastTriggerEl: HTMLElement | null = null;
  let lastOrder: ConfirmedOrder | null = null;
  let toastTimer: number | null = null;

  function getSelectedDelivery(): DeliveryMethod {
    const checked = deliveryRadios.find((r) => r.checked);
    return checked?.value === 'ambil' ? 'ambil' : 'antar';
  }

  function getSelectedPayment(): PaymentMethod {
    const checked = paymentRadios.find((r) => r.checked);
    if (checked?.value === 'qris') return 'qris';
    if (checked?.value === 'transfer') return 'transfer';
    return 'tunai';
  }

  function showToast(message: string): void {
    if (!toastEl || !toastTextEl) return;
    toastTextEl.textContent = message;
    toastEl.hidden = false;
    if (toastTimer !== null) {
      window.clearTimeout(toastTimer);
    }
    toastTimer = window.setTimeout(() => {
      toastEl.hidden = true;
      toastTimer = null;
    }, 3200);
  }

  function showCheckoutError(msg: string | null): void {
    if (!checkoutErrorEl) return;
    if (!msg) {
      checkoutErrorEl.textContent = '';
      checkoutErrorEl.hidden = true;
      return;
    }
    checkoutErrorEl.textContent = msg;
    checkoutErrorEl.hidden = false;
  }

  function hideClearConfirm(): void {
    if (clearConfirmWrap) clearConfirmWrap.hidden = true;
    if (clearCartBtn) clearCartBtn.hidden = false;
  }

  function renderCartCounters(): void {
    const count = getCartTotalCount(cart);
    countBadges.forEach((badge) => {
      badge.textContent = String(count);
      badge.classList.toggle('is-empty', count === 0);
    });
    openTriggers.forEach((btn) => {
      btn.setAttribute(
        'aria-label',
        count > 0 ? `Buka keranjang belanja (${count} item)` : 'Buka keranjang belanja'
      );
    });
  }

  function renderCardCartControls(): void {
    CATALOG_PRODUCTS.forEach((product) => {
      const slot = gridEl.querySelector<HTMLElement>(
        `.product-card[data-product-id="${product.id}"] .product-cart-action`
      );
      if (!slot) return;

      const qty = cart[product.id] || 0;
      slot.textContent = '';

      if (qty <= 0) {
        const addBtn = document.createElement('button');
        addBtn.type = 'button';
        addBtn.className = 'product-add-cart-btn';
        addBtn.setAttribute('data-cart-add', product.id);
        addBtn.setAttribute('aria-label', `Tambah ${product.name} ke keranjang`);

        const plusSpan = document.createElement('span');
        plusSpan.setAttribute('aria-hidden', 'true');
        plusSpan.textContent = '+';

        const textSpan = document.createElement('span');
        textSpan.textContent = 'Keranjang';

        addBtn.appendChild(plusSpan);
        addBtn.appendChild(textSpan);
        slot.appendChild(addBtn);
      } else {
        const stepper = document.createElement('div');
        stepper.className = 'product-qty-stepper';
        stepper.setAttribute('role', 'group');
        stepper.setAttribute('aria-label', `Jumlah ${product.name} di keranjang`);

        const decBtn = document.createElement('button');
        decBtn.type = 'button';
        decBtn.className = 'product-qty-btn';
        decBtn.setAttribute('data-cart-dec', product.id);
        decBtn.setAttribute('aria-label', `Kurangi jumlah ${product.name}`);
        decBtn.textContent = '−';

        const qtyLabel = document.createElement('span');
        qtyLabel.className = 'product-qty-value';
        qtyLabel.textContent = String(qty);

        const incBtn = document.createElement('button');
        incBtn.type = 'button';
        incBtn.className = 'product-qty-btn';
        incBtn.setAttribute('data-cart-inc', product.id);
        incBtn.setAttribute('aria-label', `Tambah jumlah ${product.name}`);
        incBtn.textContent = '+';

        stepper.appendChild(decBtn);
        stepper.appendChild(qtyLabel);
        stepper.appendChild(incBtn);
        slot.appendChild(stepper);
      }
    });
  }

  function renderDrawerStep(): void {
    cartView.hidden = currentStep !== 'cart';
    checkoutView.hidden = currentStep !== 'checkout';
    receiptView.hidden = currentStep !== 'receipt';

    if (drawerTitleEl) {
      if (currentStep === 'cart') {
        const count = getCartTotalCount(cart);
        drawerTitleEl.textContent =
          count > 0 ? `Keranjang Belanja (${count})` : 'Keranjang Belanja';
      } else if (currentStep === 'checkout') {
        drawerTitleEl.textContent = 'Lengkapi Data Pembelian';
      } else {
        drawerTitleEl.textContent = 'Pesanan Dikonfirmasi';
      }
    }
  }

  function renderDrawerCartItems(): void {
    const overrides = loadPriceOverrides();
    const delivery = getSelectedDelivery();
    const summary = computeCartSummary(cart, overrides, delivery);

    itemsListEl.textContent = '';

    if (summary.itemCount === 0) {
      if (cartEmptyEl) cartEmptyEl.hidden = false;
      if (cartFreeDeliveryBox) cartFreeDeliveryBox.hidden = true;
      if (cartFooterEl) cartFooterEl.hidden = true;
      hideClearConfirm();
      return;
    }

    if (cartEmptyEl) cartEmptyEl.hidden = true;
    if (cartFooterEl) cartFooterEl.hidden = false;

    if (cartFreeDeliveryBox && cartFreeDeliveryText && cartFreeDeliveryBar) {
      cartFreeDeliveryBox.hidden = false;
      const pct = Math.min(100, Math.round((summary.subtotal / FREE_DELIVERY_THRESHOLD) * 100));
      cartFreeDeliveryBar.style.width = `${pct}%`;
      cartFreeDeliveryBox.classList.toggle('is-qualified', summary.qualifiesFreeDelivery);
      if (summary.qualifiesFreeDelivery) {
        cartFreeDeliveryText.textContent =
          'Belanja Anda memenuhi syarat Gratis Ongkir (radius 2 km).';
      } else {
        cartFreeDeliveryText.textContent = `Tambah ${formatRupiah(
          summary.remainingForFreeDelivery
        )} lagi untuk Gratis Ongkir radius 2 km (min. ${formatRupiah(FREE_DELIVERY_THRESHOLD)}).`;
      }
    }

    summary.items.forEach((line) => {
      const row = document.createElement('div');
      row.className = 'cart-item-row';
      row.setAttribute('data-cart-item', line.product.id);

      const thumbSrc = getProductImageSrc(line.product.id);
      if (thumbSrc) {
        const img = document.createElement('img');
        img.className = 'cart-item-thumb';
        img.src = thumbSrc;
        img.alt = line.product.name;
        row.appendChild(img);
      }

      const body = document.createElement('div');
      body.className = 'cart-item-body';

      const topRow = document.createElement('div');
      topRow.className = 'cart-item-top';

      const infoWrap = document.createElement('div');
      const nameEl = document.createElement('p');
      nameEl.className = 'cart-item-name';
      nameEl.textContent = line.product.name;

      const unitEl = document.createElement('p');
      unitEl.className = 'cart-item-unit';
      unitEl.textContent = `${line.product.unit} · ${formatRupiah(line.pricing.activePrice)}`;

      infoWrap.appendChild(nameEl);
      infoWrap.appendChild(unitEl);

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'cart-item-remove';
      removeBtn.setAttribute('data-drawer-remove', line.product.id);
      removeBtn.setAttribute('aria-label', `Hapus ${line.product.name} dari keranjang`);
      removeBtn.textContent = 'Hapus';

      topRow.appendChild(infoWrap);
      topRow.appendChild(removeBtn);

      const bottomRow = document.createElement('div');
      bottomRow.className = 'cart-item-bottom';

      const stepper = document.createElement('div');
      stepper.className = 'cart-drawer-stepper';

      const decBtn = document.createElement('button');
      decBtn.type = 'button';
      decBtn.className = 'cart-drawer-qty-btn';
      decBtn.setAttribute('data-drawer-dec', line.product.id);
      decBtn.setAttribute('aria-label', `Kurangi ${line.product.name}`);
      decBtn.textContent = '−';

      const qtySpan = document.createElement('span');
      qtySpan.className = 'cart-drawer-qty-val';
      qtySpan.textContent = String(line.quantity);

      const incBtn = document.createElement('button');
      incBtn.type = 'button';
      incBtn.className = 'cart-drawer-qty-btn';
      incBtn.setAttribute('data-drawer-inc', line.product.id);
      incBtn.setAttribute('aria-label', `Tambah ${line.product.name}`);
      incBtn.textContent = '+';

      stepper.appendChild(decBtn);
      stepper.appendChild(qtySpan);
      stepper.appendChild(incBtn);

      const priceCol = document.createElement('div');
      priceCol.className = 'cart-item-line-price';

      const totalSpan = document.createElement('span');
      totalSpan.className = 'cart-item-total';
      totalSpan.textContent = formatRupiah(line.lineTotal);
      priceCol.appendChild(totalSpan);

      if (line.lineSavings > 0) {
        const compSpan = document.createElement('span');
        compSpan.className = 'cart-item-compare';
        compSpan.textContent = formatRupiah(line.lineCompareTotal);
        priceCol.appendChild(compSpan);
      }

      bottomRow.appendChild(stepper);
      bottomRow.appendChild(priceCol);

      body.appendChild(topRow);
      body.appendChild(bottomRow);
      row.appendChild(body);
      itemsListEl.appendChild(row);
    });

    if (cartSubtotalEl) cartSubtotalEl.textContent = formatRupiah(summary.subtotal);
    if (cartSavingsRowEl && cartSavingsEl) {
      if (summary.totalSavings > 0) {
        cartSavingsEl.textContent = `-${formatRupiah(summary.totalSavings)}`;
        cartSavingsRowEl.hidden = false;
      } else {
        cartSavingsRowEl.hidden = true;
      }
    }
    if (proceedCheckoutBtn) {
      proceedCheckoutBtn.disabled = summary.itemCount === 0;
    }
  }

  function renderCheckoutSummary(): void {
    const overrides = loadPriceOverrides();
    const delivery = getSelectedDelivery();
    const summary = computeCartSummary(cart, overrides, delivery);

    if (addressFieldWrap) {
      addressFieldWrap.hidden = delivery === 'ambil';
    }
    if (checkoutItemCountEl) {
      checkoutItemCountEl.textContent = `${summary.itemCount} item`;
    }
    if (checkoutSubtotalEl) {
      checkoutSubtotalEl.textContent = formatRupiah(summary.subtotal);
    }
    if (checkoutDeliveryEl) {
      checkoutDeliveryEl.textContent =
        summary.deliveryFee === 0 ? 'Gratis' : formatRupiah(summary.deliveryFee);
      checkoutDeliveryEl.classList.toggle('is-free', summary.deliveryFee === 0);
    }
    if (checkoutSavingsRowEl && checkoutSavingsEl) {
      if (summary.totalSavings > 0) {
        checkoutSavingsEl.textContent = formatRupiah(summary.totalSavings);
        checkoutSavingsRowEl.hidden = false;
      } else {
        checkoutSavingsRowEl.hidden = true;
      }
    }
    if (checkoutGrandTotalEl) {
      checkoutGrandTotalEl.textContent = formatRupiah(summary.grandTotal);
    }
  }

  function renderReceipt(order: ConfirmedOrder): void {
    if (receiptOrderIdEl) {
      receiptOrderIdEl.textContent = `Pesanan #${order.orderNumber} Dikonfirmasi — Siap Diproses`;
    }
    if (receiptItemsListEl) {
      receiptItemsListEl.textContent = '';
      order.summary.items.forEach((line) => {
        const li = document.createElement('li');
        li.className = 'receipt-line-item';

        const left = document.createElement('span');
        left.textContent = `${line.product.name} (${line.product.unit}) × ${line.quantity}`;

        const right = document.createElement('strong');
        right.textContent = formatRupiah(line.lineTotal);

        li.appendChild(left);
        li.appendChild(right);
        receiptItemsListEl.appendChild(li);
      });
    }
    if (receiptCustomerEl) {
      receiptCustomerEl.textContent = `${order.customerName} · ${order.customerPhone}`;
    }
    if (receiptDeliveryEl) {
      receiptDeliveryEl.textContent =
        order.deliveryMethod === 'antar'
          ? `${DELIVERY_METHOD_LABELS.antar} — ${order.address}`
          : DELIVERY_METHOD_LABELS.ambil;
    }
    if (receiptPaymentEl) {
      receiptPaymentEl.textContent = PAYMENT_METHOD_LABELS[order.paymentMethod];
    }
    if (receiptTotalEl) {
      receiptTotalEl.textContent = formatRupiah(order.summary.grandTotal);
    }
    if (receiptWaLink) {
      receiptWaLink.href = order.whatsappUrl;
    }
  }

  function renderAll(): void {
    renderCartCounters();
    renderCardCartControls();
    renderDrawerStep();
    renderDrawerCartItems();
    renderCheckoutSummary();
    if (lastOrder && currentStep === 'receipt') {
      renderReceipt(lastOrder);
    }
  }

  function openDrawer(step: DrawerStep = 'cart', triggerEl?: HTMLElement | null): void {
    lastTriggerEl = triggerEl || (document.activeElement as HTMLElement | null);
    currentStep = step;
    showCheckoutError(null);
    hideClearConfirm();
    if (toastEl) toastEl.hidden = true;
    renderAll();

    backdropEl.hidden = false;
    document.body.classList.add('is-modal-open');

    window.requestAnimationFrame(() => {
      if (drawerCloseBtn) drawerCloseBtn.focus();
    });
  }

  function closeDrawer(): void {
    backdropEl.hidden = true;
    document.body.classList.remove('is-modal-open');
    hideClearConfirm();
    if (currentStep === 'receipt') {
      currentStep = 'cart';
    }
    if (lastTriggerEl && typeof lastTriggerEl.focus === 'function') {
      lastTriggerEl.focus();
    }
  }

  // Catalog card Add / Stepper interactions
  gridEl.addEventListener('click', (event) => {
    const target = event.target as HTMLElement | null;
    if (!target) return;

    const addBtn = target.closest<HTMLButtonElement>('[data-cart-add]');
    if (addBtn) {
      const id = addBtn.getAttribute('data-cart-add');
      if (!id) return;
      cart = addCartItem(cart, id, 1);
      saveCart(cart);
      renderAll();
      const product = getCatalogProductById(id);
      if (product) {
        showToast(`${product.name} ditambahkan ke keranjang`);
      }
      return;
    }

    const incBtn = target.closest<HTMLButtonElement>('[data-cart-inc]');
    if (incBtn) {
      const id = incBtn.getAttribute('data-cart-inc');
      if (!id) return;
      cart = addCartItem(cart, id, 1);
      saveCart(cart);
      renderAll();
      return;
    }

    const decBtn = target.closest<HTMLButtonElement>('[data-cart-dec]');
    if (decBtn) {
      const id = decBtn.getAttribute('data-cart-dec');
      if (!id) return;
      const current = cart[id] || 0;
      cart = setCartItemQuantity(cart, id, current - 1);
      saveCart(cart);
      renderAll();
    }
  });

  // Drawer open / close controls
  openTriggers.forEach((btn) => {
    btn.addEventListener('click', () => {
      openDrawer('cart', btn);
    });
  });

  if (toastOpenBtn) {
    toastOpenBtn.addEventListener('click', () => {
      openDrawer('cart', toastOpenBtn);
    });
  }

  if (drawerCloseBtn) drawerCloseBtn.addEventListener('click', closeDrawer);

  if (cartEmptyBrowseBtn) {
    cartEmptyBrowseBtn.addEventListener('click', () => {
      closeDrawer();
      const katalog = document.getElementById('katalog');
      if (katalog) katalog.scrollIntoView({ behavior: 'smooth' });
    });
  }

  backdropEl.addEventListener('click', (event) => {
    if (event.target === backdropEl) {
      closeDrawer();
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !backdropEl.hidden) {
      closeDrawer();
    }
  });

  // Drawer item quantity & remove buttons
  itemsListEl.addEventListener('click', (event) => {
    const target = event.target as HTMLElement | null;
    if (!target) return;

    const incBtn = target.closest<HTMLButtonElement>('[data-drawer-inc]');
    if (incBtn) {
      const id = incBtn.getAttribute('data-drawer-inc');
      if (!id) return;
      cart = addCartItem(cart, id, 1);
      saveCart(cart);
      renderAll();
      return;
    }

    const decBtn = target.closest<HTMLButtonElement>('[data-drawer-dec]');
    if (decBtn) {
      const id = decBtn.getAttribute('data-drawer-dec');
      if (!id) return;
      cart = setCartItemQuantity(cart, id, (cart[id] || 0) - 1);
      saveCart(cart);
      renderAll();
      return;
    }

    const remBtn = target.closest<HTMLButtonElement>('[data-drawer-remove]');
    if (remBtn) {
      const id = remBtn.getAttribute('data-drawer-remove');
      if (!id) return;
      cart = removeCartItem(cart, id);
      saveCart(cart);
      renderAll();
    }
  });

  // Clear cart inline confirmation
  if (clearCartBtn && clearConfirmWrap && clearConfirmYesBtn && clearConfirmCancelBtn) {
    clearCartBtn.addEventListener('click', () => {
      clearCartBtn.hidden = true;
      clearConfirmWrap.hidden = false;
      clearConfirmYesBtn.focus();
    });

    clearConfirmCancelBtn.addEventListener('click', () => {
      hideClearConfirm();
      clearCartBtn.focus();
    });

    clearConfirmYesBtn.addEventListener('click', () => {
      cart = {};
      saveCart(cart);
      hideClearConfirm();
      renderAll();
    });
  }

  // Step transitions
  if (proceedCheckoutBtn) {
    proceedCheckoutBtn.addEventListener('click', () => {
      if (getCartTotalCount(cart) === 0) return;
      currentStep = 'checkout';
      showCheckoutError(null);
      renderAll();
      window.requestAnimationFrame(() => {
        custNameInput.focus();
      });
    });
  }

  if (checkoutBackBtn) {
    checkoutBackBtn.addEventListener('click', () => {
      currentStep = 'cart';
      showCheckoutError(null);
      renderAll();
    });
  }

  deliveryRadios.forEach((radio) => {
    radio.addEventListener('change', () => {
      showCheckoutError(null);
      renderCheckoutSummary();
    });
  });

  paymentRadios.forEach((radio) => {
    radio.addEventListener('change', () => {
      showCheckoutError(null);
    });
  });

  // Checkout submit
  formEl.addEventListener('submit', (event) => {
    event.preventDefault();
    const itemCount = getCartTotalCount(cart);
    const validation = validateCheckoutForm(
      {
        customerName: custNameInput.value,
        customerPhone: custPhoneInput.value,
        deliveryMethod: getSelectedDelivery(),
        address: custAddressInput.value,
        paymentMethod: getSelectedPayment(),
        notes: custNotesInput.value,
      },
      itemCount
    );

    if (!validation.ok) {
      showCheckoutError(validation.error);
      if (validation.field === 'customerName') custNameInput.focus();
      else if (validation.field === 'customerPhone') custPhoneInput.focus();
      else if (validation.field === 'address') custAddressInput.focus();
      return;
    }

    showCheckoutError(null);

    const overrides = loadPriceOverrides();
    const summary = computeCartSummary(cart, overrides, validation.data.deliveryMethod);
    const orderBase = {
      orderNumber: generateOrderNumber(),
      createdAt: new Date().toISOString(),
      customerName: validation.data.customerName,
      customerPhone: validation.data.customerPhone,
      deliveryMethod: validation.data.deliveryMethod,
      address: validation.data.address,
      paymentMethod: validation.data.paymentMethod,
      notes: validation.data.notes,
      summary,
    };

    lastOrder = {
      ...orderBase,
      whatsappUrl: buildWhatsAppOrderUrl(orderBase),
    };

    // Clear active cart after order confirmation
    cart = {};
    saveCart(cart);
    formEl.reset();
    currentStep = 'receipt';
    renderAll();
  });

  if (receiptShopAgainBtn) {
    receiptShopAgainBtn.addEventListener('click', () => {
      lastOrder = null;
      currentStep = 'cart';
      closeDrawer();
    });
  }

  // Keep cart totals synced whenever store owner updates prices or discounts
  window.addEventListener('seulanga:prices-updated', () => {
    renderAll();
  });

  // Initial render
  renderAll();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initCartManager);
} else {
  initCartManager();
}

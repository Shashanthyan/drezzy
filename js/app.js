(() => {
  const LOOKS = window.BRUMA_LOOKS || [];
  const JOURNAL_ENTRIES = window.BRUMA_JOURNAL_ENTRIES || [];

const state = {
  route: 'runway',
  activeIndex: 2, // Start on Look 03 ('denim') just like frame 00:00!
  isInspecting: false,
  focusedPieceId: null,
  expandedPieceId: null,
  selectedSizes: {}, // pieceId -> size string
  bag: [], // [{ pieceId, lookId, name, category, price, thumb, size, qty }]
  isBagOpen: false,
  newInFilter: 'all',
  prevOffsets: new Map(),
  toastTimer: null,
  tryOn: {
    lookId: null,
    pieceId: '',
    selectedPieceIds: [],
    photoDataUrl: '',
    photoName: '',
    jobId: '',
    resultUrl: '',
    isLoading: false,
    status: '',
    error: false,
  },
};

// Initialize default sizes
LOOKS.forEach((look) => {
  look.pieces.forEach((p) => {
    state.selectedSizes[p.id] = p.defaultSize;
  });
});

// DOM refs
const els = {
  stageContainer: document.getElementById('stageContainer'),
  studioBackdrop: document.getElementById('studioBackdrop'),
  editorialWord: document.getElementById('editorialWord'),
  carouselStage: document.getElementById('carouselStage'),
  carouselTrack: document.getElementById('carouselTrack'),
  thumbStrip: document.getElementById('thumbStrip'),
  prevLookBtn: document.getElementById('prevLookBtn'),
  nextLookBtn: document.getElementById('nextLookBtn'),
  inspectorStage: document.getElementById('inspectorStage'),
  zoomTransform: document.getElementById('zoomTransform'),
  inspectorModelImg: document.getElementById('inspectorModelImg'),
  hotspotLayer: document.getElementById('hotspotLayer'),
  resetZoomBtn: document.getElementById('resetZoomBtn'),
  lookDrawer: document.getElementById('lookDrawer'),
  drawerPieceCount: document.getElementById('drawerPieceCount'),
  drawerPieces: document.getElementById('drawerPieces'),
  tryOnPhoto: document.getElementById('tryOnPhoto'),
  tryOnPhotoName: document.getElementById('tryOnPhotoName'),
  tryOnUploadLabel: document.querySelector('.try-on-upload-btn'),
  tryOnStudioImage: document.getElementById('tryOnStudioImage'),
  tryOnLookCount: document.getElementById('tryOnLookCount'),
  tryOnProduct: document.getElementById('tryOnProduct'),
  tryOnProductPreview: document.getElementById('tryOnProductPreview'),
  tryOnStartBtn: document.getElementById('tryOnStartBtn'),
  tryOnStatus: document.getElementById('tryOnStatus'),
  tryOnDeleteBtn: document.getElementById('tryOnDeleteBtn'),
  tryOnResult: document.getElementById('tryOnResult'),
  tryOnBeforeImg: document.getElementById('tryOnBeforeImg'),
  tryOnAfterImg: document.getElementById('tryOnAfterImg'),
  tryOnComparison: document.getElementById('tryOnComparison'),
  tryOnRange: document.getElementById('tryOnRange'),
  tryOnDownloadBtn: document.getElementById('tryOnDownloadBtn'),
  tryOnAnotherBtn: document.getElementById('tryOnAnotherBtn'),
  closeDrawerBtn: document.getElementById('closeDrawerBtn'),
  completeSub: document.getElementById('completeSub'),
  completeBadge: document.getElementById('completeBadge'),
  drawerTotalCount: document.getElementById('drawerTotalCount'),
  drawerTotalPrice: document.getElementById('drawerTotalPrice'),
  addFullLookBtn: document.getElementById('addFullLookBtn'),
  fullLookTotal: document.getElementById('fullLookTotal'),
  bagCount: document.getElementById('bagCount'),
  bagNavBtn: document.getElementById('bagNavBtn'),
  bagOverlay: document.getElementById('bagOverlay'),
  bagDrawer: document.getElementById('bagDrawer'),
  bagDrawerCount: document.getElementById('bagDrawerCount'),
  bagItemsList: document.getElementById('bagItemsList'),
  bagSubtotal: document.getElementById('bagSubtotal'),
  checkoutTotal: document.getElementById('checkoutTotal'),
  closeBagBtn: document.getElementById('closeBagBtn'),
  checkoutBtn: document.getElementById('checkoutBtn'),
  toast: document.getElementById('toast'),
  runwayView: document.getElementById('runwayView'),
  newInView: document.getElementById('newInView'),
  collectionView: document.getElementById('collectionView'),
  journalView: document.getElementById('journalView'),
  newInFilters: document.getElementById('newInFilters'),
  newInGrid: document.getElementById('newInGrid'),
  collectionGrid: document.getElementById('collectionGrid'),
  journalGrid: document.getElementById('journalGrid'),
};

const totalLooks = LOOKS.length;

function formatPrice(val) {
  return `$${val.toFixed(2)}`;
}

function circularDelta(index, active) {
  let diff = index - active;
  const half = Math.floor(totalLooks / 2);
  while (diff > half) diff -= totalLooks;
  while (diff < -half) diff += totalLooks;
  return diff;
}

function showToast(msg) {
  els.toast.textContent = msg;
  els.toast.classList.add('is-visible');
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => {
    els.toast.classList.remove('is-visible');
  }, 2400);
}

/* =========================================================
   CAROUSEL & BACKDROP RENDERING
   ========================================================= */
function buildCarouselDOM() {
  els.carouselTrack.innerHTML = '';
  els.thumbStrip.innerHTML = '';

  LOOKS.forEach((look, idx) => {
    // Carousel model slot
    const slide = document.createElement('div');
    slide.className = 'carousel-item';
    slide.dataset.index = String(idx);
    slide.innerHTML = `<img src="${look.modelImage}" alt="${look.title}" draggable="false" />`;
    slide.addEventListener('click', () => {
      if (state.activeIndex === idx) {
        openInspector();
      } else {
        setActiveLook(idx);
      }
    });
    els.carouselTrack.appendChild(slide);

    // Bottom thumbnail button
    const thumb = document.createElement('button');
    thumb.type = 'button';
    thumb.className = 'thumb-item';
    thumb.setAttribute('role', 'tab');
    thumb.setAttribute('aria-label', look.title);
    thumb.dataset.index = String(idx);
    thumb.innerHTML = `<img src="${look.modelImage}" alt="" />`;
    thumb.addEventListener('click', () => {
      setActiveLook(idx);
    });
    els.thumbStrip.appendChild(thumb);
  });
}

function updateBackdropAndWord(look) {
  document.documentElement.style.setProperty('--bg-top', look.bgTop);
  document.documentElement.style.setProperty('--bg-mid', look.bgMid);
  document.documentElement.style.setProperty('--bg-bottom', look.bgBottom);
  document.documentElement.style.setProperty('--word-color', look.wordColor);

  if (els.editorialWord.textContent !== look.keyword) {
    els.editorialWord.classList.add('is-switching');
    setTimeout(() => {
      els.editorialWord.textContent = look.keyword;
      els.editorialWord.classList.remove('is-switching');
    }, 110);
  }
}

function renderCarousel() {
  const activeLook = LOOKS[state.activeIndex];
  updateBackdropAndWord(activeLook);

  const slides = els.carouselTrack.querySelectorAll('.carousel-item');
  slides.forEach((slide, idx) => {
    const delta = circularDelta(idx, state.activeIndex);
    const prevDelta = state.prevOffsets.get(idx);

    // Suppress transition when wrapping across the hidden back arc
    if (prevDelta !== undefined && Math.abs(delta - prevDelta) > 3) {
      slide.classList.add('no-transition');
      void slide.offsetWidth;
    } else {
      slide.classList.remove('no-transition');
    }
    state.prevOffsets.set(idx, delta);

    const abs = Math.abs(delta);
    slide.classList.toggle('is-center', delta === 0);

    let txPercent = -50;
    let txVw = 0;
    let tyVh = 0;
    let scale = 1;
    let blur = 0;
    let opacity = 1;
    let z = 20;

    if (delta === 0) {
      txVw = 0;
      tyVh = 0;
      scale = 1;
      blur = 0;
      opacity = 1;
      z = 24;
    } else if (abs === 1) {
      txVw = delta * 21.5;
      tyVh = -2.2;
      scale = 0.85;
      blur = 1.1;
      opacity = 0.96;
      z = 16;
    } else if (abs === 2) {
      txVw = delta * 19.8;
      tyVh = -3.8;
      scale = 0.72;
      blur = 2.4;
      opacity = 0.9;
      z = 10;
    } else {
      txVw = Math.sign(delta) * 46;
      tyVh = -5;
      scale = 0.6;
      blur = 4;
      opacity = 0;
      z = 2;
    }

    slide.style.transform = `translate3d(calc(${txPercent}% + ${txVw}vw), ${tyVh}vh, 0) scale(${scale})`;
    slide.style.filter = blur > 0 ? `blur(${blur}px)` : 'none';
    slide.style.opacity = String(opacity);
    slide.style.zIndex = String(z);
    slide.style.pointerEvents = abs <= 2 ? 'auto' : 'none';

    if (slide.classList.contains('no-transition')) {
      requestAnimationFrame(() => slide.classList.remove('no-transition'));
    }
  });

  // Update thumbnails
  const thumbs = els.thumbStrip.querySelectorAll('.thumb-item');
  thumbs.forEach((thumb, idx) => {
    const active = idx === state.activeIndex;
    thumb.classList.toggle('is-active', active);
    thumb.setAttribute('aria-selected', String(active));
  });
}

function setActiveLook(nextIdx) {
  state.activeIndex = ((nextIdx % totalLooks) + totalLooks) % totalLooks;
  renderCarousel();
  if (state.isInspecting) {
    state.focusedPieceId = null;
    state.expandedPieceId = null;
    renderInspector();
  }
}

/* =========================================================
   LOOK INSPECTOR (Split 50/50 + Zoom + Hotspots + Drawer)
   ========================================================= */
function openInspector(focusPieceId = null) {
  state.isInspecting = true;
  state.focusedPieceId = focusPieceId;
  state.expandedPieceId = null;
  document.body.classList.add('is-inspecting');
  els.lookDrawer.setAttribute('aria-hidden', 'false');
  els.inspectorStage.setAttribute('aria-hidden', 'false');
  renderInspector();
}

function closeInspector() {
  state.isInspecting = false;
  state.focusedPieceId = null;
  state.expandedPieceId = null;
  document.body.classList.remove('is-inspecting');
  els.lookDrawer.setAttribute('aria-hidden', 'true');
  els.inspectorStage.setAttribute('aria-hidden', 'true');
  applyZoom(null);
}

function applyZoom(piece) {
  if (!piece) {
    els.zoomTransform.style.setProperty('--zoom-scale', '1');
    els.zoomTransform.style.setProperty('--zoom-ox', '50%');
    els.zoomTransform.style.setProperty('--zoom-oy', '50%');
    els.zoomTransform.style.setProperty('--zoom-ty', '0px');
    els.resetZoomBtn.classList.remove('is-visible');
    return;
  }

  const { scale, originX, originY } = piece.zoom;
  // Slight upward shift when focusing shoes so zoomed sneakers clear the reset button cleanly
  const ty = originY > 80 ? '-4.5vh' : '0px';
  els.zoomTransform.style.setProperty('--zoom-scale', String(scale));
  els.zoomTransform.style.setProperty('--zoom-ox', `${originX}%`);
  els.zoomTransform.style.setProperty('--zoom-oy', `${originY}%`);
  els.zoomTransform.style.setProperty('--zoom-ty', ty);
  els.resetZoomBtn.classList.add('is-visible');
}

function isPieceInBag(pieceId) {
  return state.bag.some((item) => item.pieceId === pieceId);
}

function renderInspector() {
  const look = LOOKS[state.activeIndex];
  if (state.tryOn.lookId !== look.id) {
    state.tryOn.lookId = look.id;
    state.tryOn.pieceId = look.pieces[0]?.id || '';
    state.tryOn.selectedPieceIds = look.pieces[0] ? [look.pieces[0].id] : [];
    state.tryOn.jobId = '';
    state.tryOn.resultUrl = '';
    state.tryOn.status = '';
    state.tryOn.error = false;
  }
  els.inspectorModelImg.src = look.modelImage;
  els.inspectorModelImg.alt = look.title;

  // Render hotspots on model
  els.hotspotLayer.innerHTML = '';
  look.pieces.forEach((piece) => {
    const isActive = state.focusedPieceId === piece.id;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `hotspot-btn${isActive ? ' is-active' : ''}`;
    btn.style.left = `${piece.hotspot.x}%`;
    btn.style.top = `${piece.hotspot.y}%`;
    btn.setAttribute('aria-label', `Inspect ${piece.name}`);
    btn.innerHTML = `
      <span class="hotspot-dot"></span>
      <span class="hotspot-pill">${piece.name}</span>
    `;
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleFocusPiece(piece);
    });
    els.hotspotLayer.appendChild(btn);
  });

  const focusedPiece = look.pieces.find((p) => p.id === state.focusedPieceId) || null;
  applyZoom(focusedPiece);

  // Render right drawer piece list
  els.drawerPieceCount.textContent = `${look.pieces.length} ITEMS`;
  els.completeSub.textContent = `Add all ${look.pieces.length} pieces together.`;
  els.completeBadge.textContent = `${look.pieces.length} ITEMS`;
  els.drawerTotalCount.textContent = `${look.pieces.length} items`;

  const fullTotal = look.pieces.reduce((sum, p) => sum + p.price, 0);
  els.fullLookTotal.textContent = formatPrice(fullTotal);
  els.drawerTotalPrice.textContent = formatPrice(fullTotal);

  els.drawerPieces.innerHTML = '';
  look.pieces.forEach((piece) => {
    const isExpanded = state.expandedPieceId === piece.id;
    const isFocused = state.focusedPieceId === piece.id;
    const added = isPieceInBag(piece.id);
    const selectedForTryOn = state.tryOn.selectedPieceIds.includes(piece.id);
    const chosenSize = state.selectedSizes[piece.id] || piece.defaultSize;

    const block = document.createElement('div');
    block.className = `piece-block${isExpanded ? ' is-expanded' : ''}${isFocused ? ' is-focused' : ''}`;

    const iconSvg = added
      ? `<svg width="13" height="13" viewBox="0 0 14 14" fill="none" aria-hidden="true"><path d="M2.5 7.5L5.5 10.5L11.5 3.8" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>`
      : `<svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true"><path d="M6 1.5V10.5M1.5 6H10.5" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"/></svg>`;

    block.innerHTML = `
      <div class="piece-row">
        <div class="piece-thumb-box">
          <img src="${piece.thumb}" alt="${piece.name}" />
        </div>
        <div class="piece-meta">
          <p class="piece-category">${piece.category}</p>
          <p class="piece-name">${piece.name}</p>
          <p class="piece-price">${formatPrice(piece.price)}</p>
        </div>
        <button class="try-on-piece-select${selectedForTryOn ? ' is-selected' : ''}" type="button" data-try-on-piece="${piece.id}" aria-pressed="${selectedForTryOn}" aria-label="${selectedForTryOn ? 'Selected for try-on' : 'Select for try-on'}: ${piece.name}"${state.tryOn.isLoading ? ' disabled' : ''}>
          <svg width="12" height="12" viewBox="0 0 14 14" fill="none" aria-hidden="true"><path d="M2.5 7.5L5.5 10.5L11.5 3.8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </button>
        <button class="piece-action-btn${isExpanded ? ' is-expanded' : ''}${added ? ' is-added' : ''}" type="button" aria-label="${added ? 'In bag — select size to add another' : `Select size for ${piece.name}`}">
          ${iconSvg}
        </button>
      </div>
      <div class="size-panel">
        <div class="size-panel-inner">
          <p class="size-label">Select size</p>
          <div class="size-pills">
            ${piece.sizes
              .map(
                (sz) =>
                  `<button type="button" class="size-pill${sz === chosenSize ? ' is-selected' : ''}" data-size="${sz}">${sz}</button>`
              )
              .join('')}
          </div>
          <button type="button" class="add-piece-btn">Add to bag</button>
        </div>
      </div>
    `;

    // Clicking the row focuses/zooms onto the garment
    const row = block.querySelector('.piece-row');
    row.addEventListener('click', (e) => {
      if (e.target.closest('.piece-action-btn, .try-on-piece-select')) return;
      toggleFocusPiece(piece);
    });

    block.querySelector('.try-on-piece-select').addEventListener('click', (e) => {
      e.stopPropagation();
      const selected = new Set(state.tryOn.selectedPieceIds);
      if (selected.has(piece.id) && selected.size === 1) {
        setTryOnStatus('Keep at least one item selected for your preview.', true);
        return;
      }
      if (selected.has(piece.id)) selected.delete(piece.id);
      else selected.add(piece.id);
      state.tryOn.selectedPieceIds = look.pieces.filter((item) => selected.has(item.id)).map((item) => item.id);
      state.tryOn.pieceId = state.tryOn.selectedPieceIds[0] || '';
      state.tryOn.resultUrl = '';
      const count = state.tryOn.selectedPieceIds.length;
      state.tryOn.status = state.tryOn.photoDataUrl
        ? `${count} ${count === 1 ? 'item' : 'items'} selected. Each item uses one TryOnCloud credit.`
        : 'Upload a full-body photo to continue.';
      state.tryOn.error = false;
      renderInspector();
      els.drawerPieces.querySelector(`[data-try-on-piece="${piece.id}"]`)?.focus();
    });

    // Clicking + opens size selector & focuses garment
    const actionBtn = block.querySelector('.piece-action-btn');
    actionBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      state.focusedPieceId = piece.id;
      state.expandedPieceId = isExpanded ? null : piece.id;
      renderInspector();
    });

    // Size pill clicks
    block.querySelectorAll('.size-pill').forEach((pill) => {
      pill.addEventListener('click', () => {
        state.selectedSizes[piece.id] = pill.dataset.size;
        renderInspector();
      });
    });

    // Add to bag click
    const addBtn = block.querySelector('.add-piece-btn');
    addBtn.addEventListener('click', () => {
      const size = state.selectedSizes[piece.id] || piece.defaultSize;
      addToBag(look.id, piece, size);
      state.expandedPieceId = null;
      renderInspector();
      showToast(`Added ${piece.name} (${size}) to bag`);
    });

    els.drawerPieces.appendChild(block);
  });

  renderTryOnControls(look);
}

function renderTryOnControls(look) {
  const availablePieceIds = new Set(look.pieces.map((piece) => piece.id));
  state.tryOn.selectedPieceIds = state.tryOn.selectedPieceIds.filter((id) => availablePieceIds.has(id));
  if (!state.tryOn.selectedPieceIds.length && look.pieces[0]) state.tryOn.selectedPieceIds = [look.pieces[0].id];
  state.tryOn.pieceId = state.tryOn.selectedPieceIds[0] || '';

  els.tryOnProduct.innerHTML = '';
  const placeholder = document.createElement('option');
  placeholder.value = '';
  placeholder.textContent = 'Select a piece';
  els.tryOnProduct.appendChild(placeholder);
  look.pieces.forEach((piece) => {
    const option = document.createElement('option');
    option.value = piece.id;
    option.textContent = `${piece.name} · ${piece.category}`;
    els.tryOnProduct.appendChild(option);
  });
  els.tryOnProduct.value = state.tryOn.pieceId;
  els.tryOnProduct.disabled = state.tryOn.isLoading;
  els.drawerPieces.querySelectorAll('.try-on-piece-select').forEach((button) => {
    button.disabled = state.tryOn.isLoading;
  });
  const selectedPiece = look.pieces.find((piece) => piece.id === state.tryOn.pieceId);
  els.tryOnProductPreview.src = selectedPiece?.thumb || '';
  els.tryOnProductPreview.alt = selectedPiece ? `${selectedPiece.name} product image` : '';
  els.tryOnProductPreview.hidden = !selectedPiece;
  els.tryOnPhoto.disabled = state.tryOn.isLoading;
  els.tryOnStudioImage.src = state.tryOn.photoDataUrl || look.modelImage;
  els.tryOnStudioImage.alt = state.tryOn.photoName ? `Uploaded photo: ${state.tryOn.photoName}` : `${look.title} model preview`;
  els.tryOnStudioImage.hidden = Boolean(state.tryOn.resultUrl);
  els.tryOnLookCount.textContent = `${look.pieces.length} ${look.pieces.length === 1 ? 'Item' : 'Items'}`;
  els.tryOnPhotoName.textContent = state.tryOn.photoName || 'Full-body photo · up to 8 MB';
  els.tryOnUploadLabel.textContent = state.tryOn.photoName ? 'Change photo' : 'Upload Your Photo';
  els.tryOnStartBtn.disabled = !state.tryOn.photoDataUrl || !state.tryOn.pieceId || state.tryOn.isLoading;
  els.tryOnStartBtn.textContent = state.tryOn.isLoading ? 'Generating your preview…' : 'Generate Try-On';
  els.tryOnDeleteBtn.hidden = !state.tryOn.photoDataUrl && !state.tryOn.jobId;
  els.tryOnDeleteBtn.disabled = state.tryOn.isLoading;
  els.tryOnResult.hidden = !state.tryOn.resultUrl;

  if (state.tryOn.resultUrl) {
    if (els.tryOnBeforeImg.src !== state.tryOn.photoDataUrl) {
      els.tryOnBeforeImg.src = state.tryOn.photoDataUrl;
    }
    if (els.tryOnAfterImg.getAttribute('src') !== state.tryOn.resultUrl) {
      els.tryOnAfterImg.src = state.tryOn.resultUrl;
    }
  }

  els.tryOnStatus.textContent = state.tryOn.status || '';
  els.tryOnStatus.classList.toggle('is-loading', state.tryOn.isLoading);
  els.tryOnStatus.classList.toggle('is-error', Boolean(state.tryOn.error));
}

function toggleFocusPiece(piece) {
  state.focusedPieceId = state.focusedPieceId === piece.id ? null : piece.id;
  renderInspector();
}

/* =========================================================
   SHOPPING BAG LOGIC
   ========================================================= */
function addToBag(lookId, piece, size) {
  const existing = state.bag.find((item) => item.pieceId === piece.id && item.size === size);
  if (existing) {
    existing.qty += 1;
  } else {
    state.bag.push({
      pieceId: piece.id,
      lookId,
      name: piece.name,
      category: piece.category,
      price: piece.price,
      thumb: piece.thumb,
      size,
      qty: 1,
    });
  }
  renderBag();
}

function addFullLookToBag() {
  const look = LOOKS[state.activeIndex];
  look.pieces.forEach((piece) => {
    const size = state.selectedSizes[piece.id] || piece.defaultSize;
    addToBag(look.id, piece, size);
  });
  state.expandedPieceId = null;
  renderInspector();
  showToast(`Added all ${look.pieces.length} pieces from ${look.keyword} look to bag`);
}

function renderBag() {
  const count = state.bag.reduce((sum, item) => sum + item.qty, 0);
  const subtotal = state.bag.reduce((sum, item) => sum + item.price * item.qty, 0);

  els.bagCount.textContent = String(count);
  els.bagDrawerCount.textContent = `${count} ${count === 1 ? 'item' : 'items'}`;
  els.bagSubtotal.textContent = formatPrice(subtotal);
  els.checkoutTotal.textContent = formatPrice(subtotal);

  if (state.bag.length === 0) {
    els.bagItemsList.innerHTML = `
      <div class="bag-empty">
        <p>Your bag is currently empty.</p>
        <p style="font-size:12px;">Explore the twelve studio looks and add individual pieces or full looks.</p>
      </div>
    `;
    return;
  }

  els.bagItemsList.innerHTML = '';
  state.bag.forEach((item, index) => {
    const row = document.createElement('div');
    row.className = 'bag-item-row';
    row.innerHTML = `
      <div class="piece-thumb-box">
        <img src="${item.thumb}" alt="${item.name}" />
      </div>
      <div class="piece-meta">
        <p class="piece-category">${item.category} · Size ${item.size}</p>
        <p class="piece-name">${item.name}</p>
        <p class="piece-price">${formatPrice(item.price * item.qty)}</p>
        <div class="bag-qty-controls">
          <button type="button" class="qty-btn" data-op="dec" aria-label="Decrease quantity">−</button>
          <span class="qty-val">${item.qty}</span>
          <button type="button" class="qty-btn" data-op="inc" aria-label="Increase quantity">+</button>
          <button type="button" class="bag-remove-btn">Remove</button>
        </div>
      </div>
    `;

    row.querySelector('[data-op="dec"]').addEventListener('click', () => {
      if (item.qty > 1) {
        item.qty -= 1;
      } else {
        state.bag.splice(index, 1);
      }
      renderBag();
      if (state.isInspecting) renderInspector();
    });

    row.querySelector('[data-op="inc"]').addEventListener('click', () => {
      item.qty += 1;
      renderBag();
    });

    row.querySelector('.bag-remove-btn').addEventListener('click', () => {
      state.bag.splice(index, 1);
      renderBag();
      if (state.isInspecting) renderInspector();
    });

    els.bagItemsList.appendChild(row);
  });
}

function toggleBag(forceOpen = null) {
  state.isBagOpen = forceOpen !== null ? forceOpen : !state.isBagOpen;
  els.bagOverlay.classList.toggle('is-open', state.isBagOpen);
  els.bagDrawer.classList.toggle('is-open', state.isBagOpen);
  els.bagOverlay.setAttribute('aria-hidden', String(!state.isBagOpen));
  els.bagDrawer.setAttribute('aria-hidden', String(!state.isBagOpen));
}

/* =========================================================
   SECONDARY VIEWS (New In, Collection, Journal)
   ========================================================= */
function setRoute(route) {
  state.route = route;
  if (route !== 'runway' && state.isInspecting) {
    closeInspector();
  }

  document.querySelectorAll('.nav-link[data-route]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.route === route);
  });

  els.runwayView.classList.toggle('is-visible', route === 'runway');
  els.newInView.classList.toggle('is-visible', route === 'new-in');
  els.collectionView.classList.toggle('is-visible', route === 'collection');
  els.journalView.classList.toggle('is-visible', route === 'journal');
}

function renderNewIn() {
  const allPieces = LOOKS.flatMap((look, lookIdx) =>
    look.pieces.map((piece) => ({ ...piece, lookIdx, lookId: look.id, lookKeyword: look.keyword }))
  );
  const filtered =
    state.newInFilter === 'all'
      ? allPieces
      : allPieces.filter((p) => p.category === state.newInFilter);

  els.newInGrid.innerHTML = '';
  filtered.forEach((item) => {
    const card = document.createElement('article');
    card.className = 'product-card';
    card.innerHTML = `
      <div class="product-card-img-wrap">
        <img src="${item.thumb}" alt="${item.name}" loading="lazy" />
      </div>
      <div class="product-card-meta">
        <div>
          <p class="product-card-cat">${item.category} · ${item.lookKeyword}</p>
          <p class="product-card-name">${item.name}</p>
          <p class="product-card-price">${formatPrice(item.price)}</p>
        </div>
        <button type="button" class="product-quick-add">+ Bag</button>
      </div>
    `;

    card.querySelector('.product-card-img-wrap').addEventListener('click', () => {
      setRoute('runway');
      setActiveLook(item.lookIdx);
      openInspector(item.id);
    });

    card.querySelector('.product-quick-add').addEventListener('click', () => {
      addToBag(item.lookId, item, item.defaultSize);
      showToast(`Added ${item.name} (${item.defaultSize}) to bag`);
    });

    els.newInGrid.appendChild(card);
  });
}

function renderCollection() {
  els.collectionGrid.innerHTML = '';
  LOOKS.forEach((look, idx) => {
    const card = document.createElement('article');
    card.className = `collection-card${idx >= 10 ? ' is-added-look' : ''}`;
    card.style.background = `linear-gradient(180deg, ${look.bgTop} 0%, ${look.bgBottom} 100%)`;
    card.innerHTML = `
      <span class="collection-card-word" style="color:${look.wordColor}">${look.keyword}</span>
      <img class="collection-card-img" src="${look.modelImage}" alt="${look.title}" loading="lazy" />
      <div class="collection-card-footer">
        <div>
          <p class="collection-card-title">${look.title}</p>
          <span class="collection-card-count">${look.pieces.length} pieces</span>
        </div>
        <span style="font-size:12px;">Shop →</span>
      </div>
    `;
    card.addEventListener('click', () => {
      setRoute('runway');
      setActiveLook(idx);
      openInspector();
    });
    els.collectionGrid.appendChild(card);
  });

}

function renderJournal() {
  els.journalGrid.innerHTML = '';
  JOURNAL_ENTRIES.forEach((entry) => {
    const card = document.createElement('article');
    card.className = 'journal-card';
    card.innerHTML = `
      <div>
        <p class="journal-tag">${entry.tag}</p>
        <h2 class="journal-title">${entry.title}</h2>
        <p class="journal-excerpt">${entry.excerpt}</p>
      </div>
      <span class="journal-meta">${entry.meta}</span>
    `;
    els.journalGrid.appendChild(card);
  });
}

function setTryOnStatus(message, isError = false) {
  state.tryOn.status = message;
  state.tryOn.error = isError;
  els.tryOnStatus.textContent = message;
  els.tryOnStatus.classList.toggle('is-loading', state.tryOn.isLoading);
  els.tryOnStatus.classList.toggle('is-error', isError);
}

function loadTryOnPhoto(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('The selected photo could not be read.'));
    reader.readAsDataURL(file);
  });
}

async function waitForTryOn(jobId) {
  for (let attempt = 0; attempt < 300; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    const response = await fetch(`/api/try-on/${encodeURIComponent(jobId)}`, {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || 'The try-on status could not be checked.');
    if (result.status === 'COMPLETED') return result;
    if (result.status === 'FAILED') throw new Error(result.error || 'The try-on could not be generated.');
    if ([20, 50, 100, 180].includes(attempt)) setTryOnStatus('Still creating your preview…');
  }
  throw new Error('This try-on is taking longer than expected. Please try again.');
}

function getCsrfToken() {
  const cookie = document.cookie.split('; ').find((part) => part.startsWith('csrftoken='));
  return cookie ? decodeURIComponent(cookie.slice('csrftoken='.length)) : '';
}

async function startTryOn() {
  const look = LOOKS[state.activeIndex];
  const selectedIds = new Set(state.tryOn.selectedPieceIds);
  const pieces = look.pieces.filter((item) => selectedIds.has(item.id));
  if (!state.tryOn.photoDataUrl || !pieces.length || state.tryOn.isLoading) return;

  state.tryOn.isLoading = true;
  state.tryOn.resultUrl = '';
  state.tryOn.error = false;
  setTryOnStatus(pieces.length > 1
    ? `Creating your ${pieces.length}-item preview. This uses ${pieces.length} TryOnCloud credits and may take a few minutes.`
    : 'Creating your preview… This can take a minute or two.');
  renderTryOnControls(look);

  try {
    await fetch('/api/csrf', { credentials: 'same-origin', cache: 'no-store' });
    const photoFile = els.tryOnPhoto.files?.[0];
    if (!photoFile) throw new Error('Choose your photo again to continue.');
    const formData = new FormData();
    formData.append('photo', photoFile);
    formData.append('lookId', look.id);
    pieces.forEach((piece) => {
      formData.append('pieceIds', piece.id);
      formData.append('pieceThumbs', piece.thumb);
      formData.append('pieceNames', piece.name);
    });
    const response = await fetch('/api/try-on', {
      method: 'POST',
      headers: { Accept: 'application/json', 'X-CSRFToken': getCsrfToken() },
      credentials: 'same-origin',
      body: formData,
    });
    const created = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(created.error || 'The try-on service is unavailable.');

    state.tryOn.jobId = created.jobId;
    await waitForTryOn(created.jobId);
    if (state.tryOn.lookId !== look.id) return;
    state.tryOn.resultUrl = `/api/try-on/${encodeURIComponent(created.jobId)}/image`;
    els.tryOnComparison.style.setProperty('--try-on-split', '50%');
    els.tryOnRange.value = '50';
    setTryOnStatus('Your preview is ready.');
  } catch (error) {
    if (state.tryOn.lookId === look.id) {
      state.tryOn.resultUrl = '';
      const message = error instanceof TypeError
        ? 'Could not reach the try-on server. Run python manage.py runserver 127.0.0.1:8001 and open that local address.'
        : error.message || 'The try-on could not be generated. Please try again.';
      setTryOnStatus(message, true);
    }
  } finally {
    state.tryOn.isLoading = false;
    renderTryOnControls(LOOKS[state.activeIndex]);
  }
}

/* =========================================================
   INPUT & GESTURE HANDLERS (Arrows, Drag, Wheel, Keyboard)
   ========================================================= */
function bindEvents() {
  els.tryOnPhoto.addEventListener('change', async () => {
    const file = els.tryOnPhoto.files?.[0];
    if (!file) return;
    const acceptedTypes = ['image/jpeg', 'image/png', 'image/webp'];
    if (!acceptedTypes.includes(file.type)) {
      els.tryOnPhoto.value = '';
      state.tryOn.photoDataUrl = '';
      state.tryOn.photoName = '';
      renderTryOnControls(LOOKS[state.activeIndex]);
      setTryOnStatus('Choose a JPG, PNG, or WebP photo.', true);
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      els.tryOnPhoto.value = '';
      state.tryOn.photoDataUrl = '';
      state.tryOn.photoName = '';
      renderTryOnControls(LOOKS[state.activeIndex]);
      setTryOnStatus('Your photo must be 8 MB or smaller.', true);
      return;
    }
    try {
      state.tryOn.photoDataUrl = await loadTryOnPhoto(file);
      state.tryOn.photoName = file.name;
      state.tryOn.resultUrl = '';
      setTryOnStatus('Photo ready. Choose a product to continue.');
      renderTryOnControls(LOOKS[state.activeIndex]);
    } catch (error) {
      setTryOnStatus(error.message || 'The selected photo could not be read.', true);
    }
  });

  els.tryOnProduct.addEventListener('change', () => {
    state.tryOn.pieceId = els.tryOnProduct.value;
    state.tryOn.selectedPieceIds = state.tryOn.pieceId ? [state.tryOn.pieceId] : [];
    state.tryOn.resultUrl = '';
    setTryOnStatus(state.tryOn.photoDataUrl ? 'Product selected. Ready to try it on.' : 'Upload a full-body photo to continue.');
    renderTryOnControls(LOOKS[state.activeIndex]);
  });

  els.tryOnStartBtn.addEventListener('click', startTryOn);
  els.tryOnRange.addEventListener('input', () => {
    els.tryOnComparison.style.setProperty('--try-on-split', `${els.tryOnRange.value}%`);
  });
  els.tryOnDownloadBtn.addEventListener('click', () => {
    if (!state.tryOn.jobId) return;
    const download = document.createElement('a');
    download.href = `/api/try-on/${encodeURIComponent(state.tryOn.jobId)}/download`;
    download.download = 'drezzy-virtual-try-on.png';
    document.body.appendChild(download);
    download.click();
    download.remove();
  });
  els.tryOnAnotherBtn.addEventListener('click', () => {
    state.tryOn.resultUrl = '';
    setTryOnStatus('Choose one or more outfit items, then create a new preview.');
    renderTryOnControls(LOOKS[state.activeIndex]);
    els.drawerPieces.querySelector(`[data-try-on-piece="${state.tryOn.pieceId}"]`)?.focus();
  });
  els.tryOnDeleteBtn.addEventListener('click', async () => {
    const jobId = state.tryOn.jobId;
    els.tryOnDeleteBtn.disabled = true;
    try {
      if (jobId) {
        const response = await fetch(`/api/try-on/${encodeURIComponent(jobId)}/delete`, {
          method: 'DELETE',
          headers: { 'X-CSRFToken': getCsrfToken() },
          credentials: 'same-origin',
        });
        if (!response.ok) throw new Error('The saved try-on could not be deleted. Please retry.');
      }
      els.tryOnPhoto.value = '';
      state.tryOn.photoDataUrl = '';
      state.tryOn.photoName = '';
      state.tryOn.jobId = '';
      state.tryOn.resultUrl = '';
      els.tryOnBeforeImg.removeAttribute('src');
      els.tryOnAfterImg.removeAttribute('src');
      setTryOnStatus('Your photo and saved result were deleted.');
      renderTryOnControls(LOOKS[state.activeIndex]);
    } catch (error) {
      setTryOnStatus(error.message || 'The try-on could not be deleted.', true);
      renderTryOnControls(LOOKS[state.activeIndex]);
    }
  });

  // Header routes
  document.querySelectorAll('[data-route]').forEach((el) => {
    el.addEventListener('click', (e) => {
      e.preventDefault();
      setRoute(el.dataset.route);
    });
  });

  els.bagNavBtn.addEventListener('click', () => toggleBag(true));
  els.closeBagBtn.addEventListener('click', () => toggleBag(false));
  els.bagOverlay.addEventListener('click', () => toggleBag(false));

  els.checkoutBtn.addEventListener('click', () => {
    if (state.bag.length === 0) {
      showToast('Add pieces to your bag first');
      return;
    }
    const count = state.bag.reduce((s, i) => s + i.qty, 0);
    state.bag = [];
    renderBag();
    if (state.isInspecting) renderInspector();
    toggleBag(false);
    showToast(`Order confirmed for ${count} ${count === 1 ? 'piece' : 'pieces'} — thank you`);
  });

  // Carousel arrows
  els.prevLookBtn.addEventListener('click', () => setActiveLook(state.activeIndex - 1));
  els.nextLookBtn.addEventListener('click', () => setActiveLook(state.activeIndex + 1));

  // Inspector close & zoom reset
  els.closeDrawerBtn.addEventListener('click', closeInspector);
  els.resetZoomBtn.addEventListener('click', () => {
    state.focusedPieceId = null;
    renderInspector();
  });
  els.zoomTransform.addEventListener('click', (e) => {
    if (e.target.closest('.hotspot-btn')) return;
    if (state.focusedPieceId) {
      state.focusedPieceId = null;
      renderInspector();
    }
  });
  els.addFullLookBtn.addEventListener('click', addFullLookToBag);

  // New In filters
  els.newInFilters.querySelectorAll('.filter-pill').forEach((pill) => {
    pill.addEventListener('click', () => {
      state.newInFilter = pill.dataset.filter;
      els.newInFilters.querySelectorAll('.filter-pill').forEach((p) =>
        p.classList.toggle('is-active', p === pill)
      );
      renderNewIn();
    });
  });

  // Drag / swipe on carousel stage
  let dragStartX = null;
  let dragMoved = false;
  els.carouselStage.addEventListener('pointerdown', (e) => {
    if (state.isInspecting) return;
    dragStartX = e.clientX;
    dragMoved = false;
  });
  window.addEventListener('pointermove', (e) => {
    if (dragStartX === null) return;
    const dx = e.clientX - dragStartX;
    if (Math.abs(dx) > 42 && !dragMoved) {
      dragMoved = true;
      setActiveLook(state.activeIndex + (dx < 0 ? 1 : -1));
      dragStartX = null;
    }
  });
  window.addEventListener('pointerup', () => {
    dragStartX = null;
  });

  // Wheel horizontal/vertical step on runway carousel (debounced)
  let wheelLock = false;
  els.carouselStage.addEventListener(
    'wheel',
    (e) => {
      if (state.route !== 'runway' || state.isInspecting || wheelLock) return;
      const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      if (Math.abs(delta) > 18) {
        wheelLock = true;
        setActiveLook(state.activeIndex + (delta > 0 ? 1 : -1));
        setTimeout(() => {
          wheelLock = false;
        }, 320);
      }
    },
    { passive: true }
  );

  // Keyboard navigation
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (state.isBagOpen) {
        toggleBag(false);
      } else if (state.focusedPieceId) {
        state.focusedPieceId = null;
        renderInspector();
      } else if (state.isInspecting) {
        closeInspector();
      }
      return;
    }

    if (state.route !== 'runway') return;

    if (e.key === 'ArrowRight') {
      setActiveLook(state.activeIndex + 1);
    } else if (e.key === 'ArrowLeft') {
      setActiveLook(state.activeIndex - 1);
    } else if (e.key === 'Enter' && !state.isInspecting) {
      openInspector();
    }
  });
}

function init() {
  buildCarouselDOM();
  renderCarousel();
  renderBag();
  renderNewIn();
  renderCollection();
  renderJournal();
  bindEvents();
}

init();
})();

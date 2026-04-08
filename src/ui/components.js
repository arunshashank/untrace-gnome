// ── components.js ─────────────────────────────────────────────────────────────
// Shared UI primitives used across views.
// All functions return DOM elements or operate on existing ones.
// ─────────────────────────────────────────────────────────────────────────────

// ── Bottom navigation ─────────────────────────────────────────────────────────

/**
 * Creates the bottom navigation bar.
 * @param {'home'|'plants'} activeTab
 * @param {Function} onNavigate - (route: string) => void
 */
export function createBottomNav(activeTab, onNavigate) {
  const nav = document.createElement('nav');
  nav.className = 'bottom-nav';
  nav.setAttribute('role', 'navigation');
  nav.setAttribute('aria-label', 'Main navigation');

  nav.innerHTML = `
    <button class="nav-item ${activeTab === 'home' ? 'active' : ''}" data-route="home" aria-label="Today">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z"/>
        <polyline points="9,22 9,12 15,12 15,22"/>
      </svg>
      Today
    </button>
    <button class="nav-item ${activeTab === 'plants' ? 'active' : ''}" data-route="plants" aria-label="My Plants">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 22V12"/>
        <path d="M12 12C12 12 8 8 4 9s-1 8 8 8"/>
        <path d="M12 12C12 12 16 8 20 9s1 8-8 8"/>
        <path d="M12 7C12 4 10 2 7 2c0 4 2 6 5 5"/>
      </svg>
      My Plants
    </button>
  `;

  nav.querySelectorAll('.nav-item').forEach(btn => {
    btn.addEventListener('click', () => onNavigate(btn.dataset.route));
  });

  return nav;
}

// ── Toast notifications ───────────────────────────────────────────────────────

let _toastContainer = null;

function getToastContainer() {
  if (!_toastContainer) {
    _toastContainer = document.createElement('div');
    _toastContainer.className = 'toast-container';
    document.body.appendChild(_toastContainer);
  }
  return _toastContainer;
}

/**
 * Shows a transient toast message.
 * @param {string} message
 * @param {'default'|'success'|'warning'} type
 * @param {number} duration - ms before auto-dismiss (0 = no auto-dismiss)
 */
export function showToast(message, type = 'default', duration = 3000) {
  const container = getToastContainer();
  const toast = document.createElement('div');
  toast.className = `toast${type !== 'default' ? ` toast-${type}` : ''}`;
  toast.innerHTML = `
    <span>${message}</span>
    <button class="toast-dismiss" aria-label="Dismiss">×</button>
  `;

  const dismiss = () => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(-8px)';
    toast.style.transition = 'opacity 0.2s, transform 0.2s';
    setTimeout(() => toast.remove(), 200);
  };

  toast.querySelector('.toast-dismiss').addEventListener('click', dismiss);
  container.appendChild(toast);

  if (duration > 0) setTimeout(dismiss, duration);
  return dismiss;
}

// ── Bottom sheet ──────────────────────────────────────────────────────────────

/**
 * Opens a bottom sheet modal.
 * @param {string} title
 * @param {HTMLElement|string} content - DOM element or HTML string
 * @param {object} options
 * @returns {{ close: Function }}
 */
export function openSheet(title, content, options = {}) {
  const overlay = document.createElement('div');
  overlay.className = 'sheet-overlay';

  const sheet = document.createElement('div');
  sheet.className = 'sheet';
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-modal', 'true');
  sheet.setAttribute('aria-label', title);

  sheet.innerHTML = `<div class="sheet-handle"></div><h2 class="sheet-title">${title}</h2>`;

  if (typeof content === 'string') {
    const contentEl = document.createElement('div');
    contentEl.innerHTML = content;
    sheet.appendChild(contentEl);
  } else if (content instanceof HTMLElement) {
    sheet.appendChild(content);
  }

  overlay.appendChild(sheet);
  document.body.appendChild(overlay);

  const close = () => {
    overlay.style.opacity = '0';
    overlay.style.transition = 'opacity 0.2s';
    sheet.style.transform = 'translateY(100%)';
    sheet.style.transition = 'transform 0.25s ease';
    setTimeout(() => overlay.remove(), 250);
    options.onClose?.();
  };

  overlay.addEventListener('click', e => {
    if (e.target === overlay) close();
  });

  // Trap focus
  requestAnimationFrame(() => {
    const firstFocusable = sheet.querySelector('button, input, select, textarea, [tabindex]:not([tabindex="-1"])');
    firstFocusable?.focus();
  });

  return { close, sheet };
}

// ── Loading state ─────────────────────────────────────────────────────────────

export function createLoadingRow(message = 'Loading…') {
  const el = document.createElement('div');
  el.className = 'loading-row';
  el.innerHTML = `<div class="spinner"></div><span>${message}</span>`;
  return el;
}

export function createSpinner(large = false) {
  const el = document.createElement('div');
  el.className = `spinner${large ? ' spinner-lg' : ''}`;
  return el;
}

// ── Empty state ───────────────────────────────────────────────────────────────

export function createEmptyState(icon, title, body, action = null) {
  const el = document.createElement('div');
  el.className = 'empty-state';
  el.innerHTML = `
    <div class="empty-state-icon">${icon}</div>
    <h3 class="empty-state-title">${title}</h3>
    <p class="empty-state-body">${body}</p>
  `;
  if (action) {
    const btn = document.createElement('button');
    btn.className = 'btn btn-primary';
    btn.style.marginTop = 'var(--space-4)';
    btn.style.width = 'auto';
    btn.style.padding = '0 var(--space-8)';
    btn.textContent = action.label;
    btn.addEventListener('click', action.onClick);
    el.appendChild(btn);
  }
  return el;
}

// ── Weather bar ───────────────────────────────────────────────────────────────

/**
 * Creates a compact weather summary bar.
 */
export function createWeatherBar(signals) {
  const el = document.createElement('div');
  el.className = 'weather-bar';

  if (!signals) {
    el.innerHTML = `<span style="font-size:var(--text-sm); color:var(--color-text-muted)">Weather unavailable</span>`;
    return el;
  }

  const stats = [
    {
      icon: '🌡️',
      value: signals.todayHighF !== null ? `${Math.round(signals.todayHighF)}°F` : '—',
      label: "Today's high",
    },
    {
      icon: '🌧️',
      value: signals.last24hrRainMM !== null ? `${signals.last24hrRainMM}mm` : '—',
      label: 'Rain (24h)',
    },
    {
      icon: '⛅',
      value: signals.forecast24hrRainMM !== null ? `${signals.forecast24hrRainMM}mm` : '—',
      label: 'Rain forecast',
    },
  ];

  stats.forEach((stat, i) => {
    if (i > 0) {
      const div = document.createElement('div');
      div.className = 'weather-divider';
      el.appendChild(div);
    }
    const item = document.createElement('div');
    item.className = 'weather-stat';
    item.innerHTML = `
      <span class="weather-stat-icon">${stat.icon}</span>
      <span class="weather-stat-value">${stat.value}</span>
      <span class="weather-stat-label">${stat.label}</span>
    `;
    el.appendChild(item);
  });

  return el;
}

// ── Confirmation dialog ───────────────────────────────────────────────────────

/**
 * Shows a simple confirmation sheet.
 * @returns {Promise<boolean>}
 */
export function confirmSheet(title, body, confirmLabel = 'Confirm', danger = false) {
  return new Promise(resolve => {
    const content = document.createElement('div');
    content.className = 'stack stack-md';
    content.innerHTML = `<p style="color:var(--color-text-secondary);line-height:var(--leading-relaxed)">${body}</p>`;

    const actions = document.createElement('div');
    actions.className = 'stack stack-sm';

    const confirmBtn = document.createElement('button');
    confirmBtn.className = `btn ${danger ? 'btn-danger' : 'btn-primary'}`;
    confirmBtn.textContent = confirmLabel;

    const cancelBtn = document.createElement('button');
    cancelBtn.className = 'btn btn-secondary';
    cancelBtn.textContent = 'Cancel';

    actions.appendChild(confirmBtn);
    actions.appendChild(cancelBtn);
    content.appendChild(actions);

    const { close } = openSheet(title, content);

    confirmBtn.addEventListener('click', () => { close(); resolve(true); });
    cancelBtn.addEventListener('click', () => { close(); resolve(false); });
  });
}

// ── Sunlight selector ─────────────────────────────────────────────────────────

/**
 * Renders an inline sunlight selector and returns it.
 * @param {string} selected - current value
 * @param {Function} onChange - (value) => void
 */
export function createSunlightSelector(selected, onChange) {
  const options = [
    { value: 'full', icon: '☀️', label: 'Full sun' },
    { value: 'partial', icon: '⛅', label: 'Partial' },
    { value: 'shade', icon: '🌫️', label: 'Shade' },
  ];

  const el = document.createElement('div');
  el.className = 'sunlight-options';

  options.forEach(opt => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `sunlight-option${opt.value === selected ? ' selected' : ''}`;
    btn.dataset.value = opt.value;
    btn.innerHTML = `
      <span class="sunlight-option-icon">${opt.icon}</span>
      <span class="sunlight-option-label">${opt.label}</span>
    `;
    btn.addEventListener('click', () => {
      el.querySelectorAll('.sunlight-option').forEach(b => b.classList.remove('selected'));
      btn.classList.add('selected');
      onChange(opt.value);
    });
    el.appendChild(btn);
  });

  return el;
}

// ── Plant type search ─────────────────────────────────────────────────────────

/**
 * Creates a searchable plant type picker.
 * @param {object} basePlants - plants.json map
 * @param {Function} onSelect - (plantId, basePlant) => void
 */
export function createPlantTypePicker(basePlants, onSelect) {
  const wrapper = document.createElement('div');
  wrapper.className = 'stack stack-sm';

  const searchInput = document.createElement('input');
  searchInput.type = 'search';
  searchInput.className = 'input-field';
  searchInput.placeholder = 'Search plants…';
  searchInput.autocomplete = 'off';
  searchInput.autocapitalize = 'off';

  const list = document.createElement('div');
  list.className = 'stack stack-sm';
  list.style.maxHeight = '280px';
  list.style.overflowY = 'auto';
  list.style.webkitOverflowScrolling = 'touch';

  const allPlants = Object.values(basePlants).sort((a, b) => a.name.localeCompare(b.name));

  function renderList(filter = '') {
    list.innerHTML = '';
    const filtered = filter
      ? allPlants.filter(p => p.name.toLowerCase().includes(filter.toLowerCase()))
      : allPlants;

    if (filtered.length === 0) {
      list.innerHTML = `<p style="font-size:var(--text-sm);color:var(--color-text-muted);padding:var(--space-3)">No plants found</p>`;
      return;
    }

    filtered.forEach(plant => {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'plant-card';
      item.innerHTML = `
        <div class="plant-emoji">${plant.emoji}</div>
        <div class="plant-info">
          <div class="plant-card-name">${plant.name}</div>
          <div class="plant-card-meta">${capitalize(plant.category)}</div>
        </div>
        <svg class="plant-card-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg>
      `;
      item.addEventListener('click', () => onSelect(plant.id, plant));
      list.appendChild(item);
    });
  }

  renderList();
  searchInput.addEventListener('input', e => renderList(e.target.value));

  wrapper.appendChild(searchInput);
  wrapper.appendChild(list);
  return wrapper;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

export function capitalize(str) {
  return str ? str[0].toUpperCase() + str.slice(1) : '';
}

export function formatDate(isoDate) {
  const d = new Date(isoDate);
  return d.toLocaleDateString('en-US', { month: 'long', day: 'numeric' });
}

export function taskTypeLabel(type) {
  return { water: 'Watering', fertilize: 'Fertilizing', prune: 'Pruning' }[type] || type;
}

export function taskTypeEmoji(type) {
  return { water: '💧', fertilize: '🌱', prune: '✂️' }[type] || '🌿';
}

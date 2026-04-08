// ── plants.js ──────────────────────────────────────────────────────────────────
// Plant management view: list of user plants, add/remove, per-plant detail
// with override editor for custom care instructions.
// ─────────────────────────────────────────────────────────────────────────────

import { navigate, AppState } from '../main.js';
import {
  getPlants, addPlant, removePlant,
  updatePlantOverrides, updatePlant,
  generateId, getSetup,
} from '../data/user-store.js';
import { resolveProfile, getOverrideEditorFields, getFieldLabel } from '../modules/profile-resolver.js';
import { getPlantHistory } from '../modules/history-tracker.js';
import {
  createBottomNav,
  createEmptyState,
  openSheet,
  confirmSheet,
  createSunlightSelector,
  createPlantTypePicker,
  showToast,
  capitalize,
  formatDate,
} from './components.js';

export function renderPlants(container, options = {}) {
  container.innerHTML = '';

  const page = document.createElement('div');
  page.className = 'page';

  // ── Header ────────────────────────────────────────────────────────────────
  const header = document.createElement('div');
  header.className = 'page-header';
  header.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between">
      <div>
        <h1>My Plants</h1>
        <p class="page-subtitle" id="plant-count-label">Loading…</p>
      </div>
      <button id="btn-add-plant" class="btn btn-primary btn-sm" style="width:auto;padding:0 var(--space-5)">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
        Add
      </button>
    </div>
  `;

  // ── Content ───────────────────────────────────────────────────────────────
  const content = document.createElement('div');
  content.className = 'page-content';
  content.id = 'plants-content';

  page.appendChild(header);
  page.appendChild(content);
  page.appendChild(createBottomNav('plants', route => navigate(route)));
  container.appendChild(page);

  // Bind add button
  header.querySelector('#btn-add-plant').addEventListener('click', () => {
    openAddPlantSheet(() => renderPlantList(content, header));
  });

  renderPlantList(content, header);

  // Auto-open add sheet if directed from setup
  if (options.openAdd) {
    openAddPlantSheet(() => renderPlantList(content, header));
  }
}

// ── Plant list ────────────────────────────────────────────────────────────────

function renderPlantList(content, header) {
  content.innerHTML = '';
  const plants = getPlants();
  const basePlants = AppState.basePlants || {};

  // Update subtitle
  const countLabel = header.querySelector('#plant-count-label');
  if (countLabel) {
    countLabel.textContent = plants.length === 0
      ? 'No plants yet'
      : `${plants.length} plant${plants.length !== 1 ? 's' : ''} in your garden`;
  }

  if (plants.length === 0) {
    content.appendChild(createEmptyState(
      '🌱',
      'Your garden is empty',
      'Add your first plant to start getting personalized care reminders.',
      {
        label: 'Add a plant',
        onClick: () => openAddPlantSheet(() => renderPlantList(content, header)),
      }
    ));
    return;
  }

  // Zone info pill
  const setup = getSetup();
  if (setup?.zoneName) {
    const zonePill = document.createElement('div');
    zonePill.style.cssText = 'margin-bottom:var(--space-5)';
    zonePill.innerHTML = `
      <div class="zone-pill">
        <span>🗺️</span>
        <span>${setup.zoneName} — ${setup.zipCode}</span>
      </div>
    `;
    content.appendChild(zonePill);
  }

  const list = document.createElement('div');
  list.className = 'stack stack-sm';

  plants.forEach(userPlant => {
    const base = basePlants[userPlant.type];
    if (!base) return;
    const resolved = resolveProfile(base, userPlant);
    list.appendChild(createPlantCard(resolved, userPlant, base, () => renderPlantList(content, header)));
  });

  content.appendChild(list);

  // Footer
  const footer = document.createElement('p');
  footer.className = 'app-footer';
  footer.textContent = 'Organically hand-grown at Untrace LLC';
  footer.style.marginTop = 'var(--space-8)';
  content.appendChild(footer);
}

// ── Plant card ────────────────────────────────────────────────────────────────

function createPlantCard(resolved, userPlant, base, onRefresh) {
  const hasOverrides = resolved.overrideKeys.length > 0;

  const el = document.createElement('div');
  el.className = 'plant-card';

  el.innerHTML = `
    <div class="plant-emoji">${resolved.emoji}</div>
    <div class="plant-info">
      <div class="plant-card-name">${resolved.nickname}</div>
      <div class="plant-card-meta">
        ${capitalize(resolved.sunlight)} sun · ${capitalize(resolved.category)}
        ${hasOverrides ? ' · <span style="color:var(--color-accent);font-weight:var(--weight-medium)">Customized</span>' : ''}
      </div>
    </div>
    <svg class="plant-card-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18l6-6-6-6"/></svg>
  `;

  el.addEventListener('click', () => {
    openPlantDetailSheet(resolved, userPlant, base, onRefresh);
  });

  return el;
}

// ── Plant detail sheet ────────────────────────────────────────────────────────

function openPlantDetailSheet(resolved, userPlant, base, onRefresh) {
  const content = document.createElement('div');
  content.className = 'stack stack-md';

  // Header info
  const info = document.createElement('div');
  info.innerHTML = `
    <div style="display:flex;align-items:center;gap:var(--space-4);margin-bottom:var(--space-5)">
      <div style="font-size:3rem;width:64px;height:64px;display:flex;align-items:center;justify-content:center;background:var(--color-primary-muted);border-radius:var(--radius-lg)">${resolved.emoji}</div>
      <div>
        <h3 style="font-family:var(--font-display);font-size:var(--text-xl)">${resolved.nickname}</h3>
        <p style="font-size:var(--text-sm);color:var(--color-text-muted)">${resolved.baseName} · ${capitalize(resolved.category)}</p>
        <p style="font-size:var(--text-sm);color:var(--color-text-muted)">${capitalize(resolved.sunlight)} sun</p>
      </div>
    </div>
    <p style="font-size:var(--text-sm);color:var(--color-text-secondary);line-height:var(--leading-relaxed)">${resolved.description}</p>
  `;
  content.appendChild(info);

  // ── Care summary ──────────────────────────────────────────────────────────
  const careSummary = document.createElement('div');
  careSummary.innerHTML = `
    <p class="section-label" style="margin-bottom:var(--space-3)">Care profile</p>
    <div class="card-flat stack stack-sm">
      <div class="override-row">
        <span class="override-label">💧 Watering</span>
        <span class="override-value">
          Every ${resolved.wateringFrequencyDays}d
          ${resolved.overrideKeys.includes('wateringFrequencyDays') ? '<span class="badge badge-custom" style="margin-left:4px">custom</span>' : ''}
        </span>
      </div>
      <div class="override-row">
        <span class="override-label">🌧️ Skip after rain</span>
        <span class="override-value">
          ≥${resolved.rainfallSkipThresholdMM}mm
          ${resolved.overrideKeys.includes('rainfallSkipThresholdMM') ? '<span class="badge badge-custom" style="margin-left:4px">custom</span>' : ''}
        </span>
      </div>
      <div class="override-row">
        <span class="override-label">🌡️ Heat threshold</span>
        <span class="override-value">
          ${resolved.heatThresholdF}°F
          ${resolved.overrideKeys.includes('heatThresholdF') ? '<span class="badge badge-custom" style="margin-left:4px">custom</span>' : ''}
        </span>
      </div>
      <div class="override-row">
        <span class="override-label">🌱 Fertilizing</span>
        <span class="override-value">${fertilizerLabel(resolved.fertilizerSchedule)}</span>
      </div>
      ${resolved.pruningWindows.length > 0 ? `
      <div class="override-row">
        <span class="override-label">✂️ Pruning</span>
        <span class="override-value" style="font-size:var(--text-sm);text-align:right">${resolved.pruningWindows.map(w => w.label).join(', ')}</span>
      </div>` : ''}
      ${resolved.wateringNotes ? `
      <div class="override-row" style="flex-direction:column;align-items:flex-start;gap:var(--space-1)">
        <span class="override-label">📝 Watering notes</span>
        <span style="font-size:var(--text-sm);color:var(--color-text-secondary)">${resolved.wateringNotes}</span>
      </div>` : ''}
      ${resolved.customNotes ? `
      <div class="override-row" style="flex-direction:column;align-items:flex-start;gap:var(--space-1)">
        <span class="override-label" style="color:var(--color-accent)">📝 Custom notes</span>
        <span style="font-size:var(--text-sm);color:var(--color-text-secondary)">${resolved.customNotes}</span>
      </div>` : ''}
    </div>
  `;
  content.appendChild(careSummary);

  // ── History ───────────────────────────────────────────────────────────────
  const history = getPlantHistory(userPlant.id).slice(-5).reverse();
  if (history.length > 0) {
    const histSection = document.createElement('div');
    histSection.innerHTML = `<p class="section-label" style="margin-bottom:var(--space-3)">Recent history</p>`;
    const histList = document.createElement('div');
    histList.className = 'card-flat stack stack-sm';
    history.forEach(record => {
      const row = document.createElement('div');
      row.className = 'override-row';
      const typeEmoji = { water: '💧', fertilize: '🌱', prune: '✂️' }[record.type] || '🌿';
      const typeLabel = { water: 'Watered', fertilize: 'Fertilized', prune: 'Pruned' }[record.type] || record.type;
      row.innerHTML = `
        <span class="override-label">${typeEmoji} ${typeLabel}</span>
        <span class="override-value" style="font-size:var(--text-sm)">${formatDate(record.completedAt)}</span>
      `;
      histList.appendChild(row);
    });
    histSection.appendChild(histList);
    content.appendChild(histSection);
  }

  // ── Actions ───────────────────────────────────────────────────────────────
  const actions = document.createElement('div');
  actions.className = 'stack stack-sm';

  const editBtn = document.createElement('button');
  editBtn.className = 'btn btn-secondary';
  editBtn.innerHTML = '✏️ &nbsp;Edit care instructions';
  editBtn.addEventListener('click', () => {
    sheetHandle.close();
    openOverrideEditor(resolved, userPlant, base, onRefresh);
  });

  const editNicknameBtn = document.createElement('button');
  editNicknameBtn.className = 'btn btn-secondary';
  editNicknameBtn.innerHTML = '🏷️ &nbsp;Edit nickname & sunlight';
  editNicknameBtn.addEventListener('click', () => {
    sheetHandle.close();
    openEditNicknameSheet(resolved, userPlant, onRefresh);
  });

  const removeBtn = document.createElement('button');
  removeBtn.className = 'btn btn-danger';
  removeBtn.innerHTML = '🗑️ &nbsp;Remove from garden';
  removeBtn.addEventListener('click', async () => {
    sheetHandle.close();
    const confirmed = await confirmSheet(
      `Remove ${resolved.nickname}?`,
      'This will remove the plant and all its history. This cannot be undone.',
      'Remove plant',
      true
    );
    if (confirmed) {
      removePlant(userPlant.id);
      showToast(`${resolved.nickname} removed`);
      onRefresh();
    }
  });

  actions.appendChild(editBtn);
  actions.appendChild(editNicknameBtn);
  actions.appendChild(removeBtn);
  content.appendChild(actions);

  const sheetHandle = openSheet(resolved.nickname, content);
}

// ── Override editor ───────────────────────────────────────────────────────────

function openOverrideEditor(resolved, userPlant, base, onRefresh) {
  const fields = getOverrideEditorFields(base, userPlant);
  const pendingChanges = {};

  const content = document.createElement('div');
  content.className = 'stack stack-md';

  const intro = document.createElement('p');
  intro.style.cssText = 'font-size:var(--text-sm);color:var(--color-text-secondary);line-height:var(--leading-relaxed)';
  intro.textContent = `Customize care for ${resolved.nickname}. Changes override the defaults; reset any field to go back to the standard care profile.`;
  content.appendChild(intro);

  // Numeric fields
  const numericFields = [
    { key: 'wateringFrequencyDays', label: '💧 Watering frequency', unit: 'days', inputmode: 'numeric' },
    { key: 'rainfallSkipThresholdMM', label: '🌧️ Skip after rain (mm)', unit: 'mm', inputmode: 'decimal' },
    { key: 'heatThresholdF', label: '🌡️ Heat threshold (°F)', unit: '°F', inputmode: 'numeric' },
    { key: 'heatFrequencyDays', label: '🔥 Watering freq. on hot days', unit: 'days', inputmode: 'numeric' },
  ];

  numericFields.forEach(f => {
    const fieldData = fields.find(x => x.key === f.key);
    if (!fieldData) return;

    const group = document.createElement('div');
    group.className = 'input-group';
    group.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:var(--space-2)">
        <label class="input-label" for="override-${f.key}">${f.label}</label>
        ${fieldData.isOverridden
          ? `<button class="badge badge-custom" id="reset-${f.key}" style="cursor:pointer;border:none">custom — reset</button>`
          : ''}
      </div>
    `;

    const input = document.createElement('input');
    input.type = 'text';
    input.inputMode = f.inputmode;
    input.id = `override-${f.key}`;
    input.className = 'input-field';
    input.value = fieldData.currentValue ?? '';
    input.placeholder = `Default: ${fieldData.defaultValue ?? '—'} ${f.unit}`;

    input.addEventListener('input', () => {
      const val = parseFloat(input.value);
      if (!isNaN(val)) pendingChanges[f.key] = val;
    });

    group.appendChild(input);

    // Reset button
    const resetBtn = group.querySelector(`#reset-${f.key}`);
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        pendingChanges[f.key] = null; // null = "remove override"
        input.value = fieldData.defaultValue ?? '';
        resetBtn.remove();
        showToast('Reset to default');
      });
    }

    content.appendChild(group);
  });

  // Heat timing recommendation (text field)
  const timingFieldData = fields.find(x => x.key === 'heatTimingRecommendation');
  if (timingFieldData) {
    const group = document.createElement('div');
    group.className = 'input-group';
    group.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:var(--space-2)">
        <label class="input-label" for="override-heatTiming">⏰ Watering time on hot days</label>
        ${timingFieldData.isOverridden ? `<button class="badge badge-custom" id="reset-heatTiming" style="cursor:pointer;border:none">custom — reset</button>` : ''}
      </div>
    `;
    const input = document.createElement('input');
    input.type = 'text';
    input.id = 'override-heatTiming';
    input.className = 'input-field';
    input.value = timingFieldData.currentValue ?? '';
    input.placeholder = `Default: ${timingFieldData.defaultValue ?? 'early morning'}`;
    input.autocapitalize = 'none';

    input.addEventListener('input', () => {
      pendingChanges.heatTimingRecommendation = input.value.trim() || null;
    });

    group.appendChild(input);
    const resetBtn = group.querySelector('#reset-heatTiming');
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        pendingChanges.heatTimingRecommendation = null;
        input.value = timingFieldData.defaultValue ?? '';
        resetBtn.remove();
      });
    }
    content.appendChild(group);
  }

  // Custom notes (textarea)
  const notesGroup = document.createElement('div');
  notesGroup.className = 'input-group';
  notesGroup.innerHTML = `<label class="input-label" for="override-custom-notes">📝 Custom care notes</label>`;
  const notesInput = document.createElement('textarea');
  notesInput.id = 'override-custom-notes';
  notesInput.className = 'textarea-field';
  notesInput.placeholder = 'Any personal notes about this plant…';
  notesInput.value = userPlant.overrides?.customNotes || '';
  notesInput.addEventListener('input', () => {
    pendingChanges.customNotes = notesInput.value.trim() || null;
  });
  notesGroup.appendChild(notesInput);
  content.appendChild(notesGroup);

  // Save button
  const saveBtn = document.createElement('button');
  saveBtn.className = 'btn btn-primary';
  saveBtn.textContent = 'Save changes';
  saveBtn.addEventListener('click', () => {
    // Apply pending changes: null values clear the override, others set it
    const newOverrides = { ...(userPlant.overrides || {}) };
    for (const [key, val] of Object.entries(pendingChanges)) {
      if (val === null) {
        delete newOverrides[key];
      } else {
        newOverrides[key] = val;
      }
    }
    updatePlantOverrides(userPlant.id, newOverrides);
    sheetHandle.close();
    showToast('Care instructions saved 🌿', 'success');
    onRefresh();
  });
  content.appendChild(saveBtn);

  const sheetHandle = openSheet(`Care instructions — ${resolved.nickname}`, content);
}

// ── Edit nickname/sunlight sheet ──────────────────────────────────────────────

function openEditNicknameSheet(resolved, userPlant, onRefresh) {
  const content = document.createElement('div');
  content.className = 'stack stack-md';

  const nicknameGroup = document.createElement('div');
  nicknameGroup.className = 'input-group';
  nicknameGroup.innerHTML = `<label class="input-label" for="edit-nickname">Nickname</label>`;
  const nicknameInput = document.createElement('input');
  nicknameInput.type = 'text';
  nicknameInput.id = 'edit-nickname';
  nicknameInput.className = 'input-field';
  nicknameInput.value = userPlant.nickname || resolved.baseName;
  nicknameInput.autocapitalize = 'words';
  nicknameGroup.appendChild(nicknameInput);
  content.appendChild(nicknameGroup);

  const sunlightGroup = document.createElement('div');
  sunlightGroup.className = 'input-group';
  sunlightGroup.innerHTML = `<label class="input-label">Daily sunlight received</label>`;
  let currentSunlight = userPlant.sunlight;
  sunlightGroup.appendChild(
    createSunlightSelector(currentSunlight, v => { currentSunlight = v; })
  );
  content.appendChild(sunlightGroup);

  const saveBtn = document.createElement('button');
  saveBtn.className = 'btn btn-primary';
  saveBtn.textContent = 'Save';
  saveBtn.addEventListener('click', () => {
    const nickname = nicknameInput.value.trim() || resolved.baseName;
    updatePlant(userPlant.id, { nickname, sunlight: currentSunlight });
    sheetHandle.close();
    showToast('Updated 🌿', 'success');
    onRefresh();
  });
  content.appendChild(saveBtn);

  const sheetHandle = openSheet('Edit plant', content);
}

// ── Add plant sheet ───────────────────────────────────────────────────────────

function openAddPlantSheet(onRefresh) {
  const basePlants = AppState.basePlants || {};
  let selectedPlantType = null;
  let selectedPlantBase = null;
  let selectedSunlight = null;

  const content = document.createElement('div');
  content.className = 'stack stack-md';

  const pickSection = document.createElement('div');
  pickSection.className = 'stack stack-sm';
  pickSection.innerHTML = `<p class="input-label">Plant type</p>`;

  const picker = createPlantTypePicker(basePlants, (id, base) => {
    selectedPlantType = id;
    selectedPlantBase = base;
    detailSection.style.display = 'block';
    nicknameInput.placeholder = base.name;
    sunlightWrapper.innerHTML = '';
    sunlightWrapper.appendChild(
      createSunlightSelector(base.defaultSunlight, v => { selectedSunlight = v; })
    );
    selectedSunlight = base.defaultSunlight;
  });
  pickSection.appendChild(picker);

  const detailSection = document.createElement('div');
  detailSection.className = 'stack stack-md';
  detailSection.style.display = 'none';

  const nicknameGroup = document.createElement('div');
  nicknameGroup.className = 'input-group';
  nicknameGroup.innerHTML = `<label class="input-label">Nickname (optional)</label>`;
  const nicknameInput = document.createElement('input');
  nicknameInput.type = 'text';
  nicknameInput.className = 'input-field';
  nicknameInput.placeholder = 'e.g. "Front yard lilac"';
  nicknameInput.autocapitalize = 'words';
  nicknameGroup.appendChild(nicknameInput);

  const sunlightGroup = document.createElement('div');
  sunlightGroup.className = 'input-group';
  sunlightGroup.innerHTML = `<label class="input-label">Daily sunlight received</label>`;
  const sunlightWrapper = document.createElement('div');
  sunlightGroup.appendChild(sunlightWrapper);

  const addBtn = document.createElement('button');
  addBtn.className = 'btn btn-primary';
  addBtn.textContent = 'Add to my garden';
  addBtn.addEventListener('click', () => {
    if (!selectedPlantType) return;
    const nickname = nicknameInput.value.trim() || selectedPlantBase.name;
    const sunlight = selectedSunlight || selectedPlantBase.defaultSunlight;

    addPlant({
      id: generateId(),
      type: selectedPlantType,
      nickname,
      sunlight,
      addedAt: new Date().toISOString(),
      overrides: {},
    });

    sheetHandle.close();
    showToast(`${nickname} added to your garden 🌿`, 'success');
    onRefresh();
  });

  detailSection.appendChild(nicknameGroup);
  detailSection.appendChild(sunlightGroup);
  detailSection.appendChild(addBtn);

  content.appendChild(pickSection);
  content.appendChild(detailSection);

  const sheetHandle = openSheet('Add a plant', content);
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function fertilizerLabel(schedule) {
  return {
    'spring-only': 'Once in spring',
    'spring-fall': 'Spring & fall',
    'monthly-growing-season': 'Monthly (growing season)',
    'none': 'Not needed',
  }[schedule] || schedule || '—';
}

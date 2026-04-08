// ── setup.js ───────────────────────────────────────────────────────────────────
// One-time onboarding flow: zip code → zone lookup → add first plants.
// Three steps: (1) Welcome, (2) Zip + Zone, (3) Add plants.
// ─────────────────────────────────────────────────────────────────────────────

import { saveSetup, generateId, addPlant, getPlants } from '../data/user-store.js';
import { zipToLatLon, zipToHardinessZone } from '../modules/weather-engine.js';
import { navigate } from '../main.js';
import {
  createSunlightSelector,
  createPlantTypePicker,
  showToast,
} from './components.js';

let _basePlants = null;
let _setupState = {
  zip: '',
  zone: null,
  zoneName: null,
  lat: null,
  lon: null,
  pendingPlants: [], // plants added during setup before saving
};

export function renderSetup(container) {
  container.innerHTML = '';

  // Load base plants from app state
  import('../main.js').then(m => {
    _basePlants = m.AppState.basePlants;
  });

  const page = document.createElement('div');
  page.className = 'setup-page';

  page.innerHTML = `
    <div class="setup-header">
      <div class="setup-logo">
        <svg class="setup-logo-mark" viewBox="0 0 40 40" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
          <circle cx="20" cy="20" r="20" fill="#4A7C59"/>
          <path d="M20 30 C20 30 13 24 13 18 C13 13.582 16.134 10 20 10 C23.866 10 27 13.582 27 18 C27 24 20 30 20 30Z" fill="#F5F0E8" opacity="0.9"/>
          <path d="M20 30 L20 16" stroke="#4A7C59" stroke-width="1.5" stroke-linecap="round"/>
          <path d="M20 23 C20 23 17 20 15 21" stroke="#4A7C59" stroke-width="1.5" stroke-linecap="round"/>
          <path d="M20 19 C20 19 22.5 16 25 17" stroke="#4A7C59" stroke-width="1.5" stroke-linecap="round"/>
        </svg>
        <span class="setup-logo-text">Gnome</span>
      </div>
    </div>

    <div id="step-welcome" class="setup-step active">
      <p class="setup-step-label">Welcome</p>
      <h2>Your personal garden companion</h2>
      <p>Gnome tracks your plants, watches the weather, and tells you exactly what to do each day — no guesswork needed.</p>
      <div class="stack stack-md" style="margin-bottom: var(--space-8)">
        <div class="card-flat" style="display:flex;gap:var(--space-3);align-items:flex-start">
          <span style="font-size:1.5rem">🌤️</span>
          <div>
            <div style="font-weight:var(--weight-medium);margin-bottom:var(--space-1)">Weather-aware reminders</div>
            <div style="font-size:var(--text-sm);color:var(--color-text-secondary);line-height:var(--leading-normal)">Skips watering after rain, adjusts for heat waves.</div>
          </div>
        </div>
        <div class="card-flat" style="display:flex;gap:var(--space-3);align-items:flex-start">
          <span style="font-size:1.5rem">🗓️</span>
          <div>
            <div style="font-weight:var(--weight-medium);margin-bottom:var(--space-1)">Seasonal care schedules</div>
            <div style="font-size:var(--text-sm);color:var(--color-text-secondary);line-height:var(--leading-normal)">Fertilizing and pruning reminders, automatically timed.</div>
          </div>
        </div>
        <div class="card-flat" style="display:flex;gap:var(--space-3);align-items:flex-start">
          <span style="font-size:1.5rem">📍</span>
          <div>
            <div style="font-weight:var(--weight-medium);margin-bottom:var(--space-1)">USDA zone–matched care</div>
            <div style="font-size:var(--text-sm);color:var(--color-text-secondary);line-height:var(--leading-normal)">Care profiles tuned for your hardiness zone.</div>
          </div>
        </div>
      </div>
      <div class="setup-actions">
        <button id="btn-start" class="btn btn-primary">Get started</button>
        <p style="text-align:center;margin-top:var(--space-4);font-size:var(--text-xs);color:var(--color-text-muted)">Organically hand-grown at Untrace LLC</p>
      </div>
    </div>

    <div id="step-location" class="setup-step">
      <p class="setup-step-label">Step 1 of 2</p>
      <h2>Where is your garden?</h2>
      <p>Enter your ZIP code so we can look up your USDA hardiness zone and local weather.</p>
      <div class="input-group">
        <label class="input-label" for="zip-input">US ZIP code</label>
        <input
          id="zip-input"
          class="input-field"
          type="tel"
          inputmode="numeric"
          maxlength="5"
          placeholder="e.g. 90210"
          autocomplete="postal-code"
        />
        <span class="input-hint">We use this to look up your USDA zone and local weather.</span>
        <span id="zip-error" class="input-error" style="display:none"></span>
      </div>
      <div id="zone-result" style="display:none;margin-top:var(--space-5)">
        <div class="card-tinted" style="display:flex;align-items:center;gap:var(--space-3)">
          <span style="font-size:1.5rem">🗺️</span>
          <div>
            <div style="font-size:var(--text-sm);color:var(--color-text-secondary)">Your hardiness zone</div>
            <div id="zone-display" style="font-weight:var(--weight-semibold);font-size:var(--text-lg);color:var(--color-primary)"></div>
            <div id="location-display" style="font-size:var(--text-sm);color:var(--color-text-muted);margin-top:2px"></div>
          </div>
        </div>
      </div>
      <div class="setup-actions">
        <button id="btn-lookup-zone" class="btn btn-primary">Look up my zone</button>
      </div>
    </div>

    <div id="step-plants" class="setup-step">
      <p class="setup-step-label">Step 2 of 2</p>
      <h2>Add your plants</h2>
      <p>Add one or more plants to get started. You can add or remove plants anytime.</p>
      <div id="added-plants-list" class="stack stack-sm" style="margin-bottom:var(--space-4)"></div>
      <button id="btn-add-plant" class="btn btn-secondary">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
        Add a plant
      </button>
      <div class="setup-actions">
        <button id="btn-finish" class="btn btn-primary" disabled>Start growing 🌿</button>
        <button id="btn-skip-plants" class="btn btn-ghost" style="margin-top:var(--space-2)">Skip for now</button>
      </div>
    </div>
  `;

  container.appendChild(page);
  bindSetupEvents(page);
}

// ── Event binding ─────────────────────────────────────────────────────────────

function bindSetupEvents(page) {
  // Step 1: Welcome → Location
  page.querySelector('#btn-start').addEventListener('click', () => {
    goToStep('location');
  });

  // Step 2: Zip lookup
  const zipInput = page.querySelector('#zip-input');
  const btnLookup = page.querySelector('#btn-lookup-zone');

  zipInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') btnLookup.click();
  });

  zipInput.addEventListener('input', () => {
    page.querySelector('#zip-error').style.display = 'none';
    zipInput.classList.remove('error');
  });

  btnLookup.addEventListener('click', async () => {
    const zip = zipInput.value.trim();
    if (!/^\d{5}$/.test(zip)) {
      showZipError(page, 'Please enter a valid 5-digit ZIP code.');
      return;
    }

    btnLookup.disabled = true;
    btnLookup.textContent = 'Looking up…';

    try {
      const [geoResult, zoneResult] = await Promise.all([
        zipToLatLon(zip),
        zipToHardinessZone(zip),
      ]);

      _setupState.zip = zip;
      _setupState.zone = zoneResult.zone;
      _setupState.zoneName = zoneResult.zoneName;
      _setupState.lat = geoResult.lat;
      _setupState.lon = geoResult.lon;

      // Show zone result
      const zoneResult_el = page.querySelector('#zone-result');
      zoneResult_el.style.display = 'block';
      page.querySelector('#zone-display').textContent = zoneResult.zoneName;
      page.querySelector('#location-display').textContent =
        `${geoResult.city}, ${geoResult.state}`;

      // Change button to "Continue"
      btnLookup.textContent = 'Continue →';
      btnLookup.disabled = false;
      btnLookup.onclick = () => goToStep('plants');
    } catch (err) {
      showZipError(page, 'Couldn\'t find that ZIP code. Please check and try again.');
      btnLookup.disabled = false;
      btnLookup.textContent = 'Look up my zone';
    }
  });

  // Step 3: Add plants
  page.querySelector('#btn-add-plant').addEventListener('click', () => {
    openAddPlantSheet(page);
  });

  page.querySelector('#btn-finish').addEventListener('click', () => {
    finishSetup();
  });

  page.querySelector('#btn-skip-plants').addEventListener('click', () => {
    finishSetup();
  });
}

function goToStep(stepId) {
  document.querySelectorAll('.setup-step').forEach(s => s.classList.remove('active'));
  document.getElementById(`step-${stepId}`)?.classList.add('active');
}

function showZipError(page, message) {
  const errEl = page.querySelector('#zip-error');
  const input = page.querySelector('#zip-input');
  errEl.textContent = message;
  errEl.style.display = 'block';
  input.classList.add('error');
}

// ── Add plant sheet ───────────────────────────────────────────────────────────

function openAddPlantSheet(page) {
  import('./components.js').then(({ openSheet, createSunlightSelector, createPlantTypePicker, showToast }) => {
    let selectedPlantType = null;
    let selectedPlantBase = null;
    let selectedSunlight = null;

    const content = document.createElement('div');
    content.className = 'stack stack-md';

    // Step A: pick plant type
    const pickSection = document.createElement('div');
    pickSection.className = 'stack stack-sm';
    pickSection.innerHTML = `<p class="input-label">Plant type</p>`;

    const picker = createPlantTypePicker(_basePlants || {}, (id, base) => {
      selectedPlantType = id;
      selectedPlantBase = base;
      // Show nickname + sunlight section
      detailSection.style.display = 'block';
      nicknameInput.placeholder = base.name;
      sunlightWrapper.innerHTML = '';
      sunlightWrapper.appendChild(
        createSunlightSelector(base.defaultSunlight, v => { selectedSunlight = v; })
      );
      selectedSunlight = base.defaultSunlight;
    });

    pickSection.appendChild(picker);

    // Step B: nickname + sunlight
    const detailSection = document.createElement('div');
    detailSection.className = 'stack stack-md';
    detailSection.style.display = 'none';

    const nicknameInput = document.createElement('input');
    nicknameInput.type = 'text';
    nicknameInput.className = 'input-field';
    nicknameInput.placeholder = 'Nickname (optional)';
    nicknameInput.autocapitalize = 'words';

    const nicknameGroup = document.createElement('div');
    nicknameGroup.className = 'input-group';
    nicknameGroup.innerHTML = `<label class="input-label">Nickname (optional)</label>`;
    nicknameGroup.appendChild(nicknameInput);
    nicknameGroup.insertAdjacentHTML('beforeend', `<span class="input-hint">e.g. "Front yard lilac"</span>`);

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

      const newPlant = {
        id: generateId(),
        type: selectedPlantType,
        nickname,
        sunlight,
        addedAt: new Date().toISOString(),
        overrides: {},
      };

      _setupState.pendingPlants.push(newPlant);
      updateAddedPlantsList(page);
      sheetHandle.close();
      showToast(`${nickname} added 🌿`, 'success');
    });

    detailSection.appendChild(nicknameGroup);
    detailSection.appendChild(sunlightGroup);
    detailSection.appendChild(addBtn);

    content.appendChild(pickSection);
    content.appendChild(detailSection);

    const sheetHandle = openSheet('Add a plant', content);
  });
}

function updateAddedPlantsList(page) {
  const list = page.querySelector('#added-plants-list');
  list.innerHTML = '';

  _setupState.pendingPlants.forEach((plant, idx) => {
    const base = _basePlants?.[plant.type];
    const card = document.createElement('div');
    card.style.cssText = 'display:flex;align-items:center;gap:var(--space-3);padding:var(--space-3) var(--space-4);background:var(--color-surface);border:1px solid var(--color-border-light);border-radius:var(--radius-md)';
    card.innerHTML = `
      <span style="font-size:1.5rem">${base?.emoji || '🌿'}</span>
      <div style="flex:1">
        <div style="font-weight:var(--weight-medium)">${plant.nickname}</div>
        <div style="font-size:var(--text-xs);color:var(--color-text-muted)">${capitalize(plant.sunlight)} sun · ${base?.name || plant.type}</div>
      </div>
      <button class="btn-remove" data-idx="${idx}" style="background:none;border:none;color:var(--color-text-muted);cursor:pointer;padding:var(--space-2);font-size:1rem" aria-label="Remove">×</button>
    `;
    list.appendChild(card);
  });

  list.querySelectorAll('.btn-remove').forEach(btn => {
    btn.addEventListener('click', () => {
      const idx = parseInt(btn.dataset.idx);
      _setupState.pendingPlants.splice(idx, 1);
      updateAddedPlantsList(page);
    });
  });

  const finishBtn = page.querySelector('#btn-finish');
  finishBtn.disabled = _setupState.pendingPlants.length === 0;

  if (_setupState.pendingPlants.length > 0) {
    finishBtn.textContent = `Start growing 🌿 (${_setupState.pendingPlants.length} plant${_setupState.pendingPlants.length !== 1 ? 's' : ''})`;
  } else {
    finishBtn.textContent = 'Start growing 🌿';
  }
}

// ── Finish setup ──────────────────────────────────────────────────────────────

function finishSetup() {
  saveSetup({
    zipCode: _setupState.zip,
    zone: _setupState.zone,
    zoneName: _setupState.zoneName,
    lat: _setupState.lat,
    lon: _setupState.lon,
  });

  _setupState.pendingPlants.forEach(plant => addPlant(plant));

  navigate('home');
}

function capitalize(str) {
  return str ? str[0].toUpperCase() + str.slice(1) : '';
}

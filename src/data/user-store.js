// ── user-store.js ──────────────────────────────────────────────────────────────
// Single source of truth for all user-specific persisted data.
// Wraps localStorage with typed getters/setters.
// All data is stored under a single key to make export/import easy in future.
// ─────────────────────────────────────────────────────────────────────────────

const STORE_KEY = 'gnome_v1';

function load() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function save(data) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(data));
  } catch (e) {
    console.error('[user-store] Failed to save:', e);
  }
}

function getDefault() {
  return {
    setup: {
      complete: false,
      zipCode: null,
      zone: null,         // e.g. "6b"
      zoneName: null,     // e.g. "Zone 6b"
      lat: null,
      lon: null,
    },
    plants: [],           // UserPlant[]
    lastNotifiedDate: null,
    notificationPermission: 'default', // 'default' | 'granted' | 'denied'
  };
}

// ── Public API ────────────────────────────────────────────────────────────────

export function getStore() {
  return load() || getDefault();
}

export function isSetupComplete() {
  const s = getStore();
  return s.setup?.complete === true;
}

// ── Setup ─────────────────────────────────────────────────────────────────────

export function saveSetup({ zipCode, zone, zoneName, lat, lon }) {
  const s = getStore();
  s.setup = { complete: true, zipCode, zone, zoneName, lat, lon };
  save(s);
}

export function getSetup() {
  return getStore().setup;
}

// ── Plants ────────────────────────────────────────────────────────────────────

/**
 * UserPlant shape:
 * {
 *   id: string,           // uuid
 *   type: string,         // key into plants.json
 *   nickname: string,     // user-supplied name (e.g. "Front yard lilac")
 *   sunlight: 'full' | 'partial' | 'shade',
 *   addedAt: string,      // ISO date
 *   overrides: {          // partial care profile fields — see profile-resolver
 *     wateringFrequencyDays?: number,
 *     rainfallSkipThresholdMM?: number,
 *     heatThresholdF?: number,
 *     heatFrequencyDays?: number,
 *     heatTimingRecommendation?: string,
 *     notes?: string,
 *   }
 * }
 */

export function getPlants() {
  return getStore().plants || [];
}

export function addPlant(plant) {
  const s = getStore();
  s.plants = [...(s.plants || []), plant];
  save(s);
}

export function updatePlant(id, changes) {
  const s = getStore();
  s.plants = s.plants.map(p => p.id === id ? { ...p, ...changes } : p);
  save(s);
}

export function updatePlantOverrides(id, overrides) {
  const s = getStore();
  s.plants = s.plants.map(p =>
    p.id === id
      ? { ...p, overrides: { ...(p.overrides || {}), ...overrides } }
      : p
  );
  save(s);
}

export function removePlant(id) {
  const s = getStore();
  s.plants = s.plants.filter(p => p.id !== id);
  save(s);
}

export function getPlantById(id) {
  return getStore().plants.find(p => p.id === id) || null;
}

// ── Notification state ────────────────────────────────────────────────────────

export function getLastNotifiedDate() {
  return getStore().lastNotifiedDate;
}

export function setLastNotifiedDate(dateStr) {
  const s = getStore();
  s.lastNotifiedDate = dateStr;
  save(s);
}

export function saveNotificationPermission(status) {
  const s = getStore();
  s.notificationPermission = status;
  save(s);
}

export function getNotificationPermission() {
  return getStore().notificationPermission || 'default';
}

// ── Utilities ─────────────────────────────────────────────────────────────────

export function generateId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

export function clearAllData() {
  localStorage.removeItem(STORE_KEY);
}

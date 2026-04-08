// ── history-tracker.js ─────────────────────────────────────────────────────────
// Records task completions and analyzes patterns for the reminder engine.
//
// Stored separately from user-store to keep the history ledger append-only
// and independent of user profile changes.
// ─────────────────────────────────────────────────────────────────────────────

const HISTORY_KEY = 'gnome_history_v1';
const MAX_ENTRIES = 2000; // ~5+ years of daily tasks for 20 plants

/**
 * CompletionRecord shape:
 * {
 *   id:          string,
 *   plantId:     string,
 *   type:        'water' | 'fertilize' | 'prune' | string,
 *   completedAt: string,  // ISO datetime
 *   skipped:     boolean, // true = user explicitly marked as skipped
 *   weatherSnapshot: {
 *     todayHighF:        number | null,
 *     last24hrRainMM:    number | null,
 *     forecast24hrRainMM:number | null,
 *   } | null,
 * }
 */

// ── Read / Write ──────────────────────────────────────────────────────────────

export function getAllHistory() {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveHistory(records) {
  try {
    // Keep only the most recent MAX_ENTRIES
    const trimmed = records.slice(-MAX_ENTRIES);
    localStorage.setItem(HISTORY_KEY, JSON.stringify(trimmed));
  } catch (e) {
    console.error('[history-tracker] Save failed:', e);
  }
}

// ── Record a completion ───────────────────────────────────────────────────────

/**
 * Mark a task as completed (or skipped).
 * @param {string} plantId
 * @param {string} type  - 'water' | 'fertilize' | 'prune'
 * @param {object} weatherSignals  - current weather snapshot (may be null)
 * @param {boolean} skipped  - true if user explicitly skipped
 * @returns {CompletionRecord} the saved record
 */
export function recordCompletion(plantId, type, weatherSignals = null, skipped = false) {
  const record = {
    id:          genId(),
    plantId,
    type,
    completedAt: new Date().toISOString(),
    skipped,
    weatherSnapshot: weatherSignals
      ? {
          todayHighF:         weatherSignals.todayHighF ?? null,
          last24hrRainMM:     weatherSignals.last24hrRainMM ?? null,
          forecast24hrRainMM: weatherSignals.forecast24hrRainMM ?? null,
        }
      : null,
  };

  const history = getAllHistory();
  history.push(record);
  saveHistory(history);
  return record;
}

/**
 * Remove a completion record (undo).
 */
export function removeCompletion(recordId) {
  const history = getAllHistory().filter(r => r.id !== recordId);
  saveHistory(history);
}

// ── Queries ───────────────────────────────────────────────────────────────────

/**
 * Returns all completion records for a given plant.
 */
export function getPlantHistory(plantId) {
  return getAllHistory().filter(r => r.plantId === plantId);
}

/**
 * Returns the most recent completion of a given type for a plant.
 */
export function getLastCompletion(plantId, type) {
  const records = getAllHistory()
    .filter(r => r.plantId === plantId && r.type === type && !r.skipped)
    .sort((a, b) => new Date(b.completedAt) - new Date(a.completedAt));
  return records[0] || null;
}

/**
 * Returns all completions for today (by date string).
 */
export function getTodayCompletions() {
  const today = new Date().toISOString().slice(0, 10);
  return getAllHistory().filter(r => r.completedAt.startsWith(today));
}

// ── Pattern analysis ──────────────────────────────────────────────────────────

/**
 * Analyzes recent history to produce warning flags for the reminder engine.
 * Returns an array of HistoryFlag objects.
 *
 * HistoryFlag shape:
 * {
 *   plantId: string,
 *   type: 'missed-watering-heat' | 'missed-watering-dry' | string,
 *   message: string,
 *   severity: 'warning' | 'info',
 * }
 */
export function analyzeHistory(plantIds, weatherSignals) {
  const flags = [];
  const history = getAllHistory();
  const today = new Date();

  for (const plantId of plantIds) {
    const plantHistory = history.filter(r => r.plantId === plantId);
    const wateringHistory = plantHistory.filter(r => r.type === 'water' && !r.skipped);

    // Flag: missed watering during a hot spell
    const recentMissedHeat = detectMissedWateringDuringHeat(wateringHistory, today);
    if (recentMissedHeat) {
      flags.push({
        plantId,
        type: 'missed-watering-heat',
        message: `Watering was skipped during hot weather (${recentMissedHeat.days}d ago, high of ${recentMissedHeat.tempF}°F)`,
        severity: 'warning',
      });
    }

    // Flag: missed watering during a dry spell (no recent rain recorded in snapshots)
    const recentMissedDry = detectMissedWateringDuringDrySpell(wateringHistory, today);
    if (recentMissedDry) {
      flags.push({
        plantId,
        type: 'missed-watering-dry',
        message: `Watering was skipped during a dry spell ${recentMissedDry.days} day(s) ago`,
        severity: 'warning',
      });
    }
  }

  return flags;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function detectMissedWateringDuringHeat(wateringHistory, today) {
  // Look at skipped completions (weather-skipped) in the past 3 days that had
  // a hot day snapshot — this means watering was auto-skipped, but maybe shouldn't have been.
  // Also look for gaps > 3 days during hot snapshots.
  const threeDaysAgo = new Date(today.getTime() - 3 * 24 * 60 * 60 * 1000);

  const hotSkips = wateringHistory
    .filter(r => {
      const d = new Date(r.completedAt);
      return d >= threeDaysAgo && r.weatherSnapshot?.todayHighF >= 88;
    });

  if (hotSkips.length === 0) return null;
  const latest = hotSkips.sort((a, b) => new Date(b.completedAt) - new Date(a.completedAt))[0];
  return {
    days: Math.round((today - new Date(latest.completedAt)) / 86400000),
    tempF: Math.round(latest.weatherSnapshot.todayHighF),
  };
}

function detectMissedWateringDuringDrySpell(wateringHistory, today) {
  // Check if there's been a gap of >5 days without watering, and recent
  // snapshots showed no rainfall.
  const fiveDaysAgo = new Date(today.getTime() - 5 * 24 * 60 * 60 * 1000);
  const recentWaterings = wateringHistory.filter(r => new Date(r.completedAt) >= fiveDaysAgo);

  if (recentWaterings.length > 0) return null; // watered recently, no issue

  // Look for old records to confirm there's a gap
  const lastWatering = wateringHistory
    .sort((a, b) => new Date(b.completedAt) - new Date(a.completedAt))[0];

  if (!lastWatering) return null;
  const daysSince = Math.round((today - new Date(lastWatering.completedAt)) / 86400000);
  if (daysSince < 5) return null;

  // Check if any snapshot in that period showed dry conditions
  const drySnashot = wateringHistory.find(r => {
    const snapshot = r.weatherSnapshot;
    return snapshot && (snapshot.last24hrRainMM ?? 0) < 5 && (snapshot.forecast24hrRainMM ?? 0) < 5;
  });

  if (!drySnashot) return null;
  return { days: daysSince };
}

function genId() {
  return `h-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

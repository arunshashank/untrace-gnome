// ── care-rules-engine.js ───────────────────────────────────────────────────────
// Computes care recommendations for a single resolved plant profile.
//
// Architecture:
//   Rules are registered functions. Each rule receives (resolvedProfile,
//   weatherSignals, context) and returns a Recommendation or null.
//   The engine runs all rules independently — rules don't know about each other.
//
//   Extensibility contract:
//   - To add a new recommendation type: call registerRule() with a new ruleId.
//   - To add a new weather signal: update the relevant rule to read the new key.
//   - Existing rules are never modified when new ones are added.
//   - The engine output is an array of Recommendation objects with a stable shape.
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Recommendation shape:
 * {
 *   plantId:       string,
 *   ruleId:        string,   // which rule produced this
 *   type:          'water' | 'fertilize' | 'prune' | string,
 *   priority:      'high' | 'normal' | 'low',
 *   title:         string,   // short action label
 *   detail:        string,   // longer explanation / tip
 *   timing:        string | null,  // e.g. "early morning (before 8am)"
 *   skipped:       boolean,  // true = task exists but should be skipped today
 *   skipReason:    string | null,
 *   weatherModified: boolean,
 *   weatherReason:   string | null,
 * }
 */

// ── Rule registry ─────────────────────────────────────────────────────────────

const _rules = new Map();

/**
 * Register a care rule.
 * @param {string} ruleId - Unique identifier
 * @param {Function} ruleFn - (resolvedProfile, weatherSignals, context) => Recommendation | null
 */
export function registerRule(ruleId, ruleFn) {
  if (_rules.has(ruleId)) {
    console.warn(`[care-rules-engine] Overwriting existing rule: ${ruleId}`);
  }
  _rules.set(ruleId, ruleFn);
}

/**
 * Run all registered rules for a single resolved plant profile.
 *
 * @param {object} resolvedProfile  - From profile-resolver.js
 * @param {object} weatherSignals   - From weather-engine.js
 * @param {object} context          - { today: Date, zone: string, completionHistory: object[] }
 * @returns {Recommendation[]}
 */
export function computeRecommendations(resolvedProfile, weatherSignals, context) {
  const recommendations = [];
  for (const [ruleId, ruleFn] of _rules) {
    try {
      const rec = ruleFn(resolvedProfile, weatherSignals, context);
      if (rec) {
        recommendations.push({ ...rec, plantId: resolvedProfile.id, ruleId });
      }
    } catch (err) {
      console.error(`[care-rules-engine] Rule "${ruleId}" threw:`, err);
    }
  }
  return recommendations;
}

// ── Built-in rules ────────────────────────────────────────────────────────────

// ── Rule: Watering ────────────────────────────────────────────────────────────
registerRule('watering', (profile, signals, context) => {
  const { today, completionHistory } = context;

  // Determine base watering frequency
  const baseFreqDays = profile.wateringFrequencyDays;
  if (!baseFreqDays) return null;

  // Check if watering is due today based on last completion
  const lastWatered = getLastCompletion(completionHistory, profile.id, 'water');
  const daysSinceWatered = lastWatered
    ? daysBetween(new Date(lastWatered.completedAt), today)
    : Infinity;

  // Determine effective frequency (may be overridden by heat)
  let effectiveFreqDays = baseFreqDays;
  let isHeatDay = false;
  let timing = null;
  let weatherModified = false;
  let weatherReason = null;

  if (signals.todayHighF !== null && signals.todayHighF >= profile.heatThresholdF) {
    isHeatDay = true;
    effectiveFreqDays = profile.heatFrequencyDays ?? Math.max(1, Math.floor(baseFreqDays / 2));
    timing = profile.heatTimingRecommendation || 'early morning';
    weatherModified = true;
    weatherReason = `High heat today (${Math.round(signals.todayHighF)}°F) — increased watering frequency`;
  }

  const isDue = daysSinceWatered >= effectiveFreqDays;
  if (!isDue) return null;

  // Check rainfall skip logic
  const totalRecentRainMM = (signals.last24hrRainMM ?? 0) + (signals.forecast24hrRainMM ?? 0);
  const threshold = profile.rainfallSkipThresholdMM;

  if (threshold != null && totalRecentRainMM >= threshold) {
    return {
      type: 'water',
      priority: 'low',
      title: 'Watering covered by rain',
      detail: buildRainSkipDetail(signals, threshold, profile),
      timing: null,
      skipped: true,
      skipReason: `${totalRecentRainMM.toFixed(1)}mm rain (recent + forecast) meets the ${threshold}mm threshold`,
      weatherModified: true,
      weatherReason: 'Rain forecast or recent rainfall covers watering needs',
    };
  }

  // Build recommendation
  const priority = isHeatDay ? 'high' : 'normal';
  const title = isHeatDay ? `Water now — heat day` : `Water ${profile.nickname}`;
  const detail = buildWateringDetail(profile, signals, isHeatDay);

  return {
    type: 'water',
    priority,
    title,
    detail,
    timing,
    skipped: false,
    skipReason: null,
    weatherModified,
    weatherReason,
  };
});

// ── Rule: Fertilizing ─────────────────────────────────────────────────────────
registerRule('fertilizing', (profile, signals, context) => {
  const { today } = context;
  const schedule = profile.fertilizerSchedule;
  const months = profile.fertilizerMonths;

  if (!schedule || schedule === 'none' || !months?.length) return null;

  const currentMonth = today.getMonth() + 1; // 1-indexed
  if (!months.includes(currentMonth)) return null;

  // Only remind once per month: check if already done this month
  const thisMonthKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
  if (context.completionHistory) {
    const alreadyFertilizedThisMonth = context.completionHistory.some(h =>
      h.plantId === profile.id &&
      h.type === 'fertilize' &&
      h.completedAt?.startsWith(thisMonthKey)
    );
    if (alreadyFertilizedThisMonth) return null;
  }

  const product = profile.fertilizerProduct || 'balanced fertilizer';

  return {
    type: 'fertilize',
    priority: 'normal',
    title: `Fertilize ${profile.nickname}`,
    detail: `${scheduleLabel(schedule)} fertilizing is due. Apply ${product}.`,
    timing: 'morning, after watering',
    skipped: false,
    skipReason: null,
    weatherModified: false,
    weatherReason: null,
  };
});

// ── Rule: Pruning ─────────────────────────────────────────────────────────────
registerRule('pruning', (profile, signals, context) => {
  const { today } = context;
  const windows = profile.pruningWindows;
  if (!windows?.length) return null;

  const currentMonth = today.getMonth() + 1;

  // Find the first pruning window that includes this month
  const window = windows.find(w => w.months?.includes(currentMonth));
  if (!window) return null;

  // Only remind once per pruning window: check if already pruned this month
  const thisMonthKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
  if (context.completionHistory) {
    const alreadyPrunedThisMonth = context.completionHistory.some(h =>
      h.plantId === profile.id &&
      h.type === 'prune' &&
      h.completedAt?.startsWith(thisMonthKey)
    );
    if (alreadyPrunedThisMonth) return null;
  }

  return {
    type: 'prune',
    priority: 'low',
    title: `Prune ${profile.nickname}`,
    detail: `${window.label}: ${window.notes}`,
    timing: 'morning, dry day preferred',
    skipped: false,
    skipReason: null,
    weatherModified: false,
    weatherReason: null,
  };
});

// ── Helpers ───────────────────────────────────────────────────────────────────

function getLastCompletion(history, plantId, type) {
  if (!history?.length) return null;
  const completions = history
    .filter(h => h.plantId === plantId && h.type === type)
    .sort((a, b) => new Date(b.completedAt) - new Date(a.completedAt));
  return completions[0] || null;
}

function daysBetween(dateA, dateB) {
  const msPerDay = 24 * 60 * 60 * 1000;
  const a = new Date(dateA); a.setHours(0, 0, 0, 0);
  const b = new Date(dateB); b.setHours(0, 0, 0, 0);
  return Math.floor((b - a) / msPerDay);
}

function buildWateringDetail(profile, signals, isHeatDay) {
  const parts = [];
  if (isHeatDay && signals.todayHighF !== null) {
    parts.push(`High of ${Math.round(signals.todayHighF)}°F today.`);
  }
  if (profile.wateringNotes) {
    parts.push(profile.wateringNotes);
  }
  if (profile.customNotes) {
    parts.push(profile.customNotes);
  }
  return parts.join(' ') || 'Water thoroughly at the base.';
}

function buildRainSkipDetail(signals, threshold, profile) {
  const parts = [];
  if (signals.last24hrRainMM > 0) {
    parts.push(`${signals.last24hrRainMM}mm fell in the last 24h.`);
  }
  if (signals.forecast24hrRainMM > 0) {
    parts.push(`${signals.forecast24hrRainMM}mm more forecast.`);
  }
  parts.push(`Threshold: ${threshold}mm.`);
  return parts.join(' ');
}

function scheduleLabel(schedule) {
  const labels = {
    'spring-only': 'Spring',
    'spring-fall': 'Spring/Fall',
    'monthly-growing-season': 'Monthly (growing season)',
  };
  return labels[schedule] || 'Scheduled';
}

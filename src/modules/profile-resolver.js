// ── profile-resolver.js ────────────────────────────────────────────────────────
// Merges a base plant profile (from plants.json) with a user plant's overrides
// to produce a single resolved profile consumed by the care-rules-engine.
//
// Design rules:
//   - Base profiles are never mutated.
//   - User overrides are field-level; unset fields fall back to the base value.
//   - The resolver is the ONLY place merge logic lives. Neither the UI nor the
//     rules engine need to know whether a value is a default or an override.
//   - resolvedProfile.overrideKeys lists which fields are currently overridden,
//     so the UI can show "customized" indicators and "reset to default" controls.
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Overrideable care fields and their paths in the base profile.
 * Adding a new overrideable field only requires adding it here.
 */
const OVERRIDE_FIELDS = {
  wateringFrequencyDays:       ['care', 'watering', 'frequencyDays'],
  rainfallSkipThresholdMM:     ['care', 'watering', 'rainfallSkipThresholdMM'],
  heatThresholdF:               ['care', 'watering', 'heatThresholdF'],
  heatFrequencyDays:            ['care', 'watering', 'heatFrequencyDays'],
  heatTimingRecommendation:     ['care', 'watering', 'heatTimingRecommendation'],
  wateringNotes:                ['care', 'watering', 'notes'],
  fertilizerSchedule:           ['care', 'fertilizing', 'schedule'],
  fertilizerProduct:            ['care', 'fertilizing', 'product'],
  customNotes:                  null, // no base path; purely user-defined
};

/**
 * Resolves a user plant + its base profile into a flat, ready-to-use profile.
 *
 * @param {object} basePlant   - Entry from plants.json
 * @param {object} userPlant   - Entry from user-store (has .overrides)
 * @returns {ResolvedProfile}
 */
export function resolveProfile(basePlant, userPlant) {
  const overrides = userPlant.overrides || {};
  const overrideKeys = Object.keys(overrides).filter(k => overrides[k] !== undefined && overrides[k] !== null);

  return {
    // Identity
    id:           userPlant.id,
    type:         userPlant.type,
    nickname:     userPlant.nickname || basePlant.name,
    baseName:     basePlant.name,
    emoji:        basePlant.emoji,
    category:     basePlant.category,
    description:  basePlant.description,
    compatibleZones: basePlant.compatibleZones,

    // Sunlight: user's observed condition wins over plant default
    sunlight: userPlant.sunlight || basePlant.defaultSunlight,

    // Resolved watering
    wateringFrequencyDays:    resolve('wateringFrequencyDays', overrides, basePlant),
    rainfallSkipThresholdMM:  resolve('rainfallSkipThresholdMM', overrides, basePlant),
    heatThresholdF:            resolve('heatThresholdF', overrides, basePlant),
    heatFrequencyDays:         resolve('heatFrequencyDays', overrides, basePlant),
    heatTimingRecommendation:  resolve('heatTimingRecommendation', overrides, basePlant),
    wateringNotes:             resolve('wateringNotes', overrides, basePlant),

    // Resolved fertilizing
    fertilizerSchedule: resolve('fertilizerSchedule', overrides, basePlant),
    fertilizerProduct:  resolve('fertilizerProduct', overrides, basePlant),
    fertilizerMonths:   basePlant.care.fertilizing.months,

    // Pruning windows (not overrideable in v1; user can add notes)
    pruningWindows: basePlant.care.pruning.windows || [],

    // User custom notes
    customNotes: overrides.customNotes || null,

    // Which fields are currently overridden (for UI display)
    overrideKeys,

    // Original overrides object (for the override editor UI)
    overrides,

    // Reference to original base for "reset to default" operations
    _base: basePlant,
  };
}

/**
 * Returns the default (base) value for a given override field key.
 * Used by the UI to show what the default is when offering a reset.
 */
export function getDefaultValue(fieldKey, basePlant) {
  const path = OVERRIDE_FIELDS[fieldKey];
  if (!path) return null;
  return getByPath(basePlant, path);
}

/**
 * Returns the human-readable label for an override field key.
 */
export function getFieldLabel(fieldKey) {
  const labels = {
    wateringFrequencyDays:      'Watering frequency (days)',
    rainfallSkipThresholdMM:    'Skip watering after rain (mm)',
    heatThresholdF:              'Heat threshold (°F)',
    heatFrequencyDays:           'Watering freq. on hot days (days)',
    heatTimingRecommendation:    'Best watering time on hot days',
    wateringNotes:               'Watering notes',
    fertilizerSchedule:          'Fertilizer schedule',
    fertilizerProduct:           'Fertilizer product',
    customNotes:                 'Custom care notes',
  };
  return labels[fieldKey] || fieldKey;
}

/**
 * Returns all overrideable field keys and their current/default values
 * for display in the override editor.
 */
export function getOverrideEditorFields(basePlant, userPlant) {
  const overrides = userPlant.overrides || {};
  return Object.keys(OVERRIDE_FIELDS).map(key => ({
    key,
    label:        getFieldLabel(key),
    defaultValue: getDefaultValue(key, basePlant),
    currentValue: overrides[key] !== undefined ? overrides[key] : getDefaultValue(key, basePlant),
    isOverridden: overrides[key] !== undefined && overrides[key] !== null,
  }));
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function resolve(fieldKey, overrides, basePlant) {
  if (overrides[fieldKey] !== undefined && overrides[fieldKey] !== null) {
    return overrides[fieldKey];
  }
  const path = OVERRIDE_FIELDS[fieldKey];
  if (!path) return null;
  return getByPath(basePlant, path);
}

function getByPath(obj, path) {
  return path.reduce((acc, key) => (acc != null ? acc[key] : null), obj);
}

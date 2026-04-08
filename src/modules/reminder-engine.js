// ── reminder-engine.js ─────────────────────────────────────────────────────────
// Orchestrates daily task computation:
//   1. Loads user plants + base profiles
//   2. Resolves each plant's profile (base + overrides)
//   3. Fetches today's weather signals
//   4. Runs the care-rules-engine for each plant
//   5. Incorporates history flags
//   6. Returns a sorted DailyTaskList
// ─────────────────────────────────────────────────────────────────────────────

import { getPlants, getSetup } from '../data/user-store.js';
import { resolveProfile } from './profile-resolver.js';
import { computeRecommendations } from './care-rules-engine.js';
import { fetchWeatherSignals, getCachedSignals } from './weather-engine.js';
import { getAllHistory, analyzeHistory, getTodayCompletions } from './history-tracker.js';

/**
 * DailyTaskList shape:
 * {
 *   date:            string,       // ISO date
 *   weatherSignals:  WeatherSignals | null,
 *   tasks:           DailyTask[],  // sorted: high > normal > low, active before skipped
 *   historyFlags:    HistoryFlag[],
 *   plantCount:      number,
 *   loadedFromCache: boolean,
 * }
 *
 * DailyTask shape:
 * {
 *   ...Recommendation,
 *   plantNickname: string,
 *   plantEmoji:    string,
 *   plantType:     string,
 *   completedToday: boolean,
 *   completionId:   string | null,
 * }
 */

/**
 * Compute today's full task list.
 * @param {object[]} basePlants - Full contents of plants.json (as object map)
 * @returns {Promise<DailyTaskList>}
 */
export async function computeDailyTasks(basePlantsMap) {
  const setup = getSetup();
  const today = new Date();
  const userPlants = getPlants();
  const completionHistory = getAllHistory();
  const todayCompletions = getTodayCompletions();

  // Fetch weather (returns null signals if unavailable)
  let weatherSignals = null;
  let loadedFromCache = false;

  if (setup?.lat && setup?.lon) {
    try {
      weatherSignals = await fetchWeatherSignals(setup.lat, setup.lon);
    } catch {
      weatherSignals = getCachedSignals();
      loadedFromCache = !!weatherSignals;
    }
  }

  const context = {
    today,
    zone: setup?.zone || null,
    completionHistory,
  };

  const tasks = [];

  for (const userPlant of userPlants) {
    const basePlant = basePlantsMap[userPlant.type];
    if (!basePlant) continue;

    const resolved = resolveProfile(basePlant, userPlant);
    const recommendations = computeRecommendations(resolved, weatherSignals || {}, context);

    for (const rec of recommendations) {
      // Check if this task was completed today
      const completedRecord = todayCompletions.find(
        c => c.plantId === userPlant.id && c.type === rec.type
      );

      tasks.push({
        ...rec,
        plantNickname: resolved.nickname,
        plantEmoji:    resolved.emoji,
        plantType:     resolved.type,
        completedToday: !!completedRecord,
        completionId:   completedRecord?.id || null,
      });
    }
  }

  // Sort: high priority first, then normal, then low; skipped tasks last
  tasks.sort((a, b) => {
    if (a.completedToday !== b.completedToday) return a.completedToday ? 1 : -1;
    if (a.skipped !== b.skipped) return a.skipped ? 1 : -1;
    return priorityOrder(a.priority) - priorityOrder(b.priority);
  });

  // History flags
  const plantIds = userPlants.map(p => p.id);
  const historyFlags = analyzeHistory(plantIds, weatherSignals || {});

  return {
    date: today.toISOString().slice(0, 10),
    weatherSignals,
    tasks,
    historyFlags,
    plantCount: userPlants.length,
    loadedFromCache,
  };
}

/**
 * Build a plain-text summary suitable for a push notification body.
 * e.g. "Water tomato · Fertilize rose · 1 more"
 */
export function buildNotificationSummary(dailyTaskList) {
  const activeTasks = dailyTaskList.tasks.filter(t => !t.skipped && !t.completedToday);
  if (activeTasks.length === 0) return "Nothing urgent today — enjoy your garden 🌿";

  const typeEmoji = { water: '💧', fertilize: '🌱', prune: '✂️' };

  const MAX_NAMED = 2;
  const named = activeTasks.slice(0, MAX_NAMED).map(t => {
    const emoji = typeEmoji[t.type] || '🌿';
    return `${emoji} ${t.plantNickname}`;
  });

  const remainder = activeTasks.length - named.length;
  const parts = named.join(' · ');
  return remainder > 0 ? `${parts} · +${remainder} more` : parts;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function priorityOrder(priority) {
  return { high: 0, normal: 1, low: 2 }[priority] ?? 1;
}

// ── home.js ────────────────────────────────────────────────────────────────────
// Today's task view — the main home screen.
// Shows weather, today's headline, and all active plant tasks.
// ─────────────────────────────────────────────────────────────────────────────

import { navigate, AppState } from '../main.js';
import { getSetup } from '../data/user-store.js';
import { computeDailyTasks, buildNotificationSummary } from '../modules/reminder-engine.js';
import { recordCompletion, removeCompletion } from '../modules/history-tracker.js';
import { getCachedSignals } from '../modules/weather-engine.js';
import {
  scheduleServiceWorkerNotification,
  shouldShowInAppBanner,
  markNotifiedToday,
  getNotificationContext,
  requestPermission,
} from '../modules/notification-engine.js';
import {
  createBottomNav,
  createWeatherBar,
  createEmptyState,
  createLoadingRow,
  showToast,
  taskTypeEmoji,
  taskTypeLabel,
} from './components.js';

export async function renderHome(container, options = {}) {
  container.innerHTML = '';

  const page = document.createElement('div');
  page.className = 'page';

  // ── Header ────────────────────────────────────────────────────────────────
  const header = document.createElement('div');
  header.className = 'page-header';
  header.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between">
      <div>
        <h1 style="font-family:var(--font-display)">Gnome</h1>
        <p class="page-subtitle" id="today-date">${formatTodayLabel()}</p>
      </div>
      <div style="display:flex;gap:var(--space-2)">
        <button id="btn-refresh" class="btn-icon" aria-label="Refresh">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <polyline points="23 4 23 10 17 10"/>
            <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>
          </svg>
        </button>
      </div>
    </div>
  `;

  // ── Content ───────────────────────────────────────────────────────────────
  const content = document.createElement('div');
  content.className = 'page-content stack stack-lg';
  content.id = 'home-content';

  // Loading state
  content.appendChild(createLoadingRow('Checking your garden…'));

  page.appendChild(header);
  page.appendChild(content);
  page.appendChild(createBottomNav('home', route => navigate(route)));
  container.appendChild(page);

  // ── Bind refresh ──────────────────────────────────────────────────────────
  header.querySelector('#btn-refresh').addEventListener('click', async () => {
    const btn = header.querySelector('#btn-refresh');
    btn.style.opacity = '0.5';
    btn.style.pointerEvents = 'none';
    await loadAndRenderTasks(content, true);
    btn.style.opacity = '';
    btn.style.pointerEvents = '';
  });

  // ── Load tasks ────────────────────────────────────────────────────────────
  await loadAndRenderTasks(content, false);
}

// ── Task loading and rendering ────────────────────────────────────────────────

async function loadAndRenderTasks(content, forceRefresh) {
  content.innerHTML = '';
  content.appendChild(createLoadingRow('Checking your garden…'));

  let dailyTaskList;
  try {
    if (forceRefresh) {
      // Clear weather cache on force refresh
      const { refreshWeatherSignals } = await import('../modules/weather-engine.js');
      const setup = getSetup();
      if (setup?.lat) await refreshWeatherSignals(setup.lat, setup.lon);
    }

    dailyTaskList = await computeDailyTasks(AppState.basePlants || {});
  } catch (err) {
    console.error('[home] Failed to compute tasks:', err);
    content.innerHTML = '';
    content.appendChild(createEmptyState('⚠️', 'Something went wrong', 'Pull down to refresh, or try again later.'));
    return;
  }

  content.innerHTML = '';

  // Schedule SW notification with fresh task summary
  const summary = buildNotificationSummary(dailyTaskList);
  scheduleServiceWorkerNotification(summary);

  // ── In-app notification banner ────────────────────────────────────────────
  const activeTasks = dailyTaskList.tasks.filter(t => !t.skipped && !t.completedToday);
  if (shouldShowInAppBanner(activeTasks)) {
    markNotifiedToday();
    const banner = createInAppBanner(summary, activeTasks.length);
    content.appendChild(banner);
  }

  // ── Notification prompt (if not yet enabled) ──────────────────────────────
  const notifCtx = getNotificationContext();
  if (notifCtx.mode === 'prompt' || notifCtx.mode === 'ios-not-installed') {
    content.appendChild(createNotificationPrompt(notifCtx));
  }

  // ── Today hero card ───────────────────────────────────────────────────────
  content.appendChild(createHeroCard(dailyTaskList));

  // ── Weather bar ───────────────────────────────────────────────────────────
  if (dailyTaskList.weatherSignals) {
    content.appendChild(createWeatherBar(dailyTaskList.weatherSignals));
  }

  // ── History flags ─────────────────────────────────────────────────────────
  if (dailyTaskList.historyFlags.length > 0) {
    const flagsSection = document.createElement('div');
    flagsSection.className = 'stack stack-sm';
    dailyTaskList.historyFlags.forEach(flag => {
      flagsSection.appendChild(createHistoryFlag(flag));
    });
    content.appendChild(flagsSection);
  }

  // ── Task list ─────────────────────────────────────────────────────────────
  if (dailyTaskList.plantCount === 0) {
    content.appendChild(createEmptyState(
      '🌱',
      'No plants yet',
      'Add your plants to start getting daily care reminders.',
      { label: 'Add plants', onClick: () => navigate('plants') }
    ));
    return;
  }

  if (dailyTaskList.tasks.length === 0) {
    content.appendChild(createEmptyState(
      '☀️',
      'Nothing to do today',
      "Your garden is taken care of. Enjoy the sunshine! Check back tomorrow.",
    ));
    return;
  }

  // Active tasks
  const activeSectionLabel = document.createElement('p');
  activeSectionLabel.className = 'section-label';
  activeSectionLabel.textContent = "Today's tasks";
  content.appendChild(activeSectionLabel);

  const taskList = document.createElement('div');
  taskList.className = 'task-list';

  dailyTaskList.tasks.forEach(task => {
    taskList.appendChild(createTaskItem(task, dailyTaskList.weatherSignals));
  });

  content.appendChild(taskList);

  // Footer
  const footer = document.createElement('p');
  footer.className = 'app-footer';
  footer.textContent = 'Organically hand-grown at Untrace LLC';
  content.appendChild(footer);
}

// ── Hero card ─────────────────────────────────────────────────────────────────

function createHeroCard(dailyTaskList) {
  const activeTasks = dailyTaskList.tasks.filter(t => !t.skipped && !t.completedToday);
  const completedTasks = dailyTaskList.tasks.filter(t => t.completedToday);
  const skippedTasks = dailyTaskList.tasks.filter(t => t.skipped);

  let headline;
  if (dailyTaskList.plantCount === 0) {
    headline = 'Add your first plant 🌱';
  } else if (activeTasks.length === 0 && completedTasks.length > 0) {
    headline = 'All done for today! 🎉';
  } else if (activeTasks.length === 0) {
    headline = 'Nothing urgent today 🌤️';
  } else if (activeTasks.length === 1) {
    headline = `Your garden needs you today 🌿`;
  } else {
    headline = `Your garden needs you today 🌿`;
  }

  const el = document.createElement('div');
  el.className = 'today-hero';
  el.innerHTML = `
    <p class="today-hero-greeting">${greetingByTime()}</p>
    <h2 class="today-hero-headline">${headline}</h2>
    <div class="today-hero-stats">
      ${activeTasks.length > 0 ? `<div class="today-hero-stat"><span>🌿</span><span>${activeTasks.length} task${activeTasks.length !== 1 ? 's' : ''}</span></div>` : ''}
      ${completedTasks.length > 0 ? `<div class="today-hero-stat"><span>✓</span><span>${completedTasks.length} done</span></div>` : ''}
      ${skippedTasks.length > 0 ? `<div class="today-hero-stat"><span>🌧️</span><span>${skippedTasks.length} covered by rain</span></div>` : ''}
    </div>
  `;
  return el;
}

// ── Task item ─────────────────────────────────────────────────────────────────

function createTaskItem(task, weatherSignals) {
  const el = document.createElement('div');
  el.className = `task-item${task.completedToday ? ' completed' : ''}`;
  el.dataset.taskId = `${task.plantId}-${task.type}`;

  const emoji = taskTypeEmoji(task.type);

  let modifiedBadge = '';
  if (task.weatherModified && !task.skipped) {
    const isHeat = task.weatherReason?.toLowerCase().includes('heat');
    modifiedBadge = `
      <div class="task-modified-badge ${isHeat ? 'heat' : 'rain'}">
        ${isHeat ? '🌡️' : '🌧️'} ${isHeat ? 'Heat day — increased' : 'Rain adjusted'}
      </div>
    `;
  }

  let skipRainBadge = '';
  if (task.skipped && task.skipReason) {
    skipRainBadge = `
      <div class="task-modified-badge rain">🌧️ Covered by rain</div>
    `;
  }

  let timingEl = '';
  if (task.timing && !task.completedToday && !task.skipped) {
    timingEl = `<div style="font-size:var(--text-xs);color:var(--color-text-muted);margin-top:var(--space-1)">⏰ ${task.timing}</div>`;
  }

  el.innerHTML = `
    <button class="task-checkbox${task.completedToday ? ' checked' : ''}" aria-label="${task.completedToday ? 'Mark incomplete' : 'Mark complete'}" aria-pressed="${task.completedToday}"></button>
    <div style="display:flex;gap:var(--space-3);flex:1;min-width:0;align-items:flex-start">
      <div class="task-type-icon ${task.type}">${emoji}</div>
      <div class="task-body">
        <div class="task-plant-name">${task.plantNickname}</div>
        <div class="task-name">${task.title}</div>
        ${task.detail ? `<div class="task-detail">${task.detail}</div>` : ''}
        ${modifiedBadge}
        ${skipRainBadge}
        ${timingEl}
      </div>
    </div>
  `;

  // Checkbox interaction
  const checkbox = el.querySelector('.task-checkbox');
  checkbox.addEventListener('click', async () => {
    if (task.completedToday) {
      // Undo completion
      if (task.completionId) {
        removeCompletion(task.completionId);
        task.completedToday = false;
        task.completionId = null;
        el.classList.remove('completed');
        checkbox.classList.remove('checked');
        checkbox.setAttribute('aria-pressed', 'false');
        checkbox.setAttribute('aria-label', 'Mark complete');
        showToast('Marked as incomplete');
      }
    } else {
      // Mark complete
      const record = recordCompletion(task.plantId, task.type, weatherSignals);
      task.completedToday = true;
      task.completionId = record.id;
      el.classList.add('completed');
      checkbox.classList.add('checked');
      checkbox.setAttribute('aria-pressed', 'true');
      checkbox.setAttribute('aria-label', 'Mark incomplete');
      showToast(`${task.plantNickname} — ${taskTypeLabel(task.type).toLowerCase()} done ✓`, 'success', 2500);
    }
  });

  return el;
}

// ── In-app notification banner ────────────────────────────────────────────────

function createInAppBanner(summary, taskCount) {
  const el = document.createElement('div');
  el.className = 'notification-prompt';
  el.innerHTML = `
    <span style="font-size:1.5rem;flex-shrink:0">🌿</span>
    <div class="notification-prompt-body">
      <div class="notification-prompt-title">Garden check-in</div>
      <div class="notification-prompt-text">${summary}</div>
    </div>
    <button class="btn-icon" id="dismiss-banner" style="flex-shrink:0;width:32px;height:32px;min-height:32px" aria-label="Dismiss">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
    </button>
  `;
  el.querySelector('#dismiss-banner').addEventListener('click', () => el.remove());
  return el;
}

// ── Notification prompt card ──────────────────────────────────────────────────

function createNotificationPrompt(ctx) {
  const el = document.createElement('div');
  el.className = 'notification-prompt';

  if (ctx.mode === 'ios-not-installed') {
    el.innerHTML = `
      <span style="font-size:1.5rem;flex-shrink:0">📲</span>
      <div class="notification-prompt-body">
        <div class="notification-prompt-title">${ctx.headline}</div>
        <div class="notification-prompt-text">${ctx.body} Tap the Share button, then "Add to Home Screen".</div>
      </div>
      <button class="btn-icon" id="dismiss-notif-prompt" style="flex-shrink:0;width:32px;height:32px;min-height:32px" aria-label="Dismiss">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
      </button>
    `;
  } else {
    el.innerHTML = `
      <span style="font-size:1.5rem;flex-shrink:0">🔔</span>
      <div class="notification-prompt-body">
        <div class="notification-prompt-title">${ctx.headline}</div>
        <div class="notification-prompt-text">${ctx.body}</div>
        <button class="btn btn-primary btn-sm" id="btn-enable-notif" style="margin-top:var(--space-3);width:auto">Enable reminders</button>
      </div>
      <button class="btn-icon" id="dismiss-notif-prompt" style="flex-shrink:0;width:32px;height:32px;min-height:32px" aria-label="Dismiss">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
      </button>
    `;
    el.querySelector('#btn-enable-notif')?.addEventListener('click', async () => {
      const result = await requestPermission();
      if (result === 'granted') {
        showToast("You'll get a daily reminder at 5pm 🌿", 'success');
        el.remove();
      } else if (result === 'denied') {
        showToast('Notifications blocked — enable in Settings to get reminders.');
        el.remove();
      }
    });
  }

  el.querySelector('#dismiss-notif-prompt').addEventListener('click', () => el.remove());
  return el;
}

// ── History flag ──────────────────────────────────────────────────────────────

function createHistoryFlag(flag) {
  const el = document.createElement('div');
  el.className = 'history-flag';
  el.innerHTML = `
    <span class="history-flag-icon">${flag.severity === 'warning' ? '⚠️' : 'ℹ️'}</span>
    <span class="history-flag-text">${flag.message}</span>
  `;
  return el;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function greetingByTime() {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

function formatTodayLabel() {
  return new Date().toLocaleDateString('en-US', {
    weekday: 'long', month: 'long', day: 'numeric'
  });
}

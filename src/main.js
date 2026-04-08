// ── main.js ────────────────────────────────────────────────────────────────────
// App entry point. Registers the service worker, boots the router, and
// dispatches to the correct view based on setup state.
// ─────────────────────────────────────────────────────────────────────────────

import { isSetupComplete } from './data/user-store.js';
import { renderSetup } from './ui/setup.js';
import { renderHome } from './ui/home.js';
import { renderPlants } from './ui/plants.js';
import { showToast } from './ui/components.js';

// ── Service worker registration ───────────────────────────────────────────────

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(err => {
      console.warn('[main] SW registration failed:', err);
    });
  });
}

// ── App state ─────────────────────────────────────────────────────────────────

export const AppState = {
  currentView: null,
  basePlants: null,
};

// ── Boot ──────────────────────────────────────────────────────────────────────

async function boot() {
  // Load base plant profiles
  try {
    const res = await fetch('/src/data/plants.json');
    AppState.basePlants = await res.json();
  } catch (err) {
    console.error('[main] Failed to load plants.json:', err);
    AppState.basePlants = {};
  }

  // Route to correct view
  navigate(getInitialRoute());

  // Hide splash after first render
  requestAnimationFrame(() => {
    setTimeout(() => {
      const splash = document.getElementById('splash');
      if (splash) splash.classList.add('hidden');
    }, 400);
  });
}

// ── Router ────────────────────────────────────────────────────────────────────

export function navigate(route, options = {}) {
  const app = document.getElementById('app');

  // Clear existing content (keep splash if still visible)
  const existing = app.querySelector('.app-shell');
  if (existing) existing.remove();

  AppState.currentView = route;

  const shell = document.createElement('div');
  shell.className = 'app-shell';
  app.appendChild(shell);

  switch (route) {
    case 'setup':
      renderSetup(shell);
      break;
    case 'home':
      renderHome(shell, options);
      break;
    case 'plants':
      renderPlants(shell, options);
      break;
    default:
      renderHome(shell, options);
  }
}

function getInitialRoute() {
  if (!isSetupComplete()) return 'setup';
  // Check URL hash for deep links
  const hash = window.location.hash.slice(1);
  if (hash === 'plants') return 'plants';
  return 'home';
}

// ── Global toast ──────────────────────────────────────────────────────────────

window.gnomeToast = showToast;

// ── Boot ──────────────────────────────────────────────────────────────────────

boot();

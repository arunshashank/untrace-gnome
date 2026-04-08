// Gnome Service Worker
// Handles: offline caching, scheduled daily notification at 5pm

const CACHE_NAME = 'gnome-v1';
const STATIC_ASSETS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/src/styles/variables.css',
  '/src/styles/layout.css',
  '/src/styles/components.css',
  '/src/main.js',
  '/src/data/plants.json',
  '/src/data/user-store.js',
  '/src/modules/profile-resolver.js',
  '/src/modules/weather-engine.js',
  '/src/modules/care-rules-engine.js',
  '/src/modules/reminder-engine.js',
  '/src/modules/notification-engine.js',
  '/src/modules/history-tracker.js',
  '/src/ui/components.js',
  '/src/ui/setup.js',
  '/src/ui/home.js',
  '/src/ui/plants.js',
];

// ── Install: pre-cache static assets ──────────────────────────────────────────
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(STATIC_ASSETS))
  );
  self.skipWaiting();
});

// ── Activate: clear old caches ─────────────────────────────────────────────────
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))
    )
  );
  self.clients.claim();
  scheduleNextNotification();
});

// ── Fetch: cache-first for static, network-first for API ──────────────────────
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);

  // Skip non-GET and external API calls (weather, geocoding)
  if (event.request.method !== 'GET') return;
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    caches.match(event.request).then(cached => {
      const networkFetch = fetch(event.request).then(response => {
        if (response.ok) {
          const clone = response.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(event.request, clone));
        }
        return response;
      });
      return cached || networkFetch;
    })
  );
});

// ── Notification click ─────────────────────────────────────────────────────────
self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(clients => {
      const existing = clients.find(c => c.url.includes(self.location.origin));
      if (existing) return existing.focus();
      return self.clients.openWindow('/');
    })
  );
});

// ── Message handler: receive task summary from main thread ────────────────────
self.addEventListener('message', event => {
  if (event.data?.type === 'SCHEDULE_NOTIFICATION') {
    scheduleNextNotification(event.data.taskSummary);
  }
  if (event.data?.type === 'CANCEL_NOTIFICATION') {
    clearScheduledNotification();
  }
});

// ── Daily 5pm notification scheduler ─────────────────────────────────────────
// Strategy: setTimeout from SW start. SW may be killed and restarted;
// the main thread re-sends SCHEDULE_NOTIFICATION on each app open to re-anchor.
let notificationTimer = null;
let pendingTaskSummary = null;

function scheduleNextNotification(taskSummary) {
  if (taskSummary) pendingTaskSummary = taskSummary;
  clearScheduledNotification();

  const now = new Date();
  const next5pm = new Date();
  next5pm.setHours(17, 0, 0, 0);

  // If already past 5pm today, schedule for tomorrow
  if (now >= next5pm) {
    next5pm.setDate(next5pm.getDate() + 1);
  }

  const delay = next5pm.getTime() - now.getTime();

  notificationTimer = setTimeout(() => {
    sendDailyNotification(pendingTaskSummary);
    // Reschedule for next day
    scheduleNextNotification();
  }, delay);
}

function clearScheduledNotification() {
  if (notificationTimer !== null) {
    clearTimeout(notificationTimer);
    notificationTimer = null;
  }
}

async function sendDailyNotification(taskSummary) {
  const permission = await self.registration.pushManager?.permissionState?.(
    { userVisibleOnly: true }
  ).catch(() => 'denied');

  // Check if notifications are permitted
  if (Notification.permission !== 'granted') return;

  // Check if already notified today
  const todayKey = new Date().toISOString().slice(0, 10);
  const clients = await self.clients.matchAll();
  // We rely on the main thread having sent us a fresh taskSummary;
  // fall back to a generic message if none available.
  const body = taskSummary || 'Check in on your garden today 🌿';

  self.registration.showNotification('Gnome 🌿', {
    body,
    icon: '/icons/icon-192.png',
    badge: '/icons/badge-72.png',
    tag: `gnome-daily-${todayKey}`,
    renotify: false,
    requireInteraction: false,
    data: { url: '/' },
  });
}

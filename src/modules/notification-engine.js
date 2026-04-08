// ── notification-engine.js ─────────────────────────────────────────────────────
// Manages daily 5pm push notifications and in-app fallbacks.
//
// iOS Safari strategy:
//   - iOS 16.4+ with PWA (added to home screen): Web Notifications API works.
//     We request permission during setup and show a local notification at 5pm
//     via a service worker setTimeout.
//   - iOS < 16.4 or not installed as PWA: Notifications API unavailable.
//     We show a prominent in-app banner when the user opens the app at/after 5pm.
//   - We detect context and surface the right experience automatically.
//   - On setup, we show an "Add to Home Screen" prompt for iOS users.
// ─────────────────────────────────────────────────────────────────────────────

import { getLastNotifiedDate, setLastNotifiedDate, saveNotificationPermission, todayISO } from '../data/user-store.js';

// ── Permission ────────────────────────────────────────────────────────────────

/**
 * Returns whether the Web Notifications API is available and usable
 * (requires PWA on iOS 16.4+, or any modern browser).
 */
export function isNotificationSupported() {
  return 'Notification' in window;
}

/**
 * Returns true if we are running as a PWA (added to home screen on iOS).
 */
export function isInstalledPWA() {
  return window.navigator.standalone === true ||
    window.matchMedia('(display-mode: standalone)').matches;
}

/**
 * Returns true if the user is on iOS Safari.
 */
export function isIOS() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) && !(window).MSStream;
}

/**
 * Returns the current notification permission state.
 * 'granted' | 'denied' | 'default' | 'unsupported'
 */
export function getPermissionState() {
  if (!isNotificationSupported()) return 'unsupported';
  return Notification.permission;
}

/**
 * Requests notification permission. Returns the new state.
 * Should be called after a user gesture (button tap).
 */
export async function requestPermission() {
  if (!isNotificationSupported()) return 'unsupported';
  if (Notification.permission === 'granted') return 'granted';
  if (Notification.permission === 'denied') return 'denied';

  const result = await Notification.requestPermission();
  saveNotificationPermission(result);
  return result;
}

// ── Schedule daily notification ───────────────────────────────────────────────

/**
 * Registers today's 5pm notification with the service worker.
 * Call this each time the app is opened to re-anchor the SW timer.
 * @param {string} taskSummary - Plain-text summary for the notification body
 */
export function scheduleServiceWorkerNotification(taskSummary) {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.ready.then(reg => {
    if (reg.active) {
      reg.active.postMessage({
        type: 'SCHEDULE_NOTIFICATION',
        taskSummary,
      });
    }
  }).catch(() => {});
}

// ── In-app banner fallback ────────────────────────────────────────────────────

/**
 * Checks whether an in-app notification banner should be shown today.
 * Conditions:
 *   - Current time is between 17:00 and 22:00
 *   - Not already notified today
 *   - There are active tasks
 */
export function shouldShowInAppBanner(activeTasks) {
  if (!activeTasks?.length) return false;
  const now = new Date();
  const hour = now.getHours();
  if (hour < 17 || hour >= 22) return false;
  const lastNotified = getLastNotifiedDate();
  if (lastNotified === todayISO()) return false;
  return true;
}

/**
 * Marks today as notified (prevents re-showing the banner).
 */
export function markNotifiedToday() {
  setLastNotifiedDate(todayISO());
}

// ── iOS install prompt ────────────────────────────────────────────────────────

/**
 * Returns whether to show the "Add to Home Screen" prompt.
 * Only shown to iOS Safari users who haven't installed the PWA yet.
 */
export function shouldShowInstallPrompt() {
  return isIOS() && !isInstalledPWA() && isNotificationSupported();
}

/**
 * Returns a context object describing the notification capabilities and
 * what UX to show the user during setup.
 */
export function getNotificationContext() {
  const supported = isNotificationSupported();
  const installed = isInstalledPWA();
  const ios = isIOS();
  const permission = getPermissionState();

  if (!supported && ios && !installed) {
    return {
      mode: 'ios-not-installed',
      headline: 'Get daily garden reminders',
      body: 'Add Gnome to your Home Screen to enable daily notifications at 5pm.',
      canEnable: false,
    };
  }

  if (!supported) {
    return {
      mode: 'unsupported',
      headline: 'Daily reminders',
      body: 'Open Gnome each evening to check your garden tasks.',
      canEnable: false,
    };
  }

  if (permission === 'granted') {
    return {
      mode: 'granted',
      headline: 'Daily reminders are on',
      body: "You'll get a notification at 5pm with your garden tasks.",
      canEnable: false,
    };
  }

  if (permission === 'denied') {
    return {
      mode: 'denied',
      headline: 'Notifications blocked',
      body: 'Enable notifications in your device settings to get daily reminders.',
      canEnable: false,
    };
  }

  return {
    mode: 'prompt',
    headline: 'Get daily garden reminders',
    body: "We'll send you a 5pm notification with today's plant care tasks.",
    canEnable: true,
  };
}

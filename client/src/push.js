// Page side of push notifications: ask permission, subscribe this device, tell the server.
import { api } from './api.js';
import { isIOS, isStandalone } from './pwa.js';

export const pushSupported = () =>
  typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

// iPhones only allow notifications for an app added to the Home Screen.
export const needsInstall = () => isIOS() && !isStandalone();

const toKey = (b64) => {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
};

async function registration() {
  return navigator.serviceWorker.ready;
}

// { permission: 'granted'|'denied'|'default', subscribed }
export async function pushState() {
  if (!pushSupported()) return { permission: 'unsupported', subscribed: false };
  const sub = await (await registration()).pushManager.getSubscription();
  let subscribed = false;
  if (sub) {
    try { subscribed = (await api.get('/push/status?endpoint=' + encodeURIComponent(sub.endpoint))).subscribed; } catch { subscribed = false; }
  }
  return { permission: Notification.permission, subscribed };
}

export async function enablePush() {
  if (!pushSupported()) throw new Error('This browser can’t show notifications.');
  const perm = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('Notifications are blocked. You can allow them in your phone’s settings for Betbooks.');
  const reg = await registration();
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    const { key } = await api.get('/push/key');
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toKey(key) });
  }
  await api.post('/push/subscribe', { subscription: sub.toJSON() });
}

export async function disablePush() {
  const sub = await (await registration()).pushManager.getSubscription();
  if (!sub) return;
  try { await api.post('/push/unsubscribe', { endpoint: sub.endpoint }); } catch { /* still unsubscribe locally */ }
  await sub.unsubscribe();
}

export const sendTestPush = () => api.post('/push/test');

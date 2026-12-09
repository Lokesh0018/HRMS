// Fire an in-app toast from anywhere (rendered by the layout's toast stack).
// notify.success('Leave approved', 'Priya Sharma · 2 days')
export function notify(type, title, body, opts = {}) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('shm:toast', { detail: { type, title, body, local: true, ...opts } }));
}
notify.success = (title, body, opts) => notify('success', title, body, opts);
notify.error = (title, body, opts) => notify('error', title, body, opts);
notify.warning = (title, body, opts) => notify('warning', title, body, opts);
notify.info = (title, body, opts) => notify('info', title, body, opts);

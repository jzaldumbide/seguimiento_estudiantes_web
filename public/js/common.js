/**
 * Safe DOM builders, dialog light-dismiss fallback, formatting utilities, and toast notifications.
 * Uses document.createElement + textContent exclusively (never innerHTML with untrusted data).
 */

window.AppCommon = (() => {
  function el(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) {
      if (value === undefined || value === null || value === false) continue;
      if (key === 'className') {
        node.className = value;
      } else if (key === 'textContent') {
        node.textContent = String(value);
      } else if (key.startsWith('on') && typeof value === 'function') {
        node.addEventListener(key.slice(2).toLowerCase(), value);
      } else if (key === 'value' && ('value' in node)) {
        node.value = value;
      } else if (key === 'checked' && ('checked' in node)) {
        node.checked = Boolean(value);
      } else {
        node.setAttribute(key, String(value));
      }
    }
    const list = Array.isArray(children) ? children : [children];
    for (const child of list) {
      if (child === null || child === undefined || child === false) continue;
      node.appendChild(
        child instanceof Node ? child : document.createTextNode(String(child)),
      );
    }
    return node;
  }

  function clearChildren(node) {
    while (node.firstChild) {
      node.removeChild(node.firstChild);
    }
  }

  // Mandatory Safari fallback for <dialog closedby="any">
  function setupDialogLightDismiss(dialog) {
    if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return;
    dialog.addEventListener('click', (event) => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      const inside =
        rect.top <= event.clientY &&
        event.clientY <= rect.top + rect.height &&
        rect.left <= event.clientX &&
        event.clientX <= rect.left + rect.width;
      if (!inside) {
        dialog.close();
      }
    });
  }

  let toastTimer = null;
  function showToast(message) {
    const toast = document.getElementById('toast');
    if (!toast) return;
    toast.textContent = message;
    toast.classList.remove('hidden');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast.classList.add('hidden');
    }, 3600);
  }

  function formatRelativeTime(isoDate) {
    if (!isoDate) return 'Sin commits';
    const ts = Date.parse(isoDate);
    if (!Number.isFinite(ts)) return 'Sin commits';

    const diffSec = Math.round((Date.now() - ts) / 1000);
    if (diffSec < 60) return 'Hace unos segundos';
    const diffMin = Math.round(diffSec / 60);
    if (diffMin < 60) return `Hace ${diffMin} min`;
    const diffHr = Math.round(diffMin / 60);
    if (diffHr < 24) return `Hace ${diffHr} h`;
    const diffDays = Math.round(diffHr / 24);
    if (diffDays < 30) return `Hace ${diffDays} d`;
    return new Date(ts).toLocaleDateString('es-ES', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  }

  function formatFullDate(isoDate) {
    if (!isoDate) return '—';
    const ts = Date.parse(isoDate);
    if (!Number.isFinite(ts)) return '—';
    return new Date(ts).toLocaleString('es-ES', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  function statusPillClass(status) {
    if (status === 'active') return 'pill pill-active';
    if (status === 'moderate') return 'pill pill-moderate';
    return 'pill pill-inactive';
  }

  function safeExternalUrl(url) {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.href;
      }
    } catch {
      // ignore invalid url
    }
    return '#';
  }

  async function apiJson(url, options = {}) {
    const res = await fetch(url, {
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
      ...options,
    });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(payload.error || `Error HTTP ${res.status}`);
    }
    return payload;
  }

  return {
    el,
    clearChildren,
    setupDialogLightDismiss,
    showToast,
    formatRelativeTime,
    formatFullDate,
    statusPillClass,
    safeExternalUrl,
    apiJson,
  };
})();

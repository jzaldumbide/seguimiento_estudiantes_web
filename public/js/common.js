/**
 * Safe DOM builders, theme toggle (Modern Web Guidance), animated top-layer dialogs,
 * formatting utilities, and toast notifications.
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
      } else if (key === 'value' && 'value' in node) {
        node.value = value;
      } else if (key === 'checked' && 'checked' in node) {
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

  // --- Theme toggle following Modern Web Guidance (dark-mode-toggle) ---
  const prefersDarkMedia = window.matchMedia('(prefers-color-scheme: dark)');

  function getMetaSchemeEl() {
    return document.querySelector('meta[name="color-scheme"]');
  }

  function getResolvedTheme() {
    const meta = getMetaSchemeEl()?.content;
    if (meta === 'dark' || meta === 'light') return meta;
    return prefersDarkMedia.matches ? 'dark' : 'light';
  }

  function applyStoredScheme(stored) {
    const meta = getMetaSchemeEl();
    if (!meta) return;
    meta.content = stored === 'light' || stored === 'dark' ? stored : 'light dark';
    window.dispatchEvent(new CustomEvent('app:themechange', { detail: getResolvedTheme() }));
  }

  function initThemeToggle(buttonId = 'themeToggleBtn') {
    const btn = document.getElementById(buttonId);
    if (btn) {
      btn.addEventListener('click', () => {
        const currentRendered = getResolvedTheme();
        const target = currentRendered === 'dark' ? 'light' : 'dark';
        const systemScheme = prefersDarkMedia.matches ? 'dark' : 'light';

        try {
          if (target === systemScheme) {
            localStorage.removeItem('color-scheme');
            applyStoredScheme(null);
          } else {
            localStorage.setItem('color-scheme', target);
            applyStoredScheme(target);
          }
        } catch {
          applyStoredScheme(target);
        }
      });
    }

    window.addEventListener('storage', (event) => {
      if (event.key === 'color-scheme') {
        applyStoredScheme(event.newValue);
      }
    });

    prefersDarkMedia.addEventListener('change', () => {
      window.dispatchEvent(new CustomEvent('app:themechange', { detail: getResolvedTheme() }));
    });
  }

  // --- Animated top-layer <dialog> close + light-dismiss fallback ---
  let supportsDisplayTransition;
  function canTransitionDisplay() {
    if (supportsDisplayTransition !== undefined) return supportsDisplayTransition;
    if (
      !window.CSS?.supports?.('transition-behavior', 'allow-discrete') ||
      !document.body
    ) {
      return false;
    }
    const probe = document.createElement('div');
    probe.style.cssText =
      'transition: display 1s allow-discrete !important; display: block;';
    document.body.appendChild(probe);
    getComputedStyle(probe).display;
    probe.style.display = 'none';
    supportsDisplayTransition = getComputedStyle(probe).display === 'block';
    probe.remove();
    return supportsDisplayTransition;
  }

  function supportsTopLayerExit() {
    return window.CSS?.supports?.('overlay', 'auto') && canTransitionDisplay();
  }

  async function closeDialogAnimated(dialog) {
    if (!dialog || !dialog.open) return;
    if (!supportsTopLayerExit()) {
      dialog.setAttribute('data-closing', '');
      const animations = dialog.getAnimations({ subtree: true });
      if (animations.length > 0) {
        await Promise.race([
          Promise.allSettled(animations.map((a) => a.finished)),
          new Promise((r) => setTimeout(r, 400)),
        ]);
      }
      if (!dialog.hasAttribute('data-closing')) return;
      dialog.removeAttribute('data-closing');
    }
    dialog.close();
  }

  function setupDialogLightDismiss(dialog) {
    if (!dialog) return;

    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      closeDialogAnimated(dialog);
    });

    if (!('closedBy' in HTMLDialogElement.prototype)) {
      dialog.addEventListener('click', (event) => {
        if (event.target !== dialog) return;
        const rect = dialog.getBoundingClientRect();
        const inside =
          rect.top <= event.clientY &&
          event.clientY <= rect.top + rect.height &&
          rect.left <= event.clientX &&
          event.clientX <= rect.left + rect.width;
        if (!inside) {
          closeDialogAnimated(dialog);
        }
      });
    }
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
    initThemeToggle,
    getResolvedTheme,
    setupDialogLightDismiss,
    closeDialogAnimated,
    showToast,
    formatRelativeTime,
    formatFullDate,
    statusPillClass,
    safeExternalUrl,
    apiJson,
  };
})();

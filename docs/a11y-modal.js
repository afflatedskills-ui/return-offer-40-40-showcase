/* Shared accessible <dialog> focus-return helper (WCAG 2.2 SC 2.4.3)
 * for Return Offer 40/40 Showcase pages.
 */
(function (global) {
  'use strict';

  const dialogTriggers = new WeakMap();
  const boundDialogs = new WeakSet();

  function isRestorable(el) {
    return Boolean(el && el.isConnected && !el.hidden && typeof el.focus === 'function');
  }

  function captureTrigger(dialog, fallbackTrigger) {
    if (!dialog) return null;
    if (dialog.open) {
      return dialogTriggers.get(dialog) || null;
    }
    const doc = dialog.ownerDocument || global.document;
    const active = doc ? doc.activeElement : null;
    const hasSpecificActive =
      Boolean(active) &&
      active !== (doc && doc.body) &&
      active !== (doc && doc.documentElement);
    const trigger = hasSpecificActive ? active : (fallbackTrigger || active || null);
    dialogTriggers.set(dialog, trigger);
    return trigger;
  }

  function restoreTrigger(dialog) {
    if (!dialog) return false;
    const trigger = dialogTriggers.get(dialog) || null;
    dialogTriggers.delete(dialog);
    if (isRestorable(trigger)) {
      try {
        trigger.focus();
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }

  function attach(dialog) {
    if (!dialog || boundDialogs.has(dialog)) return dialog;
    boundDialogs.add(dialog);
    dialog.addEventListener('close', () => {
      restoreTrigger(dialog);
    });
    return dialog;
  }

  function open(dialog, fallbackTrigger) {
    if (!dialog) return;
    attach(dialog);
    if (!dialog.open) {
      captureTrigger(dialog, fallbackTrigger);
      if (typeof dialog.showModal === 'function') {
        dialog.showModal();
      }
    }
  }

  global.A11yModal = {
    attach,
    captureTrigger,
    restoreTrigger,
    open,
  };
})(typeof window !== 'undefined' ? window : globalThis);

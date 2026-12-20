/* Prevent mobile navigation state from locking desktop/laptop scrolling. */
(function () {
  'use strict';

  function clearStaleMobileScrollLock() {
    const mode = document?.documentElement?.dataset?.deviceMode || '';
    if (mode !== 'mobile') document?.body?.classList?.remove('mobile-drawer-open');
  }

  const controller = window.MAM_DEVICE_MODE;
  if (controller && typeof controller.set === 'function') {
    const originalSet = controller.set.bind(controller);
    controller.set = function setDeviceModeWithoutStaleScrollLock(mode) {
      document?.body?.classList?.remove('mobile-drawer-open');
      originalSet(mode);
      clearStaleMobileScrollLock();
    };
    window.setDeviceMode = mode => controller.set(mode);
  }

  clearStaleMobileScrollLock();

  if (typeof MutationObserver === 'function' && document?.documentElement) {
    const observer = new MutationObserver(clearStaleMobileScrollLock);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-device-mode'] });
  }
})();

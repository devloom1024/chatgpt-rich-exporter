"use strict";
(() => {
  // entrypoints/background.ts
  function registerBackground() {
    chrome.sidePanel?.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => void 0);
  }
  registerBackground();
})();
//# sourceMappingURL=background.js.map

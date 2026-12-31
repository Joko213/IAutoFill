function enableOpenPanelOnActionClick() {
  if (
    typeof chrome !== 'undefined' &&
    chrome.sidePanel &&
    typeof chrome.sidePanel.setPanelBehavior === 'function'
  ) {
    chrome.sidePanel
      .setPanelBehavior({ openPanelOnActionClick: true })
      .catch((error) => {
        console.warn('[IAutoFill] Gagal mengatur sidePanel behavior:', error);
      });
  }
}

enableOpenPanelOnActionClick();

if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onInstalled) {
  chrome.runtime.onInstalled.addListener(() => {
    enableOpenPanelOnActionClick();
  });
}

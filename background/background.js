// Minimal service worker — content scripts handle all logic directly.
// Kept for future use (e.g. per-tab state tracking, badge updates).
chrome.runtime.onInstalled.addListener(() => {
  console.log("TypeOver installed.");
});

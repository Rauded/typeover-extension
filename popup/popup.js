const HINTS = {
  false: "Wrong key turns red \u2014 correct key continues",
  true:  "Wrong key blocks progress \u2014 type the right key to advance",
};

const FLOW_HINTS = [
  "",
  "1 key / word \u2014 any key reveals the whole word",
  "2 keys / word \u2014 any 2 keystrokes reveal the word",
  "3 keys / word \u2014 any 3 keystrokes reveal the word",
  "4 keys / word",
  "5 keys / word",
];

let selectedMode   = "full";
let strictMode     = false;
let flowKeyCount   = 1;

// ── Color picker state ────────────────────────────────────────────────────────

const CP_DEFAULT  = "#E2B714";
const CP_PRESETS  = [
  "#E2B714", "#FF6B35", "#F5383A", "#E91E8C",
  "#A855F7", "#3B82F6", "#06B6D4", "#22C55E",
  "#F97316", "#FFFFFF",
];

let cursorColor = CP_DEFAULT;
let _cpH = 47, _cpS = 91, _cpV = 89; // HSV for #E2B714
let _cpDragging = null;
let _cpOpen = false;

function _hsvToRgb(h, s, v) {
  s /= 100; v /= 100;
  const c = v * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = v - c;
  let r = 0, g = 0, b = 0;
  if      (h < 60)  { r = c; g = x; }
  else if (h < 120) { r = x; g = c; }
  else if (h < 180) { g = c; b = x; }
  else if (h < 240) { g = x; b = c; }
  else if (h < 300) { r = x; b = c; }
  else              { r = c; b = x; }
  return [Math.round((r+m)*255), Math.round((g+m)*255), Math.round((b+m)*255)];
}

function _rgbToHsv(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r,g,b), min = Math.min(r,g,b), d = max - min;
  let h = 0;
  if (d) {
    if      (max === r) h = ((g-b)/d) % 6;
    else if (max === g) h = (b-r)/d + 2;
    else                h = (r-g)/d + 4;
    h = Math.round(h * 60);
    if (h < 0) h += 360;
  }
  return [h, max ? Math.round(d/max*100) : 0, Math.round(max*100)];
}

function _hexToRgb(hex) {
  return [parseInt(hex.slice(0,2),16), parseInt(hex.slice(2,4),16), parseInt(hex.slice(4,6),16)];
}

function _rgbToHex(r,g,b) {
  return [r,g,b].map(n => n.toString(16).padStart(2,"0")).join("");
}

function _drawSv() {
  const canvas = document.getElementById("cpSv");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  const { width: w, height: h } = canvas;
  const [hr, hg, hb] = _hsvToRgb(_cpH, 100, 100);
  const gH = ctx.createLinearGradient(0,0,w,0);
  gH.addColorStop(0, "#fff");
  gH.addColorStop(1, `rgb(${hr},${hg},${hb})`);
  ctx.fillStyle = gH; ctx.fillRect(0,0,w,h);
  const gV = ctx.createLinearGradient(0,0,0,h);
  gV.addColorStop(0, "rgba(0,0,0,0)");
  gV.addColorStop(1, "#000");
  ctx.fillStyle = gV; ctx.fillRect(0,0,w,h);
}

function _drawHue() {
  const canvas = document.getElementById("cpHue");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  const { width: w, height: h } = canvas;
  const grad = ctx.createLinearGradient(0,0,w,0);
  for (let i = 0; i <= 12; i++) {
    const [r,g,b] = _hsvToRgb(i*30, 100, 100);
    grad.addColorStop(i/12, `rgb(${r},${g},${b})`);
  }
  ctx.fillStyle = grad; ctx.fillRect(0,0,w,h);
}

function _updateHandles() {
  const sv  = document.getElementById("cpSv");
  const hue = document.getElementById("cpHue");
  const svH = document.getElementById("cpSvHandle");
  const huH = document.getElementById("cpHueHandle");
  if (!sv || !hue || !svH || !huH) return;
  svH.style.left  = `${(_cpS / 100) * sv.offsetWidth}px`;
  svH.style.top   = `${((100 - _cpV) / 100) * sv.offsetHeight}px`;
  huH.style.left  = `${(_cpH / 360) * hue.offsetWidth}px`;
}

function _syncFromHsv(updateInput = true) {
  const [r,g,b] = _hsvToRgb(_cpH, _cpS, _cpV);
  cursorColor = "#" + _rgbToHex(r,g,b);
  const preview  = document.getElementById("cpPreview");
  const hexLabel = document.getElementById("cpHexLabel");
  const hexInput = document.getElementById("cpHexInput");
  if (preview)  preview.style.background = cursorColor;
  if (hexLabel) hexLabel.textContent      = cursorColor.toUpperCase();
  if (updateInput && hexInput) hexInput.value = cursorColor.slice(1).toUpperCase();
  _drawSv();
  if (_cpOpen) _updateHandles();
  chrome.storage.local.set({ cursorColor });
}

function _svPos(e) {
  const canvas = document.getElementById("cpSv");
  const rect   = canvas.getBoundingClientRect();
  _cpS = Math.round(Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)) * 100);
  _cpV = Math.round(Math.max(0, Math.min(1, 1 - (e.clientY - rect.top)  / rect.height)) * 100);
  _syncFromHsv();
}

function _huePos(e) {
  const canvas = document.getElementById("cpHue");
  const rect   = canvas.getBoundingClientRect();
  _cpH = Math.min(359, Math.round(Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)) * 360));
  _syncFromHsv();
}

function _initColorPicker() {
  _drawHue();
  _drawSv();

  // Preset chips
  const presetsEl = document.getElementById("cpPresets");
  CP_PRESETS.forEach(hex => {
    const btn = document.createElement("button");
    btn.className = "cp-chip";
    btn.style.background = hex;
    btn.title = hex.toUpperCase();
    btn.addEventListener("click", () => {
      const [r,g,b] = _hexToRgb(hex.slice(1));
      [_cpH, _cpS, _cpV] = _rgbToHsv(r,g,b);
      _syncFromHsv();
    });
    presetsEl.appendChild(btn);
  });

  // SV drag
  const svCanvas = document.getElementById("cpSv");
  svCanvas.addEventListener("mousedown", e => { _cpDragging = "sv";  _svPos(e); e.preventDefault(); });

  // Hue drag
  const hueCanvas = document.getElementById("cpHue");
  hueCanvas.addEventListener("mousedown", e => { _cpDragging = "hue"; _huePos(e); e.preventDefault(); });

  document.addEventListener("mousemove", e => {
    if (!_cpDragging) return;
    if (_cpDragging === "sv") _svPos(e); else _huePos(e);
  });
  document.addEventListener("mouseup", () => { _cpDragging = null; });

  // Hex input
  document.getElementById("cpHexInput").addEventListener("input", e => {
    const val = e.target.value.replace(/[^0-9a-fA-F]/g, "").slice(0, 6);
    e.target.value = val;
    if (val.length === 6) {
      const [r,g,b] = _hexToRgb(val);
      [_cpH, _cpS, _cpV] = _rgbToHsv(r,g,b);
      _syncFromHsv(false);
    }
  });

  // Toggle panel
  document.getElementById("cpTrigger").addEventListener("click", () => {
    _cpOpen = !_cpOpen;
    const panel = document.getElementById("cpPanel");
    panel.style.display = _cpOpen ? "" : "none";
    if (_cpOpen) _updateHandles();
  });
}

// Restore saved prefs
chrome.storage.local.get(["mode", "strict", "flowKeyCount", "cursorColor"], (prefs) => {
  if (prefs.mode)                 setMode(prefs.mode);
  if (prefs.strict !== undefined) setStrict(prefs.strict);
  if (prefs.flowKeyCount)         setFlowKeyCount(prefs.flowKeyCount);
  if (prefs.cursorColor) {
    cursorColor = prefs.cursorColor;
    const [r,g,b] = _hexToRgb(cursorColor.slice(1));
    [_cpH, _cpS, _cpV] = _rgbToHsv(r,g,b);
  }
  _syncFromHsv();
});

_initColorPicker();

// Mode buttons
document.querySelectorAll(".mode-btn").forEach((btn) => {
  btn.addEventListener("click", () => setMode(btn.dataset.mode));
});

// Flow slider
document.getElementById("flowSlider").addEventListener("input", (e) => {
  setFlowKeyCount(parseInt(e.target.value, 10));
});

// Strict buttons
document.querySelectorAll(".err-btn").forEach((btn) => {
  btn.addEventListener("click", () => setStrict(btn.dataset.strict === "true"));
});

// Ko-fi button
document.getElementById("kofiBtn").addEventListener("click", () => {
  chrome.tabs.create({ url: "https://ko-fi.com/rauded" });
});

// Activate button
document.getElementById("activateBtn").addEventListener("click", async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return;

  chrome.tabs.sendMessage(tab.id, {
    action: "activate",
    mode: selectedMode,
    strict: strictMode,
    flowKeyCount,
    cursorColor,
  }, (response) => {
    if (chrome.runtime.lastError) return;
    if (response?.status === "active") {
      const btn = document.getElementById("activateBtn");
      btn.textContent = "Running — click to stop";
      btn.classList.add("active-state");
    } else if (response?.status === "stopped") {
      const btn = document.getElementById("activateBtn");
      btn.textContent = "Activate on this page";
      btn.classList.remove("active-state");
    }
  });
});

function setMode(mode) {
  selectedMode = mode;
  document.querySelectorAll(".mode-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.mode === mode);
  });
  const noTyping = mode === "flow" || mode === "speedread";
  document.getElementById("flowOptions").style.display       = mode === "flow" ? "" : "none";
  document.getElementById("errorSection").style.display      = noTyping ? "none" : "";
  document.getElementById("shortcuts").style.display         = mode === "speedread" ? "none" : "";
  document.getElementById("shortcuts-speedread").style.display = mode === "speedread" ? "" : "none";
  chrome.storage.local.set({ mode });
}

function setFlowKeyCount(n) {
  flowKeyCount = n;
  document.getElementById("flowSlider").value    = n;
  document.getElementById("flowSliderVal").textContent = n;
  document.getElementById("flowHint").textContent = FLOW_HINTS[n] || "";
  chrome.storage.local.set({ flowKeyCount: n });
}

function setStrict(strict) {
  strictMode = strict;
  document.querySelectorAll(".err-btn").forEach((b) => {
    b.classList.toggle("active", (b.dataset.strict === "true") === strict);
  });
  document.getElementById("errorHint").textContent = HINTS[strict];
  chrome.storage.local.set({ strict });
}

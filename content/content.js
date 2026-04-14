/**
 * content.js
 * Entry point injected into every page.
 * Receives activation message from popup, orchestrates overlay + typer.
 */

let activeTyper       = null;
let activeOverlay     = null;
let activeCursorColor = "#E2B714";
let activeMode        = "full";

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.action !== "activate") return;

  // Toggle off if already running
  if (activeTyper) {
    activeTyper.destroy();
    activeTyper   = null;
    activeOverlay = null;
    removeColorOverride();
    sendResponse({ status: "stopped" });
    return;
  }

  const article = extractArticle();
  if (!article) {
    showError("TypeOver couldn't find readable article text on this page.");
    sendResponse({ status: "error", reason: "no_article" });
    return;
  }

  const mode         = msg.mode         || "full";
  const strict       = msg.strict       || false;
  const flowKeyCount = msg.flowKeyCount || 1;
  const cursorColor  = msg.cursorColor  || "#E2B714";

  activeCursorColor = cursorColor;
  activeMode        = mode;
  injectColorOverride(cursorColor);

  let overlayData;
  if (mode === "flow") {
    overlayData = buildWordModeOverlay(article.content, article.title, flowKeyCount);
  } else if (mode === "speedread") {
    overlayData = buildWordModeOverlay(article.content, article.title, 1);
  } else if (mode === "full") {
    overlayData = buildFullModeOverlay(article.content, article.title);
  } else if (mode === "first3") {
    overlayData = buildWordModeOverlay(article.content, article.title, 3);
  } else {
    overlayData = buildWordModeOverlay(article.content, article.title, 1);
  }

  activeOverlay = overlayData.overlay;
  document.body.appendChild(activeOverlay);

  // Tiny delay so the overlay renders before we start listening
  requestAnimationFrame(() => {
    activeTyper = new Typer({
      mode,
      strict,
      chars:   overlayData.chars,
      words:   overlayData.words,
      overlay: activeOverlay,
      onComplete: showStats,
    });
  });

  sendResponse({ status: "active" });
});

function showError(message) {
  const toast = document.createElement("div");
  toast.className = "to-toast to-toast-error";
  toast.textContent = message;
  document.body.appendChild(toast);
  setTimeout(() => toast.remove(), 4000);
}

function showStats({ wpm, accuracy, elapsed, errors, typed, totalUnits, mode, wpmHistory }) {
  const color   = activeCursorColor || "#E2B714";
  const modeLabel = { full: "Full", flow: "Flow", first3: "First 3", firstletter: "First 1", speedread: "Speed Read" }[mode] || mode;

  const modal = document.createElement("div");
  modal.id = "typeover-stats";
  modal.innerHTML = `
    <div class="ts-box">
      <div class="ts-hero">
        <div class="ts-hero-stat">
          <span class="ts-hero-val" id="tsWpm">${wpm}</span>
          <span class="ts-hero-label">wpm</span>
        </div>
        <div class="ts-hero-divider"></div>
        <div class="ts-hero-stat">
          <span class="ts-hero-val" id="tsAcc">${accuracy}<span class="ts-hero-unit">%</span></span>
          <span class="ts-hero-label">accuracy</span>
        </div>
      </div>

      <div class="ts-graph-wrap">
        <canvas class="ts-graph" id="tsGraph"></canvas>
        <div class="ts-graph-label-y">wpm</div>
        <div class="ts-graph-label-x">time (s)</div>
      </div>

      <div class="ts-stats-grid">
        <div class="ts-stat-cell">
          <span class="ts-cell-val">${formatTime(elapsed)}</span>
          <span class="ts-cell-label">time</span>
        </div>
        <div class="ts-stat-cell">
          <span class="ts-cell-val">${typed.toLocaleString()}</span>
          <span class="ts-cell-label">keystrokes</span>
        </div>
        <div class="ts-stat-cell">
          <span class="ts-cell-val">${errors}</span>
          <span class="ts-cell-label">errors</span>
        </div>
        <div class="ts-stat-cell">
          <span class="ts-cell-val">${modeLabel}</span>
          <span class="ts-cell-label">mode</span>
        </div>
      </div>

      <button class="ts-close" id="tsClose">close</button>
    </div>
  `;
  document.body.appendChild(modal);

  // Draw the graph after the canvas is in the DOM
  requestAnimationFrame(() => {
    const canvas = document.getElementById("tsGraph");
    if (canvas) {
      const box = canvas.parentElement;
      canvas.width  = box.clientWidth  || 480;
      canvas.height = box.clientHeight || 180;
      drawWpmGraph(canvas, wpmHistory || [], color);
    }
  });

  document.getElementById("tsClose").addEventListener("click", () => {
    modal.remove();
    if (activeOverlay) activeOverlay.remove();
    activeOverlay = null;
    activeTyper   = null;
    removeColorOverride();
  });
}

function drawWpmGraph(canvas, samples, color) {
  const ctx = canvas.getContext("2d");
  const W   = canvas.width;
  const H   = canvas.height;
  const PAD = { top: 18, right: 18, bottom: 36, left: 46 };
  const PW  = W - PAD.left - PAD.right;
  const PH  = H - PAD.top  - PAD.bottom;

  ctx.clearRect(0, 0, W, H);

  // Filter zero-time samples and ensure at least 2 points
  const pts = samples.filter(s => s.t > 0);
  if (pts.length < 2) {
    ctx.fillStyle = "rgba(255,255,255,0.12)";
    ctx.font = "13px -apple-system, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("not enough data", W / 2, H / 2);
    return;
  }

  const maxWpm = Math.max(...pts.map(s => s.wpm), 10);
  const maxT   = pts[pts.length - 1].t;
  const yTop   = maxWpm * 1.15; // a little headroom

  const toX = t   => PAD.left + (t   / maxT) * PW;
  const toY = wpm => PAD.top  + PH - (wpm / yTop) * PH;

  // ── Grid lines ──
  ctx.strokeStyle = "rgba(255,255,255,0.045)";
  ctx.lineWidth   = 1;
  const yTicks = 4;
  for (let i = 0; i <= yTicks; i++) {
    const y = PAD.top + (i / yTicks) * PH;
    ctx.beginPath(); ctx.moveTo(PAD.left, y); ctx.lineTo(W - PAD.right, y); ctx.stroke();
  }

  // ── Y axis labels ──
  ctx.fillStyle    = "rgba(255,255,255,0.22)";
  ctx.font         = "10px -apple-system, BlinkMacSystemFont, sans-serif";
  ctx.textAlign    = "right";
  ctx.textBaseline = "middle";
  for (let i = 0; i <= yTicks; i++) {
    const y   = PAD.top + (i / yTicks) * PH;
    const val = Math.round(yTop * (1 - i / yTicks));
    ctx.fillText(val, PAD.left - 8, y);
  }

  // ── X axis labels ──
  ctx.textAlign    = "center";
  ctx.textBaseline = "top";
  const xTicks = Math.min(maxT > 60 ? 6 : Math.ceil(maxT), 8);
  for (let i = 0; i <= xTicks; i++) {
    const t = (i / xTicks) * maxT;
    const x = toX(t);
    ctx.fillText(Math.round(t) + "s", x, H - PAD.bottom + 8);
  }

  // ── Build screen-space points ──
  const coords = pts.map(s => [toX(s.t), toY(s.wpm)]);

  // ── Catmull-Rom path builder ──
  function catmullPath(points, close = false) {
    const p = (i) => points[Math.max(0, Math.min(points.length - 1, i))];
    ctx.beginPath();
    ctx.moveTo(points[0][0], points[0][1]);
    for (let i = 0; i < points.length - 1; i++) {
      const [x0, y0] = p(i - 1);
      const [x1, y1] = p(i);
      const [x2, y2] = p(i + 1);
      const [x3, y3] = p(i + 2);
      const cp1x = x1 + (x2 - x0) / 6;
      const cp1y = y1 + (y2 - y0) / 6;
      const cp2x = x2 - (x3 - x1) / 6;
      const cp2y = y2 - (y3 - y1) / 6;
      ctx.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, x2, y2);
    }
  }

  // ── Area fill ──
  const r = parseInt(color.slice(1, 3), 16);
  const g = parseInt(color.slice(3, 5), 16);
  const b = parseInt(color.slice(5, 7), 16);

  const grad = ctx.createLinearGradient(0, PAD.top, 0, PAD.top + PH);
  grad.addColorStop(0,   `rgba(${r},${g},${b},0.28)`);
  grad.addColorStop(0.6, `rgba(${r},${g},${b},0.08)`);
  grad.addColorStop(1,   `rgba(${r},${g},${b},0)`);

  catmullPath(coords);
  ctx.lineTo(coords[coords.length - 1][0], PAD.top + PH);
  ctx.lineTo(coords[0][0],                 PAD.top + PH);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();

  // ── Line ──
  catmullPath(coords);
  ctx.strokeStyle = color;
  ctx.lineWidth   = 2.5;
  ctx.lineJoin    = "round";
  ctx.lineCap     = "round";
  ctx.stroke();

  // ── Dots at each sample ──
  ctx.fillStyle = color;
  for (const [x, y] of coords) {
    ctx.beginPath();
    ctx.arc(x, y, 3, 0, Math.PI * 2);
    ctx.fill();
  }

  // ── Highlight the peak ──
  const peakIdx = pts.reduce((best, s, i) => s.wpm > pts[best].wpm ? i : best, 0);
  const [px, py] = coords[peakIdx];
  ctx.beginPath();
  ctx.arc(px, py, 5, 0, Math.PI * 2);
  ctx.fillStyle = "#fff";
  ctx.fill();
  ctx.beginPath();
  ctx.arc(px, py, 3, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();

  // Peak label
  ctx.fillStyle    = "rgba(255,255,255,0.7)";
  ctx.font         = "bold 10px -apple-system, sans-serif";
  ctx.textAlign    = "center";
  ctx.textBaseline = "bottom";
  ctx.fillText(pts[peakIdx].wpm + " wpm", px, py - 8);
}

function formatTime(seconds) {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

function _hexToRgba(hex, alpha) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

function injectColorOverride(color) {
  removeColorOverride();
  const style = document.createElement("style");
  style.id = "to-color-override";
  style.textContent = `
    .to-cursor { background: ${color} !important; }
    .to-char.to-next { color: ${color} !important; border-bottom-color: ${color} !important; }
    .to-char[data-char=" "].to-next { background: ${_hexToRgba(color, 0.18)} !important; outline-color: ${_hexToRgba(color, 0.45)} !important; }
    .to-key.to-next { color: ${color} !important; border-bottom-color: ${color} !important; }
    .to-key.to-typed { color: ${color} !important; }
    .to-enter-char { color: ${color} !important; }
    .to-enter-char.to-next { color: ${color} !important; filter: drop-shadow(0 0 4px ${_hexToRgba(color, 0.6)}) !important; }
    .ts-hero-val { color: ${color} !important; }
    #to-hud .to-hud-val { color: ${color} !important; }
  `;
  document.head.appendChild(style);
}

function removeColorOverride() {
  const existing = document.getElementById("to-color-override");
  if (existing) existing.remove();
}

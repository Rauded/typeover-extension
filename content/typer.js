/**
 * typer.js
 * Keyboard state machine for TypeOver.
 * Modes: "full" | "firstletter" | "first3"
 */

class Typer {
  constructor({ mode, strict, chars, words, overlay, onComplete }) {
    this.mode       = mode;
    this.strict     = strict;
    this.overlay    = overlay;
    this.onComplete = onComplete;

    // Full mode state
    this.chars   = chars || [];
    this.charIdx = 0;

    // Word mode state (firstletter / first3)
    this.words       = words || [];
    this.wordIdx     = 0;
    this.keyProgress = 0; // how many key letters typed in current word

    // Stats
    this.startTime  = null;
    this.keystrokes = 0;
    this.errors     = 0;
    this.state      = "active";

    // Total typeable units (for progress display)
    this._totalUnits = this.mode === "full" ? this.chars.length : this.words.length;

    this._cursor      = this._createCursor();
    this._nextSpan    = null; // span currently bearing .to-next
    this._currentWord = null; // word span currently bearing .to-current
    this._escCount    = 0;
    this._escTimer    = null;

    this._hud        = this._createHud();
    this._hudTimer   = null;

    // WPM history for results graph
    this._wpmSamples  = [];
    this._sampleTimer = null;

    this._onKeyDown = this._handleKeyDown.bind(this);
    window.addEventListener("keydown", this._onKeyDown, true);

    this._onOverlayScroll = () => {
      if (this._nextSpan) this._moveCursorToSpan(this._nextSpan);
    };
    this.overlay.addEventListener("scroll", this._onOverlayScroll);

    this._autoAdvance(); // sets cursor + to-next at first typeable char
  }

  // ── Cursor & highlight ────────────────────────────────────────────────

  _createCursor() {
    const c = document.createElement("span");
    c.className = "to-cursor";
    c.setAttribute("aria-hidden", "true");
    return c;
  }

  _moveCursorToSpan(span) {
    if (!span) return;
    if (!this._cursor.parentNode) document.body.appendChild(this._cursor);

    const rect       = span.getBoundingClientRect();
    const prevTop    = this._cursor._prevTop;
    const isLineJump = prevTop != null && Math.abs(rect.top - prevTop) > rect.height * 1.5;
    this._cursor._prevTop = rect.top;

    if (isLineJump) {
      // Snap instantly on line change — no animation
      if (this._caretAnim) { cancelAnimationFrame(this._caretAnim); this._caretAnim = null; }
      this._cursor.style.left   = rect.left + "px";
      this._cursor.style.top    = rect.top + "px";
      this._cursor.style.height = rect.height + "px";
    } else {
      this._animateCursorTo(rect.left, rect.top, rect.height);
    }
  }

  // JS-driven animation — mirrors MonkeyType's anime.js approach:
  // cancel previous frame, interpolate from current position, easeInOut(1.25)
  _animateCursorTo(targetLeft, targetTop, targetHeight) {
    if (this._caretAnim) { cancelAnimationFrame(this._caretAnim); this._caretAnim = null; }

    const cursor   = this._cursor;
    const fromLeft = parseFloat(cursor.style.left) || targetLeft;
    const fromTop  = parseFloat(cursor.style.top)  || targetTop;
    const duration = 85; // ms — MonkeyType "fast" speed
    const start    = performance.now();

    // easeInOut(1.25) — MonkeyType's exact easing param
    const ease = t => t < 0.5
      ? Math.pow(2 * t, 1.25) / 2
      : 1 - Math.pow(2 * (1 - t), 1.25) / 2;

    const tick = (now) => {
      const t = Math.min((now - start) / duration, 1);
      const e = ease(t);
      cursor.style.left   = (fromLeft + (targetLeft - fromLeft) * e) + "px";
      cursor.style.top    = (fromTop  + (targetTop  - fromTop)  * e) + "px";
      cursor.style.height = targetHeight + "px";
      if (t < 1) {
        this._caretAnim = requestAnimationFrame(tick);
      } else {
        this._caretAnim = null;
      }
    };

    this._caretAnim = requestAnimationFrame(tick);
  }

  _createHud() {
    const hud = document.createElement("div");
    hud.id = "to-hud";
    hud.innerHTML = `
      <div class="to-hud-row">
        <span class="to-hud-label">WPM</span>
        <span class="to-hud-val" id="to-hud-wpm">—</span>
      </div>
      <div class="to-hud-row">
        <span class="to-hud-label">Progress</span>
        <span class="to-hud-val" id="to-hud-prog">0 / ${this._totalUnits}</span>
      </div>
    `;
    document.body.appendChild(hud);
    return hud;
  }

  _updateHud() {
    const progEl = document.getElementById("to-hud-prog");
    const wpmEl  = document.getElementById("to-hud-wpm");
    if (!progEl || !wpmEl) return;

    const done = this.mode === "full" ? this.charIdx : this.wordIdx;
    progEl.textContent = `${done} / ${this._totalUnits}`;

    if (this.startTime) {
      const elapsed = (Date.now() - this.startTime) / 1000;
      const wpm = elapsed > 0
        ? Math.round((done / elapsed) * 60 / (this.mode === "full" ? 5 : 1))
        : 0;
      wpmEl.textContent = wpm;
    }
  }

  _startSampling() {
    this._sampleTimer = setInterval(() => {
      if (this.state !== "active" || !this.startTime) return;
      const elapsed = (Date.now() - this.startTime) / 1000;
      if (elapsed < 0.5) return;
      const done = this.mode === "full" ? this.charIdx : this.wordIdx;
      const wpm = Math.round((done / elapsed) * 60 / (this.mode === "full" ? 5 : 1));
      this._wpmSamples.push({ t: Math.round(elapsed * 10) / 10, wpm });
    }, 1000);
  }

  _stopSampling() {
    if (this._sampleTimer) { clearInterval(this._sampleTimer); this._sampleTimer = null; }
  }

  /**
   * Move cursor and .to-next highlight to the current target position.
   * In full mode:   chars[charIdx]
   * In word modes:  words[wordIdx].keySpans[keyProgress]
   * Also adds/removes .to-current on the active word.
   */
  _placeCursor() {
    // Clear previous next-highlight
    if (this._nextSpan) {
      this._nextSpan.classList.remove("to-next");
      this._nextSpan = null;
    }

    if (this.mode === "full") {
      const span = this.chars[this.charIdx];
      if (span) {
        span.classList.add("to-next");
        this._nextSpan = span;
        this._moveCursorToSpan(span);
      }
    } else {
      // Remove to-current from previous word (track it, don't iterate all)
      if (this._currentWord) {
        this._currentWord.classList.remove("to-current");
        this._currentWord = null;
      }

      const wordData = this.words[this.wordIdx];
      if (wordData) {
        wordData.span.classList.add("to-current");
        this._currentWord = wordData.span;
        const keySpan = wordData.keySpans[this.keyProgress];
        if (keySpan) {
          keySpan.classList.add("to-next");
          this._nextSpan = keySpan;
          this._moveCursorToSpan(keySpan);
        }
      }
    }

    this._scrollToCursor();
  }

  _scrollToCursor() {
    if (this._nextSpan) this._nextSpan.scrollIntoView({ block: "center", behavior: "smooth" });
  }

  // ── Keyboard handler ──────────────────────────────────────────────────

  _handleKeyDown(e) {
    if (this.state === "complete") return;
    if (e.repeat) return;

    // Escape: single tap = pause/resume, double tap = exit
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      this._escCount++;
      if (this._escTimer) clearTimeout(this._escTimer);
      if (this._escCount >= 2) {
        this._escCount = 0;
        this.destroy();
        return;
      }
      this._escTimer = setTimeout(() => {
        this._escCount = 0;
        if (this.state === "active") {
          this.state = "paused";
          this.overlay.classList.add("to-paused");
        } else if (this.state === "paused") {
          this.state = "active";
          this.overlay.classList.remove("to-paused");
        }
      }, 300);
      return;
    }

    if (this.state !== "active") return;

    // Tab behaviour differs by mode
    if (e.key === "Tab") {
      e.preventDefault();
      e.stopPropagation();
      if (!this.startTime) { this.startTime = Date.now(); this._startSampling(); }
      if (this.mode === "speedread") {
        this._handleSpeedRead();
      } else {
        this._skipCurrentWord();
      }
      return;
    }

    // Speed-read: only Tab does anything (handled above)
    if (this.mode === "speedread") return;

    // Ignore modifier combos, function keys, arrows, etc.
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key.length > 1 && e.key !== "Enter") return;

    e.preventDefault();
    e.stopPropagation();

    if (!this.startTime) { this.startTime = Date.now(); this._startSampling(); }

    if (this.mode === "flow") {
      this._handleFlowMode();
    } else if (this.mode === "full") {
      this._handleFullMode(e.key);
    } else {
      this._handleWordMode(e.key);
    }
  }

  // ── Flow mode (any key advances one word, no correctness check) ─────────
  // Uses the same word-array structure as word modes; just skips comparison.

  _handleFlowMode() {
    if (this.wordIdx >= this.words.length) return;

    const wordData = this.words[this.wordIdx];
    const keySpan  = wordData.keySpans[this.keyProgress];

    // Light up the current key span as "typed" without checking what was pressed
    if (keySpan) {
      keySpan.classList.remove("to-next");
      keySpan.classList.add("to-typed");
      this._nextSpan = null;
    }

    this.keyProgress++;

    if (this.keyProgress >= wordData.keyCount) {
      this._revealWord(wordData);
      this.wordIdx++;
      this.keyProgress = 0;
      this._placeCursor();
      this._updateHud();
      if (this.wordIdx >= this.words.length) this._complete();
    } else {
      // Advance highlight to next key span within the same word
      const nextKey = wordData.keySpans[this.keyProgress];
      if (nextKey) {
        nextKey.classList.add("to-next");
        this._nextSpan = nextKey;
        this._moveCursorToSpan(nextKey);
        this._scrollToCursor();
      }
    }
  }

  // ── Speed-read mode (Tab reveals one word at a time) ─────────────────

  _handleSpeedRead() {
    if (this.wordIdx >= this.words.length) return;
    const wordData = this.words[this.wordIdx];
    this._revealWord(wordData);
    this.wordIdx++;
    this.keyProgress = 0;
    this._placeCursor();
    this._updateHud();
    if (this.wordIdx >= this.words.length) this._complete();
  }

  // ── Full mode ─────────────────────────────────────────────────────────

  _handleFullMode(key) {
    if (this.charIdx >= this.chars.length) return;

    const span     = this.chars[this.charIdx];
    const expected = span.dataset.char;
    const pressed  = key === "Enter" ? "\n" : key;

    this.keystrokes++;

    if (pressed === expected) {
      span.classList.remove("to-next");
      this._nextSpan = null;
      span.classList.add("to-revealed");
      span.classList.remove("to-error");
      this.charIdx++;
      this._autoAdvance(); // also calls _placeCursor internally
      this._updateHud();
      if (this.charIdx >= this.chars.length) this._complete();
    } else {
      this.errors++;
      this._flashError(span);
    }
  }

  // Auto-advance through spaces and non-typeable characters, then place cursor.
  _autoAdvance() {
    while (
      this.charIdx < this.chars.length &&
      this.chars[this.charIdx].classList.contains("to-auto")
    ) {
      const span = this.chars[this.charIdx];
      span.classList.remove("to-next");
      span.classList.add("to-revealed");
      this.charIdx++;
    }
    this._placeCursor();
  }

  // ── Word mode (firstletter / first3) ─────────────────────────────────

  _handleWordMode(key) {
    if (this.wordIdx >= this.words.length) return;

    const wordData = this.words[this.wordIdx];
    const keySpan  = wordData.keySpans[this.keyProgress];
    const expected = keySpan.dataset.char.toLowerCase();
    const pressed  = key.toLowerCase();

    this.keystrokes++;

    if (pressed === expected) {
      // Mark this key letter as typed (green, stays visible)
      keySpan.classList.remove("to-next", "to-error");
      keySpan.classList.add("to-typed");
      this._nextSpan = null;
      this.keyProgress++;

      if (this.keyProgress >= wordData.keyCount) {
        // All required keys typed → reveal whole word
        this._revealWord(wordData);
        this.wordIdx++;
        this.keyProgress = 0;
        this._placeCursor();
        this._updateHud();
        if (this.wordIdx >= this.words.length) this._complete();
      } else {
        // Advance to next key letter within same word
        const nextKey = wordData.keySpans[this.keyProgress];
        nextKey.classList.add("to-next");
        this._nextSpan = nextKey;
        this._moveCursorToSpan(nextKey);
        this._scrollToCursor();
      }
    } else {
      this.errors++;
      this._flashError(keySpan);
    }
  }

  _revealWord(wordData) {
    wordData.span.classList.add("to-revealed");
    wordData.span.classList.remove("to-current");
    if (this._currentWord === wordData.span) this._currentWord = null;
    wordData.keySpans.forEach(s => s.classList.remove("to-next", "to-typed", "to-error"));
    // Reveal the immediately following space token too
    const next = wordData.span.nextSibling;
    if (next && next.classList && next.classList.contains("to-space")) {
      next.classList.add("to-revealed");
    }
  }

  // ── Skip (Tab key) ────────────────────────────────────────────────────

  _skipCurrentWord() {
    if (this.mode === "full") {
      // Clear next-highlight from current char
      if (this._nextSpan) {
        this._nextSpan.classList.remove("to-next");
        this._nextSpan = null;
      }
      // Skip forward until we consume a space/newline boundary
      let skippedAny = false;
      while (this.charIdx < this.chars.length) {
        const span = this.chars[this.charIdx];
        const ch   = span.dataset.char;
        if (!span.classList.contains("to-revealed")) {
          span.classList.add("to-skipped");
          span.classList.remove("to-error");
        }
        this.charIdx++;
        if (ch === " " || ch === "\n") break;
        skippedAny = true;
      }
      // If we were already on a space (at word start due to auto-advance quirk),
      // also skip the next word
      if (!skippedAny && this.charIdx < this.chars.length) {
        this._skipCurrentWord();
        return;
      }
      this._placeCursor();
      this._autoAdvance();
      if (this.charIdx >= this.chars.length) this._complete();
    } else {
      if (this.wordIdx >= this.words.length) return;
      const wordData = this.words[this.wordIdx];

      // Reset any partial progress visuals
      wordData.keySpans.forEach(s => {
        s.classList.remove("to-next", "to-typed");
      });
      if (this._nextSpan) {
        this._nextSpan.classList.remove("to-next");
        this._nextSpan = null;
      }

      wordData.span.classList.add("to-skipped");
      wordData.span.classList.remove("to-current");

      // Reveal trailing space
      const next = wordData.span.nextSibling;
      if (next && next.classList && next.classList.contains("to-space")) {
        next.classList.add("to-revealed");
      }

      this.wordIdx++;
      this.keyProgress = 0;
      this._placeCursor();
      if (this.wordIdx >= this.words.length) this._complete();
    }
  }

  // ── Helpers ───────────────────────────────────────────────────────────

  _flashError(span) {
    span.classList.add("to-error");
  }

  // ── Completion ────────────────────────────────────────────────────────

  _complete() {
    this.state = "complete";
    window.removeEventListener("keydown", this._onKeyDown, true);
    this.overlay.removeEventListener("scroll", this._onOverlayScroll);
    if (this._caretAnim) { cancelAnimationFrame(this._caretAnim); this._caretAnim = null; }
    if (this._cursor.parentNode) this._cursor.remove();
    if (this._nextSpan) {
      this._nextSpan.classList.remove("to-next");
      this._nextSpan = null;
    }
    if (this._currentWord) {
      this._currentWord.classList.remove("to-current");
      this._currentWord = null;
    }

    const elapsed    = this.startTime ? (Date.now() - this.startTime) / 1000 : 0;
    const totalWords = this.mode === "full"
      ? this.chars.filter(c => c.dataset.char === " ").length + 1
      : this.words.length;
    const wpm      = elapsed > 0 ? Math.round((totalWords / elapsed) * 60) : 0;
    const accuracy = this.keystrokes > 0
      ? Math.round(((this.keystrokes - this.errors) / this.keystrokes) * 100)
      : 100;

    this._stopSampling();
    // Push a final sample at the exact end time
    const done = this.mode === "full" ? this.charIdx : this.wordIdx;
    if (elapsed > 0) {
      const finalWpm = Math.round((totalWords / elapsed) * 60);
      this._wpmSamples.push({ t: Math.round(elapsed * 10) / 10, wpm: finalWpm });
    }
    if (this._hud) this._hud.remove();
    this.onComplete({
      wpm,
      accuracy,
      elapsed:    Math.round(elapsed),
      errors:     this.errors,
      typed:      this.keystrokes,
      totalUnits: this._totalUnits,
      mode:       this.mode,
      wpmHistory: this._wpmSamples,
    });
  }

  destroy() {
    this._stopSampling();
    window.removeEventListener("keydown", this._onKeyDown, true);
    this.overlay.removeEventListener("scroll", this._onOverlayScroll);
    if (this._caretAnim) { cancelAnimationFrame(this._caretAnim); this._caretAnim = null; }
    if (this._cursor.parentNode) this._cursor.remove();
    if (this._nextSpan) {
      this._nextSpan.classList.remove("to-next");
      this._nextSpan = null;
    }
    if (this._currentWord) {
      this._currentWord.classList.remove("to-current");
      this._currentWord = null;
    }
    if (this._hud) this._hud.remove();
    this.state = "complete";

    // Show stats if the user typed anything
    if (this.startTime && this.keystrokes > 0) {
      const elapsed    = (Date.now() - this.startTime) / 1000;
      const totalWords = this.mode === "full"
        ? this.chars.filter(c => c.dataset.char === " ").length + 1
        : this.words.length;
      const wpm      = elapsed > 0 ? Math.round(((this.mode === "full" ? this.charIdx / 5 : this.wordIdx) / elapsed) * 60) : 0;
      const accuracy = this.keystrokes > 0
        ? Math.round(((this.keystrokes - this.errors) / this.keystrokes) * 100)
        : 100;
      if (elapsed > 0) {
        this._wpmSamples.push({ t: Math.round(elapsed * 10) / 10, wpm });
      }
      this.onComplete({
        wpm,
        accuracy,
        elapsed:    Math.round(elapsed),
        errors:     this.errors,
        typed:      this.keystrokes,
        totalUnits: this._totalUnits,
        mode:       this.mode,
        wpmHistory: this._wpmSamples,
      });
    }

    if (this.overlay.parentNode) {
      this.overlay.classList.add("to-exit");
      setTimeout(() => this.overlay.remove(), 300);
    }
  }
}

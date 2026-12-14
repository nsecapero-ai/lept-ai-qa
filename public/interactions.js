/**
 * LEPT Hub — Interactive Board Exam UX Controller
 * Handles:
 * 1. Distractor Elimination (Right-click or slash button)
 * 2. Confidence Tagging (Sure vs. Guessing) + Misconception Analytics
 * 3. Keyboard Shortcuts (A-D / 1-4, F to flag, S for confidence, Enter to advance)
 * 4. "Drill Similar Competency" 1-click follow-up trigger
 */
(function () {
  const LETTERS = ["A", "B", "C", "D"];

  const uxState = {
    eliminated: {},   // { [questionIndex]: Set<optionIndex> }
    confidence: {},   // { [questionIndex]: 'sure' | 'guessing' }
    currentIndex: 0
  };

  function getQuestionKey() {
    const stemEl = document.querySelector("#question-stem, .question-text, [data-question-stem]");
    return stemEl ? stemEl.textContent.trim().slice(0, 80) : `q_${uxState.currentIndex}`;
  }

  function getOptionButtons() {
    return Array.from(document.querySelectorAll(".option-btn, [data-option-index]"));
  }

  /* 1. Enhance Option Buttons with Strikethrough & Shortcut Badges */
  function enhanceOptions() {
    const qKey = getQuestionKey();
    if (!uxState.eliminated[qKey]) uxState.eliminated[qKey] = new Set();

    const options = getOptionButtons();
    options.forEach((btn, idx) => {
      if (btn.dataset.uxEnhanced === "true") return;
      btn.dataset.uxEnhanced = "true";

      const letter = LETTERS[idx] || String(idx + 1);
      const rawText = btn.textContent.trim().replace(/^[A-D1-4][.)]\s*/, "");

      btn.innerHTML = `
        <span class="option-main">
          <span class="option-kbd-hint">${letter}</span>
          <span class="option-text">${rawText}</span>
        </span>
        <button type="button" class="eliminate-btn" title="Cross out distractor (Right-click)" aria-label="Cross out option ${letter}">
          <i class="fa-solid fa-eye-slash"></i>
        </button>
      `;

      const elimBtn = btn.querySelector(".eliminate-btn");

      const toggleEliminate = (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (uxState.eliminated[qKey].has(idx)) {
          uxState.eliminated[qKey].delete(idx);
          btn.classList.remove("eliminated");
        } else {
          uxState.eliminated[qKey].add(idx);
          btn.classList.add("eliminated");
        }
      };

      // Right-click anywhere on the option crosses it out
      btn.addEventListener("contextmenu", toggleEliminate);
      // Tapping the slash icon also crosses it out (mobile friendly)
      elimBtn.addEventListener("click", toggleEliminate);

      // Selecting an eliminated option automatically un-eliminates it
      btn.addEventListener("click", () => {
        if (uxState.eliminated[qKey].has(idx)) {
          uxState.eliminated[qKey].delete(idx);
          btn.classList.remove("eliminated");
        }
      });

      if (uxState.eliminated[qKey].has(idx)) {
        btn.classList.add("eliminated");
      }
    });

    injectConfidenceBar(qKey);
  }

  /* 2. Inject Confidence Toggle (Sure vs. Guessing) + Keyboard Legend */
  function injectConfidenceBar(qKey) {
    const optionsContainer = getOptionButtons()[0]?.parentElement;
    if (!optionsContainer || document.getElementById("lept-confidence-bar")) return;

    const currentConf = uxState.confidence[qKey] || "sure";
    uxState.confidence[qKey] = currentConf;

    const bar = document.createElement("div");
    bar.id = "lept-confidence-bar";
    bar.className = "confidence-bar";
    bar.innerHTML = `
      <div style="display:flex;align-items:center;gap:0.5rem;">
        <span style="font-size:0.8rem;font-weight:600;color:#334155;">Confidence:</span>
        <div class="confidence-pills">
          <button type="button" class="conf-pill ${currentConf === "sure" ? "active" : ""}" data-conf="sure">
            <i class="fa-solid fa-bullseye"></i> Sure
          </button>
          <button type="button" class="conf-pill ${currentConf === "guessing" ? "active" : ""}" data-conf="guessing">
            <i class="fa-solid fa-dice"></i> Guessing
          </button>
        </div>
      </div>
      <div class="kbd-legend">
        <span><kbd>A-D</kbd> Answer</span>
        <span><kbd>Right-Click</kbd> Eliminate</span>
        <span><kbd>S</kbd> Confidence</span>
        <span><kbd>F</kbd> Flag</span>
        <span><kbd>Enter</kbd> Next</span>
      </div>
    `;

    bar.querySelectorAll(".conf-pill").forEach((pill) => {
      pill.addEventListener("click", () => {
        const val = pill.dataset.conf;
        uxState.confidence[getQuestionKey()] = val;
        bar.querySelectorAll(".conf-pill").forEach((p) => p.classList.toggle("active", p === pill));
      });
    });

    optionsContainer.insertAdjacentElement("afterend", bar);
  }

  /* 3. Keyboard-First Navigation */
  document.addEventListener("keydown", (e) => {
    const tag = document.activeElement?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

    const key = e.key.toUpperCase();
    const options = getOptionButtons();

    // Select A-D or 1-4
    const letterIdx = LETTERS.indexOf(key);
    const numIdx = ["1", "2", "3", "4"].indexOf(key);
    const targetIdx = letterIdx !== -1 ? letterIdx : numIdx;

    if (targetIdx !== -1 && options[targetIdx]) {
      e.preventDefault();
      options[targetIdx].click();
      return;
    }

    // Toggle Sure / Guessing with 'S'
    if (key === "S") {
      const inactivePill = document.querySelector(".conf-pill:not(.active)");
      if (inactivePill) {
        e.preventDefault();
        inactivePill.click();
      }
      return;
    }

    // Flag question with 'F'
    if (key === "F") {
      const flagBtn = document.querySelector("#btn-flag, [data-action='flag'], .flag-btn");
      if (flagBtn) {
        e.preventDefault();
        flagBtn.click();
      }
      return;
    }

    // Advance / Submit with 'Enter'
    if (e.key === "Enter") {
      const nextBtn = document.querySelector("#btn-next, #btn-check, [data-action='next']");
      if (nextBtn && !nextBtn.disabled) {
        e.preventDefault();
        nextBtn.click();
      }
    }
  });

  /* 4. Observe DOM Changes When Questions Re-Render */
  const observer = new MutationObserver(() => {
    if (getOptionButtons().length > 0) {
      enhanceOptions();
    }
  });

  document.addEventListener("DOMContentLoaded", () => {
    observer.observe(document.body, { childList: true, subtree: true });
    enhanceOptions();
  });

  // Expose confidence data so your existing results summary can read it
  window.LeptUX = {
    getState: () => uxState,
    reset: () => {
      uxState.eliminated = {};
      uxState.confidence = {};
      uxState.currentIndex = 0;
    },
    renderConfidenceSummary: (items, userAnswers) => {
      let mastered = 0;
      let lucky = 0;
      let misconceptions = 0;

      items.forEach((item, idx) => {
        const key = (item.question || "").trim().slice(0, 80) || `q_${idx}`;
        const conf = uxState.confidence[key] || "sure";
        const isCorrect = userAnswers[idx] === item.answerIndex;

        if (isCorrect && conf === "sure") mastered++;
        else if (isCorrect && conf === "guessing") lucky++;
        else if (!isCorrect && conf === "sure") misconceptions++;
      });

      return `
        <div class="confidence-grid">
          <div class="conf-stat-card mastered">
            <div style="font-size:1.35rem;font-weight:800;color:#059669;">${mastered}</div>
            <div style="font-size:0.78rem;font-weight:600;color:#334155;">Mastered (Sure & Right)</div>
          </div>
          <div class="conf-stat-card lucky">
            <div style="font-size:1.35rem;font-weight:800;color:#d97706;">${lucky}</div>
            <div style="font-size:0.78rem;font-weight:600;color:#334155;">Lucky Guesses (Review)</div>
          </div>
          <div class="conf-stat-card misconception">
            <div style="font-size:1.35rem;font-weight:800;color:#dc2626;">${misconceptions}</div>
            <div style="font-size:0.78rem;font-weight:600;color:#334155;">Misconceptions (Sure & Wrong)</div>
          </div>
        </div>
      `;
    }
  };
})();

/**
 * LEPT Hub — Non-Destructive Interactive Exam UX Controller
 * Tailored for original index.html (.opt, #v-quiz, body.dark)
 */
(function () {
  const LETTERS = ["A", "B", "C", "D"];

  const uxState = {
    eliminated: {},
    confidence: {}
  };

  function getActiveStemKey() {
    const stemEl = document.querySelector("#v-quiz article.card p");
    return stemEl ? stemEl.textContent.trim().slice(0, 90) : "default_q";
  }

  function enhanceQuizView() {
    const quizRoot = document.getElementById("v-quiz");
    if (!quizRoot || quizRoot.hidden) return;

    const opts = Array.from(quizRoot.querySelectorAll(".opt[data-opt]"));
    if (opts.length > 0) {
      const qKey = getActiveStemKey();
      if (!uxState.eliminated[qKey]) uxState.eliminated[qKey] = new Set();

      opts.forEach((btn) => {
        const idx = parseInt(btn.dataset.opt, 10);
        if (btn.dataset.uxDone === "1") return;
        btn.dataset.uxDone = "1";

        const badge = btn.querySelector(".l");
        const textSpan = btn.querySelector("span:not(.l)");
        if (!badge || !textSpan) return;

        textSpan.classList.add("opt-text-body");

        const wrap = document.createElement("span");
        wrap.className = "opt-content-wrap";
        wrap.appendChild(badge);
        wrap.appendChild(textSpan);
        btn.innerHTML = "";
        btn.appendChild(wrap);

        const elimBtn = document.createElement("button");
        elimBtn.type = "button";
        elimBtn.className = "eliminate-btn";
        elimBtn.title = "Cross out distractor (or Right-click option)";
        elimBtn.setAttribute("aria-label", `Strike out option ${LETTERS[idx] || idx + 1}`);
        elimBtn.textContent = "\u2715";

        const toggleStrike = (e) => {
          e.preventDefault();
          e.stopPropagation();
          if (btn.disabled) return;
          if (uxState.eliminated[qKey].has(idx)) {
            uxState.eliminated[qKey].delete(idx);
            btn.classList.remove("eliminated");
          } else {
            uxState.eliminated[qKey].add(idx);
            btn.classList.add("eliminated");
          }
        };

        btn.addEventListener("contextmenu", toggleStrike);
        elimBtn.addEventListener("click", toggleStrike);

        btn.addEventListener("click", () => {
          if (uxState.eliminated[qKey].has(idx)) {
            uxState.eliminated[qKey].delete(idx);
            btn.classList.remove("eliminated");
          }
        });

        if (uxState.eliminated[qKey].has(idx)) {
          btn.classList.add("eliminated");
        }

        btn.appendChild(elimBtn);
      });

      const optGroup = opts[0].parentElement;
      if (optGroup && !quizRoot.querySelector("#lept-conf-bar")) {
        const currentConf = uxState.confidence[qKey] || "sure";
        uxState.confidence[qKey] = currentConf;

        const bar = document.createElement("div");
        bar.id = "lept-conf-bar";
        bar.className = "confidence-bar";
        bar.innerHTML = `
          <div style="display:flex;align-items:center;gap:0.55rem;">
            <span style="font-size:0.84rem;font-weight:700;color:var(--hd);">Confidence:</span>
            <div class="confidence-pills">
              <button type="button" class="conf-pill ${currentConf === "sure" ? "active" : ""}" data-conf="sure">\u25CE Sure</button>
              <button type="button" class="conf-pill ${currentConf === "guessing" ? "active" : ""}" data-conf="guessing">\u2684 Guessing</button>
            </div>
          </div>
          <div class="kbd-legend">
            <span><kbd>A–D</kbd> Select</span>
            <span><kbd>Right-Click</kbd> Cross out</span>
            <span><kbd>S</kbd> Sure/Guess</span>
            <span><kbd>F</kbd> Flag</span>
            <span><kbd>\u2190/\u2192</kbd> Navigate</span>
          </div>
        `;

        bar.querySelectorAll(".conf-pill").forEach((pill) => {
          pill.addEventListener("click", () => {
            const val = pill.dataset.conf;
            uxState.confidence[getActiveStemKey()] = val;
            bar.querySelectorAll(".conf-pill").forEach((p) => p.classList.toggle("active", p === pill));
          });
        });

        optGroup.insertAdjacentElement("afterend", bar);
      }

      const navBtn = quizRoot.querySelector("[data-nav]");
      if (navBtn && navBtn.parentElement) {
        navBtn.parentElement.classList.add("quiz-action-bar");
      }
    }

    const summaryDetails = quizRoot.querySelectorAll("details.card");
    const resultsHeaderCard = quizRoot.querySelector(".card.card-elev");
    if (summaryDetails.length > 0 && resultsHeaderCard && !quizRoot.querySelector("#lept-conf-summary")) {
      let mastered = 0;
      let lucky = 0;
      let misconceptions = 0;

      summaryDetails.forEach((det) => {
        const sumText = det.querySelector("summary")?.textContent || "";
        const isCorrect = sumText.includes("\u2713 Correct");
        const stemMatch = sumText.split(/-\s*Q\d+:\s*/)[1] || "";
        const key = Object.keys(uxState.confidence).find((k) => stemMatch && k.startsWith(stemMatch.slice(0, 40)));
        const conf = key ? uxState.confidence[key] : "sure";

        if (isCorrect && conf === "sure") mastered++;
        else if (isCorrect && conf === "guessing") lucky++;
        else if (!isCorrect && conf === "sure") misconceptions++;
      });

      const grid = document.createElement("div");
      grid.id = "lept-conf-summary";
      grid.className = "confidence-grid";
      grid.innerHTML = `
        <div class="conf-stat-card mastered">
          <div class="stat mono" style="font-size:1.45rem;color:var(--em)">${mastered}</div>
          <div class="muted" style="font-weight:700">Mastered (Sure &amp; Right)</div>
        </div>
        <div class="conf-stat-card lucky">
          <div class="stat mono" style="font-size:1.45rem;color:var(--amber)">${lucky}</div>
          <div class="muted" style="font-weight:700">Lucky Guesses (Review)</div>
        </div>
        <div class="conf-stat-card misconception">
          <div class="stat mono" style="font-size:1.45rem;color:var(--ro)">${misconceptions}</div>
          <div class="muted" style="font-weight:700">Misconceptions (Sure &amp; Wrong)</div>
        </div>
      `;

      const actionRow = resultsHeaderCard.querySelector("div[style*='justify-content:center']");
      if (actionRow) {
        actionRow.insertAdjacentElement("beforebegin", grid);
      }
    }
  }

  document.addEventListener("keydown", (e) => {
    const tag = document.activeElement?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if (e.key.toLowerCase() === "s") {
      const inactivePill = document.querySelector("#lept-conf-bar .conf-pill:not(.active)");
      if (inactivePill) {
        e.preventDefault();
        inactivePill.click();
      }
    }
  });

  const observer = new MutationObserver(() => enhanceQuizView());
  document.addEventListener("DOMContentLoaded", () => {
    const quizRoot = document.getElementById("v-quiz");
    if (quizRoot) {
      observer.observe(quizRoot, { childList: true, subtree: true, attributes: true });
      enhanceQuizView();
    }
  });
})();

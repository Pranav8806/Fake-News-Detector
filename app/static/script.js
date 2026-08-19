// ===================== Particle background =====================
(function initParticles() {
  const canvas = document.getElementById("particle-canvas");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  let particles = [];
  let width, height;

  function resize() {
    width = canvas.width = window.innerWidth;
    height = canvas.height = window.innerHeight;
  }
  window.addEventListener("resize", resize);
  resize();

  const COUNT = Math.min(60, Math.floor((window.innerWidth * window.innerHeight) / 20000));
  const colors = ["rgba(0,229,255,", "rgba(138,107,255,", "rgba(255,77,141,"];

  function makeParticle() {
    return {
      x: Math.random() * width,
      y: Math.random() * height,
      r: Math.random() * 1.8 + 0.6,
      vx: (Math.random() - 0.5) * 0.25,
      vy: (Math.random() - 0.5) * 0.25,
      color: colors[Math.floor(Math.random() * colors.length)],
      alpha: Math.random() * 0.5 + 0.15,
    };
  }
  for (let i = 0; i < COUNT; i++) particles.push(makeParticle());

  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function tick() {
    ctx.clearRect(0, 0, width, height);
    for (const p of particles) {
      if (!reduceMotion) {
        p.x += p.vx; p.y += p.vy;
        if (p.x < 0) p.x = width;
        if (p.x > width) p.x = 0;
        if (p.y < 0) p.y = height;
        if (p.y > height) p.y = 0;
      }
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fillStyle = p.color + p.alpha + ")";
      ctx.fill();
    }
    for (let i = 0; i < particles.length; i++) {
      for (let j = i + 1; j < particles.length; j++) {
        const a = particles[i], b = particles[j];
        const dx = a.x - b.x, dy = a.y - b.y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist < 120) {
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.strokeStyle = `rgba(0,229,255,${0.06 * (1 - dist / 120)})`;
          ctx.lineWidth = 1;
          ctx.stroke();
        }
      }
    }
    if (!reduceMotion) requestAnimationFrame(tick);
  }
  tick();
})();

// ===================== Main app logic =====================
(function initApp() {
  const HISTORY_KEY = "fakeNewsDetectorHistory";
  const HISTORY_LIMIT = 10;
  const SHORT_TEXT_WORD_THRESHOLD = 40;

  // Elements
  const input = document.getElementById("article-input");
  const urlInput = document.getElementById("url-input");
  const predictBtn = document.getElementById("predict-btn");
  const analyzeUrlBtn = document.getElementById("analyze-url-btn");
  const clearBtn = document.getElementById("clear-btn");
  const sampleBtn = document.getElementById("sample-btn");
  const charCount = document.getElementById("char-count");
  const wordCount = document.getElementById("word-count");
  const scanLine = document.getElementById("scan-line");
  const scanStatus = document.getElementById("scan-status");
  const resultCard = document.getElementById("result-card");
  const resultTag = document.getElementById("result-tag");
  const confidenceValue = document.getElementById("confidence-value");
  const confidenceBarFill = document.getElementById("confidence-bar-fill");
  const resultNote = document.getElementById("result-note");
  const errorBanner = document.getElementById("error-banner");
  const shortTextWarning = document.getElementById("short-text-warning");
  const explanationBox = document.getElementById("explanation-box");
  const explanationTitle = document.getElementById("explanation-title");
  const explanationChips = document.getElementById("explanation-chips");
  const explanationUnavailable = document.getElementById("explanation-unavailable");
  const downloadReportBtn = document.getElementById("download-report-btn");
  const historyList = document.getElementById("history-list");
  const historyEmpty = document.getElementById("history-empty");
  const clearHistoryBtn = document.getElementById("clear-history-btn");
  const tabText = document.getElementById("tab-text");
  const tabUrl = document.getElementById("tab-url");
  const panelText = document.getElementById("mode-panel-text");
  const panelUrl = document.getElementById("mode-panel-url");

  if (!input || !predictBtn) return; // safety guard

  const SAMPLE_TEXTS = [
    "BREAKING: Anonymous insider reveals secret government program that mainstream media refuses to cover, claiming shadowy officials have been hiding the truth from the public for over a decade with zero verifiable evidence provided.",
    "Reuters — The Federal Reserve announced on Wednesday it would hold interest rates steady, citing continued uncertainty in labor market data and inflation trends. Officials said further decisions would depend on upcoming economic reports.",
  ];

  let lastResult = null; // used for the download-report button

  // ---------------- Tabs ----------------
  function setMode(mode) {
    const isText = mode === "text";
    tabText.classList.toggle("active", isText);
    tabUrl.classList.toggle("active", !isText);
    panelText.classList.toggle("hidden", !isText);
    panelUrl.classList.toggle("hidden", isText);
    hideError();
    resetResult();
  }
  tabText.addEventListener("click", () => setMode("text"));
  tabUrl.addEventListener("click", () => setMode("url"));

  // ---------------- Counters ----------------
  function updateCounts() {
    const text = input.value;
    charCount.textContent = text.length;
    wordCount.textContent = text.trim() ? text.trim().split(/\s+/).length : 0;
  }
  input.addEventListener("input", updateCounts);
  updateCounts();

  // ---------------- Error / result helpers ----------------
  function showError(message) {
    errorBanner.textContent = message;
    errorBanner.classList.add("visible");
  }
  function hideError() { errorBanner.classList.remove("visible"); }

  function resetResult() {
    resultCard.classList.remove("visible");
    resultTag.className = "result-tag";
    confidenceBarFill.className = "confidence-bar-fill";
    confidenceBarFill.style.width = "0%";
    shortTextWarning.classList.remove("visible");
    explanationBox.classList.remove("visible");
    explanationChips.innerHTML = "";
    explanationUnavailable.textContent = "";
  }

  function renderExplanation(explanation) {
    explanationChips.innerHTML = "";
    explanationUnavailable.textContent = "";

    if (!explanation) {
      explanationTitle.textContent = "Why this prediction?";
      explanationUnavailable.textContent =
        "This model type doesn't expose per-word explanations (only linear models like Logistic Regression, or Random Forest, support this). Retrain with Logistic Regression if you want this feature.";
      explanationBox.classList.add("visible");
      return;
    }

    if (explanation.method === "linear_weights") {
      explanationTitle.textContent = "Words that influenced this prediction:";
      explanation.fake_words.forEach(w => {
        const chip = document.createElement("span");
        chip.className = "chip fake-chip";
        chip.textContent = w;
        explanationChips.appendChild(chip);
      });
      explanation.real_words.forEach(w => {
        const chip = document.createElement("span");
        chip.className = "chip real-chip";
        chip.textContent = w;
        explanationChips.appendChild(chip);
      });
      if (explanation.fake_words.length === 0 && explanation.real_words.length === 0) {
        explanationUnavailable.textContent = "No strongly influential words found for this text.";
      }
    } else if (explanation.method === "feature_importance") {
      explanationTitle.textContent = "Most influential words (Random Forest):";
      explanation.top_words.forEach(w => {
        const chip = document.createElement("span");
        chip.className = "chip neutral-chip";
        chip.textContent = w;
        explanationChips.appendChild(chip);
      });
    }
    explanationBox.classList.add("visible");
  }

  function applyResult(data, sourceText) {
    const isFake = data.label === "FAKE";
    resultTag.textContent = isFake ? "🚩 Likely FAKE" : "✅ Likely REAL";
    resultTag.classList.add(isFake ? "fake" : "real");
    confidenceValue.textContent = data.confidence + "%";
    confidenceBarFill.classList.add(isFake ? "fake" : "real");

    resultNote.textContent = isFake
      ? "This article shares statistical patterns with known unreliable sources. Verify with fact-checking sources before sharing."
      : "This article's writing patterns align with reliable news sources. This is not a guarantee of factual accuracy.";

    resultCard.classList.add("visible");
    requestAnimationFrame(() => {
      confidenceBarFill.style.width = data.confidence + "%";
    });

    const wc = data.word_count || sourceText.trim().split(/\s+/).filter(Boolean).length;
    if (wc < SHORT_TEXT_WORD_THRESHOLD) {
      shortTextWarning.classList.add("visible");
    }

    renderExplanation(data.explanation);

    lastResult = {
      label: data.label,
      confidence: data.confidence,
      text: sourceText,
      timestamp: new Date().toISOString(),
    };
    saveToHistory(lastResult);
  }

  // ---------------- History (localStorage) ----------------
  function loadHistory() {
    try {
      return JSON.parse(localStorage.getItem(HISTORY_KEY)) || [];
    } catch {
      return [];
    }
  }

  function saveToHistory(entry) {
    const history = loadHistory();
    history.unshift(entry);
    while (history.length > HISTORY_LIMIT) history.pop();
    localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
    renderHistory();
  }

  function renderHistory() {
    const history = loadHistory();
    historyList.innerHTML = "";

    if (history.length === 0) {
      historyEmpty.style.display = "block";
      return;
    }
    historyEmpty.style.display = "none";

    history.forEach(entry => {
      const item = document.createElement("div");
      item.className = "history-item";

      const textSpan = document.createElement("span");
      textSpan.className = "history-item-text";
      textSpan.textContent = entry.text.slice(0, 80);

      const tag = document.createElement("span");
      tag.className = "history-item-tag " + (entry.label === "FAKE" ? "fake" : "real");
      tag.textContent = `${entry.label} · ${entry.confidence}%`;

      const time = document.createElement("span");
      time.className = "history-item-time";
      const d = new Date(entry.timestamp);
      time.textContent = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

      item.appendChild(textSpan);
      item.appendChild(tag);
      item.appendChild(time);

      item.addEventListener("click", () => {
        setMode("text");
        input.value = entry.text;
        updateCounts();
      });

      historyList.appendChild(item);
    });
  }

  clearHistoryBtn.addEventListener("click", () => {
    localStorage.removeItem(HISTORY_KEY);
    renderHistory();
  });

  renderHistory();

  // ---------------- Download report ----------------
  downloadReportBtn.addEventListener("click", () => {
    if (!lastResult) return;
    const report = [
      "FAKE NEWS DETECTOR — ANALYSIS REPORT",
      "=".repeat(40),
      `Date: ${new Date(lastResult.timestamp).toLocaleString()}`,
      `Prediction: ${lastResult.label}`,
      `Confidence: ${lastResult.confidence}%`,
      "",
      "Analyzed text:",
      lastResult.text,
      "",
      "---",
      "Note: this is a statistical pattern classifier, not a fact-checker.",
    ].join("\n");

    const blob = new Blob([report], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `fake-news-report-${Date.now()}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  });

  // ---------------- Clear / Sample ----------------
  clearBtn.addEventListener("click", () => {
    input.value = "";
    updateCounts();
    resetResult();
    hideError();
    input.focus();
  });

  sampleBtn.addEventListener("click", () => {
    const sample = SAMPLE_TEXTS[Math.floor(Math.random() * SAMPLE_TEXTS.length)];
    input.value = sample;
    updateCounts();
    resetResult();
    hideError();
  });

  // ---------------- Predict (text) ----------------
  async function runPrediction() {
    const text = input.value.trim();
    hideError();

    if (!text) {
      showError("Please paste some article text before predicting.");
      return;
    }

    setBusy(true, predictBtn);
    resetResult();

    try {
      const res = await fetch("/predict", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      const data = await res.json();

      if (!res.ok) {
        showError(data.error || "Something went wrong. Please try again.");
        return;
      }
      applyResult(data, text);
    } catch (err) {
      showError("Could not reach the prediction server. Is the Flask app running?");
    } finally {
      setBusy(false, predictBtn);
    }
  }

  // ---------------- Analyze (URL) ----------------
  async function runUrlAnalysis() {
    const url = urlInput.value.trim();
    hideError();

    if (!url) {
      showError("Please paste a URL first.");
      return;
    }

    setBusy(true, analyzeUrlBtn);
    resetResult();

    try {
      const res = await fetch("/analyze-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
      });
      const data = await res.json();

      if (!res.ok) {
        showError(data.error || "Couldn't analyze that URL.");
        return;
      }
      applyResult(data, data.extracted_text || url);
    } catch (err) {
      showError("Could not reach the prediction server. Is the Flask app running?");
    } finally {
      setBusy(false, analyzeUrlBtn);
    }
  }

  function setBusy(isBusy, btn) {
    btn.disabled = isBusy;
    scanLine.classList.toggle("active", isBusy);
    scanStatus.textContent = isBusy ? "Analyzing..." : "Idle";
    scanStatus.classList.toggle("analyzing", isBusy);
  }

  predictBtn.addEventListener("click", runPrediction);
  analyzeUrlBtn.addEventListener("click", runUrlAnalysis);

  input.addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") runPrediction();
  });
  urlInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") runUrlAnalysis();
  });
})();

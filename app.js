const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

const STORAGE_KEY = "toeic_vocab_state_v1";

/** @typedef {{word: string, gloss: string, detail: string}} VocabItem */

/** @type {{known: Record<string, 1>, pos: number, onlyUnknown: boolean, shuffled: boolean, quizCorrect: Record<string, number>}} */
let state = {
  known: {},
  pos: 0,
  onlyUnknown: false,
  shuffled: false,
  quizCorrect: {}
};

/** @type {VocabItem[]} */
let allItems = [];

/** @type {number[]} */
let deck = [];

let currentTab = "flash";
let flipped = false;

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") state = { ...state, ...parsed };
  } catch (_) {}
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function clamp(n, a, b) {
  return Math.max(a, Math.min(b, n));
}

function shuffleArray(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function normalize(s) {
  return (s || "").trim().toLowerCase();
}

function buildDeck() {
  const q = normalize($("#search").value);
  const onlyUnknown = !!state.onlyUnknown;

  deck = [];
  for (let i = 0; i < allItems.length; i++) {
    const it = allItems[i];
    if (onlyUnknown && state.known[it.word]) continue;
    if (q) {
      const hay = `${it.word}\n${it.gloss}\n${it.detail}`.toLowerCase();
      if (!hay.includes(q)) continue;
    }
    deck.push(i);
  }

  if (state.shuffled) shuffleArray(deck);

  if (deck.length === 0) {
    state.pos = 0;
  } else {
    state.pos = clamp(state.pos, 0, deck.length - 1);
  }
}

function updateStats() {
  const knownCount = Object.keys(state.known || {}).length;
  $("#statKnown").textContent = `${knownCount} / ${allItems.length}`;
  if (deck.length === 0) {
    $("#statPos").textContent = `0 / 0`;
  } else {
    $("#statPos").textContent = `${state.pos + 1} / ${deck.length}`;
  }

  const onlyUnknown = !!state.onlyUnknown;
  $("#btnOnlyUnknown").textContent = onlyUnknown ? "显示全部" : "只看未掌握";
  $("#btnShuffle").textContent = state.shuffled ? "取消随机" : "随机";
}

function setFlipped(next) {
  flipped = next;
  $("#detail").classList.toggle("show", flipped);
}

function currentItem() {
  if (!deck.length) return null;
  const idx = deck[state.pos];
  return allItems[idx] || null;
}

function renderFlash() {
  const it = currentItem();
  if (!it) {
    $("#word").textContent = "没有匹配的单字";
    $("#gloss").textContent = "请清除搜索或取消过滤后再试。";
    $("#detail").textContent = "";
    $("#btnPrev").disabled = true;
    $("#btnNext").disabled = true;
    $("#btnKnown").disabled = true;
    setFlipped(false);
    updateStats();
    return;
  }

  $("#word").textContent = it.word;
  $("#gloss").textContent = it.gloss;
  $("#detail").textContent = it.detail;

  $("#btnPrev").disabled = state.pos <= 0;
  $("#btnNext").disabled = state.pos >= deck.length - 1;

  const isKnown = !!state.known[it.word];
  $("#btnKnown").textContent = isKnown ? "取消已掌握" : "标记已掌握";
  $("#btnKnown").classList.toggle("primary", !isKnown);

  updateStats();
}

function goto(delta) {
  if (!deck.length) return;
  state.pos = clamp(state.pos + delta, 0, deck.length - 1);
  setFlipped(false);
  saveState();
  renderFlash();
  renderQuizPrompt();
}

function toggleKnown() {
  const it = currentItem();
  if (!it) return;
  if (state.known[it.word]) delete state.known[it.word];
  else state.known[it.word] = 1;
  saveState();
  buildDeck();
  renderFlash();
  renderQuizPrompt();
}

function renderQuizPrompt() {
  const it = currentItem();
  if (!it) {
    $("#quizGloss").textContent = "没有题目";
    $("#quizFeedback").textContent = "";
    return;
  }
  $("#quizGloss").textContent = it.gloss;
  $("#quizFeedback").textContent = "";
  $("#quizFeedback").className = "feedback";
  $("#quizInput").value = "";
}

function checkQuiz() {
  const it = currentItem();
  if (!it) return;
  const ans = normalize($("#quizInput").value);
  const target = normalize(it.word);

  if (!ans) return;

  const ok = ans === target;
  $("#quizFeedback").textContent = ok ? "正确" : `不对。正确答案：${it.word}`;
  $("#quizFeedback").className = `feedback ${ok ? "ok" : "bad"}`;

  if (ok) {
    state.quizCorrect[it.word] = (state.quizCorrect[it.word] || 0) + 1;
    // If user answers correctly a few times, auto-mark as known.
    if (state.quizCorrect[it.word] >= 3) state.known[it.word] = 1;
    saveState();
    buildDeck();
  }
}

function showTab(name) {
  currentTab = name;
  $$(".tab").forEach((t) => t.classList.toggle("active", t.dataset.tab === name));
  $("#viewFlash").style.display = name === "flash" ? "" : "none";
  $("#viewQuiz").style.display = name === "quiz" ? "" : "none";
  if (name === "quiz") $("#quizInput").focus();
}

async function loadData() {
  const res = await fetch("./data/vocab.json", { cache: "no-store" });
  if (!res.ok) throw new Error(`Failed to load vocab.json (${res.status})`);
  /** @type {VocabItem[]} */
  const data = await res.json();
  allItems = Array.isArray(data) ? data : [];
}

function initInstallHint() {
  const hint = $("#installHint");

  // Chrome/Android: show hint when beforeinstallprompt is available.
  window.addEventListener("beforeinstallprompt", () => {
    hint.classList.add("show");
  });

  // iOS doesn't fire beforeinstallprompt; still show a generic hint.
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
  if (isIOS) hint.classList.add("show");
}

function initEvents() {
  $("#btnPrev").addEventListener("click", () => goto(-1));
  $("#btnNext").addEventListener("click", () => goto(1));
  $("#btnFlip").addEventListener("click", () => setFlipped(!flipped));
  $("#btnKnown").addEventListener("click", () => toggleKnown());

  $("#btnShuffle").addEventListener("click", () => {
    state.shuffled = !state.shuffled;
    state.pos = 0;
    saveState();
    buildDeck();
    renderFlash();
    renderQuizPrompt();
  });

  $("#btnOnlyUnknown").addEventListener("click", () => {
    state.onlyUnknown = !state.onlyUnknown;
    state.pos = 0;
    saveState();
    buildDeck();
    renderFlash();
    renderQuizPrompt();
  });

  $("#btnReset").addEventListener("click", () => {
    if (!confirm("确定要清空已掌握与测验记录吗？")) return;
    state.known = {};
    state.quizCorrect = {};
    state.pos = 0;
    state.onlyUnknown = false;
    state.shuffled = false;
    saveState();
    buildDeck();
    renderFlash();
    renderQuizPrompt();
  });

  $("#search").addEventListener("input", () => {
    state.pos = 0;
    saveState();
    buildDeck();
    renderFlash();
    renderQuizPrompt();
  });

  $("#btnClearSearch").addEventListener("click", () => {
    $("#search").value = "";
    state.pos = 0;
    saveState();
    buildDeck();
    renderFlash();
    renderQuizPrompt();
  });

  $$(".tab").forEach((t) =>
    t.addEventListener("click", () => {
      showTab(t.dataset.tab);
    })
  );

  $("#viewFlash").addEventListener("click", (e) => {
    // Avoid toggling when user clicks buttons
    if (e.target.closest("button, input, a")) return;
    setFlipped(!flipped);
  });

  $("#btnQuizCheck").addEventListener("click", checkQuiz);
  $("#btnQuizSkip").addEventListener("click", () => goto(1));
  $("#btnQuizShow").addEventListener("click", () => {
    const it = currentItem();
    if (!it) return;
    $("#quizFeedback").textContent = `答案：${it.word}`;
    $("#quizFeedback").className = "feedback";
  });

  $("#quizInput").addEventListener("keydown", (e) => {
    if (e.key === "Enter") checkQuiz();
  });

  window.addEventListener("keydown", (e) => {
    if (currentTab !== "flash") return;
    if (e.key === "ArrowLeft") goto(-1);
    else if (e.key === "ArrowRight") goto(1);
    else if (e.key === " ") {
      e.preventDefault();
      setFlipped(!flipped);
    }
  });
}

async function init() {
  loadState();
  initInstallHint();

  try {
    await loadData();
  } catch (err) {
    $("#word").textContent = "载入失败";
    $("#gloss").textContent = String(err);
    return;
  }

  buildDeck();
  renderFlash();
  renderQuizPrompt();
  initEvents();

  // Register Service Worker for offline use
  if ("serviceWorker" in navigator) {
    try {
      await navigator.serviceWorker.register("./service-worker.js");
    } catch (_) {
      // Ignore
    }
  }
}

init();


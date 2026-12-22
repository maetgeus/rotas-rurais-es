const API_URL = "https://augtilvwfxjcmawlbmjj.supabase.co/functions/v1/elizabet-api";
const PAINEL_JSON_URL = "https://raw.githubusercontent.com/maetgeus/rotas-rurais-es/main/data/dados_painel.json";

const CAT_LABELS = {
  diario: "🔥 Diário",
  duelo: "⚔️ Duelo",
  municipio: "📍 Município",
  zebra: "🦓 Zebra",
  meta: "🎯 Meta",
  especial: "⚡ Especial",
};

// Fallback real 30-day totals in case JSON fetch is slow/blocked
const FALLBACK_PROD_30D = {
  helena: 5223,
  gabrielle: 4926,
  neide: 4907,
  marcia: 2987,
  helder: 2876,
  bete: 2768,
};

let STATE = { markets: [], stats: {} };
let PROD_30D = { ...FALLBACK_PROD_30D };
let PAINEL_DATA = null;
let activeCategory = "all";
let selectedBet = null;

function esc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function norm(str) {
  return String(str || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function fmtELZ(v) {
  const n = Number(v || 0);
  const str = Number.isInteger(n)
    ? n.toLocaleString("pt-BR")
    : n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${str} ELZ`;
}

// Bete's eyes follow the mouse pointer
function initEyeTracking() {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const pupils = [
    document.getElementById("pupil-left"),
    document.getElementById("pupil-right"),
  ].filter(Boolean);

  window.addEventListener("mousemove", (e) => {
    for (const pupil of pupils) {
      const eye = pupil.parentElement;
      const rect = eye.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const angle = Math.atan2(e.clientY - cy, e.clientX - cx);
      const maxX = rect.width * 0.22;
      const maxY = rect.height * 0.18;
      const dx = Math.cos(angle) * maxX;
      const dy = Math.sin(angle) * maxY;
      pupil.style.transform = `translate3d(${dx.toFixed(2)}px, ${dy.toFixed(2)}px, 0)`;
    }
  }, { passive: true });
}

async function loadPanelAnalysis() {
  let data = null;
  try {
    const r = await fetch("../data/dados_painel.json");
    if (r.ok) data = await r.json();
  } catch { /* fallback */ }
  if (!data) {
    try {
      const r = await fetch(PAINEL_JSON_URL);
      if (r.ok) data = await r.json();
    } catch { /* ignore */ }
  }
  if (!data) return;

  PAINEL_DATA = data;
  const map = {};
  for (const b of data.bolsistas || []) {
    const total30 = (b.ultimos_30_dias || []).reduce((acc, d) => acc + Number(d.qtd || 0), 0);
    if (b.nome && total30 > 0) {
      map[norm(b.nome)] = total30;
    }
  }
  if (Object.keys(map).length >= 2) {
    PROD_30D = map;
  }
}

function probToOdd(prob) {
  const p = Math.max(0.08, Math.min(0.88, prob));
  return Math.max(1.12, Math.min(12.0, (1 / p) * 0.94)).toFixed(2);
}

// Analytical odds from 30-day data
function calcOptionOdd(market, opt, options, marketStats) {
  // 1) Bolsistas markets: power-weighted 30-day production so favorites vs underdogs stand out clearly
  const matched = options.map((o) => PROD_30D[norm(o.label)] || 0);
  const allBolsistas = options.length >= 2 && matched.every((v) => v > 0);
  if (allBolsistas) {
    // Exponent 1.55 accentuates real 30-day strength gap (favorites ~2.9x, underdogs ~8.5x)
    const weights = matched.map((v) => Math.pow(v, 1.55));
    const sumW = weights.reduce((a, b) => a + b, 0);
    const idx = options.findIndex((o) => o.id === opt.id);
    return probToOdd(weights[idx] / sumW);
  }

  // 2) Team daily goal market (e.g. "bate 1.800 pontos")
  const titleN = norm(market.title);
  if (options.length === 2 && (titleN.includes("meta") || titleN.includes("1.800") || titleN.includes("1800"))) {
    let probYes = 0.42;
    const days = (PAINEL_DATA?.ultimos_30_dias_geo || []).filter((d) => Number(d.qtd || 0) > 0);
    if (days.length >= 5) {
      const hits = days.filter((d) => Number(d.qtd || 0) >= 1800).length;
      probYes = (hits + 1) / (days.length + 2);
    }
    const isYes = norm(opt.label).includes("sim") || norm(opt.label).includes("bate");
    return probToOdd(isYes ? probYes : 1 - probYes);
  }

  // 3) Individual 500+ points zebra market
  if (options.length === 2 && titleN.includes("500")) {
    let probYes = 0.32;
    const bols = PAINEL_DATA?.bolsistas || [];
    if (bols.length) {
      const byDate = {};
      for (const b of bols) {
        for (const d of b.ultimos_30_dias || []) {
          if (Number(d.qtd || 0) > 0) {
            byDate[d.data] = Math.max(byDate[d.data] || 0, Number(d.qtd || 0));
          }
        }
      }
      const maxes = Object.values(byDate);
      if (maxes.length >= 5) {
        const hits = maxes.filter((v) => v >= 500).length;
        probYes = (hits + 1) / (maxes.length + 2);
      }
    }
    const isYes = norm(opt.label).includes("sim") || norm(opt.label).includes("passa");
    return probToOdd(isYes ? probYes : 1 - probYes);
  }

  // 4) Fallback: bet-pool odds
  const total = marketStats?.total || 0;
  const count = marketStats?.by_option?.[opt.id] || 0;
  if (!total) return Math.max(1.5, options.length * 0.92).toFixed(2);
  const share = (count + 0.5) / (total + options.length * 0.5);
  return probToOdd(share);
}

async function loadData() {
  try {
    const [res] = await Promise.all([
      fetch(API_URL, { method: "GET" }),
      PAINEL_DATA ? Promise.resolve() : loadPanelAnalysis(),
    ]);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    STATE = await res.json();
    renderCategories();
    renderMarkets();
  } catch (err) {
    document.getElementById("markets-list").innerHTML =
      `<div class="empty-state">Erro ao carregar apostas: ${esc(err.message)}</div>`;
  }
}

function getOpenMarkets() {
  return (STATE.markets || []).filter((m) => m.status === "open");
}

function renderCategories() {
  const bar = document.getElementById("cat-bar");
  const open = getOpenMarkets();
  const cats = Array.from(new Set(open.map((m) => m.category || "diario")));

  const chips = [
    `<button class="cat-chip ${activeCategory === "all" ? "active" : ""}" data-cat="all">Todas</button>`,
    ...cats.map((c) => `
      <button class="cat-chip ${activeCategory === c ? "active" : ""}" data-cat="${esc(c)}">
        ${esc(CAT_LABELS[c] || c)}
      </button>
    `),
  ];
  bar.innerHTML = chips.join("");
}

function renderMarkets() {
  const container = document.getElementById("markets-list");
  let list = getOpenMarkets();
  if (activeCategory !== "all") {
    list = list.filter((m) => (m.category || "diario") === activeCategory);
  }

  if (!list.length) {
    container.innerHTML = `<div class="empty-state">Nenhuma aposta aberta no momento 🍀</div>`;
    return;
  }

  container.innerHTML = list.map((m) => {
    const st = STATE.stats?.[m.id] || { total: 0, by_option: {} };
    const options = Array.isArray(m.options) ? m.options : [];
    const catLabel = CAT_LABELS[m.category] || "🍀 Bolão";

    const optsHtml = options.map((opt) => {
      const odd = calcOptionOdd(m, opt, options, st);
      return `
        <button
          class="opt-btn"
          data-market-id="${esc(m.id)}"
          data-opt-id="${esc(opt.id)}"
          data-opt-label="${esc(opt.label)}"
          data-opt-odd="${odd}"
        >
          <span class="opt-label">${esc(opt.label)}</span>
          <span class="opt-odd">${odd}x</span>
        </button>`;
    }).join("");

    return `
      <article class="market-card">
        <div class="market-head">
          <span class="cat-tag">${esc(catLabel)}</span>
          <span class="bet-count">${st.total} ${st.total === 1 ? "aposta" : "apostas"}</span>
        </div>
        <h2 class="market-title">${esc(m.title)}</h2>
        <div class="options-grid">${optsHtml}</div>
      </article>`;
  }).join("");

  container.querySelectorAll(".opt-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      openBetModal({
        marketId: btn.dataset.marketId,
        optionId: btn.dataset.optId,
        optionLabel: btn.dataset.optLabel,
        odd: Number(btn.dataset.optOdd),
      });
    });
  });
}

function updateEstimatedReturn() {
  if (!selectedBet) return;
  const stakeEl = document.getElementById("bet-stake");
  const retEl = document.getElementById("slip-return");
  if (!stakeEl || !retEl) return;
  const stake = Math.max(0, Number(stakeEl.value) || 0);
  retEl.textContent = fmtELZ(stake * selectedBet.odd);
}

function openBetModal(bet) {
  selectedBet = bet;
  document.getElementById("slip-option-label").textContent = bet.optionLabel;
  document.getElementById("slip-option-odd").textContent = `${bet.odd.toFixed(2)}x`;

  const savedName = localStorage.getItem("elizabet_name") || "";
  const savedEmail = localStorage.getItem("elizabet_email") || "";
  document.getElementById("bettor-name").value = savedName;
  document.getElementById("bettor-email").value = savedEmail;
  document.getElementById("bet-stake").value = "10";
  document.querySelectorAll(".stake-chip").forEach((c) => c.classList.toggle("active", c.dataset.val === "10"));
  updateEstimatedReturn();

  const msg = document.getElementById("form-msg");
  msg.className = "form-msg";
  msg.textContent = "";

  document.getElementById("bet-modal").classList.add("open");
  setTimeout(() => {
    (savedName ? document.getElementById("bet-stake") : document.getElementById("bettor-name")).focus();
  }, 40);
}

function closeBetModal() {
  document.getElementById("bet-modal").classList.remove("open");
  selectedBet = null;
}

document.getElementById("cat-bar").addEventListener("click", (e) => {
  const btn = e.target.closest(".cat-chip");
  if (!btn) return;
  activeCategory = btn.dataset.cat;
  renderCategories();
  renderMarkets();
});

document.getElementById("stake-presets")?.addEventListener("click", (e) => {
  const chip = e.target.closest(".stake-chip");
  if (!chip) return;
  const stakeEl = document.getElementById("bet-stake");
  if (stakeEl) stakeEl.value = chip.dataset.val;
  document.querySelectorAll(".stake-chip").forEach((c) => c.classList.toggle("active", c === chip));
  updateEstimatedReturn();
});

document.getElementById("bet-stake")?.addEventListener("input", () => {
  const val = document.getElementById("bet-stake")?.value;
  document.querySelectorAll(".stake-chip").forEach((c) => c.classList.toggle("active", c.dataset.val === val));
  updateEstimatedReturn();
});

document.getElementById("btn-close-modal").addEventListener("click", closeBetModal);
document.getElementById("bet-modal").addEventListener("click", (e) => {
  if (e.target.id === "bet-modal") closeBetModal();
});

document.getElementById("bet-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!selectedBet) return;

  const name = document.getElementById("bettor-name").value.trim();
  const email = document.getElementById("bettor-email").value.trim();
  const stake = Math.max(1, Number(document.getElementById("bet-stake").value) || 10);
  const btn = document.getElementById("btn-submit-bet");
  const msg = document.getElementById("form-msg");

  btn.disabled = true;
  btn.textContent = "Enviando...";
  msg.className = "form-msg";

  try {
    const res = await fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "place_bet",
        market_id: selectedBet.marketId,
        option_id: selectedBet.optionId,
        bettor_name: name,
        bettor_email: email,
        stake,
        odd: selectedBet.odd,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Erro ao apostar.");

    localStorage.setItem("elizabet_name", name);
    localStorage.setItem("elizabet_email", email);

    msg.className = "form-msg ok";
    msg.textContent = data.email_sent
      ? "Aposta confirmada! Enviamos no seu e-mail 🍀"
      : "Aposta registrada! 🍀";

    await loadData();
    setTimeout(closeBetModal, 1600);
  } catch (err) {
    msg.className = "form-msg err";
    msg.textContent = err.message;
  } finally {
    btn.disabled = false;
    btn.textContent = "Apostar 🍀";
  }
});

initEyeTracking();
loadData();

const API_URL = "https://augtilvwfxjcmawlbmjj.supabase.co/functions/v1/elizabet-api";

const CAT_LABELS = {
  diario: "🔥 Diário",
  municipio: "📍 Município",
  meta: "🎯 Meta",
  especial: "⭐ Especial",
};

let STATE = { markets: [], stats: {}, recent_bets: [], leaderboard: [] };
let currentFilter = "open";
let selectedBet = null; // { marketId, marketTitle, optionId, optionLabel }

function esc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function calcOdd(total, optCount, numOptions) {
  if (!total || total < 1) {
    return (Math.max(1.5, numOptions * 0.9)).toFixed(2);
  }
  const share = (optCount + 0.5) / (total + numOptions * 0.5);
  const odd = Math.max(1.15, Math.min(15.0, 1 / share));
  return odd.toFixed(2);
}

function fmtTime(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

async function loadData() {
  try {
    const res = await fetch(API_URL, { method: "GET" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    STATE = await res.json();
    renderAll();
  } catch (err) {
    document.getElementById("markets-list").innerHTML =
      `<div class="empty-state">Erro ao carregar mercados: ${esc(err.message)}</div>`;
  }
}

function renderAll() {
  const openCount = STATE.markets.filter((m) => m.status === "open").length;
  const totalBets = Object.values(STATE.stats || {}).reduce((acc, s) => acc + (s.total || 0), 0);
  document.getElementById("stat-open").textContent = openCount;
  document.getElementById("stat-bets").textContent = totalBets;

  renderMarkets();
  renderLeaderboard();
  renderRecent();
}

function renderMarkets() {
  const container = document.getElementById("markets-list");
  let list = STATE.markets || [];

  if (currentFilter === "open") {
    list = list.filter((m) => m.status === "open" || m.status === "closed");
  } else if (currentFilter === "settled") {
    list = list.filter((m) => m.status === "settled");
  }

  if (!list.length) {
    container.innerHTML = `<div class="empty-state">Nenhum mercado encontrado nesta aba 🍀</div>`;
    return;
  }

  container.innerHTML = list.map((m) => {
    const st = STATE.stats[m.id] || { total: 0, by_option: {} };
    const options = Array.isArray(m.options) ? m.options : [];
    const statusMap = {
      open: `<span class="status-badge status-open">Aberto</span>`,
      closed: `<span class="status-badge status-closed">Aguardando resultado</span>`,
      settled: `<span class="status-badge status-settled">Finalizado</span>`,
    };
    const catLabel = CAT_LABELS[m.category] || "🍀 Bolão";

    const optsHtml = options.map((opt) => {
      const count = st.by_option[opt.id] || 0;
      const pct = st.total > 0 ? Math.round((count / st.total) * 100) : 0;
      const odd = calcOdd(st.total, count, options.length);
      const isWinner = m.status === "settled" && m.winning_option_id === opt.id;
      const disabled = m.status !== "open" ? "disabled" : "";

      return `
        <button
          class="opt-btn ${isWinner ? "winner" : ""}"
          data-market-id="${esc(m.id)}"
          data-market-title="${esc(m.title)}"
          data-opt-id="${esc(opt.id)}"
          data-opt-label="${esc(opt.label)}"
          ${disabled}
        >
          <div class="opt-bar" style="width:${pct}%"></div>
          <div class="opt-inner">
            <span class="opt-label">${isWinner ? "🏆 " : ""}${esc(opt.label)}</span>
            <span class="opt-odd">${odd}x</span>
          </div>
          <div class="opt-meta">${count} ${count === 1 ? "aposta" : "apostas"} (${pct}%)</div>
        </button>`;
    }).join("");

    return `
      <article class="market-card ${m.status === "settled" ? "settled" : ""}">
        <div class="market-top">
          <div class="market-badges">
            <span class="cat-badge">${esc(catLabel)}</span>
            ${statusMap[m.status] || ""}
          </div>
          <span class="market-count">${st.total} ${st.total === 1 ? "aposta" : "apostas"}</span>
        </div>
        <h2 class="market-title">${esc(m.title)}</h2>
        ${m.description ? `<p class="market-desc">${esc(m.description)}</p>` : `<div style="height:10px"></div>`}
        <div class="options-grid">${optsHtml}</div>
      </article>`;
  }).join("");

  container.querySelectorAll(".opt-btn:not(:disabled)").forEach((btn) => {
    btn.addEventListener("click", () => {
      openBetModal({
        marketId: btn.dataset.marketId,
        marketTitle: btn.dataset.marketTitle,
        optionId: btn.dataset.optId,
        optionLabel: btn.dataset.optLabel,
      });
    });
  });
}

function renderLeaderboard() {
  const el = document.getElementById("leaderboard-list");
  const rows = STATE.leaderboard || [];
  if (!rows.length) {
    el.innerHTML = `<div style="color:var(--muted);font-size:13px;">Ainda sem resultados finalizados.</div>`;
    return;
  }
  el.innerHTML = rows.map((r, i) => `
    <div class="leader-row">
      <div><span class="leader-rank">${i + 1}º</span>${esc(r.name)}</div>
      <div class="leader-score">${r.wins} ${r.wins === 1 ? "acerto" : "acertos"} / ${r.total}</div>
    </div>
  `).join("");
}

function renderRecent() {
  const el = document.getElementById("recent-list");
  const rows = STATE.recent_bets || [];
  if (!rows.length) {
    el.innerHTML = `<div style="color:var(--muted);font-size:13px;">Seja o primeiro a apostar! 🍀</div>`;
    return;
  }
  el.innerHTML = rows.slice(0, 8).map((b) => `
    <div class="feed-item">
      <div><span class="feed-who">${esc(b.bettor_name)}</span> apostou em <span class="feed-pick">${esc(b.option_label)}</span></div>
      <div class="feed-mkt">${esc(b.market_title)} • ${fmtTime(b.created_at)}</div>
    </div>
  `).join("");
}

function openBetModal(bet) {
  selectedBet = bet;
  document.getElementById("slip-market-title").textContent = bet.marketTitle;
  document.getElementById("slip-option-label").textContent = `🍀 ${bet.optionLabel}`;

  const savedName = localStorage.getItem("elizabet_name") || "";
  const savedEmail = localStorage.getItem("elizabet_email") || "";
  document.getElementById("bettor-name").value = savedName;
  document.getElementById("bettor-email").value = savedEmail;

  const msg = document.getElementById("form-msg");
  msg.className = "form-msg";
  msg.textContent = "";

  document.getElementById("bet-modal").classList.add("open");
  setTimeout(() => {
    (savedName ? document.getElementById("bettor-email") : document.getElementById("bettor-name")).focus();
  }, 50);
}

function closeBetModal() {
  document.getElementById("bet-modal").classList.remove("open");
  selectedBet = null;
}

document.getElementById("btn-close-modal").addEventListener("click", closeBetModal);
document.getElementById("bet-modal").addEventListener("click", (e) => {
  if (e.target.id === "bet-modal") closeBetModal();
});

document.getElementById("filter-pills").addEventListener("click", (e) => {
  const btn = e.target.closest(".filter-pill");
  if (!btn) return;
  document.querySelectorAll(".filter-pill").forEach((b) => b.classList.remove("active"));
  btn.classList.add("active");
  currentFilter = btn.dataset.filter;
  renderMarkets();
});

document.getElementById("bet-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!selectedBet) return;

  const name = document.getElementById("bettor-name").value.trim();
  const email = document.getElementById("bettor-email").value.trim();
  const btn = document.getElementById("btn-submit-bet");
  const msg = document.getElementById("form-msg");

  btn.disabled = true;
  btn.textContent = "Registrando aposta...";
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
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Não foi possível registrar a aposta.");

    localStorage.setItem("elizabet_name", name);
    localStorage.setItem("elizabet_email", email);

    msg.className = "form-msg ok";
    msg.textContent = data.email_sent
      ? "🍀 Aposta confirmada! Enviamos a confirmação para o seu e-mail."
      : "🍀 Aposta registrada com sucesso! (O envio automático de e-mail ainda está sendo ativado pelo admin.)";

    await loadData();
    setTimeout(closeBetModal, 2000);
  } catch (err) {
    msg.className = "form-msg err";
    msg.textContent = err.message;
  } finally {
    btn.disabled = false;
    btn.textContent = "Confirmar Aposta 🍀";
  }
});

loadData();

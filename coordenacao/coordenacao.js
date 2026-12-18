const LIVE_JSON_URL = "https://raw.githubusercontent.com/maetgeus/rotas-rurais-es/main/data/dados_painel.json";

const BOLS_COLORS = {
  "Gabrielle": "#38bdf8",
  "Helena": "#a78bfa",
  "Neide": "#34d399",
  "Helder": "#f59e0b",
  "Márcia": "#f472b6",
  "Bete": "#2dd4bf",
};
const FALLBACK_COLORS = ["#38bdf8", "#a78bfa", "#34d399", "#f59e0b", "#f472b6", "#2dd4bf"];

let DATA = null;
let chartCoord = null;
let chartMode = "diario"; // "diario" | "acum"
let chartDays = 15;       // 7 | 15 | 30
let focusedBols = null;   // null = todos no gráfico; string = só essa pessoa (e card virado!)

function fmtInt(n) {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return "-";
  return Math.round(Number(n)).toLocaleString("pt-BR");
}

function fmtDec(n, dec = 1) {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return "-";
  return Number(n).toLocaleString("pt-BR", { minimumFractionDigits: dec, maximumFractionDigits: dec });
}

function fmtShortDate(iso) {
  if (!iso) return "-";
  const [, m, d] = iso.split("-");
  return `${d}/${m}`;
}

function fmtFullDate(iso) {
  if (!iso) return "-";
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

function getColor(nome, idx) {
  return BOLS_COLORS[nome] || FALLBACK_COLORS[idx % FALLBACK_COLORS.length];
}

function isDark() {
  return document.documentElement.getAttribute("data-theme") === "dark";
}

function themePalette() {
  return isDark()
    ? { grid: "#1e293b", tick: "#94a3b8", tickStrong: "#e2e8f0", weekend: "rgba(148, 163, 184, 0.08)" }
    : { grid: "#f1f5f9", tick: "#64748b", tickStrong: "#334155", weekend: "rgba(148, 163, 184, 0.14)" };
}

const weekendBandPlugin = {
  id: "weekendBand",
  beforeDatasetsDraw(chart, _args, opts) {
    const flags = opts && opts.flags;
    if (!flags || !flags.length) return;
    const { ctx, chartArea, scales } = chart;
    if (!chartArea || !scales.x) return;
    const xScale = scales.x;
    const step = flags.length > 1
      ? Math.abs(xScale.getPixelForValue(1) - xScale.getPixelForValue(0))
      : chartArea.width;
    ctx.save();
    ctx.fillStyle = themePalette().weekend;
    flags.forEach((isWk, idx) => {
      if (!isWk) return;
      const cx = xScale.getPixelForValue(idx);
      const x0 = Math.max(chartArea.left, cx - step / 2);
      const x1 = Math.min(chartArea.right, cx + step / 2);
      ctx.fillRect(x0, chartArea.top, x1 - x0, chartArea.bottom - chartArea.top);
    });
    ctx.restore();
  },
};

function renderTrendBadge(t) {
  if (!t || !t.direcao) {
    return `<span class="trend-pill trend-flat">→ Estável</span>`;
  }
  const pct = t.variacao_pct || 0;
  const sign = pct > 0 ? "+" : "";
  if (t.direcao === "ascendente") {
    return `<span class="trend-pill trend-up">↗ ${sign}${fmtDec(pct, 0)}%</span>`;
  }
  if (t.direcao === "descendente") {
    return `<span class="trend-pill trend-down">↘ ${fmtDec(pct, 0)}%</span>`;
  }
  return `<span class="trend-pill trend-flat">→ ${sign}${fmtDec(pct, 0)}%</span>`;
}

function getBolsistasOrdenados() {
  return [...DATA.bolsistas].sort((a, b) => (b.ritmo_7d_aparado || 0) - (a.ritmo_7d_aparado || 0));
}

function computeBackStats(b) {
  const serie = b.ultimos_30_dias || b.ultimos_7_dias || [];
  let total30 = 0;
  let bestQtd = 0;
  let bestDate = null;
  let activeDays = 0;
  serie.forEach((d) => {
    const q = Number(d.qtd || 0);
    total30 += q;
    if (q > 0) activeDays += 1;
    if (q > bestQtd) {
      bestQtd = q;
      bestDate = d.data;
    }
  });
  const regAtualObj = (b.regionais || []).find((r) => r.regional === b.regional_atual);
  const prevReg = regAtualObj && regAtualObj.previsao ? regAtualObj.previsao.data_prevista : null;
  const pctReg = regAtualObj ? regAtualObj.pct : null;
  return { total30, bestQtd, bestDate, activeDays, prevReg, pctReg };
}

function renderCards() {
  const wrap = document.getElementById("bols-grid");
  const lista = getBolsistasOrdenados();

  wrap.innerHTML = lista
    .map((b, idx) => {
      const rank = idx + 1;
      const col = getColor(b.nome, idx);
      const isFlipped = focusedBols === b.nome;
      const isDimmed = focusedBols !== null && !isFlipped;
      const metaPct = b.meta_diaria_prazo > 0
        ? Math.min(100, Math.round((b.feito_hoje / b.meta_diaria_prazo) * 100))
        : 100;
      const stats = computeBackStats(b);
      const t = b.tendencia || {};
      const rankCls = rank <= 3 ? `rank-${rank}` : "";

      return `
        <div class="card-scene ${isFlipped ? "flipped" : ""} ${isDimmed ? "dimmed" : ""}" style="--accent:${col}" data-bols="${b.nome}">
          <div class="card-inner">
            <!-- FRENTE -->
            <article class="card-face card-front">
              <div class="c-head">
                <div class="c-id">
                  <span class="c-rank ${rankCls}">#${rank}</span>
                  <span class="c-name">${b.nome}</span>
                </div>
                ${renderTrendBadge(t)}
              </div>

              <div class="c-stats">
                <div class="c-stat-box">
                  <div class="c-stat-label">Hoje</div>
                  <div class="c-stat-val accent">${fmtInt(b.feito_hoje)}</div>
                </div>
                <div class="c-stat-box">
                  <div class="c-stat-label">Ritmo</div>
                  <div class="c-stat-val">${fmtDec(b.ritmo_7d_aparado, 0)}<small>/dia</small></div>
                </div>
              </div>

              <div class="c-meta-bar">
                <div class="c-meta-track">
                  <div class="c-meta-fill" style="width:${metaPct}%"></div>
                </div>
                <div class="c-foot">
                  <span>${b.regional_atual || "-"} · Meta <strong>${fmtInt(b.meta_diaria_prazo)}</strong></span>
                  <span class="c-flip-hint">Detalhes ↻</span>
                </div>
              </div>
            </article>

            <!-- VERSO -->
            <article class="card-face card-back">
              <div class="c-head">
                <div class="c-id">
                  <span class="c-rank ${rankCls}">#${rank}</span>
                  <span class="c-name">${b.nome}</span>
                </div>
                <span class="c-flip-hint">← Todos</span>
              </div>

              <div class="back-grid">
                <div class="back-item">
                  <div class="back-label">Melhor dia (30d)</div>
                  <div class="back-val">${fmtInt(stats.bestQtd)}<small>${stats.bestDate ? fmtShortDate(stats.bestDate) : ""}</small></div>
                </div>
                <div class="back-item">
                  <div class="back-label">Total 30 dias</div>
                  <div class="back-val">${fmtInt(stats.total30)}<small>${stats.activeDays}d</small></div>
                </div>
                <div class="back-item">
                  <div class="back-label">Faltam (${b.regional_atual || "-"})</div>
                  <div class="back-val">${fmtInt(b.regional_pendente)}<small>${stats.pctReg !== null ? `${fmtDec(stats.pctReg, 0)}%` : ""}</small></div>
                </div>
                <div class="back-item">
                  <div class="back-label">Previsão Regional</div>
                  <div class="back-val">${stats.prevReg ? fmtShortDate(stats.prevReg) : "Concluído"}<small>${b.prazo_regional ? `prazo ${fmtShortDate(b.prazo_regional)}` : ""}</small></div>
                </div>
              </div>

              <div class="back-foot">
                <span>Tendência: <strong>${fmtDec(t.media_recente || 0, 0)}/d</strong> vs ${fmtDec(t.media_anterior || 0, 0)}/d</span>
                <span><strong>${metaPct}%</strong> da meta hoje</span>
              </div>
            </article>
          </div>
        </div>
      `;
    })
    .join("");

  wrap.querySelectorAll(".card-scene").forEach((el) => {
    el.addEventListener("click", () => {
      const nome = el.dataset.bols;
      focusedBols = focusedBols === nome ? null : nome;
      updateCardStates();
      renderChart();
    });
  });
}

function updateCardStates() {
  document.querySelectorAll(".card-scene").forEach((el) => {
    const nome = el.dataset.bols;
    const isFlipped = focusedBols === nome;
    const isDimmed = focusedBols !== null && !isFlipped;
    el.classList.toggle("flipped", isFlipped);
    el.classList.toggle("dimmed", isDimmed);
  });
  const titleEl = document.getElementById("chart-title");
  if (titleEl) {
    titleEl.textContent = focusedBols ? `Evolução — ${focusedBols}` : "Evolução por Bolsista";
  }
}

function renderChart() {
  const ctx = document.getElementById("chart-coord");
  if (chartCoord) chartCoord.destroy();
  const pal = themePalette();

  const lista = getBolsistasOrdenados();
  const refBols = lista[0];
  const baseSerie = (refBols && (refBols.ultimos_30_dias || refBols.ultimos_7_dias)) || [];
  const slice = baseSerie.slice(-chartDays);
  const labels = slice.map((d) => fmtShortDate(d.data));
  const wkFlags = slice.map((d) => Boolean(d.fim_de_semana));

  const datasets = [];
  lista.forEach((b, idx) => {
    if (focusedBols !== null && b.nome !== focusedBols) return;
    const col = getColor(b.nome, idx);
    const serie = (b.ultimos_30_dias || b.ultimos_7_dias || []).slice(-chartDays);
    let dataPoints;
    if (chartMode === "acum") {
      let acc = 0;
      dataPoints = serie.map((d) => {
        acc += Number(d.qtd || 0);
        return acc;
      });
    } else {
      dataPoints = serie.map((d) => Number(d.qtd || 0));
    }

    datasets.push({
      label: b.nome,
      data: dataPoints,
      borderColor: col,
      backgroundColor: focusedBols ? `${col}22` : col,
      borderWidth: focusedBols ? 3 : 2.5,
      pointRadius: chartDays <= 15 ? 3.8 : 2.2,
      pointHoverRadius: 6,
      tension: 0.25,
      fill: Boolean(focusedBols),
    });
  });

  chartCoord = new Chart(ctx, {
    type: "line",
    data: { labels, datasets },
    plugins: [weekendBandPlugin],
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: "index", intersect: false },
      plugins: {
        weekendBand: { flags: wkFlags },
        legend: { display: false },
        tooltip: {
          itemSort: (a, b) => (b.parsed.y || 0) - (a.parsed.y || 0),
          callbacks: {
            label: (c) => ` ${c.dataset.label}: ${fmtInt(c.parsed.y)}`,
          },
        },
      },
      scales: {
        y: {
          beginAtZero: true,
          grid: { color: pal.grid },
          border: { display: false },
          ticks: { callback: (v) => fmtInt(v), font: { size: 11.5 }, color: pal.tick },
        },
        x: {
          grid: { display: false },
          border: { display: false },
          ticks: { font: { size: 11.5 }, color: pal.tick },
        },
      },
    },
  });
}

async function fetchData() {
  const ts = Date.now();
  const urls = window.location.hostname.endsWith("github.io")
    ? [`${LIVE_JSON_URL}?t=${ts}`, `../data/dados_painel.json?t=${ts}`]
    : [`../data/dados_painel.json?t=${ts}`];
  for (const u of urls) {
    try {
      const r = await fetch(u, { cache: "no-store" });
      if (r.ok) return await r.json();
    } catch (_e) {}
  }
  return null;
}

async function silentRefresh() {
  if (window.location.protocol === "file:") return;
  try {
    const novo = await fetchData();
    if (!novo || !novo.atualizado_em || (DATA && novo.atualizado_em === DATA.atualizado_em)) return;
    DATA = novo;
    document.getElementById("meta-updated").textContent = `Última alteração em ${DATA.atualizado_br}`;
    renderCards();
    updateCardStates();
    renderChart();
  } catch (_e) {}
}

function setupEvents() {
  const savedTheme = localStorage.getItem("rotas_theme") || "dark";
  document.documentElement.setAttribute("data-theme", savedTheme);
  document.getElementById("btn-theme").textContent = savedTheme === "dark" ? "☀️" : "🌙";

  document.getElementById("btn-theme").addEventListener("click", () => {
    const next = isDark() ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    localStorage.setItem("rotas_theme", next);
    document.getElementById("btn-theme").textContent = next === "dark" ? "☀️" : "🌙";
    if (DATA) renderChart();
  });

  document.querySelectorAll("#mode-toggle .toggle-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#mode-toggle .toggle-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      chartMode = btn.dataset.mode;
      renderChart();
    });
  });

  document.querySelectorAll("#range-toggle .toggle-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#range-toggle .toggle-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      chartDays = Number(btn.dataset.days);
      renderChart();
    });
  });
}

async function init() {
  setupEvents();
  DATA = await fetchData();
  if (!DATA) {
    document.getElementById("meta-updated").textContent = "Erro ao carregar dados";
    return;
  }
  document.getElementById("meta-updated").textContent = `Última alteração em ${DATA.atualizado_br}`;
  renderCards();
  updateCardStates();
  renderChart();
  setInterval(silentRefresh, 30000);
}

init();

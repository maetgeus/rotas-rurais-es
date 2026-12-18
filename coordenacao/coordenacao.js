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
let activeBols = new Set();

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
    return `<span class="trend-pill trend-up" title="Média recente (${fmtDec(t.media_recente, 0)}/d) vs anterior (${fmtDec(t.media_anterior, 0)}/d)">↗ Ascendente ${sign}${fmtDec(pct, 0)}%</span>`;
  }
  if (t.direcao === "descendente") {
    return `<span class="trend-pill trend-down" title="Média recente (${fmtDec(t.media_recente, 0)}/d) vs anterior (${fmtDec(t.media_anterior, 0)}/d)">↘ Descendente ${fmtDec(pct, 0)}%</span>`;
  }
  return `<span class="trend-pill trend-flat" title="Média recente (${fmtDec(t.media_recente, 0)}/d) vs anterior (${fmtDec(t.media_anterior, 0)}/d)">→ Estável ${sign}${fmtDec(pct, 0)}%</span>`;
}

function renderCards() {
  const wrap = document.getElementById("bols-grid");
  wrap.innerHTML = DATA.bolsistas
    .map((b, idx) => {
      const col = getColor(b.nome, idx);
      const isOn = activeBols.has(b.nome);
      return `
        <article class="b-card ${isOn ? "" : "dimmed"}" data-bols="${b.nome}" title="Clique para ativar/desativar no gráfico">
          <div class="b-card-head">
            <div class="b-name-wrap">
              <span class="b-dot" style="background:${col}"></span>
              <span class="b-name">${b.nome}</span>
            </div>
            ${renderTrendBadge(b.tendencia)}
          </div>
          <div class="b-metrics">
            <div>
              <div class="b-metric-label">Hoje</div>
              <div class="b-metric-val">${fmtInt(b.feito_hoje)}</div>
            </div>
            <div>
              <div class="b-metric-label">Ritmo (7d)</div>
              <div class="b-metric-val">${fmtDec(b.ritmo_7d_aparado, 0)}<small>/dia</small></div>
            </div>
          </div>
          <div class="b-foot">
            <span>${b.regional_atual || "-"}</span>
            <span>Meta: <strong>${fmtInt(b.meta_diaria_prazo)}/dia</strong></span>
          </div>
        </article>
      `;
    })
    .join("");

  wrap.querySelectorAll(".b-card").forEach((card) => {
    card.addEventListener("click", (e) => selectBolsista(card.dataset.bols, e.ctrlKey || e.metaKey || e.shiftKey));
  });
}

function renderChips() {
  const wrap = document.getElementById("bols-chips");
  wrap.innerHTML = DATA.bolsistas
    .map((b, idx) => {
      const col = getColor(b.nome, idx);
      const isOn = activeBols.has(b.nome);
      return `
        <button type="button" class="bols-chip ${isOn ? "" : "off"}" data-bols="${b.nome}">
          <span class="c-dot" style="background:${col}"></span>
          <span>${b.nome}</span>
        </button>
      `;
    })
    .join("");

  wrap.querySelectorAll(".bols-chip").forEach((btn) => {
    btn.addEventListener("click", (e) => selectBolsista(btn.dataset.bols, e.ctrlKey || e.metaKey || e.shiftKey));
  });
}

function selectBolsista(nome, multi = false) {
  if (multi) {
    if (activeBols.has(nome)) activeBols.delete(nome);
    else activeBols.add(nome);
  } else if (activeBols.size === 1 && activeBols.has(nome)) {
    // Clicar novamente no único selecionado volta a mostrar todos
    DATA.bolsistas.forEach((b) => activeBols.add(b.nome));
  } else {
    activeBols = new Set([nome]);
  }
  renderCards();
  renderChips();
  renderChart();
}

function renderChart() {
  const ctx = document.getElementById("chart-coord");
  if (chartCoord) chartCoord.destroy();
  const pal = themePalette();

  const refBols = DATA.bolsistas[0];
  const baseSerie = (refBols && (refBols.ultimos_30_dias || refBols.ultimos_7_dias)) || [];
  const slice = baseSerie.slice(-chartDays);
  const labels = slice.map((d) => fmtShortDate(d.data));
  const wkFlags = slice.map((d) => Boolean(d.fim_de_semana));

  const datasets = [];
  DATA.bolsistas.forEach((b, idx) => {
    if (!activeBols.has(b.nome)) return;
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
      backgroundColor: col,
      borderWidth: 2.5,
      pointRadius: chartDays <= 15 ? 3.5 : 2,
      pointHoverRadius: 5.5,
      tension: 0.25,
      fill: false,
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

  document.getElementById("btn-all").addEventListener("click", () => {
    DATA.bolsistas.forEach((b) => activeBols.add(b.nome));
    renderCards();
    renderChips();
    renderChart();
  });

  document.getElementById("btn-none").addEventListener("click", () => {
    activeBols.clear();
    renderCards();
    renderChips();
    renderChart();
  });
}

async function init() {
  setupEvents();
  DATA = await fetchData();
  if (!DATA) {
    document.getElementById("meta-updated").textContent = "Erro ao carregar dados";
    return;
  }
  DATA.bolsistas.forEach((b) => activeBols.add(b.nome));
  document.getElementById("meta-updated").textContent = `Última alteração em ${DATA.atualizado_br}`;
  renderCards();
  renderChips();
  renderChart();
  setInterval(silentRefresh, 30000);
}

init();

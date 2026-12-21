const LIVE_JSON_URL = "https://raw.githubusercontent.com/maetgeus/rotas-rurais-es/main/data/dados_painel.json";
const DOW = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
let DATA = null;

function fmtInt(n) {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return "-";
  return Math.round(Number(n)).toLocaleString("pt-BR");
}

function fmtDate(iso) {
  if (!iso) return "-";
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

function dow(iso) {
  return DOW[new Date(`${iso}T12:00:00`).getDay()];
}

function render() {
  const t = DATA.totais;
  const prev = t.previsao_geral || {};
  const cron = DATA.cronograma || [];

  document.getElementById("meta-updated").textContent = `Última alteração em ${DATA.atualizado_br}`;
  document.getElementById("hero-date").textContent = prev.data_prevista ? fmtDate(prev.data_prevista) : "Concluído";
  document.getElementById("hero-faltam").textContent = fmtInt(t.geo_pendente);
  document.getElementById("hero-dias").textContent = fmtInt(cron.filter((c) => c.qtd_prevista > 0).length);
  document.getElementById("hero-ritmo").textContent = fmtInt(t.ritmo_7d_aparado && t.ritmo_7d_aparado.media_diaria);

  const hoje = DATA.data_referencia;
  document.getElementById("tbody-cron").innerHTML = cron
    .map((c) => {
      const chips = c.municipios
        .map((m) => `<span class="mchip ${m.status}" title="${m.regional}">${m.municipio}</span>`)
        .join("");
      return `
        <tr class="${c.data === hoje ? "row-today" : ""}">
          <td><strong>${fmtDate(c.data)}</strong><span class="dow">${dow(c.data)}${c.data === hoje ? " · hoje" : ""}</span></td>
          <td class="num day-qty">${fmtInt(c.qtd_prevista)}</td>
          <td><div class="chips">${chips}</div></td>
        </tr>`;
    })
    .join("");
}

async function fetchData() {
  const ts = Date.now();
  const urls = window.location.hostname.endsWith("github.io")
    ? [`../data/dados_painel.json?t=${ts}`, `${LIVE_JSON_URL}?t=${ts}`]
    : [`../data/dados_painel.json?t=${ts}`];
  for (const u of urls) {
    try {
      const r = await fetch(u, { cache: "no-store" });
      if (r.ok) {
        const j = await r.json();
        if (Array.isArray(j.cronograma)) return j;
      }
    } catch (_e) {}
  }
  return null;
}

async function refresh() {
  const novo = await fetchData();
  if (!novo || (DATA && novo.atualizado_em === DATA.atualizado_em)) return;
  DATA = novo;
  render();
}

async function init() {
  const savedTheme = localStorage.getItem("rotas_theme") || "dark";
  document.documentElement.setAttribute("data-theme", savedTheme);
  const btn = document.getElementById("btn-theme");
  btn.textContent = savedTheme === "dark" ? "☀️" : "🌙";
  btn.addEventListener("click", () => {
    const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    localStorage.setItem("rotas_theme", next);
    btn.textContent = next === "dark" ? "☀️" : "🌙";
  });
  DATA = await fetchData();
  if (!DATA) {
    document.getElementById("meta-updated").textContent = "Aguardando dados atualizados... (tente novamente em instantes)";
    setInterval(async () => { if (!DATA) { DATA = await fetchData(); if (DATA) render(); } }, 15000);
    return;
  }
  render();
  setInterval(refresh, 30000);
}

init();

const STATUS_COLORS = {
  "Entregue": "#005b96",
  "Próxima Entrega": "#38bdf8",
  "Em Geoprocessamento": "#f59e0b",
  "Não Iniciado": "#e2e8f0",
};

const LIVE_PUBLIC_URL = "https://raw.githubusercontent.com/maetgeus/rotas-rurais-es/main/data/dados_publico.json";

let DATA = null;
let GEOJSON = null;
let UFS_VIZ = null;
let mapGeral = null;
let chartReg = null;

function norm(s) {
  if (!s) return "";
  return String(s).normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").toUpperCase().trim();
}

function fmtInt(n) {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return "-";
  return Math.round(Number(n)).toLocaleString("pt-BR");
}

function fmtDec(n, dec = 1) {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return "-";
  return Number(n).toLocaleString("pt-BR", { minimumFractionDigits: dec, maximumFractionDigits: dec });
}

function fmtDate(iso) {
  if (!iso) return "-";
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

function isAtrasado(prev, prazoIso) {
  return Boolean(prev && prev.status_previsao === "Estimado" && prev.data_prevista && prazoIso && prev.data_prevista > prazoIso);
}

function renderKPIs() {
  const t = DATA.totais;
  const prev = t.previsao_geral;
  const prazos = DATA.regionais.map((r) => r.prazo).filter(Boolean).sort();
  const prazoFinal = prazos.length ? prazos[prazos.length - 1] : null;
  const prevAtrasada = isAtrasado(prev, prazoFinal);

  document.getElementById("kpi-grid").innerHTML = `
    <div class="kpi" data-tip="Avanço das porteiras elegíveis já validadas no Geoprocessamento.">
      <div class="kpi-head-row">
        <div class="kpi-title">Progresso do Geoprocessamento</div>
        <span class="today-badge">+${fmtInt(t.geo_hoje)} hoje</span>
      </div>
      <div class="kpi-num primary">${fmtDec(t.pct_geo, 1)}%</div>
      <div class="hero-bar-track">
        <div class="hero-bar-fill" style="width:${Math.min(100, t.pct_geo)}%"></div>
      </div>
      <div class="kpi-foot"><strong>${fmtInt(t.geo_feito)}</strong> de ${fmtInt(t.geo_total)} porteiras</div>
    </div>

    <div class="kpi" data-tip="Data estimada para conclusão de todas as regionais do Espírito Santo.">
      <div class="kpi-title">Previsão de Conclusão</div>
      <div class="kpi-num ${prevAtrasada ? "danger" : "ok"}">${prev.data_prevista ? fmtDate(prev.data_prevista) : "Concluído"}</div>
    </div>

    <div class="kpi" data-tip="Extensão total de novas vias rurais mapeadas no Espírito Santo.">
      <div class="kpi-title">Vias Mapeadas</div>
      <div class="kpi-num">${fmtDec(t.vias_total_km, 0)} km</div>
    </div>
  `;

  document.getElementById("head-enderecos").innerHTML =
    `<strong>${fmtInt(t.final_com_erd)}</strong> endereços entregues · <strong>${fmtDec(t.taxa_nao_enderecados, 1)}%</strong> sem endereço`;

  document.getElementById("embed-updated").textContent = `Atualizado em ${DATA.atualizado_br}`;
}

function renderMap() {
  if (mapGeral) mapGeral.remove();
  mapGeral = L.map("map-es", { zoomControl: true, scrollWheelZoom: false });

  if (UFS_VIZ) {
    L.geoJSON(UFS_VIZ, {
      style: { fillColor: "#1e293b", color: "#334155", weight: 1, fillOpacity: 1 },
      interactive: false,
    }).addTo(mapGeral);

    [
      { txt: "BAHIA", lat: -17.65, lng: -40.25 },
      { txt: "MINAS GERAIS", lat: -19.55, lng: -42.18 },
      { txt: "RIO DE JANEIRO", lat: -21.52, lng: -41.58 },
    ].forEach((l) => {
      L.tooltip({ permanent: true, direction: "center", className: "uf-label" })
        .setContent(l.txt)
        .setLatLng([l.lat, l.lng])
        .addTo(mapGeral);
    });
  }

  const byKey = {};
  DATA.municipios.forEach((m) => { byKey[m.key] = m; });

  const layer = L.geoJSON(GEOJSON, {
    style: (feat) => {
      const m = byKey[norm(feat.properties.nm_mun)];
      const st = m ? m.status_painel : "Não Iniciado";
      return {
        fillColor: st === "Não Iniciado" ? "#334155" : (STATUS_COLORS[st] || "#334155"),
        weight: 1,
        opacity: 1,
        color: "#0f172a",
        fillOpacity: 0.96,
      };
    },
    onEachFeature: (feat, lyr) => {
      const m = byKey[norm(feat.properties.nm_mun)];
      if (!m) return;
      const html = `
        <div style="font-family:Inter,sans-serif;font-size:12.5px;line-height:1.5;min-width:170px">
          <div style="font-weight:700;font-size:13.5px;color:#0f172a">${m.municipio}</div>
          <div style="color:#64748b;margin-bottom:6px">${m.regional}</div>
          <div>Avanço: <strong>${fmtDec(m.pct_geo, 1)}%</strong></div>
          ${m.final_com_erd > 0 ? `<div>Entregues: <strong>${fmtInt(m.final_com_erd)}</strong></div>` : ""}
          ${m.vias_km > 0 ? `<div>Vias: <strong>${fmtDec(m.vias_km, 1)} km</strong></div>` : ""}
        </div>`;
      lyr.bindTooltip(html, { sticky: true });
      lyr.on({
        mouseover: (e) => e.target.setStyle({ weight: 2, color: "#0f172a" }),
        mouseout: (e) => layer.resetStyle(e.target),
      });
    },
  }).addTo(mapGeral);

  mapGeral.fitBounds([[-21.62, -42.45], [-17.55, -39.55]], { padding: [10, 10] });
}

function renderChartRegionais() {
  const ctx = document.getElementById("chart-regionais");
  if (chartReg) chartReg.destroy();

  const regs = DATA.regionais;
  chartReg = new Chart(ctx, {
    type: "bar",
    data: {
      labels: regs.map((r) => r.regional),
      datasets: [
        { label: "Entregue", data: regs.map((r) => r.porteiras_entregues), backgroundColor: "#005b96", borderRadius: 3 },
        { label: "Próxima Entrega", data: regs.map((r) => r.porteiras_prox_entrega), backgroundColor: "#38bdf8", borderRadius: 3 },
        { label: "Em Andamento", data: regs.map((r) => r.porteiras_em_geo), backgroundColor: "#f59e0b", borderRadius: 3 },
        { label: "Pendente", data: regs.map((r) => r.porteiras_pendentes), backgroundColor: "#334155", borderRadius: 3 },
      ],
    },
    options: {
      indexAxis: "y",
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { position: "bottom", labels: { boxWidth: 10, padding: 16, font: { size: 12 }, color: "#e2e8f0" } },
        tooltip: { callbacks: { label: (c) => ` ${c.dataset.label}: ${fmtInt(c.parsed.x)}` } },
      },
      scales: {
        x: {
          stacked: true,
          grid: { color: "#1e293b" },
          border: { display: false },
          ticks: { callback: (v) => fmtInt(v), font: { size: 11.5 }, color: "#94a3b8" },
        },
        y: {
          stacked: true,
          grid: { display: false },
          border: { display: false },
          ticks: { font: { size: 12.5, weight: "500" }, color: "#e2e8f0" },
        },
      },
    },
  });
}

async function buscarDadosPublicos() {
  const ts = Date.now();
  const urls = window.location.hostname.endsWith("github.io")
    ? [`${LIVE_PUBLIC_URL}?t=${ts}`, `data/dados_publico.json?t=${ts}`]
    : [`data/dados_publico.json?t=${ts}`];
  for (const u of urls) {
    try {
      const r = await fetch(u, { cache: "no-store" });
      if (r.ok) return await r.json();
    } catch (_e) {}
  }
  return null;
}

async function atualizarSilencioso() {
  if (window.location.protocol === "file:") return;
  try {
    const novo = await buscarDadosPublicos();
    if (!novo || !novo.atualizado_em || (DATA && novo.atualizado_em === DATA.atualizado_em)) return;
    DATA = novo;
    renderKPIs();
    renderMap();
    renderChartRegionais();
  } catch (_e) {}
}

async function init() {
  try {
    const isFile = window.location.protocol === "file:";
    if (isFile && window.DADOS_PUBLICO && window.MUNICIPIOS_ES) {
      DATA = window.DADOS_PUBLICO;
      GEOJSON = window.MUNICIPIOS_ES;
      UFS_VIZ = window.UFS_VIZINHAS || null;
    } else {
      const [dData, gResp, uResp] = await Promise.all([
        buscarDadosPublicos(),
        fetch("data/municipios_es.geojson"),
        fetch("data/ufs_vizinhas.geojson"),
      ]);
      DATA = dData;
      GEOJSON = await gResp.json();
      UFS_VIZ = await uResp.json();
    }

    renderKPIs();
    renderMap();
    renderChartRegionais();

    if (!isFile) {
      setInterval(atualizarSilencioso, 60000);
    }
  } catch (err) {
    console.error(err);
  }
}

init();

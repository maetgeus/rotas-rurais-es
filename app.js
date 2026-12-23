const STATUS_COLORS = {
  "Entregue": "#005b96",
  "Próxima Entrega": "#38bdf8",
  "Em Geoprocessamento": "#f59e0b",
  "Não Iniciado": "#e2e8f0",
};

let DATA = null;
let GEOJSON = null;
let UFS_VIZ = null;

let mapGeral = null;
let mapInd = null;
let chartEvol = null;
let chartReg = null;
let chartIndMuns = null;
let chartInd7d = null;

let evolMode = "acum";
let selectedBolsista = "";
let selectedIndRegIdx = 0;

let drillRegGeral = null;
let drillRegInd = null;

function isDark() {
  return document.documentElement.getAttribute("data-theme") === "dark";
}

function themePalette() {
  return isDark()
    ? {
        grid: "#1e293b",
        tick: "#94a3b8",
        tickStrong: "#e2e8f0",
        label: "#e2e8f0",
        neighborFill: "#1e293b",
        neighborStroke: "#334155",
        munStroke: "#0f172a",
        pendColor: "#334155",
      }
    : {
        grid: "#f1f5f9",
        tick: "#64748b",
        tickStrong: "#0f172a",
        label: "#334155",
        neighborFill: "#cfd6df",
        neighborStroke: "#adb8c6",
        munStroke: "#ffffff",
        pendColor: "#e2e8f0",
      };
}

function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  localStorage.setItem("rotas_theme", theme);
  const btn = document.getElementById("btn-theme");
  if (btn) btn.textContent = theme === "dark" ? "☀️" : "🌙";
  if (DATA) {
    renderMapGeral();
    renderChartRegionais();
    renderChartEvolucao();
    if (selectedBolsista) renderIndividual();
  }
}

/* ==================== PLUGINS CHART.JS ==================== */

const weekendBandPlugin = {
  id: "weekendBand",
  beforeDatasetsDraw(chart, _args, opts) {
    const flags = (opts && opts.flags) || [];
    if (!flags.length) return;
    const { ctx, chartArea, scales } = chart;
    const xScale = scales.x;
    if (!xScale) return;

    ctx.save();
    ctx.fillStyle = "rgba(148, 163, 184, 0.16)";
    const step = flags.length > 1 ? Math.abs(xScale.getPixelForValue(1) - xScale.getPixelForValue(0)) : 40;
    flags.forEach((isWknd, i) => {
      if (!isWknd) return;
      const xCenter = xScale.getPixelForValue(i);
      const xLeft = Math.max(chartArea.left, xCenter - step * 0.45);
      const xRight = Math.min(chartArea.right, xCenter + step * 0.45);
      ctx.fillRect(xLeft, chartArea.top, xRight - xLeft, chartArea.bottom - chartArea.top);
    });
    ctx.restore();
  },
};

const barLabelsPlugin = {
  id: "barLabels",
  afterDatasetsDraw(chart, _args, opts) {
    if (!opts || !opts.enabled) return;
    const { ctx } = chart;
    const meta = chart.getDatasetMeta(0);
    if (!meta || meta.type !== "bar") return;

    ctx.save();
    ctx.font = "600 11.5px Inter, sans-serif";
    ctx.fillStyle = themePalette().label;
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";

    const data = chart.data.datasets[0].data;
    meta.data.forEach((bar, i) => {
      const val = data[i];
      if (val === null || val === undefined) return;
      ctx.fillText(fmtInt(val), bar.x, bar.y - 5);
    });
    ctx.restore();
  },
};

/* ==================== HELPERS ==================== */

function norm(s) {
  if (!s) return "";
  return String(s)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .toUpperCase()
    .trim();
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

function fmtShortDate(iso) {
  if (!iso) return "-";
  const [, m, d] = iso.split("-");
  return `${d}/${m}`;
}

function isAtrasado(prev, prazoIso) {
  return Boolean(prev && prev.status_previsao === "Estimado" && prev.data_prevista && prazoIso && prev.data_prevista > prazoIso);
}

function prevPill(prev, prazoIso, emAndamento = false) {
  if (!prev) return "-";
  if (prev.status_previsao === "Concluído") return `<span class="pill pill-green">Concluído</span>`;
  if (!prev.data_prevista) return `<span class="pill pill-gray">-</span>`;
  if (isAtrasado(prev, prazoIso)) {
    return `<span class="pill pill-red">${fmtDate(prev.data_prevista)}</span>`;
  }
  // Dentro do prazo: laranja se Em Andamento, azul se Não Iniciado
  return `<span class="pill ${emAndamento ? "pill-amber" : "pill-blue"}">${fmtDate(prev.data_prevista)}</span>`;
}

function colorStatusInd(m) {
  // Sem pontos atribuídos ou concluído -> Concluído (azul)
  if (!m || m.total === 0 || m.concluido || (m.pct !== null && m.pct >= 99.5)) return "#005b96";
  // 0% -> Não Iniciado (cinza)
  if (!m.feito || m.feito <= 0) return "#e2e8f0";
  // Entre >0% e <100% -> Em Andamento (âmbar)
  return "#f59e0b";
}

function labelStatusInd(m) {
  if (!m || m.total === 0 || m.concluido || (m.pct !== null && m.pct >= 99.5)) return "Concluído";
  if (!m.feito || m.feito <= 0) return "Não Iniciado";
  return "Em Andamento";
}

function addNeighborStates(mapObj) {
  if (!UFS_VIZ) return;
  const pal = themePalette();
  L.geoJSON(UFS_VIZ, {
    style: {
      fillColor: pal.neighborFill,
      color: pal.neighborStroke,
      weight: 1,
      fillOpacity: 1,
    },
    interactive: false,
  }).addTo(mapObj);

  const labels = [
    { txt: "BAHIA", lat: -17.65, lng: -40.25 },
    { txt: "MINAS GERAIS", lat: -19.55, lng: -42.18 },
    { txt: "RIO DE JANEIRO", lat: -21.52, lng: -41.58 },
  ];
  labels.forEach((l) => {
    L.tooltip({ permanent: true, direction: "center", className: "uf-label" })
      .setContent(l.txt)
      .setLatLng([l.lat, l.lng])
      .addTo(mapObj);
  });
}

/* ==================== VISÃO GERAL ==================== */

function renderKPIsGeral() {
  const t = DATA.totais;
  const prev = t.previsao_geral;

  // Prazo final do projeto (maior prazo das regionais)
  const prazos = DATA.regionais.map((r) => r.prazo).filter(Boolean).sort();
  const prazoFinal = prazos.length ? prazos[prazos.length - 1] : null;
  const prevAtrasada = isAtrasado(prev, prazoFinal);

  document.getElementById("kpi-grid").innerHTML = `
    <div class="kpi" data-tip="Avanço das porteiras elegíveis (ind_status AT ou edificações > 0) já validadas no Geoprocessamento.">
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

    <div class="kpi" data-tip="Data estimada para finalizar todas as regionais, considerando o ritmo individual dos últimos 7 dias de cada bolsista.">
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

  document.getElementById("head-municipios").innerHTML =
    `<strong>${t.municipios_entregues} de ${t.municipios_total}</strong> municípios entregues`;
}

const ES_BOUNDS = [[-21.62, -42.45], [-17.55, -39.55]];
let mapRegBounds = {};
let mapGeralLayer = null;
let selectedMapRegional = null;
let mapGeralNeedsRender = false;
let mapIndNeedsRender = false;

function renderMapGeral() {
  const el = document.getElementById("map-es");
  if (!el || !el.offsetWidth || !el.offsetHeight) {
    mapGeralNeedsRender = true;
    return;
  }
  mapGeralNeedsRender = false;
  if (mapGeral) {
    mapGeral.remove();
    mapGeral = null;
  }
  mapGeral = L.map("map-es", { zoomControl: true, scrollWheelZoom: true });
  addNeighborStates(mapGeral);

  const byKey = {};
  DATA.municipios.forEach((m) => { byKey[m.key] = m; });

  mapRegBounds = {};
  const pal = themePalette();
  mapGeralLayer = L.geoJSON(GEOJSON, {
    style: (feat) => {
      const m = byKey[norm(feat.properties.nm_mun)];
      const st = m ? m.status_painel : "Não Iniciado";
      const fill = st === "Não Iniciado" ? pal.pendColor : (STATUS_COLORS[st] || pal.pendColor);
      const dimmed = selectedMapRegional && (!m || m.regional !== selectedMapRegional);
      return {
        fillColor: fill,
        weight: selectedMapRegional && m && m.regional === selectedMapRegional ? 1.8 : 1,
        opacity: 1,
        color: pal.munStroke,
        fillOpacity: dimmed ? 0.28 : 0.96,
      };
    },
    onEachFeature: (feat, lyr) => {
      const m = byKey[norm(feat.properties.nm_mun)];
      if (!m) return;
      if (m.regional) {
        // Ignora ilhas oceânicas (ex.: Trindade e Martim Vaz, em Vitória, lng > -39) no cálculo de zoom
        const addCoords = (coords) => {
          if (!Array.isArray(coords) || !coords.length) return;
          if (typeof coords[0] === "number") {
            const [lng, lat] = coords;
            if (lng < -39.0) {
              if (!mapRegBounds[m.regional]) mapRegBounds[m.regional] = L.latLngBounds([lat, lng], [lat, lng]);
              else mapRegBounds[m.regional].extend([lat, lng]);
            }
          } else {
            coords.forEach(addCoords);
          }
        };
        if (feat.geometry && feat.geometry.coordinates) {
          addCoords(feat.geometry.coordinates);
        }
      }
      const html = `
        <div style="font-family:Inter,sans-serif;font-size:12.5px;line-height:1.5;min-width:170px">
          <div style="font-weight:700;font-size:13.5px;color:#0f172a">${m.municipio}</div>
          <div style="color:#64748b;margin-bottom:6px">${m.regional}</div>
          <div>Avanço: <strong>${fmtDec(m.pct_geo, 1)}%</strong></div>
          <div>Faltam: <strong>${fmtInt(m.geo_pendente_real !== undefined ? m.geo_pendente_real : m.geo_pendente)}</strong></div>
          ${m.vias_km > 0 ? `<div>Vias: <strong>${fmtDec(m.vias_km, 1)} km</strong></div>` : ""}
          ${m.sem_acesso_api !== null && m.sem_acesso_api !== undefined ? `<div>Sem acesso: <strong>${fmtInt(m.sem_acesso_api)}</strong></div>` : ""}
        </div>`;
      lyr.bindTooltip(html, { sticky: true });
      lyr.on({
        mouseover: (e) => e.target.setStyle({ weight: 2, color: "#0f172a" }),
        mouseout: (e) => mapGeralLayer.resetStyle(e.target),
      });
    },
  }).addTo(mapGeral);

  if (selectedMapRegional && mapRegBounds[selectedMapRegional]) {
    mapGeral.fitBounds(mapRegBounds[selectedMapRegional], { padding: [24, 24] });
  } else {
    mapGeral.fitBounds(ES_BOUNDS, { padding: [10, 10] });
  }
}

function focusRegionalNoMapa(regNome) {
  if (!mapGeral || !mapGeralLayer) return;
  const btnReset = document.getElementById("btn-reset-map");
  const titleEl = document.getElementById("map-es-title");

  if (!regNome || selectedMapRegional === regNome) {
    selectedMapRegional = null;
    if (btnReset) btnReset.classList.add("hidden");
    if (titleEl) titleEl.textContent = "Espírito Santo";
    mapGeralLayer.eachLayer((lyr) => mapGeralLayer.resetStyle(lyr));
    mapGeral.flyToBounds(ES_BOUNDS, { padding: [10, 10], duration: 0.55 });
    return;
  }

  selectedMapRegional = regNome;
  if (btnReset) btnReset.classList.remove("hidden");
  if (titleEl) titleEl.textContent = regNome;
  mapGeralLayer.eachLayer((lyr) => mapGeralLayer.resetStyle(lyr));
  const bnds = mapRegBounds[regNome];
  if (bnds && bnds.isValid()) {
    mapGeral.flyToBounds(bnds, { padding: [26, 26], duration: 0.55 });
  }
}

function renderChartRegionais() {
  const ctx = document.getElementById("chart-regionais");
  if (chartReg) chartReg.destroy();

  const regs = DATA.regionais;
  const pal = themePalette();
  chartReg = new Chart(ctx, {
    type: "bar",
    data: {
      labels: regs.map((r) => r.regional),
      datasets: [
        { label: "Entregue", data: regs.map((r) => r.porteiras_entregues), backgroundColor: "#005b96", borderRadius: 3 },
        { label: "Próxima Entrega", data: regs.map((r) => r.porteiras_prox_entrega), backgroundColor: "#38bdf8", borderRadius: 3 },
        { label: "Em Andamento", data: regs.map((r) => r.porteiras_em_geo), backgroundColor: "#f59e0b", borderRadius: 3 },
        { label: "Pendente", data: regs.map((r) => r.porteiras_pendentes), backgroundColor: pal.pendColor, borderRadius: 3 },
      ],
    },
    options: {
      indexAxis: "y",
      responsive: true,
      maintainAspectRatio: false,
      onHover: (event, elements, chart) => {
        const yScale = chart.scales.y;
        const pos = Chart.helpers.getRelativePosition(event, chart);
        const overLabel = pos.y >= yScale.top && pos.y <= yScale.bottom && pos.x <= yScale.right;
        event.native.target.style.cursor = (elements.length || overLabel) ? "pointer" : "default";
      },
      onClick: (event, elements, chart) => {
        let idx = -1;
        if (elements && elements.length) {
          idx = elements[0].index;
        } else {
          const yScale = chart.scales.y;
          const pos = Chart.helpers.getRelativePosition(event, chart);
          if (pos.y >= yScale.top && pos.y <= yScale.bottom) {
            const val = yScale.getValueForPixel(pos.y);
            if (val !== undefined && val >= 0 && val < regs.length) idx = Math.round(val);
          }
        }
        if (idx >= 0 && regs[idx]) {
          focusRegionalNoMapa(regs[idx].regional);
        }
      },
      plugins: {
        legend: { position: "bottom", labels: { boxWidth: 10, padding: 16, font: { size: 12 }, color: pal.tickStrong } },
        tooltip: { callbacks: { label: (c) => ` ${c.dataset.label}: ${fmtInt(c.parsed.x)}` } },
      },
      scales: {
        x: {
          stacked: true,
          grid: { color: pal.grid },
          border: { display: false },
          ticks: { callback: (v) => fmtInt(v), font: { size: 11.5 }, color: pal.tick },
        },
        y: {
          stacked: true,
          grid: { display: false },
          border: { display: false },
          ticks: { font: { size: 12.5, weight: "500" }, color: pal.tickStrong },
        },
      },
    },
  });
}

function renderChartEvolucao() {
  const ctx = document.getElementById("chart-evolucao");
  if (chartEvol) chartEvol.destroy();
  const pal = themePalette();

  if (evolMode === "acum") {
    const meses = DATA.evolucao_mensal || [];
    const labels = meses.map((m) => m.label);
    const n = meses.length;
    const ult = n > 0 ? meses[n - 1] : null;
    const dataFech = ult && ult.data_fechamento ? fmtShortDate(ult.data_fechamento) : "09";
    const temPrevGeo = Boolean(
      n >= 2 && ult && ult.geo_previsto_acum && ult.geo_previsto_acum > meses[n - 2].geo_acum
    );
    const temPrevEntrega = Boolean(
      n >= 2 && ult && ult.entregues_previsto_acum && ult.entregues_previsto_acum > meses[n - 2].entregues_acum
    );

    const geoRealData = meses.map((m, idx) => (temPrevGeo && idx === n - 1 ? null : m.geo_acum));
    const entRealData = meses.map((m, idx) =>
      temPrevEntrega && idx === n - 1 && m.entregues_mes === 0 ? null : m.entregues_acum
    );

    const datasets = [
      {
        label: "Geoprocessamento",
        data: geoRealData,
        borderColor: "#f59e0b",
        backgroundColor: "rgba(245, 158, 11, 0.1)",
        borderWidth: 2.5,
        tension: 0.3,
        fill: true,
      },
      {
        label: "Endereços Entregues",
        data: entRealData,
        borderColor: "#005b96",
        backgroundColor: "rgba(0, 91, 150, 0.12)",
        borderWidth: 2.5,
        tension: 0.3,
        fill: true,
      },
    ];

    if (temPrevGeo) {
      const prevGeoData = meses.map((m, idx) => {
        if (idx === n - 2) return m.geo_acum;
        if (idx === n - 1) return m.geo_previsto_acum;
        return null;
      });
      datasets.push({
        label: `Previsão Geo (${dataFech})`,
        data: prevGeoData,
        borderColor: "#f59e0b",
        backgroundColor: "rgba(245, 158, 11, 0.08)",
        borderWidth: 2.5,
        borderDash: [6, 5],
        pointRadius: meses.map((_, idx) => (idx === n - 1 ? 4.5 : 0)),
        pointBackgroundColor: "#f59e0b",
        tension: 0,
        fill: false,
        _prevType: "geo",
      });
    }

    if (temPrevEntrega) {
      const prevData = meses.map((m, idx) => {
        if (idx === n - 2) return m.entregues_acum;
        if (idx === n - 1) return m.entregues_previsto_acum;
        return null;
      });
      datasets.push({
        label: `Previsão de Entrega (${dataFech})`,
        data: prevData,
        borderColor: "#38bdf8",
        backgroundColor: "rgba(56, 189, 248, 0.08)",
        borderWidth: 2.5,
        borderDash: [6, 5],
        pointRadius: meses.map((_, idx) => (idx === n - 1 ? 4.5 : 0)),
        pointBackgroundColor: "#38bdf8",
        tension: 0,
        fill: false,
        _prevType: "entrega",
      });
    }

    chartEvol = new Chart(ctx, {
      type: "line",
      data: {
        labels,
        datasets,
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: "index", intersect: false },
        plugins: {
          legend: { position: "bottom", labels: { boxWidth: 10, padding: 18, font: { size: 12 }, color: pal.tickStrong } },
          tooltip: {
            callbacks: {
              title: (items) => {
                const idx = items && items.length ? items[0].dataIndex : -1;
                const m = idx >= 0 ? meses[idx] : null;
                return m && m.periodo ? `${m.label} (${m.periodo})` : (items[0] ? items[0].label : "");
              },
              label: (c) => {
                const idx = c.dataIndex;
                const m = meses[idx];
                if (c.dataset.borderDash && idx === n - 2) return null;
                if (c.dataset._prevType === "geo" && m) {
                  return ` ${c.dataset.label}: ${fmtInt(c.parsed.y)} (atual: ${fmtInt(m.geo_acum)})`;
                }
                if (c.dataset._prevType === "entrega" && m && m.entregues_previsto_mes) {
                  const munsTxt = m.entregues_previsto_muns ? ` · ${m.entregues_previsto_muns} municípios` : "";
                  return ` ${c.dataset.label}: ${fmtInt(c.parsed.y)} (+${fmtInt(m.entregues_previsto_mes)}${munsTxt})`;
                }
                return ` ${c.dataset.label}: ${fmtInt(c.parsed.y)}`;
              },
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
            ticks: { font: { size: 12 }, color: pal.tick },
          },
        },
      },
    });
  } else {
    // Recente: últimos 30 dias (apenas Geo) com destaque nos fins de semana
    const dias = DATA.ultimos_30_dias_geo || [];
    chartEvol = new Chart(ctx, {
      type: "bar",
      data: {
        labels: dias.map((d) => fmtShortDate(d.data)),
        datasets: [
          {
            label: "Porteiras Geolocalizadas",
            data: dias.map((d) => d.qtd),
            backgroundColor: "#005b96",
            borderRadius: 4,
          },
        ],
      },
      plugins: [weekendBandPlugin],
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          weekendBand: { flags: dias.map((d) => Boolean(d.fim_de_semana)) },
          legend: { position: "bottom", labels: { boxWidth: 10, padding: 18, font: { size: 12 }, color: pal.tickStrong } },
          tooltip: { callbacks: { label: (c) => ` ${c.dataset.label}: ${fmtInt(c.parsed.y)}` } },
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
            ticks: { font: { size: 11 }, color: pal.tick },
          },
        },
      },
    });
  }
}

function renderPrevisaoGeral() {
  const thead = document.getElementById("thead-previsao-geral");
  const tbody = document.getElementById("tbody-previsao-geral");
  const btnBack = document.getElementById("btn-back-geral");
  const title = document.getElementById("title-prev-geral");

  if (!drillRegGeral) {
    btnBack.classList.add("hidden");
    title.textContent = "Previsão de Encerramento";
    thead.innerHTML = `
      <tr>
        <th>Regional</th>
        <th>Progresso</th>
        <th class="num">Faltam</th>
        <th class="num">Vias km</th>
        <th class="num">Sem Acesso</th>
        <th>Prazo</th>
        <th>Previsão</th>
      </tr>`;

    tbody.innerHTML = DATA.regionais
      .map((r) => {
        const isDone = r.concluida || r.pct_geo >= 99.5;
        const temMunAbertoIniciado = DATA.municipios.some(
          (m) => m.regional === r.regional && !m.concluido && m.geo_feito > 0
        );
        const emAnd = !isDone && (r.municipios_andamento > 0 || temMunAbertoIniciado);
        const fillCls = isDone ? "done" : r.pct_geo > 0 ? "active" : "";
        const rowCls = isDone ? "row-done" : "";
        const semAc = r.sem_acesso_api !== null && r.sem_acesso_api !== undefined ? fmtInt(r.sem_acesso_api) : "-";
        const faltamReg = r.geo_pendente_real !== undefined ? r.geo_pendente_real : r.geo_pendente;
        const faltamCls = isDone && faltamReg > 0 ? "num faltam-warn-text" : "num";
        return `
        <tr class="reg-row ${rowCls}" data-reg="${r.regional}">
          <td><strong>${r.regional}</strong><span class="arrow-right">›</span></td>
          <td>
            <div class="bar-wrap">
              <div class="bar-track"><div class="bar-fill ${fillCls}" style="width:${Math.min(100, r.pct_geo)}%"></div></div>
              <span class="bar-pct">${fmtDec(r.pct_geo, 0)}%</span>
            </div>
          </td>
          <td class="${faltamCls}">${fmtInt(faltamReg)}</td>
          <td class="num">${r.vias_km > 0 ? fmtDec(r.vias_km, 1) : "-"}</td>
          <td class="num">${semAc}</td>
          <td>${fmtDate(r.prazo)}</td>
          <td>${prevPill(r.previsao, r.prazo, emAnd)}</td>
        </tr>`;
      })
      .join("");

    tbody.querySelectorAll(".reg-row").forEach((tr) => {
      tr.addEventListener("click", () => {
        drillRegGeral = tr.dataset.reg;
        renderPrevisaoGeral();
      });
    });
  } else {
    btnBack.classList.remove("hidden");
    title.textContent = drillRegGeral;
    thead.innerHTML = `
      <tr>
        <th>Município</th>
        <th>Progresso</th>
        <th class="num">Faltam</th>
        <th class="num">Vias km</th>
        <th class="num">Sem Acesso</th>
        <th>Prazo</th>
        <th>Previsão</th>
      </tr>`;

    const muns = DATA.municipios.filter((m) => m.regional === drillRegGeral);
    tbody.innerHTML = muns
      .map((m) => {
        const isDone = m.concluido || m.pct_geo >= 99.5;
        const emAnd = !isDone && (m.status_planilha === "EM ANDAMENTO" || m.status_painel === "Em Geoprocessamento" || m.pct_geo > 0);
        const mCls = isDone ? "done" : m.pct_geo > 0 ? "active" : "";
        const rowCls = isDone ? "row-done" : "";
        const semAc = m.sem_acesso_api !== null && m.sem_acesso_api !== undefined ? fmtInt(m.sem_acesso_api) : "-";
        const faltam = m.geo_pendente_real !== undefined ? m.geo_pendente_real : m.geo_pendente;
        const faltamHtml = isDone && faltam > 0
          ? `<button type="button" class="faltam-btn faltam-warn" data-mun-key="${m.key}" title="Clique para ver os 20 primeiros códigos pendentes">${fmtInt(faltam)}</button>`
          : fmtInt(faltam);
        return `
        <tr class="${rowCls}">
          <td><strong>${m.municipio}</strong></td>
          <td>
            <div class="bar-wrap">
              <div class="bar-track"><div class="bar-fill ${mCls}" style="width:${Math.min(100, m.pct_geo)}%"></div></div>
              <span class="bar-pct">${fmtDec(m.pct_geo, 0)}%</span>
            </div>
          </td>
          <td class="num">${faltamHtml}</td>
          <td class="num">${m.vias_km > 0 ? fmtDec(m.vias_km, 1) : "-"}</td>
          <td class="num">${semAc}</td>
          <td>${fmtDate(m.prazo)}</td>
          <td>${prevPill(m.previsao, m.prazo, emAnd)}</td>
        </tr>`;
      })
      .join("");

    tbody.querySelectorAll(".faltam-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const m = muns.find((x) => x.key === btn.dataset.munKey);
        if (!m) return;
        const faltam = m.geo_pendente_real !== undefined ? m.geo_pendente_real : m.geo_pendente;
        abrirModalPendentes(m.municipio, faltam, m.geo_pendente_codigos || []);
      });
    });
  }
}

/* ==================== ABA INDIVIDUAL ==================== */

function getBolsistaAtual() {
  return DATA.bolsistas.find((b) => b.nome === selectedBolsista) || null;
}

function renderGateButtons() {
  const wrap = document.getElementById("ind-gate-buttons");
  wrap.innerHTML = DATA.bolsistas
    .map((b) => `<button class="gate-btn" data-name="${b.nome}">${b.nome}</button>`)
    .join("");

  wrap.querySelectorAll(".gate-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      selectedBolsista = btn.dataset.name;
      const b = getBolsistaAtual();
      selectedIndRegIdx = b.regionais.findIndex((r) => r.regional === b.regional_atual);
      if (selectedIndRegIdx < 0) selectedIndRegIdx = 0;
      drillRegInd = null;
      renderIndividual();
    });
  });
}

function renderIndividual() {
  const b = getBolsistaAtual();
  const gate = document.getElementById("ind-gate");
  const content = document.getElementById("ind-content");

  if (!b) {
    gate.classList.remove("hidden");
    content.classList.add("hidden");
    return;
  }

  gate.classList.add("hidden");
  content.classList.remove("hidden");

  const regAtual = b.regionais[selectedIndRegIdx] || b.regionais[0];
  document.getElementById("ind-name").textContent = b.nome;
  document.getElementById("reg-pager-label").textContent = regAtual.regional;
  document.getElementById("btn-reg-prev").disabled = selectedIndRegIdx <= 0;
  document.getElementById("btn-reg-next").disabled = selectedIndRegIdx >= b.regionais.length - 1;

  const prevReg = regAtual.previsao;
  const prevTexto = prevReg && prevReg.status_previsao === "Concluído"
    ? "Concluído"
    : (prevReg && prevReg.data_prevista ? fmtDate(prevReg.data_prevista) : "-");
  const prevCls = isAtrasado(prevReg, regAtual.prazo) ? "danger" : "ok";

  document.getElementById("ind-kpis").innerHTML = `
    <div class="kpi" data-tip="Quantidade de porteiras que você validou hoje no ArcGIS.">
      <div class="kpi-title">Feitas Hoje</div>
      <div class="kpi-num primary">${fmtInt(b.feito_hoje)}</div>
    </div>
    <div class="kpi" data-tip="Quantidade por dia útil necessária para entregar esta regional dentro do prazo.">
      <div class="kpi-title">Meta Diária</div>
      <div class="kpi-num">${fmtInt(regAtual.meta_diaria)}</div>
    </div>
    <div class="kpi" data-tip="Porteiras elegíveis atribuídas a você que ainda faltam nesta regional.">
      <div class="kpi-title">Faltam na Regional</div>
      <div class="kpi-num">${fmtInt(regAtual.pendente)}</div>
    </div>
    <div class="kpi" data-tip="Data limite planejada para finalizar esta regional.">
      <div class="kpi-title">Prazo da Regional</div>
      <div class="kpi-num">${fmtDate(regAtual.prazo)}</div>
    </div>
    <div class="kpi" data-tip="Previsão de término calculada pela sua média dos últimos 7 dias, excluindo o maior e o menor dia.">
      <div class="kpi-title">Previsão</div>
      <div class="kpi-num ${prevCls}">${prevTexto}</div>
    </div>`;

  renderPrevisaoInd(b);
  requestAnimationFrame(() => {
    renderMapIndividual(b);
    renderChartIndMuns(regAtual);
    renderChartInd7d(b, regAtual.meta_diaria);
  });
}

function renderMapIndividual(b) {
  const el = document.getElementById("map-ind");
  if (!el || !el.offsetWidth || !el.offsetHeight) {
    mapIndNeedsRender = true;
    return;
  }
  mapIndNeedsRender = false;
  if (mapInd) {
    mapInd.remove();
    mapInd = null;
  }
  mapInd = L.map("map-ind", { zoomControl: true, scrollWheelZoom: true });
  addNeighborStates(mapInd);

  const byKey = {};
  b.regionais.forEach((r) => {
    r.municipios.forEach((m) => { byKey[m.key] = m; });
  });

  const pal = themePalette();
  const layer = L.geoJSON(GEOJSON, {
    style: (feat) => {
      const m = byKey[norm(feat.properties.nm_mun)];
      const rawColor = colorStatusInd(m);
      return {
        fillColor: rawColor === "#e2e8f0" ? pal.pendColor : rawColor,
        weight: 1,
        opacity: 1,
        color: pal.munStroke,
        fillOpacity: 0.96,
      };
    },
    onEachFeature: (feat, lyr) => {
      const m = byKey[norm(feat.properties.nm_mun)];
      if (!m) return;
      const stLabel = labelStatusInd(m);
      const html = m.total > 0
        ? `<div style="font-family:Inter,sans-serif;font-size:12.5px;line-height:1.5;min-width:165px">
             <div style="font-weight:700;font-size:13.5px;color:#0f172a">${m.municipio}</div>
             <div style="color:#64748b;margin-bottom:6px">${m.regional} · <strong>${stLabel}</strong></div>
             <div>Feitas: <strong>${fmtInt(m.feito)}</strong> de ${fmtInt(m.total)}</div>
             <div>Faltam: <strong>${fmtInt(m.pendente)}</strong></div>
           </div>`
        : `<div style="font-family:Inter,sans-serif;font-size:12.5px">
             <div style="font-weight:700;color:#0f172a">${m.municipio}</div>
             <div style="color:#065f46;font-weight:600">Concluído</div>
           </div>`;
      lyr.bindTooltip(html, { sticky: true });
      lyr.on({
        mouseover: (e) => e.target.setStyle({ weight: 2, color: "#0f172a" }),
        mouseout: (e) => layer.resetStyle(e.target),
      });
    },
  }).addTo(mapInd);

  mapInd.fitBounds([[-21.62, -42.45], [-17.55, -39.55]], { padding: [10, 10] });
}

function renderChartIndMuns(regObj) {
  const ctx = document.getElementById("chart-ind-muns");
  if (chartIndMuns) chartIndMuns.destroy();

  const allMuns = regObj ? regObj.municipios : [];
  const comPontos = allMuns.filter((m) => m.total > 0);
  const muns = comPontos.length ? comPontos : allMuns;
  const labels = muns.map((m) => m.municipio);
  const feitosConcl = muns.map((m) => (m.concluido ? m.feito : 0));
  const feitosAnd = muns.map((m) => (!m.concluido ? m.feito : 0));
  const pends = muns.map((m) => m.pendente);

  const pal = themePalette();
  chartIndMuns = new Chart(ctx, {
    type: "bar",
    data: {
      labels,
      datasets: [
        { label: "Concluído", data: feitosConcl, backgroundColor: "#005b96", borderRadius: 4, maxBarThickness: 32 },
        { label: "Em Andamento", data: feitosAnd, backgroundColor: "#f59e0b", borderRadius: 4, maxBarThickness: 32 },
        { label: "Faltam", data: pends, backgroundColor: pal.pendColor, borderRadius: 4, maxBarThickness: 32 },
      ],
    },
    options: {
      indexAxis: "y",
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { position: "bottom", labels: { boxWidth: 10, padding: 16, font: { size: 12 }, color: pal.tickStrong } },
        tooltip: { callbacks: { label: (c) => ` ${c.dataset.label}: ${fmtInt(c.parsed.x)}` } },
      },
      scales: {
        x: {
          stacked: true,
          grid: { color: pal.grid },
          border: { display: false },
          ticks: { callback: (v) => fmtInt(v), font: { size: 11.5 }, color: pal.tick },
        },
        y: {
          stacked: true,
          grid: { display: false },
          border: { display: false },
          ticks: { font: { size: 12.5, weight: "500" }, color: pal.tickStrong },
        },
      },
    },
  });
}

function renderChartInd7d(b, metaDiaria) {
  const ctx = document.getElementById("chart-ind-7d");
  if (chartInd7d) chartInd7d.destroy();

  const dias = b.ultimos_7_dias || [];
  const labels = dias.map((d) => fmtShortDate(d.data));
  const vals = dias.map((d) => d.qtd);
  const maxVal = Math.max(...vals, metaDiaria || 0, 10);

  const datasets = [
    {
      label: "Feitas no dia",
      data: vals,
      backgroundColor: "#005b96",
      borderRadius: 6,
      maxBarThickness: 44,
    },
  ];

  if (metaDiaria > 0) {
    datasets.push({
      label: "Meta diária",
      type: "line",
      data: dias.map(() => metaDiaria),
      borderColor: "#f59e0b",
      borderWidth: 2,
      borderDash: [6, 4],
      pointRadius: 0,
      fill: false,
    });
  }

  const pal = themePalette();
  chartInd7d = new Chart(ctx, {
    type: "bar",
    data: { labels, datasets },
    plugins: [weekendBandPlugin, barLabelsPlugin],
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        weekendBand: { flags: dias.map((d) => Boolean(d.fim_de_semana)) },
        barLabels: { enabled: true },
        legend: { position: "bottom", labels: { boxWidth: 10, padding: 16, font: { size: 12 }, color: pal.tickStrong } },
        tooltip: { callbacks: { label: (c) => ` ${c.dataset.label}: ${fmtInt(c.parsed.y)}` } },
      },
      scales: {
        y: {
          beginAtZero: true,
          suggestedMax: Math.ceil(maxVal * 1.15),
          grid: { color: pal.grid },
          border: { display: false },
          ticks: { font: { size: 11.5 }, color: pal.tick },
        },
        x: {
          grid: { display: false },
          border: { display: false },
          ticks: { font: { size: 12 }, color: pal.tickStrong },
        },
      },
    },
  });
}

function renderPrevisaoInd(b) {
  const thead = document.getElementById("thead-previsao-ind");
  const tbody = document.getElementById("tbody-previsao-ind");
  const btnBack = document.getElementById("btn-back-ind");
  const title = document.getElementById("title-prev-ind");

  if (!drillRegInd) {
    btnBack.classList.add("hidden");
    title.textContent = "Previsão de Encerramento";
    thead.innerHTML = `
      <tr>
        <th>Regional</th>
        <th>Progresso</th>
        <th class="num">Faltam</th>
        <th>Prazo</th>
        <th>Previsão</th>
      </tr>`;

    tbody.innerHTML = b.regionais
      .map((r) => {
        const isDone = r.concluida || r.pct >= 99.5;
        const emAnd = !isDone && (r.municipios || []).some((m) => !m.concluido && m.feito > 0);
        const fillCls = isDone ? "done" : r.pct > 0 ? "active" : "";
        const rowCls = isDone ? "row-done" : "";
        const faltamReg = r.pendente_real !== undefined ? r.pendente_real : r.pendente;
        const faltamCls = isDone && faltamReg > 0 ? "num faltam-warn-text" : "num";
        return `
        <tr class="reg-row ${rowCls}" data-reg="${r.regional}">
          <td><strong>${r.regional}</strong><span class="arrow-right">›</span></td>
          <td>
            <div class="bar-wrap">
              <div class="bar-track"><div class="bar-fill ${fillCls}" style="width:${Math.min(100, r.pct)}%"></div></div>
              <span class="bar-pct">${fmtDec(r.pct, 0)}%</span>
            </div>
          </td>
          <td class="${faltamCls}">${fmtInt(faltamReg)}</td>
          <td>${fmtDate(r.prazo)}</td>
          <td>${prevPill(r.previsao, r.prazo, emAnd)}</td>
        </tr>`;
      })
      .join("");

    tbody.querySelectorAll(".reg-row").forEach((tr) => {
      tr.addEventListener("click", () => {
        drillRegInd = tr.dataset.reg;
        renderPrevisaoInd(b);
      });
    });
  } else {
    btnBack.classList.remove("hidden");
    title.textContent = drillRegInd;
    thead.innerHTML = `
      <tr>
        <th>Município</th>
        <th>Progresso</th>
        <th class="num">Faltam</th>
        <th>Prazo</th>
        <th>Previsão</th>
      </tr>`;

    const regObj = b.regionais.find((r) => r.regional === drillRegInd);
    const muns = regObj ? regObj.municipios : [];
    tbody.innerHTML = muns
      .map((m) => {
        const isDone = m.total === 0 || m.concluido || (m.pct !== null && m.pct >= 99.5);
        const emAnd = !isDone && (m.feito > 0 || m.status_planilha === "EM ANDAMENTO");
        const pct = isDone ? 100 : (m.pct || 0);
        const mCls = isDone ? "done" : pct > 0 ? "active" : "";
        const rowCls = isDone ? "row-done" : "";
        const prevCell = isDone
          ? `<span class="pill pill-green">Concluído</span>`
          : prevPill(m.previsao, m.prazo, emAnd);
        const faltam = m.pendente_real !== undefined ? m.pendente_real : m.pendente;
        const faltamHtml = isDone && faltam > 0
          ? `<button type="button" class="faltam-btn faltam-warn" data-mun-key="${m.key}" title="Clique para ver os 20 primeiros códigos pendentes">${fmtInt(faltam)}</button>`
          : fmtInt(faltam);
        return `
        <tr class="${rowCls}">
          <td><strong>${m.municipio}</strong></td>
          <td>
            <div class="bar-wrap">
              <div class="bar-track"><div class="bar-fill ${mCls}" style="width:${Math.min(100, pct)}%"></div></div>
              <span class="bar-pct">${fmtDec(pct, 0)}%</span>
            </div>
          </td>
          <td class="num">${faltamHtml}</td>
          <td>${fmtDate(m.prazo)}</td>
          <td>${prevCell}</td>
        </tr>`;
      })
      .join("");

    tbody.querySelectorAll(".faltam-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const m = muns.find((x) => x.key === btn.dataset.munKey);
        if (!m) return;
        const faltam = m.pendente_real !== undefined ? m.pendente_real : m.pendente;
        abrirModalPendentes(`${m.municipio} · ${b.nome}`, faltam, m.pendente_codigos || []);
      });
    });
  }
}

let modalCodigosAtuais = [];

function abrirModalPendentes(titulo, totalFaltam, codigos) {
  const modal = document.getElementById("pend-modal");
  const titleEl = document.getElementById("pend-modal-title");
  const subEl = document.getElementById("pend-modal-sub");
  const bodyEl = document.getElementById("pend-modal-body");
  const copyBtn = document.getElementById("pend-modal-copy");
  if (!modal) return;

  modalCodigosAtuais = Array.isArray(codigos) ? codigos.slice(0, 20) : [];
  titleEl.textContent = `Pontos pendentes — ${titulo}`;

  if (modalCodigosAtuais.length > 0) {
    subEl.textContent = `Exibindo os ${modalCodigosAtuais.length} primeiros códigos de ${fmtInt(totalFaltam)} pendentes no ArcGIS.`;
    bodyEl.innerHTML = `<ol class="cod-list">${modalCodigosAtuais
      .map((c, i) => `<li><span class="cod-idx">${i + 1}.</span><span>${c}</span></li>`)
      .join("")}</ol>`;
    copyBtn.disabled = false;
    copyBtn.textContent = "Copiar códigos";
  } else {
    subEl.textContent = `${fmtInt(totalFaltam)} pendentes previstos (ainda sem pontos carregados no ArcGIS para este município).`;
    bodyEl.innerHTML = `<p class="modal-empty">Nenhum código (cod_imovel) pendente encontrado na camada do ArcGIS.</p>`;
    copyBtn.disabled = true;
    copyBtn.textContent = "Copiar códigos";
  }

  modal.classList.remove("hidden");
}

function fecharModalPendentes() {
  const modal = document.getElementById("pend-modal");
  if (modal) modal.classList.add("hidden");
}

function setupEvents() {
  document.querySelectorAll(".nav-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".nav-btn").forEach((b) => b.classList.remove("active"));
      document.querySelectorAll(".view").forEach((v) => v.classList.remove("active"));
      btn.classList.add("active");
      document.getElementById(`tab-${btn.dataset.tab}`).classList.add("active");
      if (btn.dataset.tab === "geral") {
        setTimeout(() => {
          if (mapGeralNeedsRender || !mapGeral) {
            renderMapGeral();
          } else {
            mapGeral.invalidateSize();
          }
        }, 60);
      }
      if (btn.dataset.tab === "individual") {
        renderIndividual();
        setTimeout(() => {
          const bAtual = getBolsistaAtual();
          if (bAtual && (mapIndNeedsRender || !mapInd)) {
            renderMapIndividual(bAtual);
          } else if (mapInd) {
            mapInd.invalidateSize();
            mapInd.fitBounds(ES_BOUNDS, { padding: [10, 10] });
          }
        }, 120);
      }
    });
  });

  document.querySelectorAll("#evol-mode .toggle-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#evol-mode .toggle-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      evolMode = btn.dataset.mode;
      renderChartEvolucao();
    });
  });

  document.getElementById("btn-theme").addEventListener("click", () => {
    applyTheme(isDark() ? "light" : "dark");
  });

  const btnResetMap = document.getElementById("btn-reset-map");
  if (btnResetMap) {
    btnResetMap.addEventListener("click", () => focusRegionalNoMapa(null));
  }

  document.getElementById("btn-back-geral").addEventListener("click", () => {
    drillRegGeral = null;
    renderPrevisaoGeral();
  });

  document.getElementById("btn-back-ind").addEventListener("click", () => {
    drillRegInd = null;
    const b = getBolsistaAtual();
    if (b) renderPrevisaoInd(b);
  });

  document.getElementById("btn-trocar-nome").addEventListener("click", () => {
    selectedBolsista = "";
    drillRegInd = null;
    renderIndividual();
  });

  const modal = document.getElementById("pend-modal");
  if (modal) {
    document.getElementById("pend-modal-close").addEventListener("click", fecharModalPendentes);
    document.getElementById("pend-modal-ok").addEventListener("click", fecharModalPendentes);
    modal.addEventListener("click", (e) => {
      if (e.target === modal) fecharModalPendentes();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !modal.classList.contains("hidden")) fecharModalPendentes();
    });
    document.getElementById("pend-modal-copy").addEventListener("click", async () => {
      if (!modalCodigosAtuais.length) return;
      const btn = document.getElementById("pend-modal-copy");
      try {
        await navigator.clipboard.writeText(modalCodigosAtuais.join("\n"));
        btn.textContent = "Copiado!";
        setTimeout(() => { btn.textContent = "Copiar códigos"; }, 1800);
      } catch (_e) {
        btn.textContent = "Selecione e copie";
      }
    });
  }

  document.getElementById("btn-reg-prev").addEventListener("click", () => {
    if (selectedIndRegIdx > 0) {
      selectedIndRegIdx--;
      renderIndividual();
    }
  });

  document.getElementById("btn-reg-next").addEventListener("click", () => {
    const b = getBolsistaAtual();
    if (b && selectedIndRegIdx < b.regionais.length - 1) {
      selectedIndRegIdx++;
      renderIndividual();
    }
  });
}

const LIVE_JSON_URL = "https://raw.githubusercontent.com/maetgeus/rotas-rurais-es/main/data/dados_painel.json";

async function buscarDadosFrescos() {
  const ts = Date.now();
  const urls = window.location.hostname.endsWith("github.io")
    ? [`${LIVE_JSON_URL}?t=${ts}`, `data/dados_painel.json?t=${ts}`]
    : [`data/dados_painel.json?t=${ts}`];
  for (const u of urls) {
    try {
      const r = await fetch(u, { cache: "no-store" });
      if (r.ok) return await r.json();
    } catch (_e) {}
  }
  return null;
}

function setUpdatedTag(atualizadoBr) {
  const el = document.getElementById("meta-updated");
  if (!el) return;
  const hora = (atualizadoBr || "").split(" ")[1] || atualizadoBr || "";
  el.innerHTML = `<span class="upd-full">Última alteração em ${atualizadoBr}</span><span class="upd-short">${hora}</span>`;
}

async function atualizarDadosSilencioso() {
  if (window.location.protocol === "file:") return;
  try {
    const novo = await buscarDadosFrescos();
    if (!novo || !novo.atualizado_em) return;
    if (DATA && novo.atualizado_em === DATA.atualizado_em) return;

    DATA = novo;
    setUpdatedTag(DATA.atualizado_br);

    renderKPIsGeral();
    renderMapGeral();
    renderChartRegionais();
    renderChartEvolucao();
    renderPrevisaoGeral();
    if (selectedBolsista) {
      renderIndividual();
    }
  } catch (_err) {
    // Falha transitória de rede: tenta novamente no próximo ciclo
  }
}

async function init() {
  try {
    const isFileProtocol = window.location.protocol === "file:";
    if (isFileProtocol && window.DADOS_PAINEL && window.MUNICIPIOS_ES) {
      DATA = window.DADOS_PAINEL;
      GEOJSON = window.MUNICIPIOS_ES;
      UFS_VIZ = window.UFS_VIZINHAS || null;
    } else {
      const [dData, gResp, uResp] = await Promise.all([
        buscarDadosFrescos(),
        fetch("data/municipios_es.geojson"),
        fetch("data/ufs_vizinhas.geojson"),
      ]);
      DATA = dData;
      GEOJSON = await gResp.json();
      UFS_VIZ = await uResp.json();
    }

    setUpdatedTag(DATA.atualizado_br);

    const savedTheme = localStorage.getItem("rotas_theme") || "dark";
    document.documentElement.setAttribute("data-theme", savedTheme);
    const tBtn = document.getElementById("btn-theme");
    if (tBtn) tBtn.textContent = savedTheme === "dark" ? "☀️" : "🌙";

    renderGateButtons();
    setupEvents();
    renderKPIsGeral();
    renderMapGeral();
    renderChartRegionais();
    renderChartEvolucao();
    renderPrevisaoGeral();

    // Verifica novos dados a cada 30 segundos sem precisar apertar F5
    if (!isFileProtocol) {
      setInterval(atualizarDadosSilencioso, 30000);
    }
  } catch (err) {
    document.getElementById("meta-updated").textContent = "Erro ao carregar dados";
    console.error(err);
  }
}

init();

const SUPABASE_URL = "https://augtilvwfxjcmawlbmjj.supabase.co";
const SUPABASE_KEY = "sb_publishable_Ab-zcny0GryhF0cAAX1iRg_LvTWCLwu";
const REST_ENDPOINT = `${SUPABASE_URL}/rest/v1/rotas_ausencias`;

const BOLSISTAS = ["Helder", "Márcia", "Bete", "Gabrielle", "Helena", "Neide"];
const MESES_PT = [
  "janeiro", "fevereiro", "março", "abril", "maio", "junho",
  "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
];

// Estado interno: conjuntos de datas ISO ("YYYY-MM-DD") para edição fluida
let GERAIS = new Set();
let POR_BOLSISTA = {};
BOLSISTAS.forEach((b) => { POR_BOLSISTA[b] = new Set(); });

let selectedPerson = "Helder"; // ou "__GERAL__"
let baseYear = 2026;
let baseMonth = 11; // 0-indexed (11 = Dezembro 2026; exibe Dez 2026 + Jan 2027)
let dirty = false;

function pad2(n) { return String(n).padStart(2, "0"); }
function toIso(y, m0, d) { return `${y}-${pad2(m0 + 1)}-${pad2(d)}`; }
function fmtShort(iso) {
  const [, m, d] = iso.split("-");
  return `${d}/${m}`;
}
function isWeekendIso(iso) {
  const dow = new Date(`${iso}T12:00:00`).getDay();
  return dow === 0 || dow === 6;
}
function nextDayIso(iso) {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() + 1);
  return toIso(d.getFullYear(), d.getMonth(), d.getDate());
}

function setStatus(msg, cls = "") {
  const el = document.getElementById("save-status");
  el.textContent = msg;
  el.className = `f-save-status ${cls}`;
}

function setDirty(flag) {
  dirty = flag;
  document.getElementById("btn-save").disabled = !flag;
  if (flag) setStatus("Alterações não salvas");
}

// Compacta um Set de datas ISO em intervalos contíguos [{inicio, fim}]
function compactToRanges(dateSet) {
  const sorted = Array.from(dateSet).sort();
  if (!sorted.length) return [];
  const ranges = [];
  let ini = sorted[0];
  let prev = sorted[0];
  for (let i = 1; i < sorted.length; i++) {
    const cur = sorted[i];
    if (cur === nextDayIso(prev)) {
      prev = cur;
    } else {
      ranges.push({ inicio: ini, fim: prev, motivo: "Ausência" });
      ini = cur;
      prev = cur;
    }
  }
  ranges.push({ inicio: ini, fim: prev, motivo: "Ausência" });
  return ranges;
}

function expandRangesIntoSet(ranges, targetSet) {
  for (const r of ranges || []) {
    if (typeof r === "string") {
      targetSet.add(r);
    } else if (r && r.inicio) {
      let cur = r.inicio;
      const fim = r.fim || r.inicio;
      let guard = 0;
      while (cur <= fim && guard < 400) {
        targetSet.add(cur);
        cur = nextDayIso(cur);
        guard++;
      }
    }
  }
}

function countBusinessDays(dateSet) {
  let n = 0;
  for (const iso of dateSet) {
    if (!isWeekendIso(iso)) n++;
  }
  return n;
}

function toggleDay(iso) {
  const target = selectedPerson === "__GERAL__" ? GERAIS : POR_BOLSISTA[selectedPerson];
  if (target.has(iso)) target.delete(iso);
  else target.add(iso);
  setDirty(true);
  renderAll();
}

function removeRange(ini, fim) {
  const target = selectedPerson === "__GERAL__" ? GERAIS : POR_BOLSISTA[selectedPerson];
  let cur = ini;
  let guard = 0;
  while (cur <= fim && guard < 400) {
    target.delete(cur);
    cur = nextDayIso(cur);
    guard++;
  }
  setDirty(true);
  renderAll();
}

function renderSidebar() {
  const wrap = document.getElementById("sidebar");
  const rows = BOLSISTAS.map((b) => {
    const n = countBusinessDays(POR_BOLSISTA[b]);
    const active = selectedPerson === b ? "active" : "";
    return `
      <button type="button" class="f-person ${active}" data-id="${b}">
        <span class="f-person-left">
          <span class="f-avatar">${b[0]}</span>
          <span>${b}</span>
        </span>
        <span class="f-badge ${n ? "" : "zero"}">${n ? `${n}d` : "—"}</span>
      </button>
    `;
  }).join("");

  const gCount = countBusinessDays(GERAIS);
  const gActive = selectedPerson === "__GERAL__" ? "active" : "";

  wrap.innerHTML = `
    <div class="f-side-label">Equipe</div>
    ${rows}
    <div class="f-divider"></div>
    <div class="f-side-label">Calendário</div>
    <button type="button" class="f-person ${gActive}" data-id="__GERAL__">
      <span class="f-person-left">
        <span class="f-avatar">★</span>
        <span>Recesso Geral</span>
      </span>
      <span class="f-badge geral-b">${gCount}d</span>
    </button>
  `;

  wrap.querySelectorAll(".f-person").forEach((btn) => {
    btn.addEventListener("click", () => {
      selectedPerson = btn.dataset.id;
      renderAll();
    });
  });
}

function buildMonthHtml(year, month0) {
  const isGeral = selectedPerson === "__GERAL__";
  const personSet = isGeral ? new Set() : POR_BOLSISTA[selectedPerson];
  const firstDow = new Date(year, month0, 1).getDay();
  const totalDays = new Date(year, month0 + 1, 0).getDate();

  let daysHtml = "";
  for (let i = 0; i < firstDow; i++) {
    daysHtml += `<button type="button" class="f-day empty" disabled></button>`;
  }
  for (let d = 1; d <= totalDays; d++) {
    const iso = toIso(year, month0, d);
    const wk = isWeekendIso(iso);
    const inG = GERAIS.has(iso);
    const inP = personSet.has(iso);

    let cls = "f-day";
    if (wk) cls += " weekend";
    else if (isGeral && inG) cls += " is-selected-geral";
    else if (!isGeral && inP) cls += " is-selected";
    else if (inG) cls += " is-geral";

    daysHtml += `<button type="button" class="${cls}" data-iso="${iso}" ${wk ? "disabled" : ""}>${d}</button>`;
  }

  return `
    <div>
      <div class="f-cal-title">${MESES_PT[month0]} ${year}</div>
      <div class="f-dow">
        <span>D</span><span>S</span><span>T</span><span>Q</span><span>Q</span><span>S</span><span>S</span>
      </div>
      <div class="f-days">${daysHtml}</div>
    </div>
  `;
}

function renderCalendars() {
  const isGeral = selectedPerson === "__GERAL__";
  const target = isGeral ? GERAIS : POR_BOLSISTA[selectedPerson];
  const n = countBusinessDays(target);

  document.getElementById("person-title").textContent = isGeral ? "Recesso Geral" : selectedPerson;
  document.getElementById("person-sub").textContent = isGeral
    ? `${n} dia(s) útil(eis) marcados como recesso ou feriado para toda a equipe.`
    : `${n} dia(s) útil(eis) de ausência marcados. Clique nos dias para alternar.`;

  const m2Year = baseMonth === 11 ? baseYear + 1 : baseYear;
  const m2Month = (baseMonth + 1) % 12;

  const wrap = document.getElementById("calendars");
  wrap.innerHTML = buildMonthHtml(baseYear, baseMonth) + buildMonthHtml(m2Year, m2Month);
  wrap.querySelectorAll(".f-day:not(:disabled)").forEach((btn) => {
    btn.addEventListener("click", () => toggleDay(btn.dataset.iso));
  });
}

function renderChips() {
  const isGeral = selectedPerson === "__GERAL__";
  const target = isGeral ? GERAIS : POR_BOLSISTA[selectedPerson];
  const ranges = compactToRanges(target);
  const wrap = document.getElementById("chips-list");

  if (!ranges.length) {
    wrap.innerHTML = `<span class="f-empty">Nenhum dia marcado.</span>`;
    return;
  }

  wrap.innerHTML = ranges
    .map((r) => {
      const label = r.inicio === r.fim
        ? fmtShort(r.inicio)
        : `${fmtShort(r.inicio)} → ${fmtShort(r.fim)}`;
      return `
        <span class="f-chip ${isGeral ? "geral-chip" : ""}">
          <span>${label}</span>
          <button type="button" data-ini="${r.inicio}" data-fim="${r.fim}" title="Remover">×</button>
        </span>
      `;
    })
    .join("");

  wrap.querySelectorAll("button").forEach((btn) => {
    btn.addEventListener("click", () => removeRange(btn.dataset.ini, btn.dataset.fim));
  });
}

function renderAll() {
  renderSidebar();
  renderCalendars();
  renderChips();
}

async function loadFromCloud() {
  setStatus("Carregando...");
  try {
    const resp = await fetch(`${REST_ENDPOINT}?id=eq.config&select=payload&t=${Date.now()}`, {
      headers: {
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${SUPABASE_KEY}`,
      },
      cache: "no-store",
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const rows = await resp.json();
    const data = rows && rows[0] ? rows[0].payload : null;
    if (data) {
      GERAIS = new Set(data.dias_nao_uteis_gerais || []);
      BOLSISTAS.forEach((b) => {
        POR_BOLSISTA[b] = new Set();
        expandRangesIntoSet((data.ausencias_bolsistas || {})[b], POR_BOLSISTA[b]);
      });
      setStatus("Sincronizado", "ok");
      return;
    }
  } catch (err) {
    // Fallback para arquivo local se offline
    try {
      const r = await fetch(`data/ausencias.json?t=${Date.now()}`, { cache: "no-store" });
      if (r.ok) {
        const data = await r.json();
        GERAIS = new Set(data.dias_nao_uteis_gerais || []);
        BOLSISTAS.forEach((b) => {
          POR_BOLSISTA[b] = new Set();
          expandRangesIntoSet((data.ausencias_bolsistas || {})[b], POR_BOLSISTA[b]);
        });
      }
    } catch (_e) {}
    setStatus("Modo offline", "err");
  }
}

async function saveToCloud() {
  const btn = document.getElementById("btn-save");
  btn.disabled = true;
  btn.textContent = "Salvando...";
  setStatus("Salvando...");

  const payload = {
    atualizado_em: new Date().toISOString(),
    dias_nao_uteis_gerais: Array.from(GERAIS).sort(),
    ausencias_bolsistas: {},
  };
  BOLSISTAS.forEach((b) => {
    payload.ausencias_bolsistas[b] = compactToRanges(POR_BOLSISTA[b]);
  });

  try {
    const resp = await fetch(`${REST_ENDPOINT}?on_conflict=id`, {
      method: "POST",
      headers: {
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${SUPABASE_KEY}`,
        "Content-Type": "application/json",
        Prefer: "resolution=merge-duplicates,return=minimal",
      },
      body: JSON.stringify({
        id: "config",
        payload,
        updated_at: new Date().toISOString(),
      }),
    });
    if (!resp.ok) {
      const txt = await resp.text();
      throw new Error(txt || `HTTP ${resp.status}`);
    }
    dirty = false;
    btn.textContent = "Salvo ✓";
    setStatus("Salvo! Painel atualiza em até 5 min.", "ok");
    setTimeout(() => {
      btn.textContent = "Salvar";
      btn.disabled = !dirty;
    }, 1800);
  } catch (err) {
    btn.textContent = "Salvar";
    btn.disabled = false;
    setStatus(`Erro ao salvar: ${err.message}`, "err");
  }
}

function setupEvents() {
  const savedTheme = localStorage.getItem("rotas_theme") || "dark";
  document.documentElement.setAttribute("data-theme", savedTheme);
  document.getElementById("btn-theme").textContent = savedTheme === "dark" ? "☀️" : "🌙";

  document.getElementById("btn-theme").addEventListener("click", () => {
    const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    localStorage.setItem("rotas_theme", next);
    document.getElementById("btn-theme").textContent = next === "dark" ? "☀️" : "🌙";
  });

  document.getElementById("cal-prev").addEventListener("click", () => {
    baseMonth -= 1;
    if (baseMonth < 0) { baseMonth = 11; baseYear -= 1; }
    renderCalendars();
  });

  document.getElementById("cal-next").addEventListener("click", () => {
    baseMonth += 1;
    if (baseMonth > 11) { baseMonth = 0; baseYear += 1; }
    renderCalendars();
  });

  document.getElementById("btn-toggle-range").addEventListener("click", () => {
    document.getElementById("range-bar").classList.toggle("hidden");
  });

  document.getElementById("range-bar").addEventListener("submit", (e) => {
    e.preventDefault();
    const ini = document.getElementById("inp-ini").value;
    const fim = document.getElementById("inp-fim").value || ini;
    if (!ini) return;
    const a = ini <= fim ? ini : fim;
    const b = ini <= fim ? fim : ini;
    const target = selectedPerson === "__GERAL__" ? GERAIS : POR_BOLSISTA[selectedPerson];
    let cur = a;
    let guard = 0;
    while (cur <= b && guard < 400) {
      if (!isWeekendIso(cur)) target.add(cur);
      cur = nextDayIso(cur);
      guard++;
    }
    document.getElementById("inp-ini").value = "";
    document.getElementById("inp-fim").value = "";
    document.getElementById("range-bar").classList.add("hidden");
    setDirty(true);
    renderAll();
  });

  document.getElementById("btn-save").addEventListener("click", saveToCloud);
}

async function init() {
  setupEvents();
  await loadFromCloud();
  renderAll();
}

init();

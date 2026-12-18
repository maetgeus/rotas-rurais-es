const REPO_OWNER = "maetgeus";
const REPO_NAME = "rotas-rurais-es";
const FILE_PATH = "data/ausencias.json";
const RAW_URL = `https://raw.githubusercontent.com/${REPO_OWNER}/${REPO_NAME}/main/${FILE_PATH}`;
const API_URL = `https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}/contents/${FILE_PATH}`;
const TOKEN_KEY = "rotas_gh_token";

const BOLSISTAS = ["Helder", "Márcia", "Bete", "Gabrielle", "Helena", "Neide"];
const MESES_PT = [
  "janeiro", "fevereiro", "março", "abril", "maio", "junho",
  "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
];

let STATE = {
  atualizado_em: "",
  dias_nao_uteis_gerais: [],
  ausencias_bolsistas: {},
};
let selectedPerson = "Helder"; // ou "__GERAL__"
let calYear = 2026;
let calMonth = 11; // 0-indexed (11 = Dezembro)
let dirty = false;

function pad2(n) { return String(n).padStart(2, "0"); }
function toIso(y, m0, d) { return `${y}-${pad2(m0 + 1)}-${pad2(d)}`; }
function fmtBr(iso) {
  if (!iso) return "-";
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

function showStatus(msg, type = "") {
  const el = document.getElementById("status-banner");
  if (!msg) {
    el.classList.add("hidden");
    return;
  }
  el.className = `status-banner ${type}`;
  el.textContent = msg;
  el.classList.remove("hidden");
}

function expandRanges(ranges) {
  const set = new Set();
  for (const r of ranges || []) {
    const ini = new Date(`${r.inicio}T12:00:00`);
    const fim = new Date(`${(r.fim || r.inicio)}T12:00:00`);
    for (let d = new Date(ini); d <= fim; d.setDate(d.getDate() + 1)) {
      set.add(toIso(d.getFullYear(), d.getMonth(), d.getDate()));
    }
  }
  return set;
}

function normalizePersonRanges(nome) {
  const list = STATE.ausencias_bolsistas[nome] || [];
  list.sort((a, b) => (a.inicio || "").localeCompare(b.inicio || ""));
  STATE.ausencias_bolsistas[nome] = list;
}

function markDirty() {
  dirty = true;
  showStatus("Há alterações não salvas. Clique em \"Salvar no GitHub\" para aplicar no painel.", "warn");
}

function toggleDayForPerson(iso) {
  if (selectedPerson === "__GERAL__") {
    const idx = STATE.dias_nao_uteis_gerais.indexOf(iso);
    if (idx >= 0) STATE.dias_nao_uteis_gerais.splice(idx, 1);
    else STATE.dias_nao_uteis_gerais.push(iso);
    STATE.dias_nao_uteis_gerais.sort();
    markDirty();
    renderAll();
    return;
  }

  const list = STATE.ausencias_bolsistas[selectedPerson] || [];
  // Verifica se o dia está coberto por algum período
  const idx = list.findIndex((r) => iso >= r.inicio && iso <= (r.fim || r.inicio));
  if (idx >= 0) {
    const r = list[idx];
    const ini = r.inicio;
    const fim = r.fim || r.inicio;
    list.splice(idx, 1);
    if (ini !== fim) {
      // Divide o período ao redor do dia removido
      const prevD = new Date(`${iso}T12:00:00`);
      prevD.setDate(prevD.getDate() - 1);
      const prevIso = toIso(prevD.getFullYear(), prevD.getMonth(), prevD.getDate());
      const nextD = new Date(`${iso}T12:00:00`);
      nextD.setDate(nextD.getDate() + 1);
      const nextIso = toIso(nextD.getFullYear(), nextD.getMonth(), nextD.getDate());
      if (prevIso >= ini) list.push({ inicio: ini, fim: prevIso, motivo: r.motivo || "Ausência" });
      if (nextIso <= fim) list.push({ inicio: nextIso, fim: fim, motivo: r.motivo || "Ausência" });
    }
  } else {
    list.push({ inicio: iso, fim: iso, motivo: "Ausência" });
  }
  STATE.ausencias_bolsistas[selectedPerson] = list;
  normalizePersonRanges(selectedPerson);
  markDirty();
  renderAll();
}

function renderTabs() {
  const wrap = document.getElementById("person-tabs");
  const items = [
    ...BOLSISTAS.map((b) => ({
      id: b,
      label: b,
      count: expandRanges(STATE.ausencias_bolsistas[b]).size,
    })),
    {
      id: "__GERAL__",
      label: "Recesso Geral",
      count: STATE.dias_nao_uteis_gerais.length,
    },
  ];

  wrap.innerHTML = items
    .map((it) => `
      <button type="button" class="person-btn ${selectedPerson === it.id ? "active" : ""}" data-id="${it.id}">
        <span>${it.label}</span>
        ${it.count > 0 ? `<span class="cnt">${it.count}d</span>` : ""}
      </button>
    `)
    .join("");

  wrap.querySelectorAll(".person-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      selectedPerson = btn.dataset.id;
      renderAll();
    });
  });
}

function renderCalendar() {
  const isGeral = selectedPerson === "__GERAL__";
  document.getElementById("editor-title").textContent = isGeral
    ? "Calendário — Recesso / Feriados Gerais"
    : `Calendário — ${selectedPerson}`;
  document.getElementById("field-motivo").classList.toggle("hidden", isGeral);

  document.getElementById("cal-title").textContent = `${MESES_PT[calMonth]} de ${calYear}`;
  const firstDow = new Date(calYear, calMonth, 1).getDay();
  const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();

  const geraisSet = new Set(STATE.dias_nao_uteis_gerais);
  const personSet = isGeral ? new Set() : expandRanges(STATE.ausencias_bolsistas[selectedPerson]);

  let html = "";
  for (let i = 0; i < firstDow; i++) {
    html += `<button type="button" class="cal-day empty" disabled></button>`;
  }
  for (let d = 1; d <= daysInMonth; d++) {
    const dow = new Date(calYear, calMonth, d).getDay();
    const isWeekend = dow === 0 || dow === 6;
    const iso = toIso(calYear, calMonth, d);
    const isG = geraisSet.has(iso);
    const isP = personSet.has(iso);
    let cls = "cal-day";
    if (isWeekend) cls += " weekend";
    else if (isGeral && isG) cls += " selected-geral";
    else if (!isGeral && isP) cls += " selected";
    else if (isG) cls += " geral";

    html += `<button type="button" class="${cls}" data-iso="${iso}" ${isWeekend ? "disabled" : ""}>${d}</button>`;
  }

  const grid = document.getElementById("cal-days");
  grid.innerHTML = html;
  grid.querySelectorAll(".cal-day:not(:disabled)").forEach((btn) => {
    btn.addEventListener("click", () => toggleDayForPerson(btn.dataset.iso));
  });
}

function renderList() {
  const isGeral = selectedPerson === "__GERAL__";
  const wrap = document.getElementById("aus-list");
  document.getElementById("list-title").textContent = isGeral
    ? "Dias não úteis gerais"
    : `Ausências de ${selectedPerson}`;

  if (isGeral) {
    const dias = STATE.dias_nao_uteis_gerais;
    if (!dias.length) {
      wrap.innerHTML = `<p class="modal-empty">Nenhum feriado ou recesso geral cadastrado.</p>`;
      return;
    }
    wrap.innerHTML = dias
      .map((iso, idx) => `
        <div class="aus-item">
          <div><strong>${fmtBr(iso)}</strong><span class="tag-motivo">Recesso geral</span></div>
          <button type="button" class="btn-del" data-idx="${idx}" title="Remover">×</button>
        </div>
      `)
      .join("");
    wrap.querySelectorAll(".btn-del").forEach((btn) => {
      btn.addEventListener("click", () => {
        STATE.dias_nao_uteis_gerais.splice(Number(btn.dataset.idx), 1);
        markDirty();
        renderAll();
      });
    });
    return;
  }

  const list = STATE.ausencias_bolsistas[selectedPerson] || [];
  if (!list.length) {
    wrap.innerHTML = `<p class="modal-empty">Nenhuma ausência cadastrada para ${selectedPerson}.</p>`;
    return;
  }
  wrap.innerHTML = list
    .map((r, idx) => {
      const label = r.fim && r.fim !== r.inicio
        ? `${fmtBr(r.inicio)} até ${fmtBr(r.fim)}`
        : fmtBr(r.inicio);
      return `
        <div class="aus-item">
          <div><strong>${label}</strong><span class="tag-motivo">${r.motivo || "Ausência"}</span></div>
          <button type="button" class="btn-del" data-idx="${idx}" title="Remover">×</button>
        </div>
      `;
    })
    .join("");
  wrap.querySelectorAll(".btn-del").forEach((btn) => {
    btn.addEventListener("click", () => {
      STATE.ausencias_bolsistas[selectedPerson].splice(Number(btn.dataset.idx), 1);
      markDirty();
      renderAll();
    });
  });
}

function renderSummary() {
  const wrap = document.getElementById("team-summary");
  wrap.innerHTML = BOLSISTAS.map((b) => {
    const list = STATE.ausencias_bolsistas[b] || [];
    const chips = list.length
      ? list.map((r) => {
          const txt = r.fim && r.fim !== r.inicio
            ? `${fmtBr(r.inicio).slice(0, 5)} a ${fmtBr(r.fim).slice(0, 5)}`
            : fmtBr(r.inicio).slice(0, 5);
          return `<span class="team-chip">${txt}</span>`;
        }).join("")
      : `<span class="team-chip empty-chip">Sem ausências</span>`;
    return `
      <div class="team-card">
        <h4><span>${b}</span><span style="font-size:12px;color:var(--muted)">${expandRanges(list).size} dia(s)</span></h4>
        <div class="team-chips">${chips}</div>
      </div>
    `;
  }).join("");
}

function renderAll() {
  renderTabs();
  renderCalendar();
  renderList();
  renderSummary();
}

function buildPayloadString() {
  STATE.atualizado_em = new Date().toISOString();
  return JSON.stringify(STATE, null, 2) + "\n";
}

async function saveToGitHub() {
  const token = (localStorage.getItem(TOKEN_KEY) || "").trim();
  if (!token) {
    document.getElementById("token-box").classList.remove("hidden");
    showStatus("Configure seu GitHub Token acima para salvar direto no repositório (ou clique em \"Baixar JSON\").", "warn");
    return;
  }

  const btn = document.getElementById("btn-save");
  btn.disabled = true;
  btn.textContent = "Salvando...";
  try {
    // 1) Busca SHA atual do arquivo
    let sha = null;
    const getResp = await fetch(`${API_URL}?ref=main&t=${Date.now()}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
      },
    });
    if (getResp.ok) {
      const meta = await getResp.json();
      sha = meta.sha;
    }

    // 2) Envia conteúdo atualizado em base64 UTF-8
    const text = buildPayloadString();
    const bytes = new TextEncoder().encode(text);
    let bin = "";
    bytes.forEach((b) => { bin += String.fromCharCode(b); });
    const contentB64 = btoa(bin);

    const putResp = await fetch(API_URL, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        message: "Atualiza ferias e ausencias pelo painel",
        content: contentB64,
        branch: "main",
        ...(sha ? { sha } : {}),
      }),
    });

    if (!putResp.ok) {
      const errData = await putResp.json().catch(() => ({}));
      throw new Error(errData.message || `HTTP ${putResp.status}`);
    }

    dirty = false;
    showStatus("Salvo no GitHub com sucesso! O painel principal vai recalcular automaticamente na próxima atualização (até 5 min).", "ok");
  } catch (err) {
    showStatus(`Erro ao salvar no GitHub: ${err.message}`, "err");
  } finally {
    btn.disabled = false;
    btn.textContent = "Salvar no GitHub";
  }
}

function downloadJson() {
  const blob = new Blob([buildPayloadString()], { type: "application/json;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "ausencias.json";
  a.click();
  URL.revokeObjectURL(a.href);
  showStatus("Arquivo ausencias.json baixado! Substitua em Painel/data/ausencias.json se estiver usando localmente.", "ok");
}

async function loadData() {
  const ts = Date.now();
  const urls = window.location.hostname.endsWith("github.io")
    ? [`${RAW_URL}?t=${ts}`, `data/ausencias.json?t=${ts}`]
    : [`data/ausencias.json?t=${ts}`];

  for (const u of urls) {
    try {
      const r = await fetch(u, { cache: "no-store" });
      if (r.ok) {
        const data = await r.json();
        STATE = {
          atualizado_em: data.atualizado_em || "",
          dias_nao_uteis_gerais: Array.isArray(data.dias_nao_uteis_gerais) ? data.dias_nao_uteis_gerais : [],
          ausencias_bolsistas: data.ausencias_bolsistas || {},
        };
        BOLSISTAS.forEach((b) => {
          if (!Array.isArray(STATE.ausencias_bolsistas[b])) STATE.ausencias_bolsistas[b] = [];
        });
        return;
      }
    } catch (_e) {}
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
    calMonth -= 1;
    if (calMonth < 0) { calMonth = 11; calYear -= 1; }
    renderCalendar();
  });

  document.getElementById("cal-next").addEventListener("click", () => {
    calMonth += 1;
    if (calMonth > 11) { calMonth = 0; calYear += 1; }
    renderCalendar();
  });

  document.getElementById("range-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const ini = document.getElementById("inp-ini").value;
    const fim = document.getElementById("inp-fim").value || ini;
    const motivo = document.getElementById("inp-motivo").value.trim() || "Ausência";
    if (!ini) return;

    const a = ini <= fim ? ini : fim;
    const b = ini <= fim ? fim : ini;

    if (selectedPerson === "__GERAL__") {
      const set = new Set(STATE.dias_nao_uteis_gerais);
      for (let d = new Date(`${a}T12:00:00`); d <= new Date(`${b}T12:00:00`); d.setDate(d.getDate() + 1)) {
        set.add(toIso(d.getFullYear(), d.getMonth(), d.getDate()));
      }
      STATE.dias_nao_uteis_gerais = Array.from(set).sort();
    } else {
      STATE.ausencias_bolsistas[selectedPerson].push({ inicio: a, fim: b, motivo });
      normalizePersonRanges(selectedPerson);
    }
    document.getElementById("inp-ini").value = "";
    document.getElementById("inp-fim").value = "";
    markDirty();
    renderAll();
  });

  document.getElementById("btn-save").addEventListener("click", saveToGitHub);
  document.getElementById("btn-download").addEventListener("click", downloadJson);

  document.getElementById("btn-token").addEventListener("click", () => {
    const box = document.getElementById("token-box");
    box.classList.toggle("hidden");
    document.getElementById("input-token").value = localStorage.getItem(TOKEN_KEY) || "";
  });

  document.getElementById("btn-save-token").addEventListener("click", () => {
    const val = document.getElementById("input-token").value.trim();
    if (!val) return;
    localStorage.setItem(TOKEN_KEY, val);
    document.getElementById("token-box").classList.add("hidden");
    showStatus("Token salvo neste navegador! Agora você pode clicar em \"Salvar no GitHub\".", "ok");
  });

  document.getElementById("btn-clear-token").addEventListener("click", () => {
    localStorage.removeItem(TOKEN_KEY);
    document.getElementById("input-token").value = "";
    showStatus("Token removido deste navegador.", "");
  });
}

async function init() {
  setupEvents();
  await loadData();
  renderAll();
}

init();

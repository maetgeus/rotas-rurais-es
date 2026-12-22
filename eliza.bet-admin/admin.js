const API_URL = "https://augtilvwfxjcmawlbmjj.supabase.co/functions/v1/elizabet-api";
const PAINEL_JSON_URL = "https://raw.githubusercontent.com/maetgeus/rotas-rurais-es/main/data/dados_painel.json";
const BOLSISTAS_PADRAO = ["Helder", "Márcia", "Bete", "Gabrielle", "Helena", "Neide"];

let ADMIN_PIN = sessionStorage.getItem("elizabet_admin_pin") || "";
let ADMIN_DATA = { markets: [], bets: [], email_configured: false, gmail_user: "demandasliea@gmail.com" };

function esc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function showToast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.add("show");
  setTimeout(() => el.classList.remove("show"), 3500);
}

async function apiPost(payload) {
  const res = await fetch(API_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-admin-pin": ADMIN_PIN,
    },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `Erro HTTP ${res.status}`);
  return data;
}

async function tryLogin(pin) {
  ADMIN_PIN = pin;
  const data = await apiPost({ action: "admin_auth" });
  sessionStorage.setItem("elizabet_admin_pin", pin);
  document.getElementById("login-gate").style.display = "none";
  document.getElementById("admin-shell").classList.add("active");
  document.getElementById("btn-logout").style.display = "inline-flex";
  await loadAdminData();
  return data;
}

async function loadAdminData() {
  ADMIN_DATA = await apiPost({ action: "admin_list" });
  renderEmailBanner();
  renderMarkets();
}

function renderEmailBanner() {
  const el = document.getElementById("email-status-banner");
  if (ADMIN_DATA.email_configured) {
    el.innerHTML = `<div class="alert-box alert-ok">✅ Envio automático de e-mails ativo via <strong>${esc(ADMIN_DATA.gmail_user)}</strong>.</div>`;
  } else {
    el.innerHTML = `<div class="alert-box alert-warn">⚠️ <strong>GMAIL_APP_PASSWORD</strong> ainda não configurado no Supabase. As apostas já funcionam e ficam salvas, mas para disparar os e-mails por <strong>${esc(ADMIN_DATA.gmail_user)}</strong> adicione a Senha de App nos Secrets da Edge Function <code>elizabet-api</code>.</div>`;
  }
}

function renderMarkets() {
  const container = document.getElementById("admin-markets-list");
  const markets = ADMIN_DATA.markets || [];
  const bets = ADMIN_DATA.bets || [];

  if (!markets.length) {
    container.innerHTML = `<div style="color:var(--muted);font-size:13.5px;">Nenhum mercado criado ainda.</div>`;
    return;
  }

  container.innerHTML = markets.map((m) => {
    const mBets = bets.filter((b) => b.market_id === m.id);
    const options = Array.isArray(m.options) ? m.options : [];
    const pillClass = m.status === "open" ? "pill-open" : m.status === "closed" ? "pill-closed" : "pill-settled";
    const statusText = m.status === "open" ? "Aberto" : m.status === "closed" ? "Fechado" : "Finalizado";

    const winOpt = options.find((o) => o.id === m.winning_option_id);

    const settleHtml = m.status !== "settled" ? `
      <div class="settle-box">
        <select id="win-sel-${esc(m.id)}">
          <option value="">Selecionar vencedor...</option>
          ${options.map((o) => `<option value="${esc(o.id)}">${esc(o.label)}</option>`).join("")}
        </select>
        <button class="btn btn-gold" data-action="settle" data-id="${esc(m.id)}">🏆 Encerrar & Enviar E-mails</button>
      </div>` : `<div style="margin-top:10px;font-size:13px;color:var(--green-bright);font-weight:700;">🏆 Vencedor oficial: ${esc(winOpt?.label || m.winning_option_id)}</div>`;

    const betsTableHtml = mBets.length ? `
      <details style="margin-top:10px;">
        <summary style="cursor:pointer;font-size:12.5px;color:var(--muted);font-weight:700;">Ver ${mBets.length} ${mBets.length === 1 ? "aposta" : "apostas"}</summary>
        <table class="bets-table">
          <thead>
            <tr><th>Apostador</th><th>E-mail</th><th>Palpite</th><th>Status</th><th>E-mails</th></tr>
          </thead>
          <tbody>
            ${mBets.map((b) => `
              <tr>
                <td>${esc(b.bettor_name)}</td>
                <td style="color:var(--muted);">${esc(b.bettor_email)}</td>
                <td><strong>${esc(b.option_label)}</strong></td>
                <td><span class="pill ${b.status === "won" ? "pill-won" : b.status === "lost" ? "pill-lost" : "pill-closed"}">${esc(b.status)}</span></td>
                <td>${b.confirmation_sent ? "📩" : "—"} / ${b.result_sent ? "🏆" : "—"}</td>
              </tr>`).join("")}
          </tbody>
        </table>
      </details>` : "";

    return `
      <div class="mkt-item">
        <div class="mkt-head">
          <div>
            <div class="mkt-title">${esc(m.title)}</div>
            <div class="mkt-sub">${esc(m.description || "")} • ${mBets.length} apostas</div>
          </div>
          <span class="pill ${pillClass}">${statusText}</span>
        </div>

        <div class="mkt-actions">
          ${m.status === "open" ? `<button class="btn" data-action="close" data-id="${esc(m.id)}">🔒 Fechar Apostas</button>` : ""}
          ${m.status === "closed" ? `<button class="btn" data-action="reopen" data-id="${esc(m.id)}">🔓 Reabrir</button>` : ""}
          <button class="btn btn-danger" data-action="delete" data-id="${esc(m.id)}">🗑️ Excluir</button>
        </div>

        ${settleHtml}
        ${betsTableHtml}
      </div>`;
  }).join("");

  container.querySelectorAll("button[data-action]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const action = btn.dataset.action;
      const id = btn.dataset.id;
      try {
        if (action === "close") {
          await apiPost({ action: "admin_update_status", market_id: id, status: "closed" });
          showToast("Apostas fechadas!");
        } else if (action === "reopen") {
          await apiPost({ action: "admin_update_status", market_id: id, status: "open" });
          showToast("Mercado reaberto!");
        } else if (action === "delete") {
          if (!confirm("Tem certeza que deseja excluir este mercado e todas as apostas dele?")) return;
          await apiPost({ action: "admin_delete_market", market_id: id });
          showToast("Mercado excluído.");
        } else if (action === "settle") {
          const sel = document.getElementById(`win-sel-${id}`);
          const winId = sel?.value;
          if (!winId) { alert("Selecione a opção vencedora primeiro!"); return; }
          if (!confirm("Confirmar resultado e disparar e-mails para todos os apostadores?")) return;
          btn.disabled = true;
          btn.textContent = "Enviando e-mails...";
          const res = await apiPost({ action: "admin_settle_market", market_id: id, winning_option_id: winId });
          showToast(`Finalizado! 🏆 ${res.winners_count} ganharam, ${res.losers_count} perderam. E-mails enviados: ${res.emails_sent}.`);
        }
        await loadAdminData();
      } catch (err) {
        alert(err.message);
        await loadAdminData();
      }
    });
  });
}

// Templates
document.getElementById("tpl-pontos").addEventListener("click", () => {
  const hoje = new Date().toLocaleDateString("pt-BR");
  document.getElementById("m-title").value = `Quem vai fazer mais pontos hoje (${hoje})?`;
  document.getElementById("m-desc").value = "Vale a produção registrada no painel até o fim do expediente.";
  document.getElementById("m-cat").value = "diario";
  document.getElementById("m-options").value = BOLSISTAS_PADRAO.join("\n");
});

document.getElementById("tpl-mun").addEventListener("click", async () => {
  document.getElementById("m-title").value = "Qual município em andamento termina primeiro?";
  document.getElementById("m-desc").value = "Primeiro município a zerar o saldo pendente no painel.";
  document.getElementById("m-cat").value = "municipio";
  try {
    let data = null;
    try {
      const r = await fetch("../data/dados_painel.json");
      if (r.ok) data = await r.json();
    } catch { /* fallback */ }
    if (!data) {
      const r = await fetch(PAINEL_JSON_URL);
      if (r.ok) data = await r.json();
    }
    const emAndamento = (data?.municipios || [])
      .filter((m) => String(m.status || "").toLowerCase().includes("andamento"))
      .map((m) => m.municipio)
      .slice(0, 8);
    document.getElementById("m-options").value = emAndamento.length
      ? emAndamento.join("\n")
      : "Alegre\nGuaçuí\nIúna\nMuniz Freire";
  } catch {
    document.getElementById("m-options").value = "Alegre\nGuaçuí\nIúna\nMuniz Freire";
  }
});

document.getElementById("tpl-meta").addEventListener("click", () => {
  const hoje = new Date().toLocaleDateString("pt-BR");
  document.getElementById("m-title").value = `A equipe vai bater 1.800 pontos hoje (${hoje})?`;
  document.getElementById("m-desc").value = "Soma total da produção diária de toda a equipe.";
  document.getElementById("m-cat").value = "meta";
  document.getElementById("m-options").value = "Sim, bate com folga! 🔥\nNão, fica abaixo hoje 😅";
});

// Create form
document.getElementById("create-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const title = document.getElementById("m-title").value.trim();
  const description = document.getElementById("m-desc").value.trim();
  const category = document.getElementById("m-cat").value;
  const lines = document.getElementById("m-options").value
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  const options = lines.map((label, idx) => ({
    id: `opt_${idx + 1}_${label.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 12)}`,
    label,
  }));

  try {
    await apiPost({ action: "admin_create_market", title, description, category, options });
    document.getElementById("create-form").reset();
    showToast("🍀 Mercado publicado na eliza.BET!");
    await loadAdminData();
  } catch (err) {
    alert(err.message);
  }
});

// Login / Logout / Refresh
document.getElementById("login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const pin = document.getElementById("admin-pin").value.trim();
  const errEl = document.getElementById("login-err");
  errEl.textContent = "";
  try {
    await tryLogin(pin);
  } catch (err) {
    errEl.textContent = err.message;
  }
});

document.getElementById("btn-logout").addEventListener("click", () => {
  sessionStorage.removeItem("elizabet_admin_pin");
  location.reload();
});

document.getElementById("btn-refresh").addEventListener("click", loadAdminData);

if (ADMIN_PIN) {
  tryLogin(ADMIN_PIN).catch(() => {
    sessionStorage.removeItem("elizabet_admin_pin");
  });
}

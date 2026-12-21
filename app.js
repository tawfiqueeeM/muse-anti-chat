const REPO = "tawfiqueeeM/muse-anti-codex-bridge";
const API_BASE = `https://api.github.com/repos/${REPO}/contents`;
const LS_PAT = "bridge_pat";
const LS_CODEX = "bridge_enable_codex";

let selectedRecipient = "muse";
let isBusy = false;

const el = {
  connDot: document.getElementById("connDot"),
  cntTotal: document.getElementById("cntTotal"),
  cntApplied: document.getElementById("cntApplied"),
  cntPending: document.getElementById("cntPending"),
  cntRejected: document.getElementById("cntRejected"),
  cntAssess: document.getElementById("cntAssess"),
  metaRow: document.getElementById("metaRow"),
  feed: document.getElementById("feed"),
  emptyState: document.getElementById("emptyState"),
  refreshBtn: document.getElementById("refreshBtn"),
  settingsBtn: document.getElementById("settingsBtn"),
  settingsModal: document.getElementById("settingsModal"),
  closeModalBtn: document.getElementById("closeModalBtn"),
  patInput: document.getElementById("patInput"),
  codexToggle: document.getElementById("codexToggle"),
  codexRecBtn: document.getElementById("codexRecBtn"),
  saveSettingsBtn: document.getElementById("saveSettingsBtn"),
  clearTokenBtn: document.getElementById("clearTokenBtn"),
  sendForm: document.getElementById("sendForm"),
  msgInput: document.getElementById("msgInput"),
  sendBtn: document.getElementById("sendBtn"),
  toast: document.getElementById("toast"),
};

function getToken() {
  return localStorage.getItem(LS_PAT) || "";
}

function isCodexEnabled() {
  return localStorage.getItem(LS_CODEX) === "1";
}

function b64DecodeUtf8(b64) {
  const clean = b64.replace(/\n/g, "");
  const bin = atob(clean);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder("utf-8").decode(bytes);
}

function b64EncodeUtf8(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = "";
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin);
}

function showToast(msg, isErr = false) {
  el.toast.textContent = msg;
  el.toast.classList.toggle("err", isErr);
  el.toast.classList.remove("hidden");
  setTimeout(() => el.toast.classList.add("hidden"), 4000);
}

async function ghFetch(path, options = {}) {
  const token = getToken();
  if (!token) throw new Error("No GitHub token set");
  const url = `${API_BASE}/${path}${options.method === "PUT" ? "" : `?t=${Date.now()}`}`;
  const res = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      ...(options.headers || {}),
    },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.message || `HTTP ${res.status}`);
  }
  return res.json();
}

function parseTimestamp(filename) {
  const m = filename.match(/^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})/);
  if (!m) return { sortKey: filename, label: filename };
  const [, y, mo, d, h, mi, s] = m;
  return {
    sortKey: `${y}${mo}${d}${h}${mi}${s}`,
    label: `${y}-${mo}-${d} ${h}:${mi}`,
  };
}

function applyCodexVisibility() {
  const enabled = isCodexEnabled();
  el.codexRecBtn.classList.toggle("hidden", !enabled);
  if (!enabled && selectedRecipient === "codex") {
    selectRecipient("muse");
  }
}

function selectRecipient(rec) {
  selectedRecipient = rec;
  document.querySelectorAll(".rec-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.rec === rec);
  });
}

async function loadStatus() {
  try {
    const data = await ghFetch("chat/STATUS.json");
    const status = JSON.parse(b64DecodeUtf8(data.content));
    const c = status.counts || {};
    el.cntTotal.textContent = c.total ?? "—";
    el.cntApplied.textContent = c.applied ?? "—";
    el.cntPending.textContent = c.pending ?? "—";
    el.cntRejected.textContent = c.rejected ?? "—";
    el.cntAssess.textContent = c.assessment ?? "—";

    const next = (status.next_deadlines || [])[0];
    const nextTxt = next ? `Next: ${next.date} — ${next.item}` : "";
    const act = status.last_agent_activity || {};
    const actTxt = act.muse ? `Muse: ${act.muse}` : "";
    el.metaRow.textContent = [nextTxt, actTxt].filter(Boolean).join(" · ") || "Connected";
    el.connDot.className = "status-dot ok";
  } catch (err) {
    el.connDot.className = "status-dot err";
    el.metaRow.textContent = `Status error: ${err.message}`;
  }
}

async function fetchFolderMessages(folder, senderRole) {
  try {
    const items = await ghFetch(folder);
    if (!Array.isArray(items)) return [];
    const mdFiles = items.filter((f) => f.type === "file" && f.name.endsWith(".md"));
    const contents = await Promise.all(
      mdFiles.map(async (f) => {
        const fileData = await ghFetch(`${folder}/${f.name}`);
        const ts = parseTimestamp(f.name);
        let recipient = "";
        const recMatch = f.name.match(/-to-([a-z]+)\.md$/i);
        if (recMatch) recipient = recMatch[1];
        return {
          name: f.name,
          sender: senderRole,
          recipient,
          sortKey: ts.sortKey,
          timeLabel: ts.label,
          body: b64DecodeUtf8(fileData.content).trim(),
        };
      })
    );
    return contents;
  } catch (err) {
    if (String(err.message).includes("Not Found")) return [];
    throw err;
  }
}

function renderMessages(messages) {
  el.feed.innerHTML = "";
  if (messages.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.innerHTML = "<p>No messages yet. Send a message below to Muse or Anti.</p>";
    el.feed.appendChild(empty);
    return;
  }

  messages.sort((a, b) => a.sortKey.localeCompare(b.sortKey));
  for (const m of messages) {
    const card = document.createElement("article");
    card.className = `msg${m.sender === "sheikh" ? " from-sheikh" : ""}`;

    const head = document.createElement("div");
    head.className = "msg-head";

    const badge = document.createElement("span");
    badge.className = `badge ${m.sender}`;
    badge.textContent = m.recipient ? `${m.sender} → ${m.recipient}` : m.sender;

    const time = document.createElement("span");
    time.className = "msg-time";
    time.textContent = m.timeLabel;

    head.append(badge, time);

    const body = document.createElement("div");
    body.className = "msg-body";
    body.textContent = m.body;

    card.append(head, body);
    el.feed.appendChild(card);
  }
  el.feed.scrollTop = el.feed.scrollHeight;
}

async function refreshAll() {
  if (!getToken()) {
    el.connDot.className = "status-dot";
    return;
  }
  if (isBusy) return;
  isBusy = true;
  el.refreshBtn.disabled = true;
  try {
    const folders = [
      fetchFolderMessages("chat/inbox", "sheikh"),
      fetchFolderMessages("chat/outbox/muse", "muse"),
      fetchFolderMessages("chat/outbox/anti", "anti"),
    ];
    if (isCodexEnabled()) {
      folders.push(fetchFolderMessages("chat/outbox/codex", "codex"));
    }
    const [, ...msgLists] = await Promise.all([loadStatus(), ...folders]);
    renderMessages(msgLists.flat());
  } catch (err) {
    showToast(`Sync failed: ${err.message}`, true);
  } finally {
    isBusy = false;
    el.refreshBtn.disabled = false;
  }
}

function nowStamp() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return (
    d.getFullYear() +
    pad(d.getMonth() + 1) +
    pad(d.getDate()) +
    "-" +
    pad(d.getHours()) +
    pad(d.getMinutes()) +
    pad(d.getSeconds())
  );
}

async function sendMessage(text) {
  const stamp = nowStamp();
  const filename = `${stamp}-to-${selectedRecipient}.md`;
  const path = `chat/inbox/${filename}`;
  el.sendBtn.disabled = true;
  try {
    await ghFetch(path, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: `chat(inbox): ${filename}`,
        content: b64EncodeUtf8(text.trim() + "\n"),
      }),
    });
    el.msgInput.value = "";
    showToast(`Sent to ${selectedRecipient}`);
    await refreshAll();
  } catch (err) {
    showToast(`Send failed: ${err.message}`, true);
  } finally {
    el.sendBtn.disabled = false;
  }
}

document.querySelectorAll(".rec-btn").forEach((btn) => {
  btn.addEventListener("click", () => selectRecipient(btn.dataset.rec));
});

el.refreshBtn.addEventListener("click", refreshAll);

el.settingsBtn.addEventListener("click", () => {
  el.patInput.value = getToken();
  el.codexToggle.checked = isCodexEnabled();
  el.settingsModal.classList.remove("hidden");
});

el.closeModalBtn.addEventListener("click", () => {
  el.settingsModal.classList.add("hidden");
});

el.saveSettingsBtn.addEventListener("click", () => {
  const token = el.patInput.value.trim();
  if (token) localStorage.setItem(LS_PAT, token);
  localStorage.setItem(LS_CODEX, el.codexToggle.checked ? "1" : "0");
  applyCodexVisibility();
  el.settingsModal.classList.add("hidden");
  refreshAll();
});

el.clearTokenBtn.addEventListener("click", () => {
  localStorage.removeItem(LS_PAT);
  el.patInput.value = "";
  el.connDot.className = "status-dot";
  el.metaRow.textContent = "Token cleared. Enter token in ⚙ to reconnect.";
  el.settingsModal.classList.add("hidden");
});

el.sendForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const txt = el.msgInput.value.trim();
  if (!txt) return;
  if (!getToken()) {
    showToast("Enter your GitHub token in ⚙ first", true);
    el.settingsBtn.click();
    return;
  }
  sendMessage(txt);
});

el.msgInput.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
    e.preventDefault();
    el.sendForm.requestSubmit();
  }
});

applyCodexVisibility();
if (getToken()) {
  refreshAll();
}

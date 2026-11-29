const state = {
  config: null,
  user: null,
  categories: [],
  currentView: "home",
  currentCategory: null,
  currentThreadId: null,
  pinVisible: false,
};

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatDate(val) {
  if (!val) return "-";
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return String(val);
  return d.toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function showAlert(msg, type = "warn") {
  const el = document.getElementById("globalAlert");
  if (!msg) {
    el.className = "alert hidden";
    el.textContent = "";
    return;
  }
  el.className = `alert alert-${type}`;
  el.textContent = msg;
}

async function api(url, options = {}) {
  const res = await fetch(url, {
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({ ok: false, error: "Invalid server response" }));
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data;
}

function setActiveNav(viewName) {
  document.querySelectorAll(".nav-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.view === viewName);
  });
}

function switchView(viewName) {
  state.currentView = viewName;
  document.querySelectorAll(".view").forEach((v) => v.classList.add("hidden"));
  const target = document.getElementById(`view-${viewName}`);
  if (target) target.classList.remove("hidden");

  if (["home", "account", "ucp", "forums", "factions"].includes(viewName)) {
    setActiveNav(viewName);
    if (window.location.hash !== `#${viewName}`) {
      history.replaceState(null, "", `#${viewName}`);
    }
  }

  if (viewName === "account") renderAccount();
  if (viewName === "ucp") renderUcpView();
  if (viewName === "forums") loadCategoriesAndRender("forums");
  if (viewName === "factions") loadCategoriesAndRender("factions");
}

function renderAuthSlot() {
  const slot = document.getElementById("authSlot");
  if (!state.user) {
    slot.innerHTML = `<a href="/auth/discord" class="btn btn-discord">Login with Discord</a>`;
    return;
  }

  slot.innerHTML = `
    <div class="user-pill">
      <img src="${escapeHtml(state.user.avatar)}" alt="" />
      <span>${escapeHtml(state.user.displayName)}</span>
    </div>
    <button class="btn btn-sm btn-ghost" id="logoutBtn">Logout</button>
  `;

  document.getElementById("logoutBtn").addEventListener("click", async () => {
    await api("/auth/logout", { method: "POST" }).catch(() => {});
    state.user = null;
    renderAuthSlot();
    switchView("home");
  });
}

function renderLoginGate(title, message) {
  return `
    <div class="card form-card" style="text-align:center;">
      <h2 style="margin-bottom:8px;">${escapeHtml(title)}</h2>
      <p class="muted" style="margin-bottom:18px;">${escapeHtml(message)}</p>
      <a href="/auth/discord" class="btn btn-discord">Login with Discord</a>
    </div>
  `;
}

// ── ACCOUNT INFO VIEW ──
function renderAccount() {
  const container = document.getElementById("accountContent");
  if (!state.user) {
    container.innerHTML = renderLoginGate(
      "Account Information",
      "Login with your Discord account to inspect your UCP, PIN, Discord roles, and in-game characters."
    );
    return;
  }

  const u = state.user;
  const rolesHtml =
    u.roles && u.roles.length > 0
      ? u.roles
          .slice(0, 12)
          .map(
            (r) =>
              `<span class="badge"><span class="badge-dot" style="background:${escapeHtml(r.color)}"></span>${escapeHtml(r.name)}</span>`
          )
          .join("")
      : `<span class="badge">Not in Discord Guild</span>`;

  let ucpSection = "";
  if (!u.ucp) {
    ucpSection = `
      <div class="card" style="margin-top:16px; display:flex; align-items:center; justify-content:space-between; gap:14px; flex-wrap:wrap;">
        <div>
          <h3 style="margin-bottom:4px;">No UCP Registered Yet</h3>
          <p class="muted" style="font-size:13px;">Create your UCP account now to start playing on GTA: Valen County.</p>
        </div>
        <button class="btn btn-primary" id="goCreateUcpBtn">Create UCP</button>
      </div>
    `;
  } else {
    const pinText = state.pinVisible ? escapeHtml(u.ucp.verifycode) : "•••••";
    ucpSection = `
      <div class="kv-grid">
        <div class="kv-item">
          <span class="kv-label">UCP Username</span>
          <span class="kv-value">${escapeHtml(u.ucp.ucp)}</span>
        </div>
        <div class="kv-item">
          <span class="kv-label">Email</span>
          <span class="kv-value">${escapeHtml(u.ucp.email || "-")}</span>
        </div>
        <div class="kv-item">
          <span class="kv-label">Verification PIN</span>
          <div style="display:flex; align-items:center; justify-content:space-between; gap:8px;">
            <span class="kv-value" id="pinValue">${pinText}</span>
            <button class="btn btn-sm btn-ghost" id="togglePinBtn">${state.pinVisible ? "Hide" : "Show"}</button>
          </div>
        </div>
        <div class="kv-item">
          <span class="kv-label">Characters Linked</span>
          <span class="kv-value">${u.characters.length} Character(s)</span>
        </div>
      </div>
    `;
  }

  let charsHtml = "";
  if (u.ucp) {
    if (u.characters.length === 0) {
      charsHtml = `
        <div class="card" style="margin-top:16px;">
          <p class="muted">No characters created yet. Connect to <strong>${escapeHtml(state.config?.serverAddress || "")}</strong> in SA-MP to create your first character.</p>
        </div>
      `;
    } else {
      charsHtml = `
        <div class="group-title">In-Game Characters (${u.characters.length})</div>
        <div class="grid-2">
          ${u.characters
            .map(
              (c) => `
            <div class="card char-card">
              <img class="char-skin" src="${escapeHtml(c.skinUrl)}" alt="Skin ${c.skin}" onerror="this.style.visibility='hidden'" />
              <div class="char-meta">
                <div class="char-title-row">
                  <h3>${escapeHtml(c.displayName)}</h3>
                  <span class="badge">Lv. ${c.level}</span>
                </div>
                <div class="char-stats">
                  <div><span>Cash:</span> <strong class="money">${escapeHtml(c.moneyFormatted)}</strong></div>
                  <div><span>Bank:</span> <strong class="money">${escapeHtml(c.bankFormatted)}</strong></div>
                  <div><span>Faction:</span> <strong>${escapeHtml(c.factionName)}</strong></div>
                  <div><span>VIP:</span> <strong>${escapeHtml(c.vip)}</strong></div>
                  <div><span>Job 1:</span> <strong>${escapeHtml(c.job1)}</strong></div>
                  <div><span>Job 2:</span> <strong>${escapeHtml(c.job2)}</strong></div>
                  <div><span>Playtime:</span> <strong>${c.hours}h ${c.minutes}m</strong></div>
                  <div><span>Gender:</span> <strong>${escapeHtml(c.gender)}</strong></div>
                </div>
                <div class="muted" style="font-size:11.5px; margin-top:10px;">
                  Last Login: ${escapeHtml(formatDate(c.lastLogin))}
                </div>
              </div>
            </div>
          `
            )
            .join("")}
        </div>
      `;
    }
  }

  container.innerHTML = `
    <div class="card">
      <div class="account-header">
        <div class="account-identity">
          <img class="account-avatar" src="${escapeHtml(u.avatar)}" alt="" />
          <div>
            <h2>${escapeHtml(u.displayName)}</h2>
            <div class="muted" style="font-size:12.5px;">@${escapeHtml(u.username)} &bull; ID ${escapeHtml(u.discordId)}</div>
            <div class="badges">${rolesHtml}</div>
          </div>
        </div>
        <button class="btn btn-sm btn-secondary" id="refreshAccountBtn">Refresh Data</button>
      </div>
      ${ucpSection}
    </div>
    ${charsHtml}
  `;

  const goBtn = document.getElementById("goCreateUcpBtn");
  if (goBtn) goBtn.addEventListener("click", () => switchView("ucp"));

  const pinBtn = document.getElementById("togglePinBtn");
  if (pinBtn) {
    pinBtn.addEventListener("click", () => {
      state.pinVisible = !state.pinVisible;
      renderAccount();
    });
  }

  document.getElementById("refreshAccountBtn").addEventListener("click", async () => {
    await fetchMe();
    renderAccount();
  });
}

// ── CREATE UCP VIEW ──
function renderUcpView() {
  const container = document.getElementById("ucpContent");
  if (!state.user) {
    container.innerHTML = renderLoginGate(
      "Create UCP Account",
      "Sign in with Discord first so your new UCP is linked securely to your Discord account."
    );
    return;
  }

  if (state.user.ucp) {
    container.innerHTML = `
      <div class="card form-card">
        <h2 style="margin-bottom:8px;">UCP Already Registered</h2>
        <p class="muted" style="margin-bottom:14px;">
          Your Discord account is already linked to UCP <strong>${escapeHtml(state.user.ucp.ucp)}</strong>.
        </p>
        <button class="btn btn-primary" id="viewExistingAccountBtn">Open Account Info</button>
      </div>
    `;
    document
      .getElementById("viewExistingAccountBtn")
      .addEventListener("click", () => switchView("account"));
    return;
  }

  if (!state.user.inGuild) {
    container.innerHTML = `
      <div class="card form-card">
        <h2 style="margin-bottom:8px;">Join Discord Server Required</h2>
        <p class="muted">
          Your Discord account was not found in the GTA: Valen County Discord server.
          Please join the Discord server first, then refresh this page.
        </p>
      </div>
    `;
    return;
  }

  container.innerHTML = `
    <div class="card form-card">
      <h2 style="margin-bottom:6px;">Create New UCP Account</h2>
      <p class="muted" style="font-size:13px; margin-bottom:18px;">
        Signed in as <strong>${escapeHtml(state.user.displayName)}</strong>.
        Your verification PIN will be generated and sent to your email & Discord DM.
      </p>
      <form id="createUcpForm">
        <div class="form-group">
          <label for="ucpNameInput">UCP Username</label>
          <input type="text" id="ucpNameInput" required minlength="3" maxlength="20" pattern="[A-Za-z0-9_]+" placeholder="e.g. ValenPlayer" />
          <div class="form-hint">3-20 characters: letters, numbers, or underscore (_) only.</div>
        </div>
        <div class="form-group">
          <label for="ucpEmailInput">Email Address</label>
          <input type="email" id="ucpEmailInput" required placeholder="you@example.com" />
          <div class="form-hint">Used for PIN delivery and account recovery.</div>
        </div>
        <div id="ucpFormError" class="form-error hidden"></div>
        <button type="submit" class="btn btn-primary" id="ucpSubmitBtn" style="width:100%;">Create UCP Account</button>
      </form>
    </div>
  `;

  document.getElementById("createUcpForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const errEl = document.getElementById("ucpFormError");
    const btn = document.getElementById("ucpSubmitBtn");
    errEl.classList.add("hidden");
    btn.disabled = true;
    btn.textContent = "Creating UCP...";

    try {
      const ucp = document.getElementById("ucpNameInput").value.trim();
      const email = document.getElementById("ucpEmailInput").value.trim();
      const result = await api("/api/ucp/create", {
        method: "POST",
        body: JSON.stringify({ ucp, email }),
      });

      await fetchMe();
      state.pinVisible = true;
      showAlert(
        `UCP "${result.ucp}" created! Your PIN is ${result.verifycode}. Save it safely before joining the SA-MP server.`,
        "success"
      );
      switchView("account");
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove("hidden");
    } finally {
      btn.disabled = false;
      btn.textContent = "Create UCP Account";
    }
  });
}

// ── FORUM CATEGORIES ──
function renderCategoryRows(cats) {
  if (!cats.length) {
    return `<div class="card"><p class="muted">No forum categories configured.</p></div>`;
  }
  return `<div class="cat-list">${cats
    .map(
      (c) => `
      <div class="cat-row ${c.canRead ? "" : "cat-locked"}" data-cat="${escapeHtml(c.slug)}">
        <div class="cat-info">
          <h3>${escapeHtml(c.name)}</h3>
          <p>${escapeHtml(c.description)}</p>
          <div class="badges">
            <span class="badge ${c.canRead ? "badge-open" : "badge-locked"}">
              ${c.canRead ? "Accessible" : "Locked"} &bull; ${escapeHtml(c.requiredRoleLabel)}
            </span>
          </div>
        </div>
        <div class="cat-right">
          <div class="cat-count">
            <strong>${c.threadCount}</strong>
            <span>Threads</span>
          </div>
        </div>
      </div>
    `
    )
    .join("")}</div>`;
}

async function loadCategoriesAndRender(mode) {
  const targetEl = document.getElementById(mode === "factions" ? "factionsList" : "forumsList");
  targetEl.innerHTML = `<div class="card"><p class="muted">Loading forums...</p></div>`;

  try {
    const res = await api("/api/forum/categories");
    state.categories = res.categories || [];

    if (mode === "factions") {
      const factionCats = state.categories.filter((c) => c.group === "factions");
      targetEl.innerHTML = renderCategoryRows(factionCats);
    } else {
      const generalCats = state.categories.filter((c) => c.group === "general");
      const roleCats = state.categories.filter((c) => c.group === "roles");
      targetEl.innerHTML = `
        <div class="group-title">Public Community Boards</div>
        ${renderCategoryRows(generalCats)}
        <div class="group-title">Role-Gated Staff & Support Boards</div>
        ${renderCategoryRows(roleCats)}
      `;
    }

    targetEl.querySelectorAll(".cat-row").forEach((row) => {
      row.addEventListener("click", () => openCategory(row.dataset.cat));
    });
  } catch (err) {
    targetEl.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
  }
}

// ── CATEGORY THREAD LIST ──
async function openCategory(slug) {
  state.currentCategory = slug;
  switchView("category");
  const container = document.getElementById("categoryContent");
  container.innerHTML = `<div class="card"><p class="muted">Loading threads...</p></div>`;

  try {
    const data = await api(`/api/forum/categories/${encodeURIComponent(slug)}/threads`);
    const cat = data.category;
    const backView = cat.group === "factions" ? "factions" : "forums";

    const threadsHtml =
      data.threads.length === 0
        ? `<div class="card"><p class="muted">No threads in this board yet.</p></div>`
        : data.threads
            .map(
              (t) => `
          <div class="thread-row" data-thread-id="${t.id}">
            <div>
              <div class="thread-title">
                ${t.is_pinned ? `<span class="badge badge-pin">Pinned</span>` : ""}
                ${t.is_locked ? `<span class="badge badge-locked">Locked</span>` : ""}
                <span>${escapeHtml(t.title)}</span>
              </div>
              <div class="thread-sub">
                <span>By <strong>${escapeHtml(t.author_name)}</strong>${t.author_ucp ? ` (${escapeHtml(t.author_ucp)})` : ""}</span>
                <span class="badge"><span class="badge-dot" style="background:${escapeHtml(t.author_role_color)}"></span>${escapeHtml(t.author_role_label)}</span>
                <span>&bull; ${escapeHtml(formatDate(t.updated_at))}</span>
              </div>
            </div>
            <div class="cat-count">
              <strong>${t.replyCount}</strong>
              <span>Replies &bull; ${t.views} views</span>
            </div>
          </div>
        `
            )
            .join("");

    container.innerHTML = `
      <div class="section-head">
        <div>
          <button class="btn btn-sm btn-ghost" id="backToCatsBtn" style="margin-bottom:10px;">&larr; Back to Forums</button>
          <h2>${escapeHtml(cat.name)}</h2>
          <p class="muted">${escapeHtml(cat.description)}</p>
        </div>
        ${
          cat.canPost
            ? `<button class="btn btn-primary" id="openNewThreadBtn">+ New Thread</button>`
            : state.user
              ? `<span class="badge">Read Only (${escapeHtml(cat.requiredRoleLabel)})</span>`
              : `<a href="/auth/discord" class="btn btn-discord btn-sm">Login to Post</a>`
        }
      </div>
      ${threadsHtml}
    `;

    document.getElementById("backToCatsBtn").addEventListener("click", () => switchView(backView));

    const newBtn = document.getElementById("openNewThreadBtn");
    if (newBtn) newBtn.addEventListener("click", () => openThreadModal(cat));

    container.querySelectorAll(".thread-row").forEach((row) => {
      row.addEventListener("click", () => openThread(Number(row.dataset.threadId)));
    });
  } catch (err) {
    container.innerHTML = `
      <button class="btn btn-sm btn-ghost" id="errBackBtn" style="margin-bottom:12px;">&larr; Back</button>
      <div class="alert alert-error">${escapeHtml(err.message)}</div>
    `;
    document.getElementById("errBackBtn").addEventListener("click", () => switchView("forums"));
  }
}

// ── SINGLE THREAD VIEW ──
async function openThread(threadId) {
  state.currentThreadId = threadId;
  switchView("thread");
  const container = document.getElementById("threadContent");
  container.innerHTML = `<div class="card"><p class="muted">Loading thread...</p></div>`;

  try {
    const data = await api(`/api/forum/threads/${threadId}`);
    const t = data.thread;
    const p = data.permissions;

    const modButtons = [];
    if (p.canModerate) {
      modButtons.push(
        `<button class="btn btn-sm btn-secondary" data-mod="${t.is_pinned ? "unpin" : "pin"}">${t.is_pinned ? "Unpin" : "Pin"}</button>`
      );
      modButtons.push(
        `<button class="btn btn-sm btn-secondary" data-mod="${t.is_locked ? "unlock" : "lock"}">${t.is_locked ? "Unlock" : "Lock"}</button>`
      );
    }
    if (p.canDelete) {
      modButtons.push(`<button class="btn btn-sm btn-danger" id="deleteThreadBtn">Delete Thread</button>`);
    }

    const repliesHtml = data.replies
      .map(
        (r) => `
      <div class="card post-card">
        <div class="post-header">
          <div class="post-author">
            <img src="${escapeHtml(r.author_avatar || "")}" alt="" onerror="this.style.display='none'" />
            <div>
              <strong>${escapeHtml(r.author_name)}</strong>${r.author_ucp ? ` <span class="muted">(${escapeHtml(r.author_ucp)})</span>` : ""}
              <div style="margin-top:2px;">
                <span class="badge"><span class="badge-dot" style="background:${escapeHtml(r.author_role_color)}"></span>${escapeHtml(r.author_role_label)}</span>
                <span class="muted" style="font-size:11.5px; margin-left:6px;">${escapeHtml(formatDate(r.created_at))}</span>
              </div>
            </div>
          </div>
          ${r.canDelete ? `<button class="btn btn-sm btn-danger" data-del-reply="${r.id}">Delete</button>` : ""}
        </div>
        <div class="post-body">${escapeHtml(r.content)}</div>
      </div>
    `
      )
      .join("");

    const replyFormHtml = p.canReply
      ? `
      <div class="card" style="margin-top:16px;">
        <h3 style="font-size:15px; margin-bottom:10px;">Post a Reply</h3>
        <form id="replyForm">
          <div class="form-group">
            <textarea id="replyInput" rows="4" maxlength="4000" required placeholder="Write your reply..."></textarea>
          </div>
          <div id="replyError" class="form-error hidden"></div>
          <button type="submit" class="btn btn-primary" id="replySubmitBtn">Submit Reply</button>
        </form>
      </div>
    `
      : t.is_locked
        ? `<div class="alert alert-warn">This thread is locked. Only administrators can reply.</div>`
        : `<div class="alert">Login with Discord to reply to this thread.</div>`;

    container.innerHTML = `
      <div class="section-head">
        <div>
          <button class="btn btn-sm btn-ghost" id="backToCatBtn" style="margin-bottom:10px;">&larr; Back to ${escapeHtml(data.category.name)}</button>
          <div class="thread-title" style="font-size:21px;">
            ${t.is_pinned ? `<span class="badge badge-pin">Pinned</span>` : ""}
            ${t.is_locked ? `<span class="badge badge-locked">Locked</span>` : ""}
            <span>${escapeHtml(t.title)}</span>
          </div>
        </div>
        <div class="toolbar">${modButtons.join("")}</div>
      </div>

      <div class="card post-card">
        <div class="post-header">
          <div class="post-author">
            <img src="${escapeHtml(t.author_avatar || "")}" alt="" onerror="this.style.display='none'" />
            <div>
              <strong>${escapeHtml(t.author_name)}</strong>${t.author_ucp ? ` <span class="muted">(${escapeHtml(t.author_ucp)})</span>` : ""}
              <div style="margin-top:2px;">
                <span class="badge"><span class="badge-dot" style="background:${escapeHtml(t.author_role_color)}"></span>${escapeHtml(t.author_role_label)}</span>
                <span class="muted" style="font-size:11.5px; margin-left:6px;">${escapeHtml(formatDate(t.created_at))} &bull; ${t.views} views</span>
              </div>
            </div>
          </div>
        </div>
        <div class="post-body">${escapeHtml(t.content)}</div>
      </div>

      ${data.replies.length ? `<div class="group-title">Replies (${data.replies.length})</div>${repliesHtml}` : ""}
      ${replyFormHtml}
    `;

    document
      .getElementById("backToCatBtn")
      .addEventListener("click", () => openCategory(data.category.slug));

    container.querySelectorAll("[data-mod]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        try {
          await api(`/api/forum/threads/${threadId}/moderate`, {
            method: "POST",
            body: JSON.stringify({ action: btn.dataset.mod }),
          });
          openThread(threadId);
        } catch (err) {
          showAlert(err.message, "error");
        }
      });
    });

    const delBtn = document.getElementById("deleteThreadBtn");
    if (delBtn) {
      delBtn.addEventListener("click", async () => {
        if (!confirm("Delete this thread permanently?")) return;
        try {
          await api(`/api/forum/threads/${threadId}`, { method: "DELETE" });
          openCategory(data.category.slug);
        } catch (err) {
          showAlert(err.message, "error");
        }
      });
    }

    container.querySelectorAll("[data-del-reply]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!confirm("Delete this reply?")) return;
        try {
          await api(`/api/forum/replies/${btn.dataset.delReply}`, { method: "DELETE" });
          openThread(threadId);
        } catch (err) {
          showAlert(err.message, "error");
        }
      });
    });

    const replyForm = document.getElementById("replyForm");
    if (replyForm) {
      replyForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const errEl = document.getElementById("replyError");
        const submitBtn = document.getElementById("replySubmitBtn");
        errEl.classList.add("hidden");
        submitBtn.disabled = true;
        try {
          const content = document.getElementById("replyInput").value.trim();
          await api(`/api/forum/threads/${threadId}/replies`, {
            method: "POST",
            body: JSON.stringify({ content }),
          });
          openThread(threadId);
        } catch (err) {
          errEl.textContent = err.message;
          errEl.classList.remove("hidden");
          submitBtn.disabled = false;
        }
      });
    }
  } catch (err) {
    container.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
  }
}

// ── NEW THREAD MODAL ──
function openThreadModal(cat) {
  document.getElementById("modalTitle").textContent = `New Thread in ${cat.name}`;
  document.getElementById("threadTitleInput").value = "";
  document.getElementById("threadBodyInput").value = "";
  document.getElementById("modalError").classList.add("hidden");
  document.getElementById("threadModal").classList.remove("hidden");
}

function closeThreadModal() {
  document.getElementById("threadModal").classList.add("hidden");
}

// ── INIT ──
async function fetchMe() {
  try {
    const res = await api("/api/me");
    state.user = res.authenticated ? res.user : null;
  } catch {
    state.user = null;
  }
  renderAuthSlot();
}

async function initPortal() {
  try {
    const cfg = await api("/api/portal/config");
    state.config = cfg;
    document.getElementById("brandTitle").textContent = cfg.serverName || "GTA: Valen County";
    document.getElementById("heroServerIp").textContent = cfg.serverAddress || "";
    document.getElementById("statUcp").textContent = Number(cfg.stats?.ucpCount || 0).toLocaleString("id-ID");
    document.getElementById("statChars").textContent = Number(cfg.stats?.charCount || 0).toLocaleString("id-ID");
    document.getElementById("statThreads").textContent = Number(cfg.stats?.threadCount || 0).toLocaleString("id-ID");

    if (cfg.logo) {
      const logoImg = document.getElementById("brandLogo");
      logoImg.src = cfg.logo;
      logoImg.classList.remove("hidden");
    }

    if (!cfg.oauthReady) {
      showAlert(
        `Discord OAuth2 belum aktif. Isi web.clientSecret di config.json dan tambahkan Redirect URI: ${cfg.redirectUri}`,
        "warn"
      );
    }
  } catch (err) {
    showAlert("Failed loading portal configuration.", "error");
  }

  await fetchMe();

  // Navigation listeners
  document.querySelectorAll(".nav-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      showAlert("");
      switchView(btn.dataset.view);
    });
  });

  document.querySelectorAll("[data-goto]").forEach((btn) => {
    btn.addEventListener("click", () => {
      showAlert("");
      switchView(btn.dataset.goto);
    });
  });

  document.getElementById("refreshForumsBtn").addEventListener("click", () => loadCategoriesAndRender("forums"));
  document.getElementById("refreshFactionsBtn").addEventListener("click", () => loadCategoriesAndRender("factions"));

  const initialHash = String(window.location.hash || "").replace(/^#/, "");
  const initialView = ["account", "ucp", "forums", "factions", "home"].includes(initialHash)
    ? initialHash
    : "forums";
  switchView(initialView);

  window.addEventListener("hashchange", () => {
    const h = String(window.location.hash || "").replace(/^#/, "");
    if (["account", "ucp", "forums", "factions", "home"].includes(h) && h !== state.currentView) {
      switchView(h);
    }
  });

  document.getElementById("copyIpBtn").addEventListener("click", async () => {
    const ip = state.config?.serverAddress || "34.142.232.231:7777";
    try {
      await navigator.clipboard.writeText(ip);
      showAlert(`Server IP copied: ${ip}`, "success");
    } catch {
      showAlert(`Server IP: ${ip}`, "warn");
    }
  });

  document.getElementById("closeModalBtn").addEventListener("click", closeThreadModal);
  document.getElementById("cancelModalBtn").addEventListener("click", closeThreadModal);
  document.getElementById("modalBackdrop").addEventListener("click", closeThreadModal);

  document.getElementById("newThreadForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const errEl = document.getElementById("modalError");
    const submitBtn = document.getElementById("submitThreadBtn");
    errEl.classList.add("hidden");
    submitBtn.disabled = true;

    try {
      const title = document.getElementById("threadTitleInput").value.trim();
      const content = document.getElementById("threadBodyInput").value.trim();
      const res = await api(
        `/api/forum/categories/${encodeURIComponent(state.currentCategory)}/threads`,
        {
          method: "POST",
          body: JSON.stringify({ title, content }),
        }
      );
      closeThreadModal();
      openThread(res.id);
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove("hidden");
    } finally {
      submitBtn.disabled = false;
    }
  });
}

initPortal();

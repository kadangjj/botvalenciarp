// Shared utilities for /forum, /ucp, and /account pages (IPS 4 Blue Edition)
window.VRP = {
  config: null,
  user: null,
  _loginReturnPath: "/forum",

  escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  },

  formatDate(val) {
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
  },

  timeAgo(val) {
    if (!val) return "-";
    const d = new Date(val);
    if (Number.isNaN(d.getTime())) return "-";
    const diffSec = Math.max(0, Math.floor((Date.now() - d.getTime()) / 1000));
    if (diffSec < 60) return "Just now";
    if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
    if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
    if (diffSec < 86400 * 30) return `${Math.floor(diffSec / 86400)}d ago`;
    return this.formatDate(val);
  },

  async api(url, options = {}) {
    const res = await fetch(url, {
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", ...(options.headers || {}) },
      ...options,
    });
    const data = await res
      .json()
      .catch(() => ({ ok: false, error: "Invalid server response" }));
    if (!res.ok || data.ok === false) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    return data;
  },

  showAlert(msg, type = "warn") {
    const el = document.getElementById("globalAlert");
    if (!el) return;
    if (!msg) {
      el.className = "ips-alert hidden";
      el.textContent = "";
      return;
    }
    el.className = `ips-alert ${type}`;
    el.textContent = msg;
  },

  loginUrl(returnPath) {
    const target = returnPath || window.location.pathname + window.location.hash;
    return `/auth/discord?returnTo=${encodeURIComponent(target)}`;
  },

  ensureLoginModal() {
    if (document.getElementById("vrpLoginModal")) return;

    const wrap = document.createElement("div");
    wrap.id = "vrpLoginModal";
    wrap.className = "ips-modal hidden";
    wrap.setAttribute("role", "dialog");
    wrap.setAttribute("aria-modal", "true");
    wrap.innerHTML = `
      <div class="ips-modal-backdrop" id="vrpLoginBackdrop"></div>
      <div class="ips-box ips-modal-card" style="max-width:460px;">
        <div class="ips-box-title">
          <span>Sign In to GTA: Valen County</span>
          <button type="button" id="vrpLoginClose" style="background:none;border:none;color:#fff;font-size:20px;cursor:pointer;">&times;</button>
        </div>
        <div class="ips-box-body">
          <form id="vrpUcpLoginForm">
            <div class="form-group">
              <label for="vrpLoginUcp">UCP Username or Email</label>
              <input type="text" id="vrpLoginUcp" required autocomplete="username" placeholder="Enter your UCP username or email" />
            </div>
            <div class="form-group">
              <label for="vrpLoginPass">Password (or Verification PIN)</label>
              <input type="password" id="vrpLoginPass" required autocomplete="current-password" placeholder="Enter your in-game UCP password or PIN" />
              <div class="form-hint">Use your in-game UCP password. If you have never logged in-game yet, use your verification PIN.</div>
            </div>
            <div id="vrpLoginError" class="form-error hidden"></div>
            <button type="submit" class="btn btn-primary" id="vrpLoginSubmit" style="width:100%;">Sign In with UCP</button>
          </form>

          <div style="display:flex; align-items:center; gap:10px; margin:16px 0; color:var(--text-muted); font-size:12px;">
            <span style="flex:1; height:1px; background:var(--border);"></span>
            <span>or continue with</span>
            <span style="flex:1; height:1px; background:var(--border);"></span>
          </div>

          <a href="/auth/discord" id="vrpLoginDiscordLink" class="btn btn-discord" style="width:100%;">Sign In with Discord</a>

          <div style="text-align:center; margin-top:14px; font-size:12.5px;" class="muted">
            Don't have a UCP account yet? <a href="/ucp" style="font-weight:600;">Create UCP</a>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(wrap);

    const closeModal = () => wrap.classList.add("hidden");
    document.getElementById("vrpLoginBackdrop").addEventListener("click", closeModal);
    document.getElementById("vrpLoginClose").addEventListener("click", closeModal);

    document.getElementById("vrpUcpLoginForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const errEl = document.getElementById("vrpLoginError");
      const btn = document.getElementById("vrpLoginSubmit");
      const ucp = document.getElementById("vrpLoginUcp").value.trim();
      const password = document.getElementById("vrpLoginPass").value;

      errEl.classList.add("hidden");
      btn.disabled = true;
      btn.textContent = "Signing in...";

      try {
        await this.api("/auth/ucp/login", {
          method: "POST",
          body: JSON.stringify({ ucp, password }),
        });
        window.location.reload();
      } catch (err) {
        errEl.textContent = err.message;
        errEl.classList.remove("hidden");
        btn.disabled = false;
        btn.textContent = "Sign In with UCP";
      }
    });
  },

  openLoginModal(returnPath) {
    this.ensureLoginModal();
    this._loginReturnPath = returnPath || window.location.pathname + window.location.hash;
    const dcLink = document.getElementById("vrpLoginDiscordLink");
    if (dcLink) dcLink.href = this.loginUrl(this._loginReturnPath);
    const errEl = document.getElementById("vrpLoginError");
    if (errEl) errEl.classList.add("hidden");
    document.getElementById("vrpLoginModal").classList.remove("hidden");
    const ucpInput = document.getElementById("vrpLoginUcp");
    if (ucpInput) ucpInput.focus();
  },

  initTheme() {
    const saved = localStorage.getItem("vrp_theme") || "light";
    if (saved === "dark") {
      document.documentElement.setAttribute("data-theme", "dark");
    } else {
      document.documentElement.removeAttribute("data-theme");
    }

    const btn = document.getElementById("themeToggleBtn");
    if (btn) {
      const updateLabel = () => {
        const isDark = document.documentElement.getAttribute("data-theme") === "dark";
        btn.textContent = isDark ? "Theme: Blue Dark (Switch to Light)" : "Theme: Blue Light (Switch to Dark)";
      };
      updateLabel();
      btn.addEventListener("click", () => {
        const isDark = document.documentElement.getAttribute("data-theme") === "dark";
        if (isDark) {
          document.documentElement.removeAttribute("data-theme");
          localStorage.setItem("vrp_theme", "light");
        } else {
          document.documentElement.setAttribute("data-theme", "dark");
          localStorage.setItem("vrp_theme", "dark");
        }
        updateLabel();
      });
    }
  },

  renderUserBar(returnPath) {
    const slot = document.getElementById("authSlot");
    if (!slot) return;
    if (!this.user) {
      slot.innerHTML = `
        <a href="#" class="ips-signin-link" id="vrpOpenSignInBtn">Existing user? Sign In</a>
        <a href="/ucp" class="btn btn-primary btn-sm">Sign Up / UCP</a>
      `;
      document.getElementById("vrpOpenSignInBtn").addEventListener("click", (e) => {
        e.preventDefault();
        this.openLoginModal(returnPath);
      });
      return;
    }
    slot.innerHTML = `
      <a href="/account" class="ips-user-chip">
        <img src="${this.escapeHtml(this.user.avatar)}" alt="" />
        <span>${this.escapeHtml(this.user.displayName)}</span>
      </a>
      <button class="btn btn-ghost btn-sm" id="vrpLogoutBtn">Sign Out</button>
    `;
    document.getElementById("vrpLogoutBtn").addEventListener("click", async () => {
      await this.api("/auth/logout", { method: "POST" }).catch(() => {});
      window.location.reload();
    });
  },

  async initChrome(returnPath) {
    this.initTheme();
    this.ensureLoginModal();

    try {
      const cfg = await this.api("/api/portal/config");
      this.config = cfg;

      const titleEl = document.getElementById("brandTitle");
      if (titleEl && cfg.serverName) titleEl.textContent = cfg.serverName;

      const logoEl = document.getElementById("brandLogo");
      if (logoEl && cfg.logo) {
        logoEl.src = cfg.logo;
        logoEl.classList.remove("hidden");
      }
    } catch { }

    try {
      const me = await this.api("/api/me");
      this.user = me.authenticated ? me.user : null;
    } catch {
      this.user = null;
    }

    this.renderUserBar(returnPath);
  },

  async loadLiveServer(opts = {}) {
    try {
      const res = await this.api("/api/server/live");
      const s = res.server;
      if (!s) return;

      const statusEl = opts.statusId ? document.getElementById(opts.statusId) : null;
      if (statusEl) {
        const cls = s.online
          ? s.password
            ? "status-maint"
            : "status-online"
          : "status-offline";
        statusEl.className = `server-status-badge ${cls}`;
        statusEl.innerHTML = `<span class="live-dot"></span>${this.escapeHtml(s.status)}`;
      }

      const playersEl = opts.playersId ? document.getElementById(opts.playersId) : null;
      if (playersEl) {
        playersEl.textContent = s.online ? `${s.players} / ${s.maxPlayers}` : "0 / 0";
      }

      const barEl = opts.barId ? document.getElementById(opts.barId) : null;
      if (barEl) {
        const pct = s.online && s.maxPlayers > 0
          ? Math.min(100, Math.round((s.players / s.maxPlayers) * 100))
          : 0;
        barEl.style.width = `${pct}%`;
      }

      const stripOnlineEl = opts.stripOnlineId
        ? document.getElementById(opts.stripOnlineId)
        : null;
      if (stripOnlineEl) {
        stripOnlineEl.textContent = s.online ? `${s.players}/${s.maxPlayers}` : "Offline";
      }

      const rulesEl = opts.rulesId ? document.getElementById(opts.rulesId) : null;
      if (rulesEl) {
        const entries = Object.entries(s.rules || {});
        if (!entries.length) {
          rulesEl.innerHTML = `<div class="muted" style="font-size:12px; padding:12px 15px;">${s.online ? "No server rules reported." : "Server is currently offline."}</div>`;
        } else {
          rulesEl.innerHTML = entries
            .map(
              ([k, v]) => `
              <div class="rules-row">
                <span class="rules-key">${this.escapeHtml(k)}</span>
                <span class="rules-val">${this.escapeHtml(v)}</span>
              </div>
            `
            )
            .join("");
        }
      }
    } catch { }
  },
};

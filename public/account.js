(function () {
  const esc = (s) => VRP.escapeHtml(s);
  let pinVisible = false;
  let pendingDeleteChar = null;

  function ensureAccountModals() {
    if (!document.getElementById("changePassModal")) {
      const m = document.createElement("div");
      m.id = "changePassModal";
      m.className = "ips-modal hidden";
      m.setAttribute("role", "dialog");
      m.setAttribute("aria-modal", "true");
      m.innerHTML = `
        <div class="ips-modal-backdrop" id="cpBackdrop"></div>
        <div class="ips-box ips-modal-card">
          <div class="ips-box-title">
            <span>Change UCP Password</span>
            <button type="button" id="cpCloseBtn" style="background:none;border:none;color:#fff;font-size:20px;cursor:pointer;">&times;</button>
          </div>
          <div class="ips-box-body">
            <form id="changePassForm">
              <div class="form-group">
                <label for="cpCurrentInput">Current Password (or Verification PIN)</label>
                <input type="password" id="cpCurrentInput" required autocomplete="current-password" placeholder="Enter your current password or PIN" />
              </div>
              <div class="form-group">
                <label for="cpNewInput">New Password</label>
                <input type="password" id="cpNewInput" minlength="6" maxlength="32" required autocomplete="new-password" placeholder="6-32 characters" />
                <div class="form-hint">Allowed characters: A-Z, a-z, 0-9, _, ., @, #, [ ], ( ).</div>
              </div>
              <div class="form-group">
                <label for="cpConfirmInput">Confirm New Password</label>
                <input type="password" id="cpConfirmInput" minlength="6" maxlength="32" required autocomplete="new-password" placeholder="Re-enter new password" />
              </div>
              <div id="cpError" class="form-error hidden"></div>
              <div style="display:flex; justify-content:flex-end; gap:8px; flex-wrap:wrap;">
                <button type="button" class="btn btn-ghost" id="cpCancelBtn">Cancel</button>
                <button type="submit" class="btn btn-primary" id="cpSubmitBtn">Update Password</button>
              </div>
            </form>
          </div>
        </div>
      `;
      document.body.appendChild(m);

      const close = () => m.classList.add("hidden");
      document.getElementById("cpBackdrop").addEventListener("click", close);
      document.getElementById("cpCloseBtn").addEventListener("click", close);
      document.getElementById("cpCancelBtn").addEventListener("click", close);

      document.getElementById("changePassForm").addEventListener("submit", async (e) => {
        e.preventDefault();
        const errEl = document.getElementById("cpError");
        const btn = document.getElementById("cpSubmitBtn");
        const currentPassword = document.getElementById("cpCurrentInput").value;
        const newPassword = document.getElementById("cpNewInput").value;
        const confirmPassword = document.getElementById("cpConfirmInput").value;

        errEl.classList.add("hidden");
        if (newPassword !== confirmPassword) {
          errEl.textContent = "Konfirmasi password baru tidak cocok.";
          errEl.classList.remove("hidden");
          return;
        }

        btn.disabled = true;
        btn.textContent = "Updating...";

        try {
          const res = await VRP.api("/api/account/change-password", {
            method: "POST",
            body: JSON.stringify({ currentPassword, newPassword }),
          });
          close();
          VRP.showAlert(res.message || "Password UCP berhasil diperbarui.", "success");
        } catch (err) {
          errEl.textContent = err.message;
          errEl.classList.remove("hidden");
        } finally {
          btn.disabled = false;
          btn.textContent = "Update Password";
        }
      });
    }

    if (!document.getElementById("deleteCharModal")) {
      const m = document.createElement("div");
      m.id = "deleteCharModal";
      m.className = "ips-modal hidden";
      m.setAttribute("role", "dialog");
      m.setAttribute("aria-modal", "true");
      m.innerHTML = `
        <div class="ips-modal-backdrop" id="dcBackdrop"></div>
        <div class="ips-box ips-modal-card">
          <div class="ips-box-title" style="background:linear-gradient(135deg, #b91c1c 0%, #dc2626 100%);">
            <span>Delete Character Permanently</span>
            <button type="button" id="dcCloseBtn" style="background:none;border:none;color:#fff;font-size:20px;cursor:pointer;">&times;</button>
          </div>
          <div class="ips-box-body">
            <div class="ips-alert error" style="margin-bottom:14px;">
              Warning: Deleting <strong id="dcTargetLabel"></strong> is permanent and cannot be undone. Make sure your account is offline in-game.
            </div>
            <form id="deleteCharForm">
              <div class="form-group">
                <label for="dcConfirmInput">Type character name to confirm (<code id="dcTargetCode"></code>)</label>
                <input type="text" id="dcConfirmInput" required autocomplete="off" placeholder="Type exact character name" />
              </div>
              <div class="form-group">
                <label for="dcPassInput">UCP Password (or Verification PIN)</label>
                <input type="password" id="dcPassInput" required autocomplete="current-password" placeholder="Enter your UCP password or PIN" />
              </div>
              <div id="dcError" class="form-error hidden"></div>
              <div style="display:flex; justify-content:flex-end; gap:8px; flex-wrap:wrap;">
                <button type="button" class="btn btn-ghost" id="dcCancelBtn">Cancel</button>
                <button type="submit" class="btn btn-danger" id="dcSubmitBtn">Delete Permanently</button>
              </div>
            </form>
          </div>
        </div>
      `;
      document.body.appendChild(m);

      const close = () => {
        m.classList.add("hidden");
        pendingDeleteChar = null;
      };
      document.getElementById("dcBackdrop").addEventListener("click", close);
      document.getElementById("dcCloseBtn").addEventListener("click", close);
      document.getElementById("dcCancelBtn").addEventListener("click", close);

      document.getElementById("deleteCharForm").addEventListener("submit", async (e) => {
        e.preventDefault();
        if (!pendingDeleteChar) return;
        const errEl = document.getElementById("dcError");
        const btn = document.getElementById("dcSubmitBtn");
        const confirmName = document.getElementById("dcConfirmInput").value.trim();
        const password = document.getElementById("dcPassInput").value;

        errEl.classList.add("hidden");
        btn.disabled = true;
        btn.textContent = "Deleting...";

        try {
          const res = await VRP.api("/api/account/delete-character", {
            method: "POST",
            body: JSON.stringify({
              characterName: pendingDeleteChar,
              confirmName,
              password,
            }),
          });
          close();
          const me = await VRP.api("/api/me?refresh=1");
          VRP.user = me.authenticated ? me.user : null;
          VRP.renderUserBar("/account");
          renderAccount();
          VRP.showAlert(res.message || "Karakter berhasil dihapus.", "success");
        } catch (err) {
          errEl.textContent = err.message;
          errEl.classList.remove("hidden");
        } finally {
          btn.disabled = false;
          btn.textContent = "Delete Permanently";
        }
      });
    }
  }

  function openChangePassModal() {
    ensureAccountModals();
    document.getElementById("cpCurrentInput").value = "";
    document.getElementById("cpNewInput").value = "";
    document.getElementById("cpConfirmInput").value = "";
    document.getElementById("cpError").classList.add("hidden");
    document.getElementById("changePassModal").classList.remove("hidden");
    document.getElementById("cpCurrentInput").focus();
  }

  function openDeleteCharModal(username, displayName) {
    ensureAccountModals();
    pendingDeleteChar = username;
    document.getElementById("dcTargetLabel").textContent = displayName;
    document.getElementById("dcTargetCode").textContent = username;
    document.getElementById("dcConfirmInput").value = "";
    document.getElementById("dcPassInput").value = "";
    document.getElementById("dcError").classList.add("hidden");
    document.getElementById("deleteCharModal").classList.remove("hidden");
    document.getElementById("dcConfirmInput").focus();
  }

  function renderAccount() {
    const container = document.getElementById("accountMain");
    const u = VRP.user;

    if (!u) {
      container.innerHTML = `
        <div class="p-card" style="max-width:560px;">
          <div class="p-card-head">
            <div>
              <div class="p-card-title">Sign In Required</div>
              <div class="p-card-sub">Access your UCP settings, PIN, and SA-MP characters</div>
            </div>
          </div>
          <p class="muted" style="margin-bottom:18px;">
            Sign in with your UCP account or Discord account to manage your password, view verification PIN, and inspect your characters.
          </p>
          <div style="display:flex; gap:10px; flex-wrap:wrap;">
            <button type="button" class="btn btn-primary" id="accountUcpLoginBtn">Sign In with UCP</button>
            <a href="${VRP.loginUrl("/account")}" class="btn btn-discord">Sign In with Discord</a>
          </div>
        </div>
      `;
      document.getElementById("accountUcpLoginBtn").addEventListener("click", () => {
        VRP.openLoginModal("/account");
      });
      return;
    }

    const rolesHtml =
      u.roles && u.roles.length > 0
        ? u.roles
            .slice(0, 14)
            .map(
              (r) =>
                `<span class="pill"><span class="pill-dot" style="background:${esc(r.color)}"></span>${esc(r.name)}</span>`
            )
            .join("")
        : `<span class="pill">${u.inGuild ? "Discord Member" : "Not in Discord Server"}</span>`;

    const ucpSection = u.ucp
      ? `
        <div class="p-card">
          <div class="p-card-head">
            <div>
              <div class="p-card-title">User Control Panel</div>
              <div class="p-card-sub">Linked SA-MP account credentials &amp; status</div>
            </div>
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              <span class="pill ${u.ucp.IsLoggedIn ? "pill-open" : ""}">${u.ucp.IsLoggedIn ? "Online In-Game" : "Offline"}</span>
              <button type="button" class="btn btn-primary btn-sm" id="openChangePassBtn">Change Password</button>
            </div>
          </div>
          <div class="kv-grid">
            <div class="kv-card">
              <span>UCP Username</span>
              <strong>${esc(u.ucp.ucp)}</strong>
            </div>
            <div class="kv-card">
              <span>Registered Email</span>
              <strong>${esc(u.ucp.email || "-")}</strong>
            </div>
            <div class="kv-card">
              <span>Verification PIN</span>
              <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap;">
                <strong id="ucpPinValue" style="letter-spacing:1.5px;">${pinVisible ? esc(u.ucp.verifycode) : "••••••"}</strong>
                <div style="display:flex; gap:5px;">
                  <button class="btn btn-ghost btn-sm" id="togglePinBtn">${pinVisible ? "Hide" : "Show"}</button>
                  <button class="btn btn-secondary btn-sm" id="copyPinBtn">Copy</button>
                </div>
              </div>
            </div>
            <div class="kv-card">
              <span>Total Characters</span>
              <strong>${u.characters ? u.characters.length : 0}</strong>
            </div>
          </div>
        </div>
      `
      : `
        <div class="p-card">
          <div class="p-card-head">
            <div>
              <div class="p-card-title">No UCP Linked</div>
              <div class="p-card-sub">Create a UCP to start playing on GTA: Valen County</div>
            </div>
          </div>
          <a href="/ucp" class="btn btn-primary">Create UCP Now</a>
        </div>
      `;

    let charsSection = "";
    if (u.ucp) {
      if (u.characters && u.characters.length > 0) {
        const cards = u.characters
          .map(
            (c) => `
              <div class="char-card">
                <img class="char-skin" src="${esc(c.skinUrl)}" alt="Skin ${c.skin}" onerror="this.style.visibility='hidden'" />
                <div style="flex:1; min-width:0;">
                  <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap;">
                    <h3 style="font-size:16px; color:var(--text-heading);">${esc(c.displayName)}</h3>
                    <span class="pill pill-open">Level ${c.level}</span>
                  </div>
                  <div class="muted" style="font-size:12px; margin-top:2px;">
                    ${esc(c.factionName)} &middot; ${esc(c.gender)} (${esc(c.age)})
                  </div>
                  <div class="char-stats">
                    <div><span>Cash:</span> <strong class="money">${esc(c.moneyFormatted)}</strong></div>
                    <div><span>Bank:</span> <strong class="money">${esc(c.bankFormatted)}</strong></div>
                    <div><span>VIP:</span> <strong>${esc(c.vip)}</strong></div>
                    <div><span>Playtime:</span> <strong>${c.hours}h ${c.minutes}m</strong></div>
                    <div><span>Job 1:</span> <strong>${esc(c.job1)}</strong></div>
                    <div><span>Job 2:</span> <strong>${esc(c.job2)}</strong></div>
                  </div>
                  <div class="char-card-foot">
                    <span class="muted" style="font-size:11.5px;">Last Login: ${esc(c.lastLogin ? VRP.formatDate(c.lastLogin) : "-")}</span>
                    <button type="button" class="btn btn-danger btn-sm" data-del-char="${esc(c.username)}" data-del-display="${esc(c.displayName)}">Delete Character</button>
                  </div>
                </div>
              </div>
            `
          )
          .join("");

        charsSection = `
          <div class="p-card">
            <div class="p-card-head">
              <div>
                <div class="p-card-title">In-Game Characters (${u.characters.length})</div>
                <div class="p-card-sub">Live snapshot from SA-MP database</div>
              </div>
            </div>
            <div class="char-grid">${cards}</div>
          </div>
        `;
      } else {
        const ip = VRP.config?.serverAddress || "34.142.232.231:7777";
        charsSection = `
          <div class="p-card">
            <div class="p-card-head">
              <div>
                <div class="p-card-title">In-Game Characters (0)</div>
                <div class="p-card-sub">Ready to create your first character in-game</div>
              </div>
            </div>
            <p class="muted">
              Connect to <strong>${esc(ip)}</strong> in SA-MP and log in with UCP <strong>${esc(u.ucp.ucp)}</strong> and your verification PIN to create your first character.
            </p>
          </div>
        `;
      }
    }

    container.innerHTML = `
      <div class="p-card">
        <div class="p-card-head">
          <div style="display:flex; align-items:center; gap:14px; flex-wrap:wrap;">
            <img src="${esc(u.avatar)}" alt="" style="width:58px; height:58px; border-radius:50%; object-fit:cover; border:2px solid var(--border-strong);" />
            <div>
              <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                <h2 style="font-size:19px; color:var(--text-heading);">${esc(u.displayName)}</h2>
                <span class="pill">
                  <span class="pill-dot" style="background:${esc(u.primaryRole?.color || "#9aa4b2")}"></span>
                  ${esc(u.primaryRole?.name || "Member")}
                </span>
              </div>
              <div class="muted" style="font-size:12.5px; margin-top:2px;">
                @${esc(u.username)} &middot; Discord ID: ${esc(u.discordId)}
              </div>
            </div>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button class="btn btn-secondary btn-sm" id="refreshAccountBtn">Refresh Data</button>
            <a href="/forum" class="btn btn-ghost btn-sm">Open Forums</a>
          </div>
        </div>
        <div style="display:flex; flex-wrap:wrap; gap:6px;">
          ${rolesHtml}
        </div>
      </div>

      ${ucpSection}
      ${charsSection}
    `;

    const refreshBtn = document.getElementById("refreshAccountBtn");
    if (refreshBtn) {
      refreshBtn.addEventListener("click", async () => {
        refreshBtn.disabled = true;
        refreshBtn.textContent = "Refreshing...";
        try {
          const me = await VRP.api("/api/me?refresh=1");
          VRP.user = me.authenticated ? me.user : null;
          VRP.renderUserBar("/account");
          renderAccount();
        } catch (err) {
          VRP.showAlert(err.message, "error");
          refreshBtn.disabled = false;
          refreshBtn.textContent = "Refresh Data";
        }
      });
    }

    const cpBtn = document.getElementById("openChangePassBtn");
    if (cpBtn) cpBtn.addEventListener("click", openChangePassModal);

    container.querySelectorAll("[data-del-char]").forEach((btn) => {
      btn.addEventListener("click", () => {
        openDeleteCharModal(btn.dataset.delChar, btn.dataset.delDisplay);
      });
    });

    const togglePinBtn = document.getElementById("togglePinBtn");
    if (togglePinBtn && u.ucp) {
      togglePinBtn.addEventListener("click", () => {
        pinVisible = !pinVisible;
        document.getElementById("ucpPinValue").textContent = pinVisible
          ? String(u.ucp.verifycode)
          : "••••••";
        togglePinBtn.textContent = pinVisible ? "Hide" : "Show";
      });
    }

    const copyPinBtn = document.getElementById("copyPinBtn");
    if (copyPinBtn && u.ucp) {
      copyPinBtn.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(String(u.ucp.verifycode));
          copyPinBtn.textContent = "Copied!";
          setTimeout(() => (copyPinBtn.textContent = "Copy"), 1400);
        } catch {
          VRP.showAlert(`PIN: ${u.ucp.verifycode}`, "warn");
        }
      });
    }
  }

  async function init() {
    await VRP.initChrome("/account");
    ensureAccountModals();
    renderAccount();
  }

  init();
})();

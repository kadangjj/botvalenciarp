(function () {
  const esc = (s) => VRP.escapeHtml(s);
  const DISCORD_INVITE = "https://discord.gg/xtRmyd9kWG";

  function bindSidebar() {
    const ip = VRP.config?.serverAddress || "34.142.232.231:7777";
    const ipEl = document.getElementById("sideServerIp");
    if (ipEl) ipEl.textContent = ip;

    const copyBtn = document.getElementById("sideCopyIpBtn");
    if (copyBtn) {
      copyBtn.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(ip);
          copyBtn.textContent = "Copied!";
          setTimeout(() => (copyBtn.textContent = "Copy IP"), 1400);
        } catch {
          VRP.showAlert(`Server IP: ${ip}`, "warn");
        }
      });
    }
  }

  function renderUcpPage() {
    const container = document.getElementById("ucpMain");
    const u = VRP.user;

    if (!u) {
      container.innerHTML = `
        <div class="p-card">
          <div class="p-card-head">
            <div>
              <div class="p-card-title">Connect Your Account</div>
              <div class="p-card-sub">Register a new UCP via Discord or sign in with an existing UCP</div>
            </div>
          </div>
          <p class="muted" style="margin-bottom:20px;">
            New UCP accounts are linked to your Discord account for automatic Citizen role sync and verification PIN delivery. Already have a UCP? Sign in directly below.
          </p>
          <div style="display:flex; gap:10px; flex-wrap:wrap;">
            <a href="${VRP.loginUrl("/ucp")}" class="btn btn-discord">Sign In with Discord</a>
            <button type="button" class="btn btn-primary" id="ucpExistingLoginBtn">Already Have UCP? Sign In</button>
          </div>
        </div>
      `;
      document.getElementById("ucpExistingLoginBtn").addEventListener("click", () => {
        VRP.openLoginModal("/account");
      });
      return;
    }

    if (u.ucp) {
      container.innerHTML = `
        <div class="p-card">
          <div class="p-card-head">
            <div>
              <div class="p-card-title">UCP Already Registered</div>
              <div class="p-card-sub">Your Discord account is already linked to an active UCP</div>
            </div>
            <span class="pill pill-open">Verified</span>
          </div>
          <div class="kv-grid" style="margin-bottom:18px;">
            <div class="kv-card">
              <span>UCP Username</span>
              <strong>${esc(u.ucp.ucp)}</strong>
            </div>
            <div class="kv-card">
              <span>Registered Email</span>
              <strong>${esc(u.ucp.email || "-")}</strong>
            </div>
            <div class="kv-card">
              <span>Characters</span>
              <strong>${u.characters ? u.characters.length : 0}</strong>
            </div>
          </div>
          <div style="display:flex; gap:10px; flex-wrap:wrap;">
            <a href="/account" class="btn btn-primary">Open Account Dashboard</a>
            <a href="/forum" class="btn btn-secondary">Go to Forums</a>
          </div>
        </div>
      `;
      return;
    }

    if (!u.inGuild) {
      container.innerHTML = `
        <div class="p-card">
          <div class="p-card-head">
            <div>
              <div class="p-card-title">Join Our Discord Server</div>
              <div class="p-card-sub">Required before creating a UCP account</div>
            </div>
          </div>
          <div class="ips-alert warn" style="margin-bottom:16px;">
            Signed in as <strong>${esc(u.displayName)}</strong>, but your account is not yet detected in the GTA: Valen County Discord server.
          </div>
          <div style="display:flex; gap:10px; flex-wrap:wrap;">
            <a href="${DISCORD_INVITE}" target="_blank" rel="noopener" class="btn btn-discord">Join Discord Server</a>
            <button class="btn btn-secondary" id="recheckGuildBtn">I Have Joined - Recheck</button>
          </div>
        </div>
      `;
      document.getElementById("recheckGuildBtn").addEventListener("click", () => {
        window.location.reload();
      });
      return;
    }

    container.innerHTML = `
      <div class="p-card">
        <div class="p-card-head">
          <div>
            <div class="p-card-title">UCP Registration</div>
            <div class="p-card-sub">Fill in your desired UCP username and active email</div>
          </div>
          <span class="pill pill-open">Member Verified</span>
        </div>

        <div style="display:flex; align-items:center; gap:12px; padding:12px 14px; background:var(--surface-soft); border:1px solid var(--border); border-radius:12px; margin-bottom:20px;">
          <img src="${esc(u.avatar)}" alt="" style="width:42px; height:42px; border-radius:50%; object-fit:cover;" />
          <div>
            <div style="font-weight:700; color:var(--text-heading);">${esc(u.displayName)}</div>
            <div class="muted" style="font-size:12px;">Discord ID: ${esc(u.discordId)}</div>
          </div>
        </div>

        <form id="createUcpForm">
          <div class="form-group">
            <label for="ucpNameInput">UCP Username</label>
            <input type="text" id="ucpNameInput" minlength="3" maxlength="20" pattern="[A-Za-z0-9_]{3,20}" required placeholder="e.g. John_Doe" autocomplete="off" />
            <div class="form-hint">3-20 characters. Letters, numbers, and underscore (_) only.</div>
          </div>
          <div class="form-group">
            <label for="ucpEmailInput">Active Email Address</label>
            <input type="email" id="ucpEmailInput" maxlength="100" required placeholder="e.g. player@example.com" />
            <div class="form-hint">Your verification PIN will be sent to this email and via Discord DM.</div>
          </div>
          <div id="ucpFormError" class="form-error hidden"></div>
          <div style="display:flex; gap:10px; align-items:center; flex-wrap:wrap;">
            <button type="submit" class="btn btn-primary" id="submitUcpBtn">Create UCP Account</button>
            <a href="/forum" class="btn btn-ghost">Back to Forums</a>
          </div>
        </form>
      </div>
    `;

    document.getElementById("createUcpForm").addEventListener("submit", handleCreateUcp);
  }

  async function handleCreateUcp(e) {
    e.preventDefault();
    const errEl = document.getElementById("ucpFormError");
    const btn = document.getElementById("submitUcpBtn");
    const ucp = document.getElementById("ucpNameInput").value.trim();
    const email = document.getElementById("ucpEmailInput").value.trim();

    errEl.classList.add("hidden");
    btn.disabled = true;
    btn.textContent = "Creating UCP...";

    try {
      const data = await VRP.api("/api/ucp/create", {
        method: "POST",
        body: JSON.stringify({ ucp, email }),
      });

      const container = document.getElementById("ucpMain");
      container.innerHTML = `
        <div class="p-card">
          <div class="p-card-head">
            <div>
              <div class="p-card-title">Registration Successful</div>
              <div class="p-card-sub">Save your verification PIN for your first SA-MP login</div>
            </div>
            <span class="pill pill-open">Ready to Play</span>
          </div>
          <div class="kv-grid" style="margin-bottom:16px;">
            <div class="kv-card">
              <span>UCP Username</span>
              <strong>${esc(data.ucp)}</strong>
            </div>
            <div class="kv-card">
              <span>Verification PIN</span>
              <strong style="color:var(--accent); letter-spacing:2px;">${esc(data.verifycode)}</strong>
            </div>
            <div class="kv-card">
              <span>Email</span>
              <strong>${esc(data.email)}</strong>
            </div>
          </div>
          <p class="muted" style="font-size:12.5px; margin-bottom:18px;">
            Discord DM: <strong style="color:var(--text-heading);">${data.dmSent ? "Sent" : "Blocked / Closed DM"}</strong> &middot;
            Email: <strong style="color:var(--text-heading);">${data.emailSent ? "Sent" : "Not delivered"}</strong>
          </p>
          <div style="display:flex; gap:10px; flex-wrap:wrap;">
            <button class="btn btn-secondary" id="copyPinBtn">Copy PIN</button>
            <a href="/account" class="btn btn-primary">Open Account Dashboard</a>
            <a href="/forum" class="btn btn-ghost">Browse Forums</a>
          </div>
        </div>
      `;

      document.getElementById("copyPinBtn").addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(String(data.verifycode));
          document.getElementById("copyPinBtn").textContent = "PIN Copied!";
        } catch { }
      });
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove("hidden");
      btn.disabled = false;
      btn.textContent = "Create UCP Account";
    }
  }

  async function init() {
    await VRP.initChrome("/ucp");
    bindSidebar();
    renderUcpPage();
    const refreshLive = () =>
      VRP.loadLiveServer({
        statusId: "liveStatusBadge",
        playersId: "livePlayersCount",
        barId: "livePlayersBar",
        rulesId: "liveServerRules",
      });
    refreshLive();
    setInterval(refreshLive, 30000);
  }

  init();
})();

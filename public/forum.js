const forumState = {
  sections: [],
  categories: [],
  recentTopics: [],
  currentSlug: null,
  currentThreadId: null,
  collapsed: new Set(),
};

function setSubnavActive(key) {
  document.querySelectorAll("[data-subnav]").forEach((el) => {
    el.classList.toggle("active", el.dataset.subnav === key);
  });
}

function setBreadcrumb(items) {
  const el = document.getElementById("breadcrumb");
  el.innerHTML = items
    .map((item, idx) => {
      const sep = idx > 0 ? `<span class="sep">&rsaquo;</span>` : "";
      if (item.href) {
        return `${sep}<a href="${item.href}" data-bc="${idx}">${VRP.escapeHtml(item.label)}</a>`;
      }
      if (item.onClick) {
        return `${sep}<a href="#" data-bc="${idx}">${VRP.escapeHtml(item.label)}</a>`;
      }
      return `${sep}<span>${VRP.escapeHtml(item.label)}</span>`;
    })
    .join("");

  items.forEach((item, idx) => {
    if (item.onClick) {
      const a = el.querySelector(`[data-bc="${idx}"]`);
      if (a) {
        a.addEventListener("click", (e) => {
          e.preventDefault();
          item.onClick();
        });
      }
    }
  });
}

function renderSidebar() {
  const cfg = VRP.config;
  if (cfg) {
    const ucpCount = Number(cfg.stats?.ucpCount || 0).toLocaleString("id-ID");
    const charCount = Number(cfg.stats?.charCount || 0).toLocaleString("id-ID");
    const topicCount = Number(cfg.stats?.threadCount || 0).toLocaleString("id-ID");
    const totalPosts = (
      Number(cfg.stats?.threadCount || 0) + Number(cfg.stats?.replyCount || 0)
    ).toLocaleString("id-ID");

    document.getElementById("sideServerIp").textContent = cfg.serverAddress || "";
    document.getElementById("sideUcp").textContent = ucpCount;
    document.getElementById("sideChars").textContent = charCount;

    const sT = document.getElementById("statTopics");
    const sP = document.getElementById("statPosts");
    const sU = document.getElementById("statUcp");
    const sC = document.getElementById("statChars");
    if (sT) sT.textContent = topicCount;
    if (sP) sP.textContent = totalPosts;
    if (sU) sU.textContent = ucpCount;
    if (sC) sC.textContent = charCount;
  }

  const recentEl = document.getElementById("recentTopicsList");
  if (!forumState.recentTopics.length) {
    recentEl.innerHTML = `<li class="ips-widget-item muted" style="cursor:default;">No topics posted yet.</li>`;
  } else {
    recentEl.innerHTML = forumState.recentTopics
      .map(
        (t) => `
      <li class="ips-widget-item" data-open-thread="${t.id}">
        <img src="${VRP.escapeHtml(t.authorAvatar || "")}" alt="" onerror="this.style.visibility='hidden'" />
        <div style="min-width:0; flex:1;">
          <div class="ips-widget-title">${VRP.escapeHtml(t.title)}</div>
          <div class="ips-widget-meta">
            By ${VRP.escapeHtml(t.authorName)} &bull; ${VRP.timeAgo(t.updatedAt)}
          </div>
          <div class="ips-widget-cat">
            ${VRP.escapeHtml(t.categoryName)} (${t.replyCount} replies)
          </div>
        </div>
      </li>
    `
      )
      .join("");

    recentEl.querySelectorAll("[data-open-thread]").forEach((li) => {
      li.addEventListener("click", () => openTopic(Number(li.dataset.openThread)));
    });
  }

  const roleBox = document.getElementById("sideRoleAccess");
  if (!VRP.user) {
    roleBox.innerHTML = `
      <p class="muted" style="font-size:12.5px; margin-bottom:10px;">
        Sign in with your UCP or Discord account to post topics and unlock Faction / Staff boards.
      </p>
      <div style="display:flex; flex-direction:column; gap:7px;">
        <button type="button" class="btn btn-primary btn-sm" id="sideUcpLoginBtn" style="width:100%;">Sign In with UCP</button>
        <a href="${VRP.loginUrl("/forum")}" class="btn btn-discord btn-sm" style="width:100%;">Sign In with Discord</a>
      </div>
    `;
    document.getElementById("sideUcpLoginBtn").addEventListener("click", () => {
      VRP.openLoginModal("/forum");
    });
  } else {
    const rolesHtml =
      VRP.user.roles && VRP.user.roles.length
        ? VRP.user.roles
            .slice(0, 10)
            .map(
              (r) =>
                `<span class="pill"><span class="pill-dot" style="background:${VRP.escapeHtml(r.color)}"></span>${VRP.escapeHtml(r.name)}</span>`
            )
            .join(" ")
        : `<span class="pill">No Guild Roles</span>`;

    roleBox.innerHTML = `
      <div style="font-size:12.5px; margin-bottom:8px;">
        Logged in as <strong>${VRP.escapeHtml(VRP.user.displayName)}</strong>
        ${VRP.user.ucp ? `<br><span class="muted">UCP:</span> <strong>${VRP.escapeHtml(VRP.user.ucp.ucp)}</strong>` : ""}
      </div>
      <div style="display:flex; flex-wrap:wrap; gap:5px; margin-bottom:10px;">${rolesHtml}</div>
      <div style="display:flex; gap:6px; flex-wrap:wrap;">
        <a href="/account" class="btn btn-secondary btn-sm">Account Info</a>
        ${!VRP.user.ucp ? `<a href="/ucp" class="btn btn-primary btn-sm">Create UCP</a>` : ""}
      </div>
    `;
  }
}

function getCategoryIcon(cat) {
  if (!cat.canRead) {
    return {
      cls: "locked-icon",
      symbol: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>`,
    };
  }
  if (cat.section === "factions") {
    return {
      cls: "faction",
      symbol: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>`,
    };
  }
  return {
    cls: "",
    symbol: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>`,
  };
}

function updatePageHeader(title, showNewTopicBtn) {
  const titleEl = document.getElementById("forumPageTitle");
  const headerEl = document.getElementById("forumPageHeader");
  const btnEl = document.getElementById("globalNewTopicBtn");
  if (titleEl) titleEl.textContent = title;
  if (headerEl) headerEl.classList.remove("hidden");
  if (btnEl) btnEl.classList.toggle("hidden", !showNewTopicBtn);
}

function renderForumIndex(filterSection = null) {
  forumState.currentSlug = null;
  forumState.currentThreadId = null;

  document.getElementById("navForums").classList.toggle("active", !filterSection);
  document.getElementById("navFactions").classList.toggle("active", filterSection === "factions");
  setSubnavActive(filterSection === "factions" ? "factions" : "index");

  updatePageHeader(
    filterSection === "factions" ? "Factions & Government" : "Forums",
    true
  );

  setBreadcrumb(
    filterSection === "factions"
      ? [
          { label: "Home", href: "/" },
          { label: "Forums", onClick: () => goIndex() },
          { label: "Factions & Government" },
        ]
      : [{ label: "Home", href: "/" }, { label: "Forums" }]
  );

  const main = document.getElementById("forumMain");
  const visibleSections = filterSection
    ? forumState.sections.filter((s) => s.id === filterSection)
    : forumState.sections;

  const html = visibleSections
    .map((sec) => {
      const cats = forumState.categories.filter((c) => c.section === sec.id);
      if (!cats.length) return "";
      const isCollapsed = forumState.collapsed.has(sec.id);

      const rows = cats
        .map((c) => {
          const icon = getCategoryIcon(c);
          const lastPostHtml = c.lastPost
            ? `
              <img src="${VRP.escapeHtml(c.lastPost.authorAvatar || "")}" alt="" onerror="this.style.visibility='hidden'" />
              <div class="ips-lastpost-info">
                <span class="ips-lastpost-title">${VRP.escapeHtml(c.lastPost.title)}</span>
                <span class="ips-lastpost-sub">By ${VRP.escapeHtml(c.lastPost.authorName)}, ${VRP.timeAgo(c.lastPost.updatedAt)}</span>
              </div>
            `
            : `<span class="muted">${c.canRead ? "No posts yet" : "Restricted"}</span>`;

          return `
            <div class="ips-forum-row ${c.canRead ? "" : "locked"}" data-slug="${VRP.escapeHtml(c.slug)}">
              <div class="ips-forum-icon ${icon.cls}">${icon.symbol}</div>
              <div class="ips-forum-main">
                <h3>${VRP.escapeHtml(c.name)}</h3>
                <p>${VRP.escapeHtml(c.description)}</p>
                <div class="ips-forum-meta-pills">
                  <span class="pill ${c.canRead ? "pill-open" : "pill-locked"}">
                    ${c.canRead ? "Open" : "Role Required"} &bull; ${VRP.escapeHtml(c.requiredRoleLabel)}
                  </span>
                </div>
              </div>
              <div class="ips-forum-stats">
                <strong>${c.postCount}</strong>
                <span>posts</span>
              </div>
              <div class="ips-lastpost">${lastPostHtml}</div>
            </div>
          `;
        })
        .join("");

      return `
        <div class="ips-box" id="sec-${sec.id}">
          <div class="ips-box-title collapsible ${isCollapsed ? "is-collapsed" : ""}" data-toggle-sec="${sec.id}">
            <span>${VRP.escapeHtml(sec.title)}</span>
            <span class="chev">&#9662;</span>
          </div>
          <div class="${isCollapsed ? "hidden" : ""}">${rows}</div>
        </div>
      `;
    })
    .join("");

  main.innerHTML = html || `<div class="ips-box"><div class="ips-box-body muted">No forums available.</div></div>`;

  main.querySelectorAll("[data-toggle-sec]").forEach((hdr) => {
    hdr.addEventListener("click", () => {
      const id = hdr.dataset.toggleSec;
      if (forumState.collapsed.has(id)) forumState.collapsed.delete(id);
      else forumState.collapsed.add(id);
      renderForumIndex(filterSection);
    });
  });

  main.querySelectorAll(".ips-forum-row").forEach((row) => {
    row.addEventListener("click", () => openCategory(row.dataset.slug));
  });
}

async function openCategory(slug, pushHash = true) {
  forumState.currentSlug = slug;
  forumState.currentThreadId = null;
  if (pushHash) history.replaceState(null, "", `#cat/${slug}`);

  setSubnavActive(slug);
  document.getElementById("forumPageHeader").classList.add("hidden");

  const main = document.getElementById("forumMain");
  main.innerHTML = `<div class="ips-box"><div class="ips-box-body muted">Loading topics...</div></div>`;

  try {
    const data = await VRP.api(`/api/forum/categories/${encodeURIComponent(slug)}/threads`);
    const cat = data.category;

    setBreadcrumb([
      { label: "Home", href: "/" },
      { label: "Forums", onClick: () => goIndex() },
      { label: cat.name },
    ]);

    const rowsHtml =
      data.threads.length === 0
        ? `<div class="ips-box-body muted">No topics in this forum yet. Be the first to start one!</div>`
        : data.threads
            .map(
              (t) => `
          <div class="ips-topic-row" data-tid="${t.id}">
            <div>
              <div class="ips-topic-title">
                ${t.is_pinned ? `<span class="pill pill-pin">Pinned</span>` : ""}
                ${t.is_locked ? `<span class="pill pill-locked">Locked</span>` : ""}
                <span>${VRP.escapeHtml(t.title)}</span>
              </div>
              <div class="ips-topic-sub">
                <span>By <strong>${VRP.escapeHtml(t.author_name)}</strong>${t.author_ucp ? ` (${VRP.escapeHtml(t.author_ucp)})` : ""}</span>
                <span class="pill"><span class="pill-dot" style="background:${VRP.escapeHtml(t.author_role_color)}"></span>${VRP.escapeHtml(t.author_role_label)}</span>
              </div>
            </div>
            <div class="ips-forum-stats">
              <strong>${t.replyCount}</strong>
              <span>replies &bull; ${t.views} views</span>
            </div>
            <div class="muted" style="font-size:12px; text-align:right;">
              ${VRP.timeAgo(t.updated_at)}
            </div>
          </div>
        `
            )
            .join("");

    main.innerHTML = `
      <div class="ips-box">
        <div class="ips-box-title" style="flex-wrap:wrap; gap:10px;">
          <div>
            <div style="font-size:16px;">${VRP.escapeHtml(cat.name)}</div>
            <div style="font-size:12px; font-weight:400; color:rgba(255,255,255,0.85);">${VRP.escapeHtml(cat.description)}</div>
          </div>
          <div>
            ${
              cat.canPost
                ? `<button class="btn btn-secondary btn-sm" id="startTopicBtn">+ Start new topic</button>`
                : VRP.user
                  ? `<span class="pill">${VRP.escapeHtml(cat.requiredRoleLabel)}</span>`
                  : `<button type="button" class="btn btn-secondary btn-sm" id="catSignInBtn">Sign In to Post</button>`
            }
          </div>
        </div>
        <div>${rowsHtml}</div>
      </div>
    `;

    const btn = document.getElementById("startTopicBtn");
    if (btn) btn.addEventListener("click", () => openTopicModal(cat));
    const catSignInBtn = document.getElementById("catSignInBtn");
    if (catSignInBtn) {
      catSignInBtn.addEventListener("click", () => VRP.openLoginModal(`/forum#cat/${cat.slug}`));
    }

    main.querySelectorAll(".ips-topic-row").forEach((row) => {
      row.addEventListener("click", () => openTopic(Number(row.dataset.tid)));
    });
  } catch (err) {
    main.innerHTML = `
      <div class="ips-alert error">${VRP.escapeHtml(err.message)}</div>
      <button class="btn btn-secondary btn-sm" id="errBackForum">&larr; Back to Forums</button>
    `;
    document.getElementById("errBackForum").addEventListener("click", () => goIndex());
  }
}

async function openTopic(threadId, pushHash = true) {
  forumState.currentThreadId = threadId;
  if (pushHash) history.replaceState(null, "", `#topic/${threadId}`);

  document.getElementById("forumPageHeader").classList.add("hidden");

  const main = document.getElementById("forumMain");
  main.innerHTML = `<div class="ips-box"><div class="ips-box-body muted">Loading topic...</div></div>`;

  try {
    const data = await VRP.api(`/api/forum/threads/${threadId}`);
    const t = data.thread;
    const p = data.permissions;

    setSubnavActive(data.category.slug);

    setBreadcrumb([
      { label: "Home", href: "/" },
      { label: "Forums", onClick: () => goIndex() },
      { label: data.category.name, onClick: () => openCategory(data.category.slug) },
      { label: t.title },
    ]);

    const modBtns = [];
    if (p.canModerate) {
      modBtns.push(
        `<button class="btn btn-secondary btn-sm" data-mod="${t.is_pinned ? "unpin" : "pin"}">${t.is_pinned ? "Unpin" : "Pin"}</button>`
      );
      modBtns.push(
        `<button class="btn btn-secondary btn-sm" data-mod="${t.is_locked ? "unlock" : "lock"}">${t.is_locked ? "Unlock" : "Lock"}</button>`
      );
    }
    if (p.canDelete) {
      modBtns.push(`<button class="btn btn-danger btn-sm" id="delTopicBtn">Delete</button>`);
    }

    const renderPostBlock = (post, isOp) => `
      <article class="ips-post">
        <div class="ips-post-author">
          <img src="${VRP.escapeHtml(post.author_avatar || "")}" alt="" onerror="this.style.visibility='hidden'" />
          <div>
            <div class="ips-post-author-name">${VRP.escapeHtml(post.author_name)}</div>
            <div style="margin-bottom:6px;">
              <span class="pill"><span class="pill-dot" style="background:${VRP.escapeHtml(post.author_role_color)}"></span>${VRP.escapeHtml(post.author_role_label)}</span>
            </div>
            ${post.author_ucp ? `<div class="muted" style="font-size:11.5px;">UCP: ${VRP.escapeHtml(post.author_ucp)}</div>` : ""}
          </div>
        </div>
        <div class="ips-post-content-col">
          <div class="ips-post-top">
            <span>Posted ${VRP.escapeHtml(VRP.formatDate(post.created_at))}${isOp ? ` &bull; ${post.views} views` : ""}</span>
            <div>
              ${!isOp && post.canDelete ? `<button class="btn btn-danger btn-sm" data-del-reply="${post.id}">Delete</button>` : ""}
            </div>
          </div>
          <div class="ips-post-body">${VRP.escapeHtml(post.content)}</div>
        </div>
      </article>
    `;

    const repliesHtml = data.replies.map((r) => renderPostBlock(r, false)).join("");

    const replyBoxHtml = p.canReply
      ? `
        <div class="ips-box" style="margin-top:16px;">
          <div class="ips-box-title">Reply to this topic</div>
          <div class="ips-box-body">
            <form id="replyForm">
              <div class="form-group">
                <textarea id="replyInput" rows="4" maxlength="4000" required placeholder="Write your reply..."></textarea>
              </div>
              <div id="replyError" class="form-error hidden"></div>
              <button type="submit" class="btn btn-primary" id="replySubmitBtn">Submit Reply</button>
            </form>
          </div>
        </div>
      `
      : t.is_locked
        ? `<div class="ips-alert warn">This topic is locked and cannot receive new replies.</div>`
        : `<div class="ips-alert">Please <a href="#" id="topicSignInLink" style="font-weight:700;">Sign In with UCP or Discord</a> to reply to this topic.</div>`;

    main.innerHTML = `
      <div class="ips-box">
        <div class="ips-box-title" style="flex-wrap:wrap; gap:10px;">
          <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
            ${t.is_pinned ? `<span class="pill pill-pin">Pinned</span>` : ""}
            ${t.is_locked ? `<span class="pill pill-locked">Locked</span>` : ""}
            <span style="font-size:16px;">${VRP.escapeHtml(t.title)}</span>
          </div>
          <div style="display:flex; gap:6px; flex-wrap:wrap;">${modBtns.join("")}</div>
        </div>
      </div>
      ${renderPostBlock(t, true)}
      ${repliesHtml}
      ${replyBoxHtml}
    `;

    const topicSignInLink = document.getElementById("topicSignInLink");
    if (topicSignInLink) {
      topicSignInLink.addEventListener("click", (e) => {
        e.preventDefault();
        VRP.openLoginModal(`/forum#topic/${t.id}`);
      });
    }

    main.querySelectorAll("[data-mod]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        try {
          await VRP.api(`/api/forum/threads/${threadId}/moderate`, {
            method: "POST",
            body: JSON.stringify({ action: btn.dataset.mod }),
          });
          openTopic(threadId, false);
        } catch (err) {
          VRP.showAlert(err.message, "error");
        }
      });
    });

    const delBtn = document.getElementById("delTopicBtn");
    if (delBtn) {
      delBtn.addEventListener("click", async () => {
        if (!confirm("Delete this topic permanently?")) return;
        try {
          await VRP.api(`/api/forum/threads/${threadId}`, { method: "DELETE" });
          await loadForumData();
          openCategory(data.category.slug);
        } catch (err) {
          VRP.showAlert(err.message, "error");
        }
      });
    }

    main.querySelectorAll("[data-del-reply]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!confirm("Delete this reply?")) return;
        try {
          await VRP.api(`/api/forum/replies/${btn.dataset.delReply}`, { method: "DELETE" });
          openTopic(threadId, false);
        } catch (err) {
          VRP.showAlert(err.message, "error");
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
          await VRP.api(`/api/forum/threads/${threadId}/replies`, {
            method: "POST",
            body: JSON.stringify({ content }),
          });
          await loadForumData();
          openTopic(threadId, false);
        } catch (err) {
          errEl.textContent = err.message;
          errEl.classList.remove("hidden");
          submitBtn.disabled = false;
        }
      });
    }
  } catch (err) {
    main.innerHTML = `
      <div class="ips-alert error">${VRP.escapeHtml(err.message)}</div>
      <button class="btn btn-secondary btn-sm" id="errBackForum2">&larr; Back to Forums</button>
    `;
    document.getElementById("errBackForum2").addEventListener("click", () => goIndex());
  }
}

async function runSearch(query) {
  document.getElementById("forumPageHeader").classList.add("hidden");
  const main = document.getElementById("forumMain");
  main.innerHTML = `<div class="ips-box"><div class="ips-box-body muted">Searching...</div></div>`;
  setBreadcrumb([
    { label: "Home", href: "/" },
    { label: "Forums", onClick: () => goIndex() },
    { label: `Search: ${query}` },
  ]);

  try {
    const res = await VRP.api(`/api/forum/search?q=${encodeURIComponent(query)}`);
    const rows =
      res.threads.length === 0
        ? `<div class="ips-box-body muted">No matching topics found for "${VRP.escapeHtml(query)}".</div>`
        : res.threads
            .map(
              (t) => `
          <div class="ips-topic-row" data-tid="${t.id}">
            <div>
              <div class="ips-topic-title"><span>${VRP.escapeHtml(t.title)}</span></div>
              <div class="ips-topic-sub">
                <span>In <strong>${VRP.escapeHtml(t.categoryName)}</strong> &bull; By ${VRP.escapeHtml(t.author_name)}</span>
              </div>
            </div>
            <div class="ips-forum-stats">
              <strong>${t.replyCount}</strong>
              <span>replies</span>
            </div>
            <div class="muted" style="font-size:12px; text-align:right;">${VRP.timeAgo(t.updated_at)}</div>
          </div>
        `
            )
            .join("");

    main.innerHTML = `
      <div class="ips-box">
        <div class="ips-box-title">Search Results for "${VRP.escapeHtml(query)}" (${res.threads.length})</div>
        <div>${rows}</div>
      </div>
    `;
    main.querySelectorAll(".ips-topic-row").forEach((r) => {
      r.addEventListener("click", () => openTopic(Number(r.dataset.tid)));
    });
  } catch (err) {
    main.innerHTML = `<div class="ips-alert error">${VRP.escapeHtml(err.message)}</div>`;
  }
}

function goIndex(section = null) {
  history.replaceState(null, "", section ? `#${section}` : "/forum");
  renderForumIndex(section);
}

function openTopicModal(cat = null) {
  if (!VRP.user) {
    VRP.openLoginModal(window.location.pathname + window.location.hash);
    return;
  }

  const catGroup = document.getElementById("topicCatGroup");
  const catSelect = document.getElementById("topicCatSelect");

  if (cat) {
    catGroup.classList.add("hidden");
    document.getElementById("modalTitle").textContent = `Start New Topic in ${cat.name}`;
  } else {
    const postable = forumState.categories.filter((c) => c.canPost);
    if (!postable.length) {
      VRP.showAlert("You do not currently have permission to start a topic.", "warn");
      return;
    }
    catSelect.innerHTML = postable
      .map((c) => `<option value="${VRP.escapeHtml(c.slug)}">${VRP.escapeHtml(c.name)}</option>`)
      .join("");
    catGroup.classList.remove("hidden");
    document.getElementById("modalTitle").textContent = "Start New Topic";
  }

  document.getElementById("topicTitleInput").value = "";
  document.getElementById("topicBodyInput").value = "";
  document.getElementById("modalError").classList.add("hidden");
  document.getElementById("topicModal").classList.remove("hidden");
}

function closeTopicModal() {
  document.getElementById("topicModal").classList.add("hidden");
}

async function loadForumData() {
  const res = await VRP.api("/api/forum/categories");
  forumState.sections = res.sections || [];
  forumState.categories = res.categories || [];
  forumState.recentTopics = res.recentTopics || [];
  renderSidebar();
}

function handleRouteFromHash() {
  const h = String(window.location.hash || "").replace(/^#/, "");
  if (h === "factions") {
    renderForumIndex("factions");
  } else if (h.startsWith("cat/")) {
    openCategory(h.slice(4), false);
  } else if (h.startsWith("topic/")) {
    const id = Number(h.slice(6));
    if (id > 0) openTopic(id, false);
    else renderForumIndex();
  } else {
    renderForumIndex();
  }
}

async function initForum() {
  await VRP.initChrome("/forum");

  const refreshLive = () =>
    VRP.loadLiveServer({
      statusId: "liveStatusBadge",
      playersId: "livePlayersCount",
      barId: "livePlayersBar",
      rulesId: "liveServerRules",
      stripOnlineId: "statOnlineIc",
    });
  refreshLive();
  setInterval(refreshLive, 30000);

  try {
    await loadForumData();
    handleRouteFromHash();
  } catch (err) {
    document.getElementById("forumMain").innerHTML = `<div class="ips-alert error">${VRP.escapeHtml(err.message)}</div>`;
  }

  window.addEventListener("hashchange", handleRouteFromHash);

  document.getElementById("navForums").addEventListener("click", (e) => {
    e.preventDefault();
    goIndex(null);
  });
  document.getElementById("navFactions").addEventListener("click", (e) => {
    e.preventDefault();
    goIndex("factions");
  });

  document.querySelectorAll("[data-subnav]").forEach((el) => {
    el.addEventListener("click", (e) => {
      e.preventDefault();
      const target = el.dataset.subnav;
      if (target === "index") goIndex(null);
      else if (target === "factions") goIndex("factions");
      else openCategory(target);
    });
  });

  document.getElementById("globalNewTopicBtn").addEventListener("click", () => {
    openTopicModal(null);
  });

  document.getElementById("sideCopyIpBtn").addEventListener("click", async () => {
    const ip = VRP.config?.serverAddress || "34.142.232.231:7777";
    try {
      await navigator.clipboard.writeText(ip);
      VRP.showAlert(`Server IP copied: ${ip}`, "success");
    } catch {
      VRP.showAlert(`Server IP: ${ip}`, "warn");
    }
  });

  document.getElementById("forumSearchForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const q = document.getElementById("forumSearchInput").value.trim();
    if (q.length >= 2) runSearch(q);
  });

  document.getElementById("closeModalBtn").addEventListener("click", closeTopicModal);
  document.getElementById("cancelModalBtn").addEventListener("click", closeTopicModal);
  document.getElementById("modalBackdrop").addEventListener("click", closeTopicModal);

  document.getElementById("newTopicForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const errEl = document.getElementById("modalError");
    const submitBtn = document.getElementById("submitTopicBtn");
    errEl.classList.add("hidden");
    submitBtn.disabled = true;
    try {
      const targetSlug =
        forumState.currentSlug || document.getElementById("topicCatSelect").value;
      const title = document.getElementById("topicTitleInput").value.trim();
      const content = document.getElementById("topicBodyInput").value.trim();
      const res = await VRP.api(
        `/api/forum/categories/${encodeURIComponent(targetSlug)}/threads`,
        { method: "POST", body: JSON.stringify({ title, content }) }
      );
      closeTopicModal();
      await loadForumData();
      openTopic(res.id);
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove("hidden");
    } finally {
      submitBtn.disabled = false;
    }
  });
}

initForum();

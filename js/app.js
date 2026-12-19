/* ==========================================================================
   RationShaathi – Shared UI Helpers, Navigation & Toasts
   ========================================================================== */

(function () {
  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function showToast(message, type = "success") {
    let container = document.querySelector(".toast-container");
    if (!container) {
      container = document.createElement("div");
      container.className = "toast-container";
      container.setAttribute("aria-live", "polite");
      document.body.appendChild(container);
    }

    const toast = document.createElement("div");
    toast.className = "toast" + (type === "error" ? " error" : type === "warning" ? " warning" : "");
    const icon =
      type === "error"
        ? '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>'
        : type === "warning"
        ? '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>'
        : '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>';

    toast.innerHTML = icon + "<span>" + escapeHtml(message) + "</span>";
    container.appendChild(toast);

    setTimeout(() => {
      toast.style.opacity = "0";
      toast.style.transform = "translateY(8px)";
      toast.style.transition = "all 0.25s ease";
      setTimeout(() => toast.remove(), 260);
    }, 3400);
  }

  function getStatusBadge(status) {
    const key = String(status || "").toLowerCase();
    switch (key) {
      case "serving":
        return '<span class="badge badge-blue"><span class="badge-dot"></span>Now Serving</span>';
      case "waiting":
        return '<span class="badge badge-amber"><span class="badge-dot"></span>Waiting</span>';
      case "booked":
      case "confirmed":
        return '<span class="badge badge-green"><span class="badge-dot"></span>Confirmed</span>';
      case "rescheduled":
        return '<span class="badge badge-blue"><span class="badge-dot"></span>Rescheduled</span>';
      case "completed":
        return '<span class="badge badge-green"><span class="badge-dot"></span>Completed</span>';
      case "missed":
        return '<span class="badge badge-red"><span class="badge-dot"></span>Missed</span>';
      case "cancelled":
        return '<span class="badge badge-gray"><span class="badge-dot"></span>Cancelled</span>';
      case "skipped":
        return '<span class="badge badge-red"><span class="badge-dot"></span>Skipped</span>';
      default:
        return '<span class="badge badge-gray">' + escapeHtml(status) + "</span>";
    }
  }

  function maskName(name) {
    const parts = String(name || "").trim().split(/\s+/);
    if (parts.length === 1) return parts[0];
    return parts[0] + " " + parts[parts.length - 1][0] + ".";
  }

  function buildQrSvg(seedText) {
    // Deterministic decorative QR-style SVG matrix for digital token preview
    const size = 9;
    let hash = 0;
    for (let i = 0; i < seedText.length; i++) {
      hash = (hash * 31 + seedText.charCodeAt(i)) >>> 0;
    }
    let rects = "";
    const cell = 100 / size;
    const isCorner = (r, c) =>
      (r < 3 && c < 3) || (r < 3 && c >= size - 3) || (r >= size - 3 && c < 3);

    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        let on = false;
        if (isCorner(r, c)) {
          const lr = r >= size - 3 ? r - (size - 3) : r;
          const lc = c >= size - 3 ? c - (size - 3) : c;
          on = lr === 0 || lr === 2 || lc === 0 || lc === 2 || (lr === 1 && lc === 1);
        } else {
          hash = (hash * 1664525 + 1013904223) >>> 0;
          on = (hash & 1) === 1;
        }
        if (on) {
          rects += `<rect x="${(c * cell).toFixed(1)}" y="${(r * cell).toFixed(1)}" width="${(cell + 0.4).toFixed(1)}" height="${(cell + 0.4).toFixed(1)}" fill="#14532d"/>`;
        }
      }
    }
    return `<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Token QR code">${rects}</svg>`;
  }

  function apiFetch(url, options = {}) {
    const headers = new Headers(options.headers || {});
    headers.set("X-Requested-With", "RationShaathi");
    if (options.body && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    return fetch(url, {
      ...options,
      credentials: "same-origin",
      headers
    });
  }

  function renderNavSession(session) {
    const navActions = document.querySelector(".nav-actions");
    const mobileActions = document.querySelector(".nav-mobile-actions");
    if (!session || !navActions || navActions.dataset.static) return;

    const initials = (session.name || "U")
      .split(" ")
      .map(w => w[0])
      .join("")
      .slice(0, 2)
      .toUpperCase();
    const dashUrl = session.role === "admin" ? "admin-dashboard.html" : "customer-dashboard.html";
    const label = session.role === "admin" ? "Admin Panel" : session.name.split(" ")[0];
    navActions.innerHTML = `
      <a href="${dashUrl}" class="user-chip" title="Go to dashboard">
        <span class="user-avatar">${escapeHtml(initials)}</span>
        <span>${escapeHtml(label)}</span>
      </a>
      <button type="button" class="btn btn-outline btn-sm" id="navLogoutBtn">Logout</button>
    `;
    if (mobileActions) {
      mobileActions.innerHTML = `
        <a href="${dashUrl}" class="btn btn-primary btn-sm">${session.role === "admin" ? "Admin Panel" : "Dashboard"}</a>
        <button type="button" class="btn btn-outline btn-sm" id="mobileLogoutBtn">Logout</button>
      `;
    }
    const handleLogout = async () => {
      if (session.role === "admin") {
        try {
          await apiFetch("/api/admin/logout", { method: "POST" });
        } catch (err) {
          // Clear memory regardless
        }
        window.RationStore.clearAdminSession();
        showToast("Admin signed out successfully.");
        setTimeout(() => (window.location.href = "admin-login.html"), 400);
        return;
      }
      try {
        await apiFetch("/api/logout", { method: "POST" });
      } catch (err) {
        // Always clear client memory even if network request fails
      }
      window.RationStore.clearCustomerSession();
      showToast("Signed out successfully.");
      setTimeout(() => (window.location.href = "login.html"), 400);
    };
    const btn1 = document.getElementById("navLogoutBtn");
    const btn2 = document.getElementById("mobileLogoutBtn");
    if (btn1) btn1.addEventListener("click", handleLogout);
    if (btn2) btn2.addEventListener("click", handleLogout);
  }

  async function initNavbar() {
    const toggle = document.querySelector(".nav-toggle");
    const mobileMenu = document.querySelector(".nav-mobile");
    if (toggle && mobileMenu) {
      toggle.addEventListener("click", () => {
        const isOpen = mobileMenu.classList.toggle("open");
        toggle.setAttribute("aria-expanded", String(isOpen));
      });
      // Close menu on outside click
      document.addEventListener("click", e => {
        if (!toggle.contains(e.target) && !mobileMenu.contains(e.target)) {
          mobileMenu.classList.remove("open");
          toggle.setAttribute("aria-expanded", "false");
        }
      });
    }

    // Highlight active link
    const currentPage = (location.pathname.split("/").pop() || "index.html").toLowerCase();
    document.querySelectorAll(".nav-link").forEach(link => {
      const href = (link.getAttribute("href") || "").toLowerCase();
      if (href === currentPage) {
        link.classList.add("active");
      }
    });

    if (!window.RationStore) return;

    // Keep admin session check strictly scoped to admin pages so customer/admin stay separated
    if (currentPage === "admin-dashboard.html" || currentPage === "admin-login.html") {
      const admin = await window.RationStore.verifyAdminSession();
      if (admin) {
        renderNavSession({ role: "admin", adminId: admin.adminId, name: admin.name });
      }
      return;
    }

    const verified = await window.RationStore.verifyCustomerSession();
    if (verified) {
      renderNavSession({
        role: "customer",
        userId: verified.id,
        name: verified.name,
        rationCard: verified.rationCard
      });
    }
  }

  function formatRelativeTime(iso) {
    if (!iso) return "Just now";
    const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
    if (diffSec < 10) return "Just now";
    if (diffSec < 60) return diffSec + "s ago";
    const mins = Math.floor(diffSec / 60);
    if (mins < 60) return mins + "m ago";
    return Math.floor(mins / 60) + "h ago";
  }

  function openModal(id) {
    const el = document.getElementById(id);
    if (el) el.classList.add("open");
  }

  function closeModal(id) {
    const el = document.getElementById(id);
    if (el) el.classList.remove("open");
  }

  document.addEventListener("DOMContentLoaded", () => {
    initNavbar();
    document.querySelectorAll("[data-close-modal]").forEach(btn => {
      btn.addEventListener("click", () => closeModal(btn.getAttribute("data-close-modal")));
    });
    document.querySelectorAll(".modal-backdrop").forEach(backdrop => {
      backdrop.addEventListener("click", e => {
        if (e.target === backdrop) backdrop.classList.remove("open");
      });
    });
  });

  window.RationUI = {
    escapeHtml,
    showToast,
    getStatusBadge,
    maskName,
    buildQrSvg,
    formatRelativeTime,
    openModal,
    closeModal,
    apiFetch
  };
})();

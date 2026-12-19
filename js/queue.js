/* ==========================================================================
   RationShaathi – Live Queue Tracking & Public Token Lookup (PostgreSQL)
   ========================================================================== */

(function () {
  const { escapeHtml, getStatusBadge, showToast, apiFetch } = window.RationUI;

  const tableBody = document.getElementById("queueTableBody");
  if (!tableBody) return;

  let currentShopCode = "FPS-204";
  let activeFilter = "ALL";
  let searchQuery = "";
  let cachedQueue = [];
  let timerId = null;

  async function initShops() {
    const sel = document.getElementById("queueShopSelect");
    try {
      const data = await apiFetch("/api/shops").then(r => r.json());
      if (sel) {
        sel.innerHTML = (data.shops || [])
          .map(s => `<option value="${escapeHtml(s.code)}">${escapeHtml(s.name)}</option>`)
          .join("");
        sel.addEventListener("change", () => {
          currentShopCode = sel.value;
          fetchAndRender();
        });
      }
    } catch {
      // Fallback default shop
    }
  }

  async function fetchAndRender() {
    try {
      const res = await apiFetch(`/api/queue?shopCode=${encodeURIComponent(currentShopCode)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Unable to fetch live queue.");

      const settings = data.settings || {};
      const sum = data.summary || {};

      const pausedBanner = document.getElementById("queuePausedBanner");
      if (pausedBanner) pausedBanner.classList.toggle("hidden", !settings.queuePaused);

      const spotlightToken = document.getElementById("spotlightToken");
      const spotlightCounter = document.getElementById("spotlightCounter");
      const spotlightName = document.getElementById("spotlightName");
      const lastUpdated = document.getElementById("queueLastUpdated");

      const nowServing = (data.serving || [])[0];
      if (nowServing) {
        spotlightToken.textContent = nowServing.tokenNo;
        spotlightCounter.textContent = `${nowServing.counter} • ${nowServing.cardType}`;
        spotlightName.textContent = nowServing.maskedName;
      } else {
        spotlightToken.textContent = "—";
        spotlightCounter.textContent = settings.queuePaused ? "Queue Paused" : "Ready for Next Token";
        spotlightName.textContent = "Waiting";
      }
      lastUpdated.textContent = `Updated ${new Date(data.updatedAt || Date.now()).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}`;

      // Counter cards
      const counterList = document.getElementById("counterList");
      const numCounters = Math.max(1, settings.activeCounters || 2);
      const countersHtml = [];
      for (let c = 1; c <= numCounters; c++) {
        const cLabel = `Counter ${c}`;
        const activeAtCounter = (data.serving || []).find(t => t.counter === cLabel);
        countersHtml.push(`
          <div class="counter-card">
            <div class="flex-between">
              <span class="font-bold">${cLabel}</span>
              <span class="badge ${settings.queuePaused ? "badge-amber" : "badge-green"}">${settings.queuePaused ? "Paused" : "Active"}</span>
            </div>
            <div class="font-mono font-bold mt-1" style="font-size:1.35rem;color:var(--green-950);">${activeAtCounter ? escapeHtml(activeAtCounter.tokenNo) : "Open"}</div>
            <div class="text-xs text-muted">${activeAtCounter ? escapeHtml(activeAtCounter.maskedName) : "Ready for next citizen"}</div>
          </div>
        `);
      }
      counterList.innerHTML = countersHtml.join("");

      document.getElementById("qTotalWaiting").textContent = sum.waitingCount || 0;
      document.getElementById("qTotalCompleted").textContent = sum.completedCount || 0;
      document.getElementById("qAvgWait").textContent = `${settings.avgServiceMinutes || 6} min`;
      document.getElementById("qTotalToday").textContent = sum.totalToday || 0;

      cachedQueue = data.queue || [];
      renderTable();
    } catch (err) {
      showToast(err.message || "Live queue update failed.", "error");
    }
  }

  function renderTable() {
    const filtered = cachedQueue.filter(t => {
      if (activeFilter === "WAITING_ALL") {
        if (!["BOOKED", "CONFIRMED", "WAITING", "RESCHEDULED"].includes(t.status)) return false;
      } else if (activeFilter !== "ALL" && t.status !== activeFilter) {
        return false;
      }
      if (searchQuery) {
        const hay = `${t.tokenNo} ${t.maskedName} ${t.slotLabel} ${t.counter}`.toLowerCase();
        if (!hay.includes(searchQuery)) return false;
      }
      return true;
    });

    if (!filtered.length) {
      tableBody.innerHTML = '<tr><td colspan="7" style="text-align:center;padding:2rem;color:var(--text-muted);">No tokens match your filter right now.</td></tr>';
      return;
    }

    tableBody.innerHTML = filtered
      .map(t => `
        <tr style="${t.isOwn ? "background:var(--green-50);" : ""}">
          <td class="font-semibold">${t.status === "SERVING" ? "NOW" : t.queuePosition ? `#${t.queuePosition}` : "—"}</td>
          <td class="font-mono font-bold">
            ${escapeHtml(t.tokenNo)}
            ${t.isOwn ? '<span class="badge badge-green" style="font-size:0.65rem;margin-left:0.3rem;">You</span>' : ""}
          </td>
          <td>${escapeHtml(t.maskedName)} <span class="text-xs text-muted">(${escapeHtml(t.cardType)})</span></td>
          <td class="text-sm">${escapeHtml(t.slotLabel)}</td>
          <td class="text-sm">${escapeHtml(t.counter)}</td>
          <td>${getStatusBadge(t.status)}</td>
          <td class="text-sm">${t.status === "SERVING" ? "Now" : t.estWaitMinutes ? `~${t.estWaitMinutes} min` : "—"}</td>
        </tr>
      `)
      .join("");
  }

  function setupAutoRefresh() {
    const toggle = document.getElementById("autoRefreshToggle");
    if (timerId) clearInterval(timerId);
    if (!toggle || toggle.checked) {
      timerId = setInterval(fetchAndRender, 5000);
    }
  }

  document.addEventListener("DOMContentLoaded", async () => {
    await initShops();
    await fetchAndRender();
    setupAutoRefresh();

    document.getElementById("autoRefreshToggle").addEventListener("change", setupAutoRefresh);
    document.getElementById("refreshQueueBtn").addEventListener("click", () => {
      fetchAndRender();
      showToast("Live queue refreshed.");
    });

    document.getElementById("queueSearch").addEventListener("input", e => {
      searchQuery = e.target.value.trim().toLowerCase();
      renderTable();
    });

    document.querySelectorAll("[data-queue-filter]").forEach(btn => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("[data-queue-filter]").forEach(b => b.classList.remove("active"));
        btn.classList.add("active");
        activeFilter = btn.getAttribute("data-queue-filter");
        renderTable();
      });
    });

    // Non-smartphone public token lookup
    const lookupForm = document.getElementById("tokenLookupForm");
    const lookupResult = document.getElementById("tokenLookupResult");
    if (lookupForm && lookupResult) {
      lookupForm.addEventListener("submit", async e => {
        e.preventDefault();
        const tokenNo = document.getElementById("lookupTokenInput").value.trim().toUpperCase();
        if (!tokenNo) return;
        try {
          const res = await apiFetch(`/api/tokens/lookup?tokenNo=${encodeURIComponent(tokenNo)}`);
          const data = await res.json();
          if (!res.ok) {
            lookupResult.classList.remove("hidden");
            lookupResult.innerHTML = `<div class="text-sm font-semibold" style="color:#b91c1c;">${escapeHtml(data.error || "Token not found.")}</div>`;
            return;
          }
          const tk = data.token;
          lookupResult.classList.remove("hidden");
          lookupResult.innerHTML = `
            <div class="flex-between flex-wrap" style="gap:0.75rem;">
              <div>
                <div class="text-xs font-bold text-green">TOKEN LOOKUP RESULT (PRIVACY MASKED)</div>
                <div class="font-mono font-bold" style="font-size:1.3rem;">${escapeHtml(tk.tokenNo)} ${getStatusBadge(tk.status)}</div>
                <div class="text-sm text-muted">${escapeHtml(tk.maskedName)} (${escapeHtml(tk.cardType)}) • ${escapeHtml(tk.shopName)}</div>
              </div>
              <div class="text-sm" style="text-align:right;">
                <div><strong>${escapeHtml(tk.bookingDate)}</strong> • ${escapeHtml(tk.slotLabel)}</div>
                <div>${tk.queuePosition ? `Queue Position: <strong>#${tk.queuePosition}</strong> (~${tk.estWaitMinutes} min wait)` : tk.status === "SERVING" ? `<strong>Proceed to ${escapeHtml(tk.counter)}</strong>` : `Counter: ${escapeHtml(tk.counter)}`}</div>
              </div>
            </div>
          `;
        } catch {
          showToast("Unable to look up token right now.", "error");
        }
      });
    }
  });
})();

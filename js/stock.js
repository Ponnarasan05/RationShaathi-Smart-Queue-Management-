/* ==========================================================================
   RationShaathi – Public Ration Stock Availability (PostgreSQL-backed)
   ========================================================================== */

(function () {
  const { escapeHtml, apiFetch, showToast } = window.RationUI;

  const grid = document.getElementById("stockGrid");
  if (!grid) return;

  let currentShopCode = "FPS-204";
  let allItems = [];
  let activeCategory = "All";
  let activeStatus = "all";
  let searchQuery = "";

  async function initShops() {
    const sel = document.getElementById("stockShopSelect");
    try {
      const data = await apiFetch("/api/shops").then(r => r.json());
      if (sel) {
        sel.innerHTML = (data.shops || [])
          .map(s => `<option value="${escapeHtml(s.code)}">${escapeHtml(s.name)}</option>`)
          .join("");
        sel.addEventListener("change", () => {
          currentShopCode = sel.value;
          loadStock();
        });
      }
    } catch {
      // keep default FPS-204
    }
  }

  async function loadStock() {
    try {
      const res = await apiFetch(`/api/inventory?shopCode=${encodeURIComponent(currentShopCode)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Unable to load inventory.");
      allItems = data.items || [];

      document.getElementById("stkTotalItems").textContent = allItems.length;
      document.getElementById("stkInStock").textContent = allItems.filter(i => i.statusKey === "in").length;
      document.getElementById("stkLowStock").textContent = allItems.filter(i => i.statusKey === "low").length;
      document.getElementById("stkOutStock").textContent = allItems.filter(i => i.statusKey === "out").length;

      const categories = ["All", ...new Set(allItems.map(i => i.category))];
      const bar = document.getElementById("categoryFilterBar");
      bar.innerHTML = categories
        .map(cat => `<button type="button" class="pill-btn ${cat === activeCategory ? "active" : ""}" data-cat="${escapeHtml(cat)}">${escapeHtml(cat)}</button>`)
        .join("");

      bar.querySelectorAll("[data-cat]").forEach(btn => {
        btn.addEventListener("click", () => {
          activeCategory = btn.getAttribute("data-cat");
          bar.querySelectorAll(".pill-btn").forEach(b => b.classList.remove("active"));
          btn.classList.add("active");
          renderGrid();
        });
      });

      renderGrid();
    } catch (err) {
      showToast(err.message || "Unable to load stock.", "error");
    }
  }

  function renderGrid() {
    const filtered = allItems.filter(item => {
      if (activeCategory !== "All" && item.category !== activeCategory) return false;
      if (activeStatus !== "all" && item.statusKey !== activeStatus) return false;
      if (searchQuery) {
        const hay = `${item.name} ${item.category} ${item.cardEligibility}`.toLowerCase();
        if (!hay.includes(searchQuery)) return false;
      }
      return true;
    });

    const emptyState = document.getElementById("stockEmptyState");
    if (!filtered.length) {
      grid.innerHTML = "";
      emptyState.classList.remove("hidden");
      return;
    }
    emptyState.classList.add("hidden");

    grid.innerHTML = filtered
      .map(item => {
        const pct = item.capacity > 0 ? Math.min(100, Math.round((item.available / item.capacity) * 100)) : 0;
        const badgeClass = item.statusKey === "out" ? "badge-red" : item.statusKey === "low" ? "badge-amber" : "badge-green";
        const barColor = item.statusKey === "out" ? "#dc2626" : item.statusKey === "low" ? "#d97706" : "var(--green-600)";
        return `
          <div class="stock-card">
            <div class="flex-between">
              <span class="stock-icon-wrap" aria-hidden="true">${escapeHtml(item.icon)}</span>
              <span class="badge ${badgeClass}"><span class="badge-dot"></span>${escapeHtml(item.statusLabel)}</span>
            </div>
            <div>
              <h3 class="card-title">${escapeHtml(item.name)}</h3>
              <div class="text-xs text-muted mt-1">${escapeHtml(item.category)} • Eligible: ${escapeHtml(item.cardEligibility)}</div>
            </div>
            <div class="stock-qty-row text-sm">
              <span class="stock-qty">${item.available} <span class="text-sm text-muted">/ ${item.capacity} ${escapeHtml(item.unit)}</span></span>
              <span class="font-semibold">₹${Number(item.pricePerUnit).toFixed(2)}/${escapeHtml(item.unit)}</span>
            </div>
            <div class="progress">
              <div class="progress-fill ${item.statusKey === "low" ? "low" : item.statusKey === "out" ? "out" : ""}" style="width:${pct}%"></div>
            </div>
            <div class="text-xs text-muted">Family quota: <strong>${item.quotaPerFamily} ${escapeHtml(item.unit)}</strong>/month</div>
          </div>
        `;
      })
      .join("");
  }

  document.addEventListener("DOMContentLoaded", async () => {
    await initShops();
    await loadStock();

    document.getElementById("stockSearch").addEventListener("input", e => {
      searchQuery = e.target.value.trim().toLowerCase();
      renderGrid();
    });
    document.getElementById("stockStatusFilter").addEventListener("change", e => {
      activeStatus = e.target.value;
      renderGrid();
    });
  });
})();

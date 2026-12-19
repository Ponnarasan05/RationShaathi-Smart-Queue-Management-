/* ==========================================================================
   RationShaathi – Admin Dashboard Controller (PostgreSQL-backed)
   ========================================================================== */

(function () {
  const { escapeHtml, showToast, getStatusBadge, openModal, closeModal, apiFetch } = window.RationUI;

  if (!document.getElementById("admQueueBody")) return;

  let currentAdmin = null;
  let currentShopCode = "ALL";
  let currentDate = new Date().toISOString().slice(0, 10);
  let queueFilter = "ALL";
  let cachedTokens = [];
  let cachedInventory = [];
  let cachedSlots = [];
  let currentSettings = { queuePaused: false, gracePeriodMinutes: 15, avgServiceMinutes: 6, activeCounters: 2 };
  let editingStockId = null;
  let distributingToken = null;
  let reschedulingToken = null;

  function shopCodeFromName(name) {
    const m = String(name || "").match(/FPS-\d+/i);
    return m ? m[0].toUpperCase() : "FPS-204";
  }

  function getOperationalShopCode() {
    return currentShopCode === "ALL" ? shopCodeFromName(currentAdmin && currentAdmin.shop) : currentShopCode;
  }

  function formatDateTime(iso) {
    if (!iso) return "—";
    try {
      return new Date(iso).toLocaleString("en-IN", {
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit"
      });
    } catch {
      return iso;
    }
  }

  function showReceiptModal(receipt, titleText = "Token Receipt Slip") {
    const titleEl = document.getElementById("receiptTitle");
    const contentEl = document.getElementById("receiptContent");
    if (titleEl) titleEl.textContent = titleText;
    if (!contentEl) return;

    const qr = window.RationUI.buildQrSvg(receipt.tokenNo || "RS");
    const itemsHtml = Array.isArray(receipt.items) && receipt.items.length
      ? `<div class="mt-2 pt-2" style="border-top:1px dashed var(--border);">
           <div class="text-xs font-semibold text-muted mb-1">DISTRIBUTED ITEMS</div>
           ${receipt.items.map(it => `<div class="flex-between text-sm"><span>${escapeHtml(it.itemName || it.name)} × ${escapeHtml(it.quantity || it.qty)} ${escapeHtml(it.unit)}</span><span>₹${Number(it.totalAmount || 0).toFixed(2)}</span></div>`).join("")}
           <div class="flex-between font-bold text-sm mt-1"><span>Total Amount</span><span>₹${Number(receipt.totalAmount || 0).toFixed(2)}</span></div>
         </div>`
      : "";

    contentEl.innerHTML = `
      <div style="border:1px solid var(--border);border-radius:var(--radius-md);padding:1.1rem;background:#fff;">
        <div class="flex-between" style="align-items:center;border-bottom:1px solid var(--border);padding-bottom:0.75rem;margin-bottom:0.75rem;">
          <div>
            <div class="text-xs font-bold text-green">RATIONSHAATHI OFFICIAL SLIP</div>
            <div class="font-mono font-bold" style="font-size:1.5rem;color:var(--green-950);">${escapeHtml(receipt.tokenNo)}</div>
            <div class="text-xs text-muted">${escapeHtml(receipt.shopName || receipt.shopCode)}</div>
          </div>
          <div style="width:70px;height:70px;">${qr}</div>
        </div>
        <div class="grid grid-2" style="gap:0.6rem;font-size:0.86rem;">
          <div><div class="text-xs text-muted">Citizen Name</div><strong>${escapeHtml(receipt.customerName)}</strong></div>
          <div><div class="text-xs text-muted">Ration Card</div><strong class="font-mono">${escapeHtml(receipt.rationCard)} (${escapeHtml(receipt.cardType || "PHH")})</strong></div>
          <div><div class="text-xs text-muted">Date</div><strong>${escapeHtml(receipt.bookingDate)}</strong></div>
          <div><div class="text-xs text-muted">Time Slot</div><strong>${escapeHtml(receipt.slotLabel)}</strong></div>
          <div><div class="text-xs text-muted">Counter</div><strong>${escapeHtml(receipt.counter || "Counter 1")}</strong></div>
          <div><div class="text-xs text-muted">Status</div>${getStatusBadge(receipt.status || "CONFIRMED")}</div>
        </div>
        ${itemsHtml}
        <div class="text-xs text-muted mt-2" style="border-top:1px dashed var(--border);padding-top:0.5rem;">
          Track without smartphone using Token No: <strong class="font-mono">${escapeHtml(receipt.tokenNo)}</strong> on the Live Queue lookup screen.
        </div>
      </div>
    `;
    openModal("receiptModal");
  }

  async function apiJson(url, options = {}) {
    const res = await apiFetch(url, options);
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) {
      showToast("Admin session expired. Please sign in again.", "error");
      setTimeout(() => window.location.replace("admin-login.html"), 500);
      throw new Error("Unauthorized");
    }
    if (!res.ok) {
      throw new Error(data.error || "Request failed.");
    }
    return data;
  }

  async function initShops() {
    const shopSelect = document.getElementById("admShopSelect");
    const dateSelect = document.getElementById("admDateSelect");
    try {
      const data = await apiJson("/api/shops");
      if (data.today) currentDate = data.today;
      currentShopCode = "ALL";
      if (shopSelect) {
        shopSelect.innerHTML =
          `<option value="ALL" selected>All Shops (Combined)</option>` +
          data.shops
            .map(s => `<option value="${escapeHtml(s.code)}">${escapeHtml(s.name)}</option>`)
            .join("");
        shopSelect.addEventListener("change", () => {
          currentShopCode = shopSelect.value;
          refreshAll();
        });
      }
      if (dateSelect) {
        dateSelect.value = currentDate;
        dateSelect.addEventListener("change", () => {
          if (dateSelect.value) {
            currentDate = dateSelect.value;
            refreshAll();
          }
        });
      }
    } catch (err) {
      showToast(err.message || "Unable to load shops.", "error");
    }
  }

  async function loadDashboardAndQueue() {
    try {
      const [dash, tokData] = await Promise.all([
        apiJson(`/api/admin/dashboard?shopCode=${encodeURIComponent(currentShopCode)}&date=${encodeURIComponent(currentDate)}`),
        apiJson(`/api/admin/tokens?shopCode=${encodeURIComponent(currentShopCode)}&date=${encodeURIComponent(currentDate)}&status=${encodeURIComponent(queueFilter)}`)
      ]);

      currentSettings = dash.settings || currentSettings;
      const k = dash.kpis;
      const opsShop = getOperationalShopCode();
      const crossShopNote =
        currentShopCode === "ALL"
          ? ` • Queue actions default to ${opsShop}`
          : k.otherShopBookingsCount > 0
            ? ` • ${k.otherShopBookingsCount} more booking${k.otherShopBookingsCount === 1 ? "" : "s"} in other shops (select All Shops)`
            : "";
      document.getElementById("admBannerMeta").textContent = `${dash.shopName} • Officer: ${currentAdmin.name} (${currentAdmin.adminId})${crossShopNote}`;
      document.getElementById("admTotalCustomers").textContent = k.totalCustomers;
      document.getElementById("admTodaysTokens").textContent = k.todaysBookings;
      document.getElementById("admSlotsFoot").textContent = `Slots: ${k.bookedSlots} / ${k.totalSlots} booked (${k.availableSlots} free)`;
      document.getElementById("admPendingTokens").textContent = k.servingCount + k.waitingCount;
      document.getElementById("admServingFoot").textContent = `${k.servingCount} serving • ${k.waitingCount} waiting`;
      document.getElementById("admCompletedTokens").textContent = k.completedCount;
      document.getElementById("admMissedFoot").textContent = `${k.missedCount} missed • ${k.lowStockCount + k.outOfStockCount} stock alerts`;

      const pauseBanner = document.getElementById("admQueuePausedBanner");
      const pauseBtn = document.getElementById("togglePauseBtn");
      if (pauseBanner) pauseBanner.classList.toggle("hidden", !currentSettings.queuePaused);
      if (pauseBtn) pauseBtn.textContent = currentSettings.queuePaused ? "Resume Queue" : "Pause Queue";

      const nowServingEl = document.getElementById("admNowServing");
      const nowServingSub = document.getElementById("admNowServingSub");
      if (dash.nowServing) {
        nowServingEl.textContent = dash.nowServing.tokenNo;
        nowServingSub.textContent = `${dash.nowServing.displayName} (${dash.nowServing.displayCardType}) • ${dash.nowServing.shopCode} • ${dash.nowServing.counter}`;
      } else {
        nowServingEl.textContent = "—";
        nowServingSub.textContent = k.waitingCount > 0 ? "Ready to call next waiting token" : "No active tokens in queue";
      }

      cachedTokens = tokData.tokens || [];
      renderQueueTable(cachedTokens);
    } catch (err) {
      if (err.message !== "Unauthorized") showToast(err.message, "error");
    }
  }

  function renderQueueTable(list) {
    const tbody = document.getElementById("admQueueBody");
    if (!list.length) {
      tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;padding:2rem;color:var(--text-muted);">No tokens found for this shop, date, and filter.</td></tr>';
      return;
    }

    tbody.innerHTML = list
      .map(t => {
        const itemsText = Array.isArray(t.requestedItems) && t.requestedItems.length
          ? t.requestedItems.map(i => `${escapeHtml(i.name.split(" ")[0])} ${escapeHtml(i.qty)}${escapeHtml(i.unit)}`).join(", ")
          : "Standard Quota";
        const canServe = ["BOOKED", "CONFIRMED", "WAITING", "RESCHEDULED"].includes(t.status);
        const canDistribute = !t.distributedAt && !["CANCELLED", "MISSED"].includes(t.status);
        const canReschedule = ["BOOKED", "CONFIRMED", "WAITING", "MISSED", "RESCHEDULED"].includes(t.status);
        const canMiss = ["BOOKED", "CONFIRMED", "WAITING", "SERVING", "RESCHEDULED"].includes(t.status);

        return `
          <tr>
            <td>
              <span class="font-mono font-bold">${escapeHtml(t.tokenNo)}</span>
              <div class="text-xs text-muted font-mono">${escapeHtml(t.shopCode || "")}</div>
              ${t.isAssisted ? '<div><span class="badge badge-gray" style="font-size:0.65rem;">Assisted</span></div>' : ""}
            </td>
            <td>
              <div class="font-semibold">${escapeHtml(t.displayName)}</div>
              <div class="text-xs text-muted font-mono">${escapeHtml(t.displayCard)} • ${escapeHtml(t.displayCardType)}</div>
            </td>
            <td class="text-sm">
              <div>${escapeHtml(t.slotLabel)}</div>
              ${t.queuePosition ? `<div class="text-xs text-muted">Pos #${t.queuePosition} (~${t.estWaitMinutes}m)</div>` : ""}
            </td>
            <td class="text-sm">${escapeHtml(t.counter)}</td>
            <td class="text-xs text-muted" style="max-width:170px;">${itemsText}</td>
            <td>
              ${getStatusBadge(t.status)}
              ${t.distributedAt ? '<div class="text-xs text-green font-semibold mt-1">Distributed ✓</div>' : ""}
            </td>
            <td>
              <div class="flex gap-sm flex-wrap">
                ${canServe ? `<button type="button" class="btn btn-secondary btn-sm" data-adm-status="SERVING" data-id="${t.id}">Call</button>` : ""}
                ${canDistribute ? `<button type="button" class="btn btn-primary btn-sm" data-adm-dist="${t.id}">Distribute</button>` : ""}
                ${canReschedule ? `<button type="button" class="btn btn-outline btn-sm" data-adm-resch="${t.id}">Reschedule</button>` : ""}
                ${canMiss ? `<button type="button" class="btn btn-danger btn-sm" data-adm-status="MISSED" data-id="${t.id}">Missed</button>` : ""}
                <button type="button" class="btn btn-outline btn-sm" data-adm-print="${t.id}">Slip</button>
              </div>
            </td>
          </tr>
        `;
      })
      .join("");

    tbody.querySelectorAll("[data-adm-status]").forEach(btn => {
      btn.addEventListener("click", async () => {
        const id = btn.getAttribute("data-id");
        const status = btn.getAttribute("data-adm-status");
        try {
          const res = await apiJson(`/api/admin/tokens/${id}/status`, {
            method: "PATCH",
            body: JSON.stringify({ status })
          });
          showToast(res.message || `Status updated to ${status}.`);
          refreshAll();
        } catch (err) {
          showToast(err.message, "error");
        }
      });
    });

    tbody.querySelectorAll("[data-adm-dist]").forEach(btn => {
      btn.addEventListener("click", () => {
        const tk = cachedTokens.find(x => String(x.id) === btn.getAttribute("data-adm-dist"));
        if (tk) openDistributeModal(tk);
      });
    });

    tbody.querySelectorAll("[data-adm-resch]").forEach(btn => {
      btn.addEventListener("click", () => {
        const tk = cachedTokens.find(x => String(x.id) === btn.getAttribute("data-adm-resch"));
        if (tk) openRescheduleModal(tk);
      });
    });

    tbody.querySelectorAll("[data-adm-print]").forEach(btn => {
      btn.addEventListener("click", () => {
        const tk = cachedTokens.find(x => String(x.id) === btn.getAttribute("data-adm-print"));
        if (!tk) return;
        showReceiptModal({
          tokenNo: tk.tokenNo,
          customerName: tk.displayName,
          rationCard: tk.displayCard,
          cardType: tk.displayCardType,
          shopCode: tk.shopCode,
          bookingDate: tk.bookingDate,
          slotLabel: tk.slotLabel,
          counter: tk.counter,
          status: tk.status
        });
      });
    });
  }

  async function loadSlots() {
    try {
      const targetShop = getOperationalShopCode();
      const data = await apiJson(`/api/admin/slots?shopCode=${encodeURIComponent(targetShop)}&date=${encodeURIComponent(currentDate)}`);
      cachedSlots = data.slots || [];
      const tbody = document.getElementById("admSlotsBody");
      if (!cachedSlots.length) {
        tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;padding:2rem;color:var(--text-muted);">No slots configured for this date.</td></tr>';
        return;
      }
      tbody.innerHTML = cachedSlots
        .map(s => `
          <tr>
            <td class="font-semibold">${escapeHtml(s.label)}</td>
            <td class="font-mono">${s.booked} / ${s.capacity}</td>
            <td>${s.remaining} seats</td>
            <td>${s.isActive ? '<span class="badge badge-green">Active</span>' : '<span class="badge badge-gray">Disabled</span>'}</td>
            <td>
              <div class="flex gap-sm">
                <button type="button" class="btn btn-outline btn-sm" data-slot-cap="${s.id}" data-cur="${s.capacity}" data-booked="${s.booked}">+5 Cap</button>
                <button type="button" class="btn btn-secondary btn-sm" data-slot-toggle="${s.id}" data-active="${s.isActive}">${s.isActive ? "Disable" : "Enable"}</button>
              </div>
            </td>
          </tr>
        `)
        .join("");

      tbody.querySelectorAll("[data-slot-cap]").forEach(btn => {
        btn.addEventListener("click", async () => {
          const id = btn.getAttribute("data-slot-cap");
          const nextCap = Number(btn.getAttribute("data-cur")) + 5;
          try {
            await apiJson(`/api/admin/slots/${id}`, {
              method: "PATCH",
              body: JSON.stringify({ capacity: nextCap })
            });
            showToast(`Slot capacity updated to ${nextCap}.`);
            loadSlots();
            loadDashboardAndQueue();
          } catch (err) {
            showToast(err.message, "error");
          }
        });
      });

      tbody.querySelectorAll("[data-slot-toggle]").forEach(btn => {
        btn.addEventListener("click", async () => {
          const id = btn.getAttribute("data-slot-toggle");
          const isActive = btn.getAttribute("data-active") === "true";
          try {
            await apiJson(`/api/admin/slots/${id}`, {
              method: "PATCH",
              body: JSON.stringify({ isActive: !isActive })
            });
            showToast(isActive ? "Slot disabled." : "Slot enabled.");
            loadSlots();
          } catch (err) {
            showToast(err.message, "error");
          }
        });
      });
    } catch (err) {
      if (err.message !== "Unauthorized") showToast(err.message, "error");
    }
  }

  async function loadInventory() {
    try {
      const targetShop = getOperationalShopCode();
      const data = await apiJson(`/api/admin/inventory?shopCode=${encodeURIComponent(targetShop)}`);
      cachedInventory = data.items || [];
      const tbody = document.getElementById("admStockBody");
      tbody.innerHTML = cachedInventory
        .map(item => {
          const badgeClass = item.statusKey === "out" ? "badge-red" : item.statusKey === "low" ? "badge-amber" : "badge-green";
          return `
            <tr>
              <td>
                <div class="flex" style="align-items:center;gap:0.65rem;">
                  <span style="font-size:1.25rem;">${escapeHtml(item.icon)}</span>
                  <div>
                    <div class="font-semibold">${escapeHtml(item.name)}</div>
                    <div class="text-xs text-muted">${escapeHtml(item.category)} • ${escapeHtml(item.cardEligibility)}</div>
                  </div>
                </div>
              </td>
              <td class="font-mono font-semibold">${item.available} / ${item.capacity} ${escapeHtml(item.unit)}</td>
              <td class="text-sm">₹${Number(item.pricePerUnit).toFixed(2)}/${escapeHtml(item.unit)} • Quota ${item.quotaPerFamily}</td>
              <td><span class="badge ${badgeClass}"><span class="badge-dot"></span>${escapeHtml(item.statusLabel)}</span></td>
              <td>
                <div class="flex gap-sm">
                  <button type="button" class="btn btn-outline btn-sm" data-stk-bump="${item.id}" data-val="${item.available + 20}">+20 ${escapeHtml(item.unit)}</button>
                  <button type="button" class="btn btn-secondary btn-sm" data-stk-edit="${item.id}">Edit</button>
                </div>
              </td>
            </tr>
          `;
        })
        .join("");

      tbody.querySelectorAll("[data-stk-bump]").forEach(btn => {
        btn.addEventListener("click", async () => {
          const id = btn.getAttribute("data-stk-bump");
          const nextVal = Number(btn.getAttribute("data-val"));
          try {
            await apiJson(`/api/admin/inventory/${id}`, {
              method: "PATCH",
              body: JSON.stringify({ available: nextVal })
            });
            showToast("Stock quantity updated.");
            loadInventory();
            loadDashboardAndQueue();
          } catch (err) {
            showToast(err.message, "error");
          }
        });
      });

      tbody.querySelectorAll("[data-stk-edit]").forEach(btn => {
        btn.addEventListener("click", () => {
          const item = cachedInventory.find(i => String(i.id) === btn.getAttribute("data-stk-edit"));
          if (!item) return;
          editingStockId = item.id;
          document.getElementById("editStockName").textContent = item.name;
          document.getElementById("editStockUnit").textContent = item.unit;
          document.getElementById("editStockAvailable").value = item.available;
          document.getElementById("editStockCapacity").value = item.capacity;
          document.getElementById("editStockLow").value = item.lowThreshold;
          document.getElementById("editStockPrice").value = item.pricePerUnit;
          openModal("editStockModal");
        });
      });
    } catch (err) {
      if (err.message !== "Unauthorized") showToast(err.message, "error");
    }
  }

  async function loadCustomers(search = "") {
    try {
      const data = await apiJson(`/api/admin/customers?search=${encodeURIComponent(search)}`);
      const tbody = document.getElementById("admCustomersBody");
      const rows = data.customers || [];
      if (!rows.length) {
        tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;padding:2rem;color:var(--text-muted);">No matching customers found.</td></tr>';
        return;
      }
      tbody.innerHTML = rows
        .map(c => `
          <tr>
            <td class="font-mono text-xs">#${escapeHtml(c.id)}</td>
            <td class="font-semibold">${escapeHtml(c.name)}</td>
            <td class="font-mono">${escapeHtml(c.rationCard)}</td>
            <td><span class="badge badge-gray">${escapeHtml(c.cardType)}</span></td>
            <td class="font-mono">${escapeHtml(c.phone)}</td>
            <td>${escapeHtml(c.members)}</td>
            <td class="text-xs text-muted">${escapeHtml(c.shop)}</td>
          </tr>
        `)
        .join("");
    } catch (err) {
      if (err.message !== "Unauthorized") showToast(err.message, "error");
    }
  }

  async function loadReports() {
    try {
      const targetShop = getOperationalShopCode();
      const [repData, txData] = await Promise.all([
        apiJson(`/api/admin/reports/daily?shopCode=${encodeURIComponent(targetShop)}&date=${encodeURIComponent(currentDate)}`),
        apiJson(`/api/admin/transactions?shopCode=${encodeURIComponent(targetShop)}&date=${encodeURIComponent(currentDate)}`)
      ]);

      const r = repData.report;
      const sumEl = document.getElementById("admDailyReportSummary");
      sumEl.innerHTML = `
        <div class="grid grid-2" style="gap:0.65rem;">
          <div><div class="text-xs text-muted">Total Bookings</div><strong>${r.tokens.total}</strong> (${r.tokens.assisted} assisted)</div>
          <div><div class="text-xs text-muted">Completed</div><strong>${r.tokens.completed}</strong></div>
          <div><div class="text-xs text-muted">Missed / Cancelled</div><strong>${r.tokens.missed} / ${r.tokens.cancelled}</strong></div>
          <div><div class="text-xs text-muted">Total Distributed Value</div><strong>₹${Number(r.distribution.totalAmount).toFixed(2)}</strong></div>
        </div>
        ${r.distribution.byItem.length ? `<div class="mt-2 pt-2" style="border-top:1px solid var(--border);">${r.distribution.byItem.map(it => `<div class="flex-between text-xs mt-1"><span>${escapeHtml(it.name)}</span><strong>${it.qty} ${escapeHtml(it.unit)} (₹${it.amount.toFixed(2)})</strong></div>`).join("")}</div>` : '<div class="text-xs text-muted mt-2">No distributions recorded yet for this date.</div>'}
      `;

      const alertEl = document.getElementById("admLowStockAlerts");
      alertEl.innerHTML = r.alerts.length
        ? r.alerts.map(a => `<div class="flex-between mb-1"><span>${escapeHtml(a.name)}</span><span class="badge ${a.available <= 0 ? "badge-red" : "badge-amber"}">${a.available} ${escapeHtml(a.unit)} (${escapeHtml(a.statusLabel)})</span></div>`).join("")
        : '<div class="text-green font-semibold">All products are sufficiently stocked.</div>';

      const tbody = document.getElementById("admTransactionsBody");
      const txRows = txData.transactions || [];
      if (!txRows.length) {
        tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;padding:2rem;color:var(--text-muted);">No ration distribution transactions recorded for this date.</td></tr>';
        return;
      }
      tbody.innerHTML = txRows
        .map(tx => `
          <tr>
            <td class="text-xs">${escapeHtml(formatDateTime(tx.createdAt))}</td>
            <td class="font-mono font-bold">${escapeHtml(tx.tokenNo)}</td>
            <td>
              <div class="font-semibold text-sm">${escapeHtml(tx.displayCustomer)}</div>
              <div class="text-xs text-muted font-mono">${escapeHtml(tx.displayCard)}</div>
            </td>
            <td>${escapeHtml(tx.itemName)}</td>
            <td class="font-mono">${tx.quantity} ${escapeHtml(tx.unit)}</td>
            <td class="font-mono">₹${Number(tx.totalAmount).toFixed(2)}</td>
            <td class="text-xs text-muted">${escapeHtml(tx.distributedBy || "Officer")}</td>
          </tr>
        `)
        .join("");
    } catch (err) {
      if (err.message !== "Unauthorized") showToast(err.message, "error");
    }
  }

  async function openDistributeModal(tk) {
    distributingToken = tk;
    document.getElementById("distributeTokenMeta").textContent = `Token ${tk.tokenNo} (${tk.shopCode}) • ${tk.displayName} (${tk.displayCard}, ${tk.displayCardType})`;
    const container = document.getElementById("distributeItemsContainer");
    const preselected = new Map((tk.requestedItems || []).map(it => [Number(it.inventoryId), Number(it.qty)]));
    let shopInventory = cachedInventory;

    if (tk.shopCode && tk.shopCode !== getOperationalShopCode()) {
      container.innerHTML = '<div class="text-sm text-muted" style="padding:1rem 0;">Loading shop inventory...</div>';
      openModal("distributeModal");
      try {
        const invData = await apiJson(`/api/admin/inventory?shopCode=${encodeURIComponent(tk.shopCode)}`);
        shopInventory = invData.items || [];
      } catch (err) {
        container.innerHTML = `<div class="text-sm text-danger" style="padding:1rem 0;">${escapeHtml(err.message || "Unable to load inventory for this shop.")}</div>`;
        return;
      }
    }

    container.innerHTML = shopInventory
      .filter(i => i.isActive)
      .map(item => {
        const qty = preselected.get(item.id) || 0;
        return `
          <div class="flex-between" style="padding:0.5rem 0;border-bottom:1px solid var(--border);gap:0.75rem;">
            <div>
              <div class="font-semibold text-sm">${escapeHtml(item.icon)} ${escapeHtml(item.name)}</div>
              <div class="text-xs text-muted">Avail: ${item.available} ${escapeHtml(item.unit)} • ₹${item.pricePerUnit}/${escapeHtml(item.unit)}</div>
            </div>
            <input type="number" class="form-control" style="width:90px;padding:0.3rem 0.5rem;" min="0" max="${item.available}" value="${Math.min(qty, item.available)}" data-dist-inv="${item.id}" ${item.available <= 0 ? "disabled" : ""} />
          </div>
        `;
      })
      .join("");
    openModal("distributeModal");
  }

  async function openRescheduleModal(tk) {
    reschedulingToken = tk;
    document.getElementById("rescheduleTokenMeta").textContent = `Rescheduling ${tk.tokenNo} (${tk.shopCode}, ${tk.displayName}) — currently ${tk.bookingDate} • ${tk.slotLabel}`;
    const dateEl = document.getElementById("rescheduleDate");
    dateEl.value = tk.bookingDate;
    await populateRescheduleSlots(dateEl.value, tk.shopCode);
    openModal("rescheduleModal");
  }

  async function populateRescheduleSlots(dateStr, shopCodeOverride) {
    const sel = document.getElementById("rescheduleSlot");
    const targetShop = shopCodeOverride || (reschedulingToken && reschedulingToken.shopCode) || getOperationalShopCode();
    try {
      const data = await apiJson(`/api/slots?shopCode=${encodeURIComponent(targetShop)}&date=${encodeURIComponent(dateStr)}`);
      sel.innerHTML = (data.slots || [])
        .map(s => `<option value="${s.id}" ${s.isFull ? "disabled" : ""}>${escapeHtml(s.label)} (${s.remaining} free${s.isFull ? " — FULL" : ""})</option>`)
        .join("");
    } catch {
      sel.innerHTML = '<option value="">Unable to load slots</option>';
    }
  }

  function refreshAll() {
    loadDashboardAndQueue();
    loadSlots();
    loadInventory();
    loadCustomers(document.getElementById("admCustomerSearch")?.value || "");
    loadReports();
  }

  window.addEventListener("pageshow", event => {
    if (event.persisted) {
      window.location.reload();
    }
  });

  document.addEventListener("DOMContentLoaded", async () => {
    currentAdmin = await window.RationStore.verifyAdminSession(true);
    if (!currentAdmin) {
      window.location.replace("admin-login.html");
      return;
    }

    // Tabs
    document.querySelectorAll(".tab-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        document.querySelectorAll(".tab-btn").forEach(b => b.classList.remove("active"));
        document.querySelectorAll(".tab-panel").forEach(p => p.classList.remove("active"));
        btn.classList.add("active");
        const panel = document.getElementById(btn.getAttribute("data-tab"));
        if (panel) panel.classList.add("active");
      });
    });

    // Queue filter pills
    document.querySelectorAll("[data-adm-qfilter]").forEach(btn => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("[data-adm-qfilter]").forEach(b => b.classList.remove("active"));
        btn.classList.add("active");
        queueFilter = btn.getAttribute("data-adm-qfilter");
        loadDashboardAndQueue();
      });
    });

    // Call Next
    document.getElementById("callNextBtn").addEventListener("click", async () => {
      try {
        const targetShop = getOperationalShopCode();
        const res = await apiJson("/api/admin/tokens/call-next", {
          method: "POST",
          body: JSON.stringify({ shopCode: targetShop, date: currentDate, counter: "Counter 1", completeCurrent: true })
        });
        showToast(res.message || `Queue updated for ${targetShop}.`);
        refreshAll();
      } catch (err) {
        showToast(err.message, "error");
      }
    });

    // Pause / Resume Queue
    document.getElementById("togglePauseBtn").addEventListener("click", async () => {
      try {
        const targetShop = getOperationalShopCode();
        const res = await apiJson("/api/admin/queue/settings", {
          method: "PATCH",
          body: JSON.stringify({ shopCode: targetShop, queuePaused: !currentSettings.queuePaused })
        });
        showToast(res.message || `Queue updated for ${targetShop}.`);
        loadDashboardAndQueue();
      } catch (err) {
        showToast(err.message, "error");
      }
    });

    // Grace & Delay Settings
    document.getElementById("graceSettingsBtn").addEventListener("click", () => {
      document.getElementById("qsGraceMins").value = currentSettings.gracePeriodMinutes || 15;
      document.getElementById("qsAvgMins").value = currentSettings.avgServiceMinutes || 6;
      document.getElementById("qsCounters").value = currentSettings.activeCounters || 2;
      document.getElementById("qsDelayMsg").value = "";
      openModal("queueSettingsModal");
    });

    document.getElementById("queueSettingsForm").addEventListener("submit", async e => {
      e.preventDefault();
      try {
        const res = await apiJson("/api/admin/queue/settings", {
          method: "PATCH",
          body: JSON.stringify({
            shopCode: getOperationalShopCode(),
            gracePeriodMinutes: Number(document.getElementById("qsGraceMins").value),
            avgServiceMinutes: Number(document.getElementById("qsAvgMins").value),
            activeCounters: Number(document.getElementById("qsCounters").value),
            delayMessage: document.getElementById("qsDelayMsg").value.trim()
          })
        });
        closeModal("queueSettingsModal");
        showToast(res.message || "Settings saved.");
        loadDashboardAndQueue();
      } catch (err) {
        showToast(err.message, "error");
      }
    });

    // Open Walk-In Modal
    document.getElementById("openWalkInBtn").addEventListener("click", async () => {
      await loadSlots();
      const sel = document.getElementById("walkSlotSelect");
      sel.innerHTML = cachedSlots
        .filter(s => s.isActive)
        .map(s => `<option value="${s.id}" ${s.remaining <= 0 ? "disabled" : ""}>${escapeHtml(s.label)} (${s.remaining} free)</option>`)
        .join("");
      openModal("walkInModal");
    });

    document.getElementById("walkInForm").addEventListener("submit", async e => {
      e.preventDefault();
      try {
        const res = await apiJson("/api/admin/tokens/assisted", {
          method: "POST",
          body: JSON.stringify({
            shopCode: getOperationalShopCode(),
            bookingDate: currentDate,
            slotId: Number(document.getElementById("walkSlotSelect").value),
            name: document.getElementById("walkName").value.trim(),
            rationCard: document.getElementById("walkCard").value.trim().toUpperCase(),
            cardType: document.getElementById("walkCardType").value,
            phone: document.getElementById("walkPhone").value.trim()
          })
        });
        closeModal("walkInModal");
        e.target.reset();
        showToast(res.message || "Assisted token created.");
        showReceiptModal(res.receipt, "Assisted Walk-In Receipt");
        refreshAll();
      } catch (err) {
        showToast(err.message, "error");
      }
    });

    document.getElementById("printReceiptBtn").addEventListener("click", () => {
      window.print();
    });

    // Edit Stock Form
    document.getElementById("editStockForm").addEventListener("submit", async e => {
      e.preventDefault();
      if (!editingStockId) return;
      try {
        const res = await apiJson(`/api/admin/inventory/${editingStockId}`, {
          method: "PATCH",
          body: JSON.stringify({
            available: Number(document.getElementById("editStockAvailable").value),
            capacity: Number(document.getElementById("editStockCapacity").value),
            lowThreshold: Number(document.getElementById("editStockLow").value),
            pricePerUnit: Number(document.getElementById("editStockPrice").value)
          })
        });
        closeModal("editStockModal");
        showToast(res.message || "Stock updated.");
        loadInventory();
        loadReports();
        loadDashboardAndQueue();
      } catch (err) {
        showToast(err.message, "error");
      }
    });

    // Add Product
    document.getElementById("openAddProductBtn").addEventListener("click", () => openModal("addProductModal"));
    document.getElementById("addProductForm").addEventListener("submit", async e => {
      e.preventDefault();
      try {
        const res = await apiJson("/api/admin/inventory", {
          method: "POST",
          body: JSON.stringify({
            shopCode: getOperationalShopCode(),
            name: document.getElementById("newProdName").value.trim(),
            category: document.getElementById("newProdCategory").value,
            unit: document.getElementById("newProdUnit").value,
            available: Number(document.getElementById("newProdAvailable").value),
            capacity: Number(document.getElementById("newProdCapacity").value),
            pricePerUnit: Number(document.getElementById("newProdPrice").value),
            quotaPerFamily: Number(document.getElementById("newProdQuota").value)
          })
        });
        closeModal("addProductModal");
        e.target.reset();
        showToast(res.message || "Product added.");
        loadInventory();
      } catch (err) {
        showToast(err.message, "error");
      }
    });

    // Distribution Form
    document.getElementById("distributeForm").addEventListener("submit", async e => {
      e.preventDefault();
      if (!distributingToken) return;
      const items = [];
      document.querySelectorAll("[data-dist-inv]").forEach(input => {
        const qty = Number(input.value);
        if (qty > 0) {
          items.push({ inventoryId: Number(input.getAttribute("data-dist-inv")), quantity: qty });
        }
      });
      if (!items.length) {
        showToast("Enter at least one quantity greater than 0.", "error");
        return;
      }
      try {
        const res = await apiJson("/api/admin/distribute", {
          method: "POST",
          body: JSON.stringify({
            tokenId: distributingToken.id,
            items,
            notes: document.getElementById("distributeNotes").value.trim()
          })
        });
        closeModal("distributeModal");
        showToast(res.message || "Ration distributed.");
        showReceiptModal(
          {
            tokenNo: distributingToken.tokenNo,
            customerName: distributingToken.displayName,
            rationCard: distributingToken.displayCard,
            cardType: distributingToken.displayCardType,
            shopCode: distributingToken.shopCode,
            bookingDate: distributingToken.bookingDate,
            slotLabel: distributingToken.slotLabel,
            counter: distributingToken.counter,
            status: "COMPLETED",
            items: res.transactions,
            totalAmount: res.totalAmount
          },
          "Ration Distribution Receipt"
        );
        refreshAll();
      } catch (err) {
        showToast(err.message, "error");
      }
    });

    // Reschedule Form
    document.getElementById("rescheduleDate").addEventListener("change", e => {
      if (e.target.value) populateRescheduleSlots(e.target.value);
    });
    document.getElementById("rescheduleForm").addEventListener("submit", async e => {
      e.preventDefault();
      if (!reschedulingToken) return;
      try {
        const res = await apiJson(`/api/admin/tokens/${reschedulingToken.id}/reschedule`, {
          method: "POST",
          body: JSON.stringify({
            slotId: Number(document.getElementById("rescheduleSlot").value),
            bookingDate: document.getElementById("rescheduleDate").value,
            reason: document.getElementById("rescheduleReason").value.trim()
          })
        });
        closeModal("rescheduleModal");
        showToast(res.message || "Token rescheduled.");
        refreshAll();
      } catch (err) {
        showToast(err.message, "error");
      }
    });

    // Add Slot Form
    document.getElementById("openAddSlotBtn").addEventListener("click", () => openModal("addSlotModal"));
    document.getElementById("addSlotForm").addEventListener("submit", async e => {
      e.preventDefault();
      try {
        const res = await apiJson("/api/admin/slots", {
          method: "POST",
          body: JSON.stringify({
            shopCode: getOperationalShopCode(),
            slotDate: currentDate,
            startTime: document.getElementById("newSlotStart").value,
            endTime: document.getElementById("newSlotEnd").value,
            capacity: Number(document.getElementById("newSlotCapacity").value)
          })
        });
        closeModal("addSlotModal");
        showToast(res.message || "Slot added.");
        loadSlots();
        loadDashboardAndQueue();
      } catch (err) {
        showToast(err.message, "error");
      }
    });

    // Customer Search
    document.getElementById("admCustomerSearchBtn").addEventListener("click", () => {
      loadCustomers(document.getElementById("admCustomerSearch").value.trim());
    });
    document.getElementById("admCustomerSearch").addEventListener("keydown", e => {
      if (e.key === "Enter") {
        e.preventDefault();
        loadCustomers(e.target.value.trim());
      }
    });

    await initShops();
    refreshAll();
  });
})();

/* ==========================================================================
   RationShaathi – Customer Dashboard & Token Generation (PostgreSQL-backed)
   ========================================================================== */

(function () {
  const { escapeHtml, showToast, getStatusBadge, buildQrSvg, openModal, closeModal, apiFetch } = window.RationUI;

  const isDashboard = Boolean(document.getElementById("kpiMyToken"));
  const isTokenPage = Boolean(document.getElementById("tokenForm"));
  if (!isDashboard && !isTokenPage) return;

  function shopCodeFromName(name) {
    const m = String(name || "").match(/FPS-\d+/i);
    return m ? m[0].toUpperCase() : "FPS-204";
  }

  function isEligible(eligibility, cardType) {
    const clean = String(eligibility || "").toUpperCase();
    if (clean.includes("ALL")) return true;
    return clean.split(",").map(s => s.trim()).includes(String(cardType || "").toUpperCase());
  }

  async function apiJson(url, options = {}) {
    const res = await apiFetch(url, options);
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) {
      const next = isTokenPage ? "token.html" : "customer-dashboard.html";
      window.location.href = `login.html?next=${encodeURIComponent(next)}`;
      throw new Error("Unauthorized");
    }
    if (!res.ok) {
      const err = new Error(data.error || data.message || "Request failed.");
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  function renderSlipHtml(token, customer, includeActions = true) {
    const qr = buildQrSvg(token.tokenNo);
    const items = Array.isArray(token.requestedItems) ? token.requestedItems : [];
    return `
      <div class="token-slip">
        <div class="token-slip-head">
          <div class="text-xs" style="opacity:0.85;letter-spacing:0.08em;text-transform:uppercase;">Official RationShaathi Digital Token</div>
          <div class="token-slip-number">${escapeHtml(token.tokenNo)}</div>
          <div style="margin-top:0.4rem;">${getStatusBadge(token.status)}</div>
        </div>
        <div class="token-slip-body">
          <div class="slip-kv"><span class="k">Citizen Name</span><span class="v">${escapeHtml(customer.name)}</span></div>
          <div class="slip-kv"><span class="k">Ration Card</span><span class="v font-mono">${escapeHtml(customer.rationCard)} (${escapeHtml(customer.cardType)})</span></div>
          <div class="slip-kv"><span class="k">Shop</span><span class="v">${escapeHtml(token.shopName || token.shopCode)}</span></div>
          <div class="slip-kv"><span class="k">Date</span><span class="v">${escapeHtml(token.bookingDate)}</span></div>
          <div class="slip-kv"><span class="k">Time Slot</span><span class="v">${escapeHtml(token.slotLabel)}</span></div>
          <div class="slip-kv"><span class="k">Counter</span><span class="v">${escapeHtml(token.counter)}</span></div>
          ${token.queuePosition ? `<div class="slip-kv"><span class="k">Queue Position</span><span class="v">#${token.queuePosition} (~${token.estWaitMinutes || 6} min wait)</span></div>` : ""}
          ${items.length ? `<div class="slip-kv"><span class="k">Selected Items</span><span class="v">${items.map(i => `${escapeHtml(i.name.split(" ")[0])} (${escapeHtml(i.qty)}${escapeHtml(i.unit)})`).join(", ")}</span></div>` : ""}
          <div class="qr-preview">
            <div class="qr-grid">${qr}</div>
            <div class="text-xs text-muted">Show token <strong class="font-mono">${escapeHtml(token.tokenNo)}</strong> at the FPS counter. Track anytime on Live Queue without login.</div>
          </div>
          ${includeActions ? `
            <div class="flex gap-sm mt-3 no-print">
              <button type="button" class="btn btn-primary btn-sm" style="flex:1;" id="printTokenSlipBtn">Print Receipt</button>
              <a href="queue.html" class="btn btn-outline btn-sm" style="flex:1;">Track Queue</a>
            </div>
            ${["BOOKED", "CONFIRMED", "WAITING", "RESCHEDULED"].includes(token.status) ? `
              <button type="button" class="btn btn-danger btn-sm btn-block mt-2 no-print" data-cancel-token="${token.id}">Cancel Token &amp; Release Slot</button>
            ` : ""}
          ` : ""}
        </div>
      </div>
    `;
  }

  // ── CUSTOMER DASHBOARD ──────────────────────────────────────────────────
  async function initDashboard(customer) {
    document.getElementById("custWelcomeName").textContent = customer.name;
    document.getElementById("custCardNo").textContent = customer.rationCard;
    document.getElementById("custCardType").textContent = customer.cardType;
    document.getElementById("custMembers").textContent = `${customer.members} Member${customer.members > 1 ? "s" : ""}`;
    document.getElementById("custShop").textContent = customer.shop;

    const shopCode = shopCodeFromName(customer.shop);
    let reschedulingToken = null;

    async function refreshDashboard() {
      try {
        const [tokData, invData, notifData] = await Promise.all([
          apiJson("/api/customer/tokens"),
          apiFetch(`/api/inventory?shopCode=${encodeURIComponent(shopCode)}`).then(r => r.json()),
          apiJson("/api/customer/notifications")
        ]);

        const allTokens = tokData.tokens || [];
        const activeToken = allTokens.find(t => ["BOOKED", "CONFIRMED", "WAITING", "SERVING", "RESCHEDULED"].includes(t.status)) || null;

        // Paused notice
        const pausedNotice = document.getElementById("custPausedNotice");
        if (pausedNotice) {
          pausedNotice.classList.toggle("hidden", !(activeToken && activeToken.queuePaused));
        }

        const kpiMyToken = document.getElementById("kpiMyToken");
        const kpiMyTokenSub = document.getElementById("kpiMyTokenSub");
        const kpiQueuePos = document.getElementById("kpiQueuePos");
        const kpiQueuePosSub = document.getElementById("kpiQueuePosSub");
        const kpiWaitTime = document.getElementById("kpiWaitTime");
        const kpiWaitTimeSub = document.getElementById("kpiWaitTimeSub");
        const heroCode = document.getElementById("heroTokenCode");
        const heroMeta = document.getElementById("heroTokenMeta");
        const heroBadge = document.getElementById("heroTokenBadge");
        const heroCta = document.getElementById("heroTokenCta");
        const bannerNowServing = document.getElementById("bannerNowServing");

        if (activeToken) {
          kpiMyToken.textContent = activeToken.tokenNo;
          kpiMyTokenSub.textContent = `${activeToken.bookingDate} • ${activeToken.slotLabel}`;
          heroCode.textContent = activeToken.tokenNo;
          heroMeta.textContent = `${activeToken.counter} • ${activeToken.bookingDate} • ${activeToken.slotLabel}`;
          heroBadge.innerHTML = getStatusBadge(activeToken.status);
          bannerNowServing.textContent = activeToken.nowServingToken || "—";

          if (activeToken.status === "SERVING") {
            kpiQueuePos.textContent = "NOW";
            kpiQueuePosSub.textContent = `Proceed to ${activeToken.counter}`;
            kpiWaitTime.textContent = "0 min";
            kpiWaitTimeSub.textContent = activeToken.graceUntil ? `Held until ${new Date(activeToken.graceUntil).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}` : "Your turn is active";
          } else {
            kpiQueuePos.textContent = activeToken.queuePosition ? `#${activeToken.queuePosition}` : "—";
            kpiQueuePosSub.textContent = `${activeToken.customersAhead || 0} ahead in line`;
            kpiWaitTime.textContent = `~${activeToken.estWaitMinutes || 6} min`;
            kpiWaitTimeSub.textContent = "Live counter estimate";
          }

          heroCta.innerHTML = `
            <button type="button" class="btn btn-white btn-sm" data-cust-resch="${activeToken.id}">Reschedule</button>
            ${["BOOKED", "CONFIRMED", "WAITING", "RESCHEDULED"].includes(activeToken.status) ? `<button type="button" class="btn btn-secondary btn-sm" data-cust-cancel="${activeToken.id}">Cancel</button>` : ""}
          `;
        } else {
          kpiMyToken.textContent = "None";
          kpiMyTokenSub.textContent = "Book a slot to get a token";
          kpiQueuePos.textContent = "—";
          kpiQueuePosSub.textContent = "No active token";
          kpiWaitTime.textContent = "—";
          kpiWaitTimeSub.textContent = "Book to see wait time";
          heroCode.textContent = "No Token";
          heroMeta.textContent = "Generate a smart token to reserve your Fair Price Shop time slot.";
          heroBadge.innerHTML = '<span class="badge badge-gray">Not Booked</span>';
          bannerNowServing.textContent = "Live";
          heroCta.innerHTML = '<a href="token.html" class="btn btn-white btn-sm">Generate Token →</a>';
        }

        // Available stock preview
        const items = invData.items || [];
        const availableCount = items.filter(i => i.available > 0).length;
        document.getElementById("availableCountLabel").textContent = `${availableCount} of ${items.length} products available at ${shopCode}`;
        document.getElementById("availableProductsGrid").innerHTML = items.slice(0, 4)
          .map(item => {
            const badge = item.statusKey === "out" ? "badge-red" : item.statusKey === "low" ? "badge-amber" : "badge-green";
            return `
              <div class="stock-card">
                <div class="flex-between">
                  <span class="stock-icon-wrap" aria-hidden="true">${escapeHtml(item.icon)}</span>
                  <span class="badge ${badge}">${escapeHtml(item.statusLabel)}</span>
                </div>
                <div>
                  <div class="font-bold" style="color:var(--green-950);">${escapeHtml(item.name)}</div>
                  <div class="text-xs text-muted">${item.available} ${escapeHtml(item.unit)} available • ₹${Number(item.pricePerUnit).toFixed(2)}/${escapeHtml(item.unit)}</div>
                </div>
              </div>
            `;
          })
          .join("");

        // Notifications
        const notifs = notifData.notifications || [];
        const unreadBadge = document.getElementById("custUnreadBadge");
        if (unreadBadge) {
          unreadBadge.textContent = `${notifData.unreadCount || 0} unread`;
          unreadBadge.classList.toggle("hidden", !notifData.unreadCount);
        }
        const notifListEl = document.getElementById("customerNotificationsList");
        if (!notifs.length) {
          notifListEl.innerHTML = '<p class="text-sm text-muted">No notifications yet. Updates about your bookings, turns, delays, and ration distributions will appear here.</p>';
        } else {
          notifListEl.innerHTML = notifs.slice(0, 12)
            .map(n => `
              <div style="padding:0.75rem 0.9rem;border-radius:var(--radius-sm);border:1px solid ${n.isRead ? "var(--border)" : "var(--green-200)"};background:${n.isRead ? "#fff" : "var(--green-50)"};">
                <div class="flex-between" style="gap:0.5rem;">
                  <div class="font-semibold text-sm">${escapeHtml(n.title)} ${!n.isRead ? '<span class="badge badge-green" style="font-size:0.65rem;">New</span>' : ""}</div>
                  <div class="flex gap-sm" style="align-items:center;">
                    <span class="text-xs text-muted">${escapeHtml(window.RationUI.formatRelativeTime(n.createdAt))}</span>
                    ${!n.isRead ? `<button type="button" class="btn btn-outline btn-sm" style="padding:0.15rem 0.45rem;font-size:0.72rem;" data-read-notif="${n.id}">Read</button>` : ""}
                  </div>
                </div>
                <p class="text-xs text-muted mt-1">${escapeHtml(n.message)}</p>
              </div>
            `)
            .join("");

          notifListEl.querySelectorAll("[data-read-notif]").forEach(btn => {
            btn.addEventListener("click", async () => {
              await apiJson(`/api/customer/notifications/${btn.getAttribute("data-read-notif")}/read`, { method: "POST" });
              refreshDashboard();
            });
          });
        }

        // Token History Table
        const histBody = document.getElementById("customerHistoryBody");
        if (!allTokens.length) {
          histBody.innerHTML = '<tr><td colspan="6" style="text-align:center;padding:1.75rem;color:var(--text-muted);">No tokens booked yet. <a href="token.html" class="font-semibold">Generate your first token</a>.</td></tr>';
        } else {
          histBody.innerHTML = allTokens
            .map(t => {
              const itemsText = Array.isArray(t.requestedItems) && t.requestedItems.length
                ? t.requestedItems.map(i => `${escapeHtml(i.name.split(" ")[0])} ${escapeHtml(i.qty)}${escapeHtml(i.unit)}`).join(", ")
                : "Standard Quota";
              const canResch = ["BOOKED", "CONFIRMED", "WAITING", "MISSED", "RESCHEDULED"].includes(t.status);
              const canCancel = ["BOOKED", "CONFIRMED", "WAITING", "RESCHEDULED"].includes(t.status);
              return `
                <tr>
                  <td class="font-mono font-bold">${escapeHtml(t.tokenNo)}</td>
                  <td class="text-sm">${escapeHtml(t.bookingDate)}<div class="text-xs text-muted">${escapeHtml(t.slotLabel)}</div></td>
                  <td class="text-xs text-muted">${itemsText}</td>
                  <td class="text-sm">${escapeHtml(t.counter)}</td>
                  <td>${getStatusBadge(t.status)}</td>
                  <td>
                    <div class="flex gap-sm">
                      ${canResch ? `<button type="button" class="btn btn-outline btn-sm" data-cust-resch="${t.id}">Reschedule</button>` : ""}
                      ${canCancel ? `<button type="button" class="btn btn-danger btn-sm" data-cust-cancel="${t.id}">Cancel</button>` : ""}
                    </div>
                  </td>
                </tr>
              `;
            })
            .join("");
        }

        // Bind cancel / reschedule handlers
        document.querySelectorAll("[data-cust-cancel]").forEach(btn => {
          btn.addEventListener("click", async () => {
            const id = btn.getAttribute("data-cust-cancel");
            try {
              const res = await apiJson(`/api/customer/tokens/${id}/cancel`, { method: "POST" });
              showToast(res.message || "Token cancelled.");
              refreshDashboard();
            } catch (err) {
              showToast(err.message, "error");
            }
          });
        });

        document.querySelectorAll("[data-cust-resch]").forEach(btn => {
          btn.addEventListener("click", async () => {
            const tk = allTokens.find(x => String(x.id) === btn.getAttribute("data-cust-resch"));
            if (!tk) return;
            reschedulingToken = tk;
            document.getElementById("custReschMeta").textContent = `Token ${tk.tokenNo} — currently ${tk.bookingDate} • ${tk.slotLabel}`;
            const dateEl = document.getElementById("custReschDate");
            dateEl.value = tk.bookingDate;
            dateEl.min = new Date().toISOString().slice(0, 10);
            await loadCustReschSlots(tk.shopCode, dateEl.value);
            openModal("custRescheduleModal");
          });
        });
      } catch (err) {
        if (err.message !== "Unauthorized") showToast(err.message, "error");
      }
    }

    async function loadCustReschSlots(targetShopCode, dateStr) {
      const sel = document.getElementById("custReschSlot");
      try {
        const res = await apiFetch(`/api/slots?shopCode=${encodeURIComponent(targetShopCode)}&date=${encodeURIComponent(dateStr)}`);
        const data = await res.json();
        sel.innerHTML = (data.slots || [])
          .map(s => `<option value="${s.id}" ${s.isFull ? "disabled" : ""}>${escapeHtml(s.label)} (${s.remaining} free${s.isFull ? " — FULL" : ""})</option>`)
          .join("");
      } catch {
        sel.innerHTML = '<option value="">Unable to load slots</option>';
      }
    }

    document.getElementById("markAllReadBtn").addEventListener("click", async () => {
      try {
        await apiJson("/api/customer/notifications/read-all", { method: "POST" });
        showToast("All notifications marked as read.");
        refreshDashboard();
      } catch (err) {
        showToast(err.message, "error");
      }
    });

    document.getElementById("custReschDate").addEventListener("change", e => {
      if (reschedulingToken && e.target.value) {
        loadCustReschSlots(reschedulingToken.shopCode, e.target.value);
      }
    });

    document.getElementById("custRescheduleForm").addEventListener("submit", async e => {
      e.preventDefault();
      if (!reschedulingToken) return;
      try {
        const res = await apiJson(`/api/customer/tokens/${reschedulingToken.id}/reschedule`, {
          method: "POST",
          body: JSON.stringify({
            slotId: Number(document.getElementById("custReschSlot").value),
            bookingDate: document.getElementById("custReschDate").value
          })
        });
        closeModal("custRescheduleModal");
        showToast(res.message || "Token rescheduled.");
        refreshDashboard();
      } catch (err) {
        showToast(err.message, "error");
      }
    });

    await refreshDashboard();
    setInterval(refreshDashboard, 12000);
  }

  // ── TOKEN GENERATION PAGE ───────────────────────────────────────────────
  async function initTokenPage(customer) {
    document.getElementById("tkCustomerName").value = customer.name;
    document.getElementById("tkRationCard").value = customer.rationCard;
    document.getElementById("tkCardType").value = customer.cardType;

    const shopSelect = document.getElementById("tkShopSelect");
    const dateInput = document.getElementById("tkBookingDate");
    const slotGrid = document.getElementById("slotGrid");
    const itemListEl = document.getElementById("tokenItemList");
    const summaryEl = document.getElementById("selectedSummary");

    let selectedShopCode = shopCodeFromName(customer.shop);
    let selectedSlotId = null;
    let inventoryItems = [];
    let isSubmitting = false;
    let hasBlockingToken = false;
    const selectedQtyMap = new Map();
    const generateBtn = document.getElementById("generateTokenBtn") || document.querySelector('#tokenForm button[type="submit"]');
    const defaultBtnLabel = generateBtn ? generateBtn.textContent.trim() : "Generate Digital Queue Token";

    function syncSubmitButton() {
      if (!generateBtn) return;
      if (isSubmitting) {
        generateBtn.disabled = true;
        generateBtn.textContent = "Generating Token...";
      } else if (hasBlockingToken) {
        generateBtn.disabled = true;
        generateBtn.textContent = "Token Already Issued for This Date";
      } else {
        generateBtn.disabled = false;
        generateBtn.textContent = defaultBtnLabel;
      }
    }

    const shopsData = await apiFetch("/api/shops").then(r => r.json());
    const today = shopsData.today || new Date().toISOString().slice(0, 10);
    dateInput.min = today;
    dateInput.value = today;

    shopSelect.innerHTML = (shopsData.shops || [])
      .map(s => `<option value="${escapeHtml(s.code)}" ${s.code === selectedShopCode ? "selected" : ""}>${escapeHtml(s.name)}</option>`)
      .join("");

    async function loadSlotsAndStock() {
      selectedSlotId = null;
      const [slotsData, invData] = await Promise.all([
        apiFetch(`/api/slots?shopCode=${encodeURIComponent(selectedShopCode)}&date=${encodeURIComponent(dateInput.value)}`).then(r => r.json()),
        apiFetch(`/api/inventory?shopCode=${encodeURIComponent(selectedShopCode)}`).then(r => r.json())
      ]);

      const slotsList = slotsData.slots || [];
      slotGrid.innerHTML = slotsList
        .map((s) => {
          const disabled = s.isFull;
          if (!disabled && selectedSlotId === null) selectedSlotId = s.id;
          return `
            <button type="button" class="slot-option ${selectedSlotId === s.id ? "active" : ""}" data-slot-id="${s.id}" ${disabled ? 'disabled style="opacity:0.55;cursor:not-allowed;"' : ""}>
              <div class="slot-time">${escapeHtml(s.label)}</div>
              <div class="slot-load">${s.isFull ? "FULL" : `${s.remaining} of ${s.capacity} seats available`}</div>
            </button>
          `;
        })
        .join("");

      slotGrid.querySelectorAll("[data-slot-id]").forEach(btn => {
        if (btn.disabled) return;
        btn.addEventListener("click", () => {
          slotGrid.querySelectorAll(".slot-option").forEach(c => c.classList.remove("active"));
          btn.classList.add("active");
          selectedSlotId = Number(btn.getAttribute("data-slot-id"));
        });
      });

      inventoryItems = invData.items || [];
      selectedQtyMap.clear();
      itemListEl.innerHTML = inventoryItems
        .map(item => {
          const eligible = isEligible(item.cardEligibility, customer.cardType);
          const out = item.available <= 0;
          const disabled = !eligible || out;
          return `
            <div class="flex-between" style="padding:0.75rem;border:1px solid var(--border);border-radius:var(--radius-sm);opacity:${disabled ? "0.55" : "1"};">
              <div class="flex" style="align-items:center;gap:0.7rem;">
                <input type="checkbox" data-item-check="${item.id}" ${disabled ? "disabled" : ""} style="width:18px;height:18px;accent-color:var(--green-700);" />
                <div>
                  <div class="font-semibold text-sm">${escapeHtml(item.icon)} ${escapeHtml(item.name)}</div>
                  <div class="text-xs text-muted">₹${Number(item.pricePerUnit).toFixed(2)}/${escapeHtml(item.unit)} • Quota ${item.quotaPerFamily} ${escapeHtml(item.unit)} • ${out ? "Out of Stock" : !eligible ? `Not for ${customer.cardType}` : `${item.available} ${item.unit} avail`}</div>
                </div>
              </div>
              <input type="number" data-item-qty="${item.id}" value="${item.quotaPerFamily}" min="1" max="${Math.min(item.quotaPerFamily, Math.max(1, item.available))}" disabled class="form-control" style="width:74px;padding:0.35rem 0.5rem;" />
            </div>
          `;
        })
        .join("");

      function updateSummary() {
        summaryEl.innerHTML = `<strong>${selectedQtyMap.size} item(s)</strong> selected`;
      }

      itemListEl.querySelectorAll("[data-item-check]").forEach(chk => {
        chk.addEventListener("change", () => {
          const id = Number(chk.getAttribute("data-item-check"));
          const qtyInput = itemListEl.querySelector(`[data-item-qty="${id}"]`);
          qtyInput.disabled = !chk.checked;
          if (chk.checked) {
            selectedQtyMap.set(id, Number(qtyInput.value) || 1);
          } else {
            selectedQtyMap.delete(id);
          }
          updateSummary();
        });
      });

      itemListEl.querySelectorAll("[data-item-qty]").forEach(inp => {
        inp.addEventListener("input", () => {
          const id = Number(inp.getAttribute("data-item-qty"));
          if (selectedQtyMap.has(id)) {
            selectedQtyMap.set(id, Math.max(1, Number(inp.value) || 1));
          }
        });
      });
      updateSummary();
    }

    function renderSlipIntoPanel(tokenObj, alertMessage) {
      const wrap = document.getElementById("activeTokenSlipWrap");
      const empty = document.getElementById("noTokenSlipWrap");
      const alertBox = document.getElementById("existingTokenAlert");

      if (tokenObj) {
        wrap.innerHTML = renderSlipHtml(tokenObj, customer, true);
        wrap.classList.remove("hidden");
        empty.classList.add("hidden");
        if (alertBox) {
          alertBox.textContent = alertMessage || getExistingTokenNotice(tokenObj);
          alertBox.classList.remove("hidden");
        }
        hasBlockingToken = true;
        syncSubmitButton();

        const printBtn = document.getElementById("printTokenSlipBtn");
        if (printBtn) printBtn.addEventListener("click", () => window.print());

        wrap.querySelectorAll("[data-cancel-token]").forEach(btn => {
          btn.addEventListener("click", async () => {
            try {
              const res = await apiJson(`/api/customer/tokens/${btn.getAttribute("data-cancel-token")}/cancel`, { method: "POST" });
              showToast(res.message || "Token cancelled.");
              await refreshActiveSlip();
              await loadSlotsAndStock();
            } catch (err) {
              showToast(err.message, "error");
            }
          });
        });
      } else {
        wrap.innerHTML = "";
        empty.classList.remove("hidden");
        if (alertBox) alertBox.classList.add("hidden");
        hasBlockingToken = false;
        syncSubmitButton();
      }
    }

    function getExistingTokenNotice(tok) {
      if (tok.status === "MISSED") {
        return `You already have token ${tok.tokenNo} marked as MISSED for ${tok.shopCode} on ${tok.bookingDate}. Only one token is allowed per customer, shop, and date — reschedule it from your Dashboard instead of generating a new one.`;
      }
      if (tok.status === "COMPLETED") {
        return `You already have a completed token (${tok.tokenNo}) for ${tok.shopCode} on ${tok.bookingDate}. Only one token is allowed per customer, shop, and date.`;
      }
      return `You already have an active token (${tok.tokenNo}, ${tok.status}) shown on the right. Cancel it first if you wish to generate a replacement token.`;
    }

    async function refreshActiveSlip() {
      const tokData = await apiJson("/api/customer/tokens");
      const all = tokData.tokens || [];
      const activeStatuses = ["BOOKED", "CONFIRMED", "WAITING", "SERVING", "RESCHEDULED"];
      // Prefer active token on this date (any shop), otherwise any non-cancelled token for the selected shop + date
      const existing =
        all.find(t => t.bookingDate === dateInput.value && t.shopCode === selectedShopCode && activeStatuses.includes(t.status)) ||
        all.find(t => t.bookingDate === dateInput.value && activeStatuses.includes(t.status)) ||
        all.find(t => t.bookingDate === dateInput.value && t.shopCode === selectedShopCode && t.status !== "CANCELLED") ||
        null;

      renderSlipIntoPanel(existing);
    }

    shopSelect.addEventListener("change", () => {
      selectedShopCode = shopSelect.value;
      loadSlotsAndStock();
      refreshActiveSlip();
    });
    dateInput.addEventListener("change", () => {
      if (dateInput.value) {
        loadSlotsAndStock();
        refreshActiveSlip();
      }
    });

    document.getElementById("tokenForm").addEventListener("submit", async e => {
      e.preventDefault();
      if (isSubmitting) return;
      if (!selectedSlotId) {
        showToast("Please select an available time slot.", "error");
        return;
      }

      isSubmitting = true;
      syncSubmitButton();
      const requestedItems = [...selectedQtyMap.entries()].map(([inventoryId, qty]) => ({ inventoryId, qty }));
      try {
        const res = await apiJson("/api/customer/tokens", {
          method: "POST",
          body: JSON.stringify({
            shopCode: selectedShopCode,
            bookingDate: dateInput.value,
            slotId: selectedSlotId,
            requestedItems
          })
        });
        showToast(res.message || "Token booked successfully!");
        await refreshActiveSlip();
        await loadSlotsAndStock();
      } catch (err) {
        if (err.status === 409 && err.data && err.data.token) {
          showToast(err.data.message || err.message, "info");
          renderSlipIntoPanel(err.data.token, err.data.message || err.message);
        } else {
          showToast(err.message, "error");
        }
      } finally {
        isSubmitting = false;
        syncSubmitButton();
      }
    });

    await loadSlotsAndStock();
    await refreshActiveSlip();
  }

  document.addEventListener("DOMContentLoaded", async () => {
    const verified = await window.RationStore.verifyCustomerSession(true);
    if (!verified) {
      const next = isTokenPage ? "token.html" : "customer-dashboard.html";
      window.location.href = `login.html?next=${encodeURIComponent(next)}`;
      return;
    }
    if (isDashboard) initDashboard(verified);
    if (isTokenPage) initTokenPage(verified);
  });
})();

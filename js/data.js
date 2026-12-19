/* ==========================================================================
   RationShaathi – Sample Data & Client-Side State Store (localStorage)
   Note: Pure frontend simulation. No backend or database is required.
   ========================================================================== */

(function () {
  const STORAGE_KEY = "rationshaathi_state_v1";
  const SESSION_KEY = "rationshaathi_session_v1"; // Used strictly for legacy admin demo session
  const AVG_SERVICE_MINUTES = 6; // Avg minutes per token for wait-time estimate

  // Server-verified profiles held strictly in JS memory (never trusted from localStorage)
  let verifiedCustomer = null;
  let verifyPromise = null;
  let verifiedAdmin = null;
  let adminVerifyPromise = null;

  const SHOP_INFO = {
    id: "FPS-204",
    name: "Green Valley Fair Price Shop #204",
    address: "Ward 12, Shanti Nagar Main Road, Near Community Hall",
    timings: "Mon – Sat: 8:00 AM – 1:00 PM & 3:00 PM – 7:00 PM",
    phone: "+91 98200 11204",
    officer: "Rajesh Verma"
  };

  const SHOPS = [
    "FPS-204 • Green Valley, Ward 12",
    "FPS-118 • Gandhi Chowk, Ward 04",
    "FPS-309 • Lakeview Colony, Ward 19"
  ];

  const TIME_SLOTS = [
    { id: "slot-1", label: "09:00 AM – 10:30 AM", capacity: 15, booked: 12 },
    { id: "slot-2", label: "10:30 AM – 12:00 PM", capacity: 15, booked: 9 },
    { id: "slot-3", label: "03:00 PM – 04:30 PM", capacity: 15, booked: 5 },
    { id: "slot-4", label: "04:30 PM – 06:00 PM", capacity: 15, booked: 3 }
  ];

  function createDefaultState() {
    const today = new Date().toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric"
    });

    return {
      shop: SHOP_INFO,
      lastUpdated: new Date().toISOString(),
      nextTokenSeq: 112,
      stock: [
        {
          id: "rice",
          name: "Basmati / PDS Rice",
          category: "Grains",
          unit: "kg",
          available: 420,
          capacity: 500,
          lowThreshold: 120,
          pricePerUnit: 3,
          quotaPerFamily: 5,
          cardEligibility: "AAY, BPL, PHH",
          icon: "🌾",
          restockedAt: today
        },
        {
          id: "wheat",
          name: "Whole Wheat",
          category: "Grains",
          unit: "kg",
          available: 290,
          capacity: 400,
          lowThreshold: 100,
          pricePerUnit: 2,
          quotaPerFamily: 5,
          cardEligibility: "AAY, BPL, PHH",
          icon: "🌿",
          restockedAt: today
        },
        {
          id: "sugar",
          name: "Refined Sugar",
          category: "Essentials",
          unit: "kg",
          available: 38,
          capacity: 150,
          lowThreshold: 45,
          pricePerUnit: 13.5,
          quotaPerFamily: 1,
          cardEligibility: "AAY, BPL",
          icon: "🍬",
          restockedAt: "Yesterday"
        },
        {
          id: "oil",
          name: "Fortified Mustard Oil",
          category: "Cooking Oil",
          unit: "L",
          available: 112,
          capacity: 180,
          lowThreshold: 40,
          pricePerUnit: 45,
          quotaPerFamily: 2,
          cardEligibility: "AAY, BPL, PHH",
          icon: "🫒",
          restockedAt: today
        },
        {
          id: "dal",
          name: "Toor / Arhar Dal",
          category: "Pulses",
          unit: "kg",
          available: 24,
          capacity: 120,
          lowThreshold: 35,
          pricePerUnit: 28,
          quotaPerFamily: 2,
          cardEligibility: "AAY, BPL, PHH",
          icon: "🫘",
          restockedAt: "2 days ago"
        },
        {
          id: "salt",
          name: "Iodized Salt",
          category: "Essentials",
          unit: "kg",
          available: 185,
          capacity: 200,
          lowThreshold: 40,
          pricePerUnit: 4,
          quotaPerFamily: 1,
          cardEligibility: "All Cards",
          icon: "🧂",
          restockedAt: today
        },
        {
          id: "kerosene",
          name: "PDS Kerosene",
          category: "Fuel",
          unit: "L",
          available: 0,
          capacity: 100,
          lowThreshold: 25,
          pricePerUnit: 32,
          quotaPerFamily: 2,
          cardEligibility: "AAY, BPL",
          icon: "⛽",
          restockedAt: "5 days ago"
        },
        {
          id: "chana",
          name: "Whole Chana (Chickpeas)",
          category: "Pulses",
          unit: "kg",
          available: 96,
          capacity: 140,
          lowThreshold: 30,
          pricePerUnit: 20,
          quotaPerFamily: 2,
          cardEligibility: "AAY, BPL, PHH",
          icon: "🥣",
          restockedAt: today
        }
      ],
      customers: [
        {
          id: "CUST-101",
          name: "Aarav Sharma",
          rationCard: "MH-204-8821",
          cardType: "BPL",
          mobile: "9876543210",
          members: 4,
          shop: SHOPS[0],
          registeredAt: "10 Jan 2026"
        },
        {
          id: "CUST-102",
          name: "Meena Patel",
          rationCard: "MH-204-7742",
          cardType: "AAY",
          mobile: "9876501122",
          members: 5,
          shop: SHOPS[0],
          registeredAt: "14 Feb 2026"
        },
        {
          id: "CUST-103",
          name: "Suresh Nair",
          rationCard: "MH-204-6619",
          cardType: "PHH",
          mobile: "9820199887",
          members: 3,
          shop: SHOPS[0],
          registeredAt: "02 Mar 2026"
        },
        {
          id: "CUST-104",
          name: "Kavita Deshmukh",
          rationCard: "MH-204-5503",
          cardType: "BPL",
          mobile: "9811223344",
          members: 6,
          shop: SHOPS[0],
          registeredAt: "18 Apr 2026"
        },
        {
          id: "CUST-105",
          name: "Imran Siddiqui",
          rationCard: "MH-204-4418",
          cardType: "PHH",
          mobile: "9833445566",
          members: 4,
          shop: SHOPS[0],
          registeredAt: "25 May 2026"
        },
        {
          id: "CUST-106",
          name: "Sunita Yadav",
          rationCard: "MH-204-3320",
          cardType: "AAY",
          mobile: "9845566778",
          members: 5,
          shop: SHOPS[0],
          registeredAt: "09 Jun 2026"
        },
        {
          id: "CUST-107",
          name: "Ramesh Kulkarni",
          rationCard: "MH-204-2285",
          cardType: "APL",
          mobile: "9890112233",
          members: 2,
          shop: SHOPS[0],
          registeredAt: "19 Jul 2026"
        }
      ],
      tokens: [
        {
          tokenNo: "RS-101",
          customerId: "CUST-102",
          customerName: "Meena Patel",
          rationCard: "MH-204-7742",
          cardType: "AAY",
          slot: "09:00 AM – 10:30 AM",
          items: [
            { id: "rice", name: "Basmati / PDS Rice", qty: 5, unit: "kg" },
            { id: "wheat", name: "Whole Wheat", qty: 5, unit: "kg" }
          ],
          status: "completed",
          counter: "Counter 1",
          issuedAt: "08:42 AM",
          completedAt: "09:12 AM"
        },
        {
          tokenNo: "RS-102",
          customerId: "CUST-103",
          customerName: "Suresh Nair",
          rationCard: "MH-204-6619",
          cardType: "PHH",
          slot: "09:00 AM – 10:30 AM",
          items: [
            { id: "rice", name: "Basmati / PDS Rice", qty: 4, unit: "kg" },
            { id: "oil", name: "Fortified Mustard Oil", qty: 1, unit: "L" }
          ],
          status: "completed",
          counter: "Counter 2",
          issuedAt: "08:50 AM",
          completedAt: "09:20 AM"
        },
        {
          tokenNo: "RS-103",
          customerId: "CUST-106",
          customerName: "Sunita Yadav",
          rationCard: "MH-204-3320",
          cardType: "AAY",
          slot: "09:00 AM – 10:30 AM",
          items: [
            { id: "wheat", name: "Whole Wheat", qty: 5, unit: "kg" },
            { id: "sugar", name: "Refined Sugar", qty: 1, unit: "kg" }
          ],
          status: "completed",
          counter: "Counter 1",
          issuedAt: "09:01 AM",
          completedAt: "09:28 AM"
        },
        {
          tokenNo: "RS-104",
          customerId: "CUST-104",
          customerName: "Kavita Deshmukh",
          rationCard: "MH-204-5503",
          cardType: "BPL",
          slot: "09:00 AM – 10:30 AM",
          items: [
            { id: "rice", name: "Basmati / PDS Rice", qty: 5, unit: "kg" },
            { id: "dal", name: "Toor / Arhar Dal", qty: 2, unit: "kg" },
            { id: "salt", name: "Iodized Salt", qty: 1, unit: "kg" }
          ],
          status: "serving",
          counter: "Counter 1",
          issuedAt: "09:10 AM",
          completedAt: null
        },
        {
          tokenNo: "RS-105",
          customerId: "CUST-105",
          customerName: "Imran Siddiqui",
          rationCard: "MH-204-4418",
          cardType: "PHH",
          slot: "10:30 AM – 12:00 PM",
          items: [
            { id: "wheat", name: "Whole Wheat", qty: 4, unit: "kg" },
            { id: "oil", name: "Fortified Mustard Oil", qty: 2, unit: "L" }
          ],
          status: "waiting",
          counter: "Counter 2",
          issuedAt: "09:18 AM",
          completedAt: null
        },
        {
          tokenNo: "RS-106",
          customerId: "WALK-01",
          customerName: "Priya Joshi",
          rationCard: "MH-204-9104",
          cardType: "BPL",
          slot: "10:30 AM – 12:00 PM",
          items: [
            { id: "rice", name: "Basmati / PDS Rice", qty: 5, unit: "kg" },
            { id: "sugar", name: "Refined Sugar", qty: 1, unit: "kg" }
          ],
          status: "waiting",
          counter: "Counter 1",
          issuedAt: "09:24 AM",
          completedAt: null
        },
        {
          tokenNo: "RS-107",
          customerId: "CUST-101",
          customerName: "Aarav Sharma",
          rationCard: "MH-204-8821",
          cardType: "BPL",
          slot: "10:30 AM – 12:00 PM",
          items: [
            { id: "rice", name: "Basmati / PDS Rice", qty: 5, unit: "kg" },
            { id: "wheat", name: "Whole Wheat", qty: 5, unit: "kg" },
            { id: "oil", name: "Fortified Mustard Oil", qty: 2, unit: "L" },
            { id: "salt", name: "Iodized Salt", qty: 1, unit: "kg" }
          ],
          status: "waiting",
          counter: "Counter 1",
          issuedAt: "09:31 AM",
          completedAt: null
        },
        {
          tokenNo: "RS-108",
          customerId: "CUST-107",
          customerName: "Ramesh Kulkarni",
          rationCard: "MH-204-2285",
          cardType: "APL",
          slot: "10:30 AM – 12:00 PM",
          items: [
            { id: "wheat", name: "Whole Wheat", qty: 3, unit: "kg" },
            { id: "chana", name: "Whole Chana (Chickpeas)", qty: 1, unit: "kg" }
          ],
          status: "waiting",
          counter: "Counter 2",
          issuedAt: "09:38 AM",
          completedAt: null
        },
        {
          tokenNo: "RS-109",
          customerId: "WALK-02",
          customerName: "Deepa Verma",
          rationCard: "MH-204-6432",
          cardType: "BPL",
          slot: "03:00 PM – 04:30 PM",
          items: [
            { id: "rice", name: "Basmati / PDS Rice", qty: 5, unit: "kg" },
            { id: "dal", name: "Toor / Arhar Dal", qty: 1, unit: "kg" }
          ],
          status: "waiting",
          counter: "Counter 1",
          issuedAt: "09:45 AM",
          completedAt: null
        },
        {
          tokenNo: "RS-110",
          customerId: "WALK-03",
          customerName: "Vikram Rao",
          rationCard: "MH-204-7150",
          cardType: "PHH",
          slot: "03:00 PM – 04:30 PM",
          items: [
            { id: "wheat", name: "Whole Wheat", qty: 5, unit: "kg" },
            { id: "oil", name: "Fortified Mustard Oil", qty: 1, unit: "L" }
          ],
          status: "skipped",
          counter: "Counter 2",
          issuedAt: "08:55 AM",
          completedAt: null
        },
        {
          tokenNo: "RS-111",
          customerId: "WALK-04",
          customerName: "Lakshmi Iyer",
          rationCard: "MH-204-5092",
          cardType: "AAY",
          slot: "04:30 PM – 06:00 PM",
          items: [
            { id: "rice", name: "Basmati / PDS Rice", qty: 5, unit: "kg" },
            { id: "sugar", name: "Refined Sugar", qty: 1, unit: "kg" }
          ],
          status: "waiting",
          counter: "Counter 1",
          issuedAt: "09:52 AM",
          completedAt: null
        }
      ],
      counters: [
        { id: "Counter 1", officer: "Rajesh Verma", status: "Active", specialty: "AAY / BPL Priority" },
        { id: "Counter 2", officer: "Anita Kulkarni", status: "Active", specialty: "PHH / APL General" }
      ]
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        const seeded = createDefaultState();
        localStorage.setItem(STORAGE_KEY, JSON.stringify(seeded));
        return seeded;
      }
      return JSON.parse(raw);
    } catch (err) {
      const fallback = createDefaultState();
      return fallback;
    }
  }

  function saveState(state) {
    state.lastUpdated = new Date().toISOString();
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (err) {
      console.warn("Could not save to localStorage:", err);
    }
    return state;
  }

  function resetState() {
    const seeded = createDefaultState();
    saveState(seeded);
    return seeded;
  }

  function getAdminSession() {
    if (verifiedAdmin) {
      return {
        role: "admin",
        id: verifiedAdmin.id,
        adminId: verifiedAdmin.adminId,
        name: verifiedAdmin.name,
        shop: verifiedAdmin.shop
      };
    }
    return null;
  }

  function clearLegacyCustomerSession() {
    try {
      localStorage.removeItem(SESSION_KEY);
    } catch (err) {
      // ignore storage errors
    }
  }

  function setVerifiedAdmin(apiAdmin) {
    verifiedAdmin = apiAdmin || null;
    clearLegacyCustomerSession();
    return verifiedAdmin;
  }

  function clearAdminSession() {
    verifiedAdmin = null;
    adminVerifyPromise = null;
    clearLegacyCustomerSession();
  }

  async function verifyAdminSession(force = false) {
    if (!force && adminVerifyPromise) return adminVerifyPromise;
    adminVerifyPromise = (async () => {
      try {
        const res = await fetch("/api/admin/me", {
          method: "GET",
          credentials: "same-origin",
          headers: {
            "X-Requested-With": "RationShaathi"
          }
        });
        if (!res.ok) {
          clearAdminSession();
          return null;
        }
        const data = await res.json().catch(() => null);
        if (data && data.admin) {
          return setVerifiedAdmin(data.admin);
        }
        clearAdminSession();
        return null;
      } catch (err) {
        verifiedAdmin = null;
        return null;
      } finally {
        adminVerifyPromise = null;
      }
    })();
    return adminVerifyPromise;
  }

  function getSession() {
    const adminSession = getAdminSession();
    if (adminSession) return adminSession;
    if (verifiedCustomer) {
      return {
        role: "customer",
        userId: verifiedCustomer.id,
        name: verifiedCustomer.name,
        rationCard: verifiedCustomer.rationCard
      };
    }
    return null;
  }

  function setSession(session) {
    if (!session) {
      verifiedCustomer = null;
      verifyPromise = null;
      verifiedAdmin = null;
      adminVerifyPromise = null;
    }
    // Auth is verified solely via HttpOnly server cookies — never stored in localStorage.
    clearLegacyCustomerSession();
  }

  function setVerifiedCustomer(apiCustomer) {
    if (!apiCustomer) {
      verifiedCustomer = null;
      return null;
    }
    const cached = cacheCustomerProfile(apiCustomer);
    verifiedCustomer = {
      ...cached,
      serverId: apiCustomer.id
    };
    clearLegacyCustomerSession();
    return verifiedCustomer;
  }

  function getVerifiedCustomer() {
    return verifiedCustomer;
  }

  function clearCustomerSession() {
    verifiedCustomer = null;
    verifyPromise = null;
    clearLegacyCustomerSession();
  }

  async function verifyCustomerSession(force = false) {
    if (!force && verifyPromise) return verifyPromise;
    verifyPromise = (async () => {
      try {
        const res = await fetch("/api/me", {
          method: "GET",
          credentials: "same-origin",
          headers: {
            "X-Requested-With": "RationShaathi"
          }
        });
        if (!res.ok) {
          clearCustomerSession();
          return null;
        }
        const data = await res.json().catch(() => null);
        if (data && data.customer) {
          return setVerifiedCustomer(data.customer);
        }
        clearCustomerSession();
        return null;
      } catch (err) {
        verifiedCustomer = null;
        return null;
      } finally {
        verifyPromise = null;
      }
    })();
    return verifyPromise;
  }

  function getStockStatus(item) {
    if (item.available <= 0) return { key: "out", label: "Out of Stock", badge: "badge-red" };
    if (item.available <= item.lowThreshold) return { key: "low", label: "Low Stock", badge: "badge-amber" };
    return { key: "in", label: "In Stock", badge: "badge-green" };
  }

  function getQueueMetrics(state) {
    const serving = state.tokens.filter(t => t.status === "serving");
    const waiting = state.tokens.filter(t => t.status === "waiting");
    const completed = state.tokens.filter(t => t.status === "completed");
    const skipped = state.tokens.filter(t => t.status === "skipped");
    return {
      totalTokens: state.tokens.length,
      serving,
      waiting,
      completed,
      skipped,
      pendingCount: waiting.length + serving.length,
      avgWaitMinutes: AVG_SERVICE_MINUTES
    };
  }

  function getTokenPosition(state, tokenNo) {
    const token = state.tokens.find(t => t.tokenNo === tokenNo);
    if (!token) return { position: null, waitMinutes: 0, status: "none" };
    if (token.status === "serving") return { position: 0, waitMinutes: 0, status: "serving" };
    if (token.status === "completed") return { position: null, waitMinutes: 0, status: "completed" };
    if (token.status === "skipped") return { position: null, waitMinutes: 0, status: "skipped" };

    const waitingList = state.tokens.filter(t => t.status === "waiting");
    const index = waitingList.findIndex(t => t.tokenNo === tokenNo);
    const activeCounters = Math.max(1, state.counters.filter(c => c.status === "Active").length);
    const position = index + 1;
    const waitMinutes = Math.max(3, Math.ceil((position / activeCounters) * AVG_SERVICE_MINUTES));
    return { position, waitMinutes, status: "waiting" };
  }

  function formatCurrentTime() {
    return new Date().toLocaleTimeString("en-IN", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: true
    }).toUpperCase();
  }

  function getCustomerActiveToken(state, customer) {
    if (!customer) return null;
    return (
      state.tokens.find(
        t =>
          (t.customerId === customer.id || t.rationCard === customer.rationCard) &&
          (t.status === "serving" || t.status === "waiting")
      ) || null
    );
  }

  function generateToken({ customer, slot, items, counter }) {
    const state = loadState();
    const seq = state.nextTokenSeq || (state.tokens.length + 101);
    const tokenNo = "RS-" + seq;
    state.nextTokenSeq = seq + 1;

    const assignedCounter =
      counter || (customer.cardType === "AAY" || customer.cardType === "BPL" ? "Counter 1" : "Counter 2");

    const newToken = {
      tokenNo,
      customerId: customer.id || "WALK-" + seq,
      customerName: customer.name,
      rationCard: customer.rationCard,
      cardType: customer.cardType || "PHH",
      slot: slot || TIME_SLOTS[1].label,
      items: items && items.length ? items : [{ id: "rice", name: "Basmati / PDS Rice", qty: 5, unit: "kg" }],
      status: "waiting",
      counter: assignedCounter,
      issuedAt: formatCurrentTime(),
      completedAt: null
    };

    state.tokens.push(newToken);
    saveState(state);
    return newToken;
  }

  function cancelToken(tokenNo) {
    const state = loadState();
    const idx = state.tokens.findIndex(t => t.tokenNo === tokenNo);
    if (idx === -1) return false;
    state.tokens.splice(idx, 1);
    saveState(state);
    return true;
  }

  function cacheCustomerProfile(apiCustomer) {
    const state = loadState();
    // Strip any password fields defensively from existing cached records
    state.customers.forEach(c => {
      if ("password" in c) delete c.password;
      if ("passwordHash" in c) delete c.passwordHash;
    });

    const rationCard = String(apiCustomer.rationCard || "").toUpperCase();
    const mobile = String(apiCustomer.phone || apiCustomer.mobile || "");
    const existing = state.customers.find(
      c => c.rationCard.toUpperCase() === rationCard || (apiCustomer.id != null && c.id === `PG-${apiCustomer.id}`)
    );

    const registeredAt = apiCustomer.createdAt
      ? new Date(apiCustomer.createdAt).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })
      : new Date().toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });

    if (existing) {
      existing.name = apiCustomer.name;
      existing.rationCard = rationCard;
      existing.cardType = apiCustomer.cardType;
      existing.mobile = mobile;
      existing.members = Number(apiCustomer.members) || 1;
      existing.shop = apiCustomer.shop || SHOPS[0];
      saveState(state);
      return existing;
    }

    const profile = {
      id: apiCustomer.id != null ? `PG-${apiCustomer.id}` : "CUST-" + (101 + state.customers.length),
      name: apiCustomer.name,
      rationCard,
      cardType: apiCustomer.cardType,
      mobile,
      members: Number(apiCustomer.members) || 1,
      shop: apiCustomer.shop || SHOPS[0],
      registeredAt
    };
    state.customers.push(profile);
    saveState(state);
    return profile;
  }

  function registerCustomer(data) {
    const state = loadState();
    const existing = state.customers.find(
      c => c.rationCard.toLowerCase() === data.rationCard.toLowerCase() || c.mobile === data.mobile
    );
    if (existing) {
      return { ok: false, error: "An account with this Ration Card number or mobile already exists." };
    }
    const id = "CUST-" + (101 + state.customers.length);
    const customer = {
      id,
      name: data.name,
      rationCard: data.rationCard.toUpperCase(),
      cardType: data.cardType,
      mobile: data.mobile,
      members: Number(data.members) || 1,
      shop: data.shop || SHOPS[0],
      registeredAt: new Date().toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })
    };
    state.customers.push(customer);
    saveState(state);
    return { ok: true, customer };
  }

  function loginCustomer() {
    return { ok: false, error: "Customer login is handled by the backend server (/api/login)." };
  }

  function loginAdmin() {
    return { ok: false, error: "Admin login is handled securely by the backend server (/api/admin/login)." };
  }

  function logout() {
    verifiedCustomer = null;
    verifyPromise = null;
    verifiedAdmin = null;
    adminVerifyPromise = null;
    setSession(null);
  }

  function getActiveCustomer() {
    if (verifiedCustomer) return verifiedCustomer;
    return null;
  }

  function serveNextToken() {
    const state = loadState();
    // Complete currently serving token first
    const currentlyServing = state.tokens.find(t => t.status === "serving");
    if (currentlyServing) {
      currentlyServing.status = "completed";
      currentlyServing.completedAt = formatCurrentTime();
    }
    const nextWaiting = state.tokens.find(t => t.status === "waiting");
    if (nextWaiting) {
      nextWaiting.status = "serving";
      saveState(state);
      return { ok: true, served: nextWaiting, completed: currentlyServing || null };
    }
    saveState(state);
    return { ok: false, message: "No waiting tokens left in queue.", completed: currentlyServing || null };
  }

  function setTokenStatus(tokenNo, status) {
    const state = loadState();
    const token = state.tokens.find(t => t.tokenNo === tokenNo);
    if (!token) return false;
    if (status === "serving") {
      state.tokens.forEach(t => {
        if (t.status === "serving" && t.counter === token.counter) {
          t.status = "completed";
          t.completedAt = formatCurrentTime();
        }
      });
    }
    token.status = status;
    if (status === "completed") token.completedAt = formatCurrentTime();
    saveState(state);
    return true;
  }

  function updateStockQuantity(itemId, newAvailable, newCapacity) {
    const state = loadState();
    const item = state.stock.find(s => s.id === itemId);
    if (!item) return null;
    if (typeof newCapacity === "number" && newCapacity > 0) {
      item.capacity = Math.round(newCapacity);
    }
    item.available = Math.max(0, Math.min(item.capacity, Math.round(newAvailable)));
    item.restockedAt = "Just now";
    saveState(state);
    return item;
  }

  function restockAllItems() {
    const state = loadState();
    state.stock.forEach(item => {
      item.available = item.capacity;
      item.restockedAt = "Just now";
    });
    saveState(state);
    return state.stock;
  }

  // Expose globally
  window.RationStore = {
    SHOP_INFO,
    SHOPS,
    TIME_SLOTS,
    AVG_SERVICE_MINUTES,
    loadState,
    saveState,
    resetState,
    getSession,
    getAdminSession,
    setVerifiedAdmin,
    clearAdminSession,
    verifyAdminSession,
    setSession,
    setVerifiedCustomer,
    getVerifiedCustomer,
    clearCustomerSession,
    verifyCustomerSession,
    getActiveCustomer,
    getCustomerActiveToken,
    getStockStatus,
    getQueueMetrics,
    getTokenPosition,
    formatCurrentTime,
    generateToken,
    cancelToken,
    cacheCustomerProfile,
    registerCustomer,
    loginCustomer,
    loginAdmin,
    logout,
    serveNextToken,
    setTokenStatus,
    updateStockQuantity,
    restockAllItems
  };
})();

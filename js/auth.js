/* ==========================================================================
   RationShaathi – Authentication Handlers (Register, Customer Login, Admin Login)
   ========================================================================== */

(function () {
  const { showToast } = window.RationUI;

  function setError(input, msg) {
    if (!input) return;
    input.classList.toggle("is-invalid", Boolean(msg));
    let errEl = input.parentElement.querySelector(".form-error");
    if (!errEl && input.parentElement.parentElement) {
      errEl = input.parentElement.parentElement.querySelector(".form-error");
    }
    if (errEl) errEl.textContent = msg || "";
  }

  // 1. Customer Registration (register.html)
  const registerForm = document.getElementById("registerForm");
  if (registerForm) {
    const shopSelect = document.getElementById("regShop");
    if (shopSelect) {
      shopSelect.innerHTML = window.RationStore.SHOPS.map(
        s => `<option value="${window.RationUI.escapeHtml(s)}">${window.RationUI.escapeHtml(s)}</option>`
      ).join("");
    }

    registerForm.addEventListener("submit", async e => {
      e.preventDefault();
      const name = document.getElementById("regName");
      const card = document.getElementById("regCard");
      const cardType = document.getElementById("regCardType");
      const mobile = document.getElementById("regMobile");
      const members = document.getElementById("regMembers");
      const shop = document.getElementById("regShop");
      const password = document.getElementById("regPassword");
      const confirm = document.getElementById("regConfirm");
      const alertBox = document.getElementById("registerAlert");

      let valid = true;
      [name, card, mobile, password, confirm].forEach(el => setError(el, ""));
      if (alertBox) alertBox.classList.add("hidden");

      if (name.value.trim().length < 3) {
        setError(name, "Please enter your full name (min 3 characters).");
        valid = false;
      }
      if (card.value.trim().length < 6) {
        setError(card, "Enter a valid Ration Card number (e.g., MH-204-9988).");
        valid = false;
      }
      if (!/^\d{10}$/.test(mobile.value.trim())) {
        setError(mobile, "Enter a valid 10-digit mobile number.");
        valid = false;
      }
      const allowedCardTypes = ["BPL", "AAY", "PHH", "APL"];
      if (!allowedCardTypes.includes(cardType.value)) {
        setError(cardType, "Please select a valid card category.");
        valid = false;
      }
      const membersNum = Number(members.value);
      if (!Number.isInteger(membersNum) || membersNum < 1 || membersNum > 15) {
        setError(members, "Family members must be between 1 and 15.");
        valid = false;
      }
      if (!shop.value) {
        setError(shop, "Please select your assigned Fair Price Shop.");
        valid = false;
      }
      if (password.value.length < 6) {
        setError(password, "Password must be at least 6 characters.");
        valid = false;
      }
      if (confirm.value !== password.value) {
        setError(confirm, "Passwords do not match.");
        valid = false;
      }

      if (!valid) return;

      // Send all registration fields to PostgreSQL backend API (sets HttpOnly session cookie)
      let serverCustomer = null;
      try {
        const response = await window.RationUI.apiFetch("/api/register", {
          method: "POST",
          body: JSON.stringify({
            name: name.value.trim(),
            rationCard: card.value.trim().toUpperCase(),
            cardType: cardType.value,
            phone: mobile.value.trim(),
            members: membersNum,
            shop: shop.value,
            password: password.value,
            confirmPassword: confirm.value
          })
        });

        const apiData = await response.json().catch(() => ({}));

        if (!response.ok) {
          const msg = apiData.error || "Registration failed on server. Please try again.";
          if (alertBox) {
            alertBox.textContent = msg;
            alertBox.classList.remove("hidden");
          }
          showToast(msg, "error");
          return;
        }

        serverCustomer = apiData.customer;
      } catch (err) {
        const msg = "Could not reach the backend server. Please try again.";
        if (alertBox) {
          alertBox.textContent = msg;
          alertBox.classList.remove("hidden");
        }
        showToast(msg, "error");
        return;
      }

      // Store verified customer in JS memory only (auth lives in HttpOnly server cookie)
      window.RationStore.setVerifiedCustomer(serverCustomer);

      showToast("Registration successful! Welcome to RationShaathi.");
      setTimeout(() => {
        window.location.href = "customer-dashboard.html";
      }, 750);
    });
  }

  // Allowlisted redirect targets after customer login
  function getSafeNextUrl() {
    const allowed = new Set(["customer-dashboard.html", "token.html"]);
    const next = new URLSearchParams(window.location.search).get("next");
    return next && allowed.has(next) ? next : "customer-dashboard.html";
  }

  // 2. Customer Login (login.html)
  const loginForm = document.getElementById("loginForm");
  if (loginForm) {
    const fillBtn = document.getElementById("fillDemoCustomer");
    if (fillBtn) {
      fillBtn.addEventListener("click", () => {
        document.getElementById("loginId").value = "MH-204-8821";
        document.getElementById("loginPassword").value = "password123";
        showToast("Demo customer credentials filled.");
      });
    }

    loginForm.addEventListener("submit", async e => {
      e.preventDefault();
      const idInput = document.getElementById("loginId");
      const passInput = document.getElementById("loginPassword");
      const rememberCheckbox = loginForm.querySelector('input[type="checkbox"]');
      const alertBox = document.getElementById("loginAlert");

      setError(idInput, "");
      setError(passInput, "");
      if (alertBox) alertBox.classList.add("hidden");

      if (!idInput.value.trim()) {
        setError(idInput, "Enter your Ration Card number or mobile number.");
        return;
      }
      if (!passInput.value) {
        setError(passInput, "Enter your password.");
        return;
      }

      let serverCustomer = null;
      try {
        const response = await window.RationUI.apiFetch("/api/login", {
          method: "POST",
          body: JSON.stringify({
            identifier: idInput.value.trim(),
            password: passInput.value,
            rememberMe: Boolean(rememberCheckbox && rememberCheckbox.checked)
          })
        });

        const apiData = await response.json().catch(() => ({}));

        if (!response.ok) {
          const msg = apiData.error || "Invalid credentials. Please try again.";
          if (alertBox) {
            alertBox.textContent = msg;
            alertBox.classList.remove("hidden");
          }
          showToast(msg, "error");
          return;
        }

        serverCustomer = apiData.customer;
      } catch (err) {
        const msg = "Could not reach the backend server. Please try again.";
        if (alertBox) {
          alertBox.textContent = msg;
          alertBox.classList.remove("hidden");
        }
        showToast(msg, "error");
        return;
      }

      // Store verified customer in JS memory only (auth lives in HttpOnly server cookie)
      const cached = window.RationStore.setVerifiedCustomer(serverCustomer);

      showToast(`Welcome back, ${cached.name}!`);
      const targetUrl = getSafeNextUrl();
      setTimeout(() => {
        window.location.href = targetUrl;
      }, 650);
    });
  }

  // 3. Admin Login & One-Time Initial Setup (admin-login.html)
  const adminLoginForm = document.getElementById("adminLoginForm");
  const adminSetupSection = document.getElementById("adminSetupSection");
  const adminSetupForm = document.getElementById("adminSetupForm");

  if (adminLoginForm) {
    // Populate shop select in setup form if present
    const setupShopSelect = document.getElementById("setupAdminShop");
    if (setupShopSelect && window.RationStore?.SHOPS) {
      setupShopSelect.innerHTML = window.RationStore.SHOPS.map(
        s => `<option value="${window.RationUI.escapeHtml(s)}">${window.RationUI.escapeHtml(s)}</option>`
      ).join("");
    }

    // Check whether initial one-time admin setup is required
    (async () => {
      try {
        const res = await window.RationUI.apiFetch("/api/admin/status");
        const data = await res.json().catch(() => ({}));
        if (data && data.setupRequired && adminSetupSection) {
          adminSetupSection.classList.remove("hidden");
          adminLoginForm.classList.add("hidden");
        } else if (adminSetupSection) {
          adminSetupSection.classList.add("hidden");
          adminLoginForm.classList.remove("hidden");
        }
      } catch (err) {
        // Ignore silently; login form remains usable
      }
    })();

    adminLoginForm.addEventListener("submit", async e => {
      e.preventDefault();
      const idInput = document.getElementById("adminId");
      const passInput = document.getElementById("adminPassword");
      const alertBox = document.getElementById("adminLoginAlert");

      setError(idInput, "");
      setError(passInput, "");
      if (alertBox) alertBox.classList.add("hidden");

      if (!idInput.value.trim() || !passInput.value) {
        if (!idInput.value.trim()) setError(idInput, "Admin ID is required.");
        if (!passInput.value) setError(passInput, "Password is required.");
        return;
      }

      try {
        const response = await window.RationUI.apiFetch("/api/admin/login", {
          method: "POST",
          body: JSON.stringify({
            adminId: idInput.value.trim().toUpperCase(),
            password: passInput.value
          })
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          const msg = data.error || "Invalid Admin ID or password.";
          if (alertBox) {
            alertBox.textContent = msg;
            alertBox.classList.remove("hidden");
          }
          showToast(msg, "error");
          return;
        }
        window.RationStore.setVerifiedAdmin(data.admin);
        showToast("Admin authenticated. Opening control panel...");
        setTimeout(() => {
          window.location.href = "admin-dashboard.html";
        }, 450);
      } catch (err) {
        const msg = "Could not reach the backend server. Please try again.";
        if (alertBox) {
          alertBox.textContent = msg;
          alertBox.classList.remove("hidden");
        }
        showToast(msg, "error");
      }
    });

    if (adminSetupForm) {
      adminSetupForm.addEventListener("submit", async e => {
        e.preventDefault();
        const idInput = document.getElementById("setupAdminId");
        const nameInput = document.getElementById("setupAdminName");
        const shopInput = document.getElementById("setupAdminShop");
        const passInput = document.getElementById("setupAdminPassword");
        const confirmInput = document.getElementById("setupAdminConfirm");
        const alertBox = document.getElementById("adminLoginAlert");
        if (alertBox) alertBox.classList.add("hidden");

        if (!idInput.value.trim() || idInput.value.trim().length < 3) {
          showToast("Admin ID must be at least 3 characters.", "error");
          return;
        }
        if (passInput.value.length < 8) {
          showToast("Admin password must be at least 8 characters.", "error");
          return;
        }
        if (passInput.value !== confirmInput.value) {
          showToast("Admin passwords do not match.", "error");
          return;
        }

        try {
          const response = await window.RationUI.apiFetch("/api/admin/setup", {
            method: "POST",
            body: JSON.stringify({
              adminId: idInput.value.trim().toUpperCase(),
              name: nameInput.value.trim(),
              shop: shopInput.value,
              password: passInput.value,
              confirmPassword: confirmInput.value
            })
          });
          const data = await response.json().catch(() => ({}));
          if (!response.ok) {
            const msg = data.error || "Unable to complete initial setup.";
            if (alertBox) {
              alertBox.textContent = msg;
              alertBox.classList.remove("hidden");
            }
            showToast(msg, "error");
            return;
          }
          window.RationStore.setVerifiedAdmin(data.admin);
          showToast("Initial admin account created! Opening dashboard...");
          setTimeout(() => {
            window.location.href = "admin-dashboard.html";
          }, 500);
        } catch (err) {
          showToast("Could not reach the backend server.", "error");
        }
      });
    }
  }
})();

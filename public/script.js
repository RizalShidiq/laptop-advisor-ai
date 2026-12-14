document.addEventListener("DOMContentLoaded", () => {
  const HISTORY_STORAGE_KEY = "laptop_advisor_history_v1";
  const MAX_HISTORY_ITEMS = 8;
  const MAX_BRAND_SELECTIONS = 3;

  // State Management
  const state = {
    userChoices: {
      budget_min: 3000000,
      budget_max: 20000000,
      primary_use: null,
      priorities: [],
      recommendation_count: 3,
      preferred_os: "Semua OS",
      preferred_brands: [],
    },
  };

  let comparisonChartInstance = null;
  let currentRecommendations = [];
  let currentMeta = null;
  let currentChartType = "radar"; // 'radar' or 'bar'
  let isLoading = false;

  // DOM Elements
  const budgetMinInput = document.getElementById("budget_min");
  const budgetMaxInput = document.getElementById("budget_max");
  const recommendationCountInput = document.getElementById("recommendation_count");
  const recCountBtns = document.querySelectorAll(".rec-count-btn");
  const osOptionBtns = document.querySelectorAll(".os-option-btn");
  const brandChips = document.querySelectorAll(".brand-chip");
  const getRecommendationsBtn = document.getElementById("get-recommendations-btn");
  const getRecommendationsIcon = document.getElementById("get-recommendations-icon");
  const getRecommendationsLabel = document.getElementById("get-recommendations-label");
  const resetBtn = document.getElementById("reset-btn");

  const formError = document.getElementById("form-error");
  const formErrorText = document.getElementById("form-error-text");

  const emptyState = document.getElementById("empty-state");
  const loadingSection = document.getElementById("loading-section");
  const errorState = document.getElementById("error-state");
  const errorMessageEl = document.getElementById("error-message");
  const retryBtn = document.getElementById("retry-btn");
  const resultsSection = document.getElementById("results-section");
  const resultsSummary = document.getElementById("results-summary");
  const groundingBadge = document.getElementById("grounding-badge");
  const groundingSourcesSection = document.getElementById("grounding-sources-section");
  const groundingSourcesList = document.getElementById("grounding-sources-list");
  const recommendationsList = document.getElementById("recommendations-list");
  const noResultsDiv = document.getElementById("no-results");
  const chartSection = document.getElementById("chart-section");

  // Theme Toggle Elements
  const themeToggleBtn = document.getElementById("theme-toggle");
  const themeToggleLightIcon = document.getElementById("theme-toggle-light-icon");
  const themeToggleDarkIcon = document.getElementById("theme-toggle-dark-icon");
  const themeToggleText = document.getElementById("theme-toggle-text");

  // History Drawer Elements
  const historyToggleBtn = document.getElementById("history-toggle-btn");
  const historyCountBadge = document.getElementById("history-count-badge");
  const historyBackdrop = document.getElementById("history-backdrop");
  const historyDrawer = document.getElementById("history-drawer");
  const historyCloseBtn = document.getElementById("history-close-btn");
  const clearHistoryBtn = document.getElementById("clear-history-btn");
  const historyEmpty = document.getElementById("history-empty");
  const historyList = document.getElementById("history-list");

  // Chart Switcher Elements
  const chartRadarBtn = document.getElementById("chart-radar-btn");
  const chartBarBtn = document.getElementById("chart-bar-btn");

  // ----- SECURITY & SANITIZATION HELPERS -----
  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  const ALLOWED_TOKOPEDIA_HOSTS = ["tokopedia.com", "www.tokopedia.com"];
  const ALLOWED_LAZADA_HOSTS = ["lazada.co.id", "www.lazada.co.id"];

  function sanitizeHttpUrl(url, fallbackUrl, allowedHosts = null) {
    if (typeof url === "string" && url.trim() !== "") {
      try {
        const parsed = new URL(url.trim());
        const isAllowedProtocol = Array.isArray(allowedHosts)
          ? parsed.protocol === "https:"
          : parsed.protocol === "https:" || parsed.protocol === "http:";
        const host = parsed.hostname.toLowerCase();
        const isAllowedHost = !Array.isArray(allowedHosts) || allowedHosts.includes(host);
        if (isAllowedProtocol && isAllowedHost) {
          return parsed.href;
        }
      } catch {
        // Fallback ke URL aman jika parsing gagal
      }
    }
    return fallbackUrl;
  }

  // ----- UI FEEDBACK HELPERS -----
  function showFormError(message) {
    if (!formError || !formErrorText) return;
    formErrorText.textContent = message;
    formError.classList.remove("hidden");
  }

  function clearFormError() {
    if (!formError || !formErrorText) return;
    formErrorText.textContent = "";
    formError.classList.add("hidden");
  }

  function setLoadingState(loading) {
    isLoading = loading;
    if (getRecommendationsBtn) {
      getRecommendationsBtn.disabled = loading;
    }
    if (resetBtn) {
      resetBtn.disabled = loading;
    }
    if (getRecommendationsIcon) {
      getRecommendationsIcon.textContent = loading ? "autorenew" : "auto_awesome";
      getRecommendationsIcon.classList.toggle("animate-spin", loading);
    }
    if (getRecommendationsLabel) {
      getRecommendationsLabel.textContent = loading
        ? "Menganalisis..."
        : "Dapatkan Rekomendasi";
    }
  }

  function showPanelState(panelName) {
    if (emptyState) emptyState.classList.toggle("hidden", panelName !== "empty");
    if (loadingSection) loadingSection.classList.toggle("hidden", panelName !== "loading");
    if (errorState) errorState.classList.toggle("hidden", panelName !== "error");
    if (resultsSection) resultsSection.classList.toggle("hidden", panelName !== "results");
  }

  // ----- THEME MANAGEMENT (DARK / LIGHT MODE) -----
  function updateThemeUI(isDark) {
    if (isDark) {
      document.documentElement.classList.add("dark");
      if (themeToggleLightIcon) themeToggleLightIcon.classList.remove("hidden");
      if (themeToggleDarkIcon) themeToggleDarkIcon.classList.add("hidden");
      if (themeToggleText) themeToggleText.textContent = "Terang";
    } else {
      document.documentElement.classList.remove("dark");
      if (themeToggleLightIcon) themeToggleLightIcon.classList.add("hidden");
      if (themeToggleDarkIcon) themeToggleDarkIcon.classList.remove("hidden");
      if (themeToggleText) themeToggleText.textContent = "Gelap";
    }
  }

  function initTheme() {
    let isDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    try {
      const savedTheme = localStorage.getItem("theme");
      if (savedTheme === "dark") {
        isDark = true;
      } else if (savedTheme === "light") {
        isDark = false;
      }
    } catch {
      // Abaikan jika browser memblokir akses localStorage
    }
    updateThemeUI(isDark);
  }

  if (themeToggleBtn) {
    themeToggleBtn.addEventListener("click", () => {
      const isCurrentlyDark = document.documentElement.classList.contains("dark");
      const newTheme = isCurrentlyDark ? "light" : "dark";
      try {
        localStorage.setItem("theme", newTheme);
      } catch {
        // Tetap perbarui tema UI walau localStorage tidak tersedia
      }
      updateThemeUI(!isCurrentlyDark);

      // Re-render chart jika ada rekomendasi yang sedang ditampilkan
      if (currentRecommendations.length > 0) {
        renderComparisonChart(currentRecommendations, currentChartType);
      }
    });
  }

  initTheme();

  // ----- LOCALSTORAGE RECOMMENDATION HISTORY -----
  function isValidHistoryEntry(item) {
    return (
      Boolean(item) &&
      typeof item === "object" &&
      typeof item.id === "string" &&
      Boolean(item.choices) &&
      typeof item.choices === "object" &&
      Array.isArray(item.rekomendasi)
    );
  }

  function loadHistory() {
    try {
      const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter(isValidHistoryEntry) : [];
    } catch {
      return [];
    }
  }

  function saveHistory(items) {
    try {
      localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(items.slice(0, MAX_HISTORY_ITEMS)));
    } catch (err) {
      console.warn("Gagal menyimpan riwayat ke localStorage:", err);
    }
  }

  function addHistoryEntry(choices, rekomendasi, meta) {
    if (!Array.isArray(rekomendasi) || rekomendasi.length === 0) return;
    const history = loadHistory();
    const entry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      createdAt: new Date().toISOString(),
      choices: {
        budget_min: choices.budget_min,
        budget_max: choices.budget_max,
        primary_use: choices.primary_use,
        priorities: [...choices.priorities],
        recommendation_count: choices.recommendation_count,
        preferred_os: choices.preferred_os || "Semua OS",
        preferred_brands: [...(choices.preferred_brands || [])],
      },
      rekomendasi,
      meta: meta || { grounded: false, sources: [], search_queries: [] },
    };
    history.unshift(entry);
    saveHistory(history);
    renderHistoryList();
  }

  function deleteHistoryEntry(id) {
    const updated = loadHistory().filter((item) => item.id !== id);
    saveHistory(updated);
    renderHistoryList();
  }

  function clearAllHistory() {
    try {
      localStorage.removeItem(HISTORY_STORAGE_KEY);
    } catch {
      // Abaikan jika storage tidak tersedia
    }
    renderHistoryList();
  }

  function formatHistoryTimestamp(isoString) {
    try {
      const date = new Date(isoString);
      return new Intl.DateTimeFormat("id-ID", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }).format(date);
    } catch {
      return "";
    }
  }

  function openHistoryDrawer() {
    renderHistoryList();
    if (historyBackdrop) historyBackdrop.classList.remove("hidden");
    if (historyDrawer) historyDrawer.classList.remove("hidden");
  }

  function closeHistoryDrawer() {
    if (historyBackdrop) historyBackdrop.classList.add("hidden");
    if (historyDrawer) historyDrawer.classList.add("hidden");
  }

  function syncFormFromChoices(choices) {
    state.userChoices = {
      budget_min: choices.budget_min || 3000000,
      budget_max: choices.budget_max || 20000000,
      primary_use: choices.primary_use || null,
      priorities: Array.isArray(choices.priorities) ? [...choices.priorities] : [],
      recommendation_count: choices.recommendation_count || 3,
      preferred_os: choices.preferred_os || "Semua OS",
      preferred_brands: Array.isArray(choices.preferred_brands) ? [...choices.preferred_brands] : [],
    };

    budgetMinInput.value = Math.round(state.userChoices.budget_min / 1000000);
    budgetMaxInput.value = Math.round(state.userChoices.budget_max / 1000000);
    recommendationCountInput.value = state.userChoices.recommendation_count;

    recCountBtns.forEach((b) => {
      const match = parseInt(b.dataset.value, 10) === state.userChoices.recommendation_count;
      b.classList.toggle("selected", match);
      b.setAttribute("aria-pressed", String(match));
    });

    document.querySelectorAll('.option-card').forEach((card) => {
      const question = card.parentElement?.dataset.question;
      const value = card.dataset.value;
      let isSelected = false;
      if (question === "primary_use") {
        isSelected = state.userChoices.primary_use === value;
      } else if (question === "priorities") {
        isSelected = state.userChoices.priorities.includes(value);
      }
      card.classList.toggle("selected", isSelected);
      card.setAttribute("aria-pressed", String(isSelected));
    });

    osOptionBtns.forEach((btn) => {
      const match = btn.dataset.value === state.userChoices.preferred_os;
      btn.classList.toggle("selected", match);
      btn.setAttribute("aria-pressed", String(match));
    });

    brandChips.forEach((chip) => {
      const match = state.userChoices.preferred_brands.includes(chip.dataset.value);
      chip.classList.toggle("selected", match);
      chip.setAttribute("aria-pressed", String(match));
    });
  }

  function restoreHistoryEntry(id) {
    const entry = loadHistory().find((item) => item.id === id);
    if (!entry) return;

    clearFormError();
    syncFormFromChoices(entry.choices);
    currentRecommendations = entry.rekomendasi || [];
    currentMeta = entry.meta || null;

    updateResultsSummary(state.userChoices);
    renderGroundingMeta(currentMeta);
    renderRecommendations(currentRecommendations);
    if (currentRecommendations.length > 0) {
      renderComparisonChart(currentRecommendations, currentChartType);
    }
    showPanelState("results");
    closeHistoryDrawer();

    if (window.innerWidth < 1024) {
      const resultsPanel = document.getElementById("results-panel");
      if (resultsPanel) resultsPanel.scrollIntoView({ behavior: "smooth" });
    }
  }

  function renderHistoryList() {
    const history = loadHistory();
    const count = history.length;

    if (historyCountBadge) {
      historyCountBadge.textContent = String(count);
      historyCountBadge.classList.toggle("hidden", count === 0);
    }
    if (clearHistoryBtn) {
      clearHistoryBtn.classList.toggle("hidden", count === 0);
    }
    if (historyEmpty) {
      historyEmpty.classList.toggle("hidden", count > 0);
    }
    if (!historyList) return;

    if (count === 0) {
      historyList.innerHTML = "";
      return;
    }

    historyList.innerHTML = history
      .map((entry) => {
        const c = entry.choices || {};
        const minJt = Math.round((c.budget_min || 0) / 1000000);
        const maxJt = Math.round((c.budget_max || 0) / 1000000);
        const osLabel = c.preferred_os && c.preferred_os !== "Semua OS" ? ` • ${c.preferred_os}` : "";
        const brandLabel =
          Array.isArray(c.preferred_brands) && c.preferred_brands.length > 0
            ? ` • ${c.preferred_brands.join("/")}`
            : "";
        const topLaptop = entry.rekomendasi?.[0]?.nama || "Rekomendasi Laptop";
        const totalLaptop = Array.isArray(entry.rekomendasi) ? entry.rekomendasi.length : 0;
        const safeId = escapeHtml(entry.id);

        return `
          <div class="rounded-xl border border-border-light dark:border-border-dark bg-slate-50/70 dark:bg-slate-800/60 p-3.5 hover:border-primary/60 transition-all">
            <div class="flex items-start justify-between gap-2 mb-1.5">
              <span class="text-[11px] font-medium text-slate-400">
                ${escapeHtml(formatHistoryTimestamp(entry.createdAt))}
              </span>
              <button
                type="button"
                data-delete-id="${safeId}"
                aria-label="Hapus riwayat ini"
                class="history-delete-btn text-slate-400 hover:text-red-500 p-0.5 rounded cursor-pointer"
              >
                <span class="material-symbols-outlined text-base">delete</span>
              </button>
            </div>
            <p class="text-xs font-bold text-slate-900 dark:text-white leading-snug">
              Rp ${minJt}–${maxJt} Jt • ${escapeHtml(c.primary_use || "Umum")}${escapeHtml(osLabel)}${escapeHtml(brandLabel)}
            </p>
            <p class="text-[11px] text-slate-500 dark:text-slate-400 mt-1 line-clamp-1">
              #1 ${escapeHtml(topLaptop)} (${totalLaptop} pilihan)
            </p>
            <button
              type="button"
              data-load-id="${safeId}"
              class="history-load-btn mt-2.5 w-full py-1.5 px-3 rounded-lg bg-primary/10 dark:bg-blue-950/70 hover:bg-primary hover:text-white text-primary dark:text-blue-300 font-semibold text-xs transition-all cursor-pointer"
            >
              Muat Hasil Ini
            </button>
          </div>
        `;
      })
      .join("");

    historyList.querySelectorAll(".history-load-btn").forEach((btn) => {
      btn.addEventListener("click", () => restoreHistoryEntry(btn.dataset.loadId));
    });
    historyList.querySelectorAll(".history-delete-btn").forEach((btn) => {
      btn.addEventListener("click", () => deleteHistoryEntry(btn.dataset.deleteId));
    });
  }

  if (historyToggleBtn) historyToggleBtn.addEventListener("click", openHistoryDrawer);
  if (historyCloseBtn) historyCloseBtn.addEventListener("click", closeHistoryDrawer);
  if (historyBackdrop) historyBackdrop.addEventListener("click", closeHistoryDrawer);
  if (clearHistoryBtn) clearHistoryBtn.addEventListener("click", clearAllHistory);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && historyDrawer && !historyDrawer.classList.contains("hidden")) {
      closeHistoryDrawer();
    }
  });

  renderHistoryList();

  // ----- FORM INTERACTION LOGIC -----
  [budgetMinInput, budgetMaxInput].forEach((input) => {
    if (input) {
      input.addEventListener("input", clearFormError);
    }
  });

  // 1. Recommendation Count Selection
  recCountBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      if (isLoading) return;
      clearFormError();
      recCountBtns.forEach((b) => {
        b.classList.remove("selected");
        b.setAttribute("aria-pressed", "false");
      });
      btn.classList.add("selected");
      btn.setAttribute("aria-pressed", "true");
      const count = parseInt(btn.dataset.value, 10) || 3;
      recommendationCountInput.value = count;
      state.userChoices.recommendation_count = count;
    });
  });

  // 2. Primary Use & Priorities Option Cards
  document.querySelectorAll(".option-card").forEach((card) => {
    card.setAttribute("aria-pressed", "false");
    card.addEventListener("click", () => {
      if (isLoading) return;
      clearFormError();
      const parent = card.parentElement;
      const question = parent.dataset.question;
      const value = card.dataset.value;
      const maxSelection = parseInt(parent.dataset.maxSelection, 10) || 1;

      if (maxSelection > 1) {
        // Multi-select (Priorities)
        const priorities = state.userChoices.priorities;
        if (priorities.includes(value)) {
          state.userChoices.priorities = priorities.filter((p) => p !== value);
          card.classList.remove("selected");
          card.setAttribute("aria-pressed", "false");
        } else {
          if (priorities.length < maxSelection) {
            state.userChoices.priorities.push(value);
            card.classList.add("selected");
            card.setAttribute("aria-pressed", "true");
          } else {
            showFormError(`Anda hanya dapat memilih maksimal ${maxSelection} prioritas.`);
          }
        }
      } else {
        // Single-select (Primary Use)
        state.userChoices[question] = value;
        parent.querySelectorAll(".option-card").forEach((c) => {
          c.classList.remove("selected");
          c.setAttribute("aria-pressed", "false");
        });
        card.classList.add("selected");
        card.setAttribute("aria-pressed", "true");
      }
    });
  });

  // 3. Operating System Filter
  osOptionBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      if (isLoading) return;
      clearFormError();
      osOptionBtns.forEach((b) => {
        b.classList.remove("selected");
        b.setAttribute("aria-pressed", "false");
      });
      btn.classList.add("selected");
      btn.setAttribute("aria-pressed", "true");
      state.userChoices.preferred_os = btn.dataset.value || "Semua OS";
    });
  });

  // 4. Brand Filter Chips (Optional, Max 3)
  brandChips.forEach((chip) => {
    chip.addEventListener("click", () => {
      if (isLoading) return;
      clearFormError();
      const value = chip.dataset.value;
      const brands = state.userChoices.preferred_brands;
      if (brands.includes(value)) {
        state.userChoices.preferred_brands = brands.filter((b) => b !== value);
        chip.classList.remove("selected");
        chip.setAttribute("aria-pressed", "false");
      } else if (brands.length < MAX_BRAND_SELECTIONS) {
        state.userChoices.preferred_brands.push(value);
        chip.classList.add("selected");
        chip.setAttribute("aria-pressed", "true");
      } else {
        showFormError(`Anda hanya dapat memilih maksimal ${MAX_BRAND_SELECTIONS} merek.`);
      }
    });
  });

  // 5. Form Validation
  function validateForm() {
    clearFormError();
    const minJuta = parseInt(budgetMinInput.value, 10);
    const maxJuta = parseInt(budgetMaxInput.value, 10);
    const min = minJuta * 1000000;
    const max = maxJuta * 1000000;

    if (isNaN(min) || isNaN(max) || min < 1000000 || max > 200000000 || max <= min) {
      showFormError(
        "Masukkan rentang anggaran valid (minimal Rp 1 juta, maksimal Rp 200 juta, dan batas atas harus lebih besar dari batas bawah)."
      );
      return false;
    }
    state.userChoices.budget_min = min;
    state.userChoices.budget_max = max;
    state.userChoices.recommendation_count = parseInt(recommendationCountInput.value, 10) || 3;

    if (!state.userChoices.primary_use) {
      showFormError("Silakan pilih salah satu kategori Penggunaan Utama.");
      return false;
    }

    if (state.userChoices.priorities.length === 0) {
      showFormError("Silakan pilih setidaknya satu Prioritas Utama.");
      return false;
    }

    if (
      state.userChoices.preferred_os === "macOS" &&
      state.userChoices.preferred_brands.length > 0 &&
      !state.userChoices.preferred_brands.includes("Apple")
    ) {
      showFormError("macOS hanya tersedia untuk laptop Apple. Kosongkan filter merek atau pilih Apple.");
      return false;
    }

    return true;
  }

  // 6. Reset Button
  resetBtn.addEventListener("click", () => {
    if (isLoading) return;
    clearFormError();

    syncFormFromChoices({
      budget_min: 3000000,
      budget_max: 20000000,
      primary_use: null,
      priorities: [],
      recommendation_count: 3,
      preferred_os: "Semua OS",
      preferred_brands: [],
    });

    if (resultsSummary) {
      resultsSummary.textContent = "Berikut laptop terbaik yang dikurasi khusus untuk profil Anda.";
    }
    renderGroundingMeta(null);

    currentRecommendations = [];
    currentMeta = null;
    if (comparisonChartInstance) {
      comparisonChartInstance.destroy();
      comparisonChartInstance = null;
    }

    showPanelState("empty");
  });

  // ----- API CALL & RENDERING -----
  async function fetchRecommendations() {
    if (isLoading) return;
    if (!validateForm()) return;

    setLoadingState(true);
    showPanelState("loading");

    // Scroll slightly on mobile if needed
    if (window.innerWidth < 1024) {
      const resultsPanel = document.getElementById("results-panel");
      if (resultsPanel) resultsPanel.scrollIntoView({ behavior: "smooth" });
    }

    try {
      const response = await fetch("/api/get-recommendation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(state.userChoices),
      });

      const payload = await response.json().catch(() => null);

      if (!response.ok) {
        const serverError =
          payload && typeof payload.error === "string" && payload.error.trim()
            ? payload.error
            : `Server mengembalikan kesalahan (kode ${response.status}).`;
        throw new Error(serverError);
      }

      if (!payload || !Array.isArray(payload.rekomendasi)) {
        throw new Error("Format data dari server tidak valid. Silakan coba lagi.");
      }

      currentRecommendations = payload.rekomendasi;
      currentMeta = payload.meta || null;

      updateResultsSummary(state.userChoices);
      renderGroundingMeta(currentMeta);
      renderRecommendations(currentRecommendations);
      if (currentRecommendations.length > 0) {
        renderComparisonChart(currentRecommendations, currentChartType);
        addHistoryEntry(state.userChoices, currentRecommendations, currentMeta);
      }
      showPanelState("results");
    } catch (error) {
      console.error("Error fetching recommendations:", error);
      currentRecommendations = [];
      currentMeta = null;
      if (comparisonChartInstance) {
        comparisonChartInstance.destroy();
        comparisonChartInstance = null;
      }

      const isNetworkError = error instanceof TypeError;
      const friendlyMessage = isNetworkError
        ? "Tidak dapat terhubung ke server. Pastikan koneksi internet dan server backend aktif."
        : error.message || "Terjadi kendala saat memproses rekomendasi AI.";

      if (errorMessageEl) {
        errorMessageEl.textContent = friendlyMessage;
      }
      showPanelState("error");
    } finally {
      setLoadingState(false);
    }
  }

  getRecommendationsBtn.addEventListener("click", fetchRecommendations);
  if (retryBtn) {
    retryBtn.addEventListener("click", fetchRecommendations);
  }

  function formatHargaRange(laptop) {
    if (!laptop) return "Harga Menyesuaikan";

    if (
      typeof laptop.harga_min === "number" &&
      typeof laptop.harga_max === "number" &&
      !isNaN(laptop.harga_min) &&
      !isNaN(laptop.harga_max) &&
      laptop.harga_min > 0 &&
      laptop.harga_max > 0
    ) {
      const minStr = new Intl.NumberFormat("id-ID").format(laptop.harga_min);
      const maxStr = new Intl.NumberFormat("id-ID").format(laptop.harga_max);
      return `Rp ${minStr} - ${maxStr}`;
    }

    const hargaVal = laptop.rentang_harga || laptop.harga;
    if (typeof hargaVal === "string" && hargaVal.trim() !== "") {
      let clean = hargaVal.trim();
      if (!clean.toLowerCase().startsWith("rp")) {
        clean = `Rp ${clean}`;
      }
      return clean;
    }

    if (typeof hargaVal === "number" && !isNaN(hargaVal) && hargaVal > 0) {
      const min = Math.floor((hargaVal * 0.95) / 100000) * 100000;
      const max = Math.ceil((hargaVal * 1.05) / 100000) * 100000;
      const minStr = new Intl.NumberFormat("id-ID").format(min);
      const maxStr = new Intl.NumberFormat("id-ID").format(max);
      return `Rp ${minStr} - ${maxStr}`;
    }

    return "Harga Menyesuaikan";
  }

  function updateResultsSummary(choices) {
    if (!resultsSummary) return;
    const minJt = Math.round(choices.budget_min / 1000000);
    const maxJt = Math.round(choices.budget_max / 1000000);
    const parts = [
      `Rp ${minJt}–${maxJt} Jt`,
      choices.primary_use,
      `Prioritas: ${choices.priorities.join(", ")}`,
    ];
    if (choices.preferred_os && choices.preferred_os !== "Semua OS") {
      parts.push(`OS: ${choices.preferred_os}`);
    }
    if (Array.isArray(choices.preferred_brands) && choices.preferred_brands.length > 0) {
      parts.push(`Merek: ${choices.preferred_brands.join(", ")}`);
    }
    resultsSummary.textContent = `Profil: ${parts.join(" • ")}`;
  }

  function renderGroundingMeta(meta) {
    const isGrounded = Boolean(meta && meta.grounded);
    if (groundingBadge) {
      groundingBadge.classList.toggle("hidden", !isGrounded);
    }

    const sources = Array.isArray(meta?.sources) ? meta.sources : [];
    const validSources = sources
      .map((src) => ({
        title: src?.title || src?.uri || "Sumber Web",
        uri: sanitizeHttpUrl(src?.uri, ""),
      }))
      .filter((src) => src.uri !== "");

    if (!groundingSourcesSection || !groundingSourcesList) return;

    if (validSources.length === 0) {
      groundingSourcesSection.classList.add("hidden");
      groundingSourcesList.innerHTML = "";
      return;
    }

    groundingSourcesList.innerHTML = validSources
      .map(
        (src) => `
          <a
            href="${escapeHtml(src.uri)}"
            target="_blank"
            rel="noopener noreferrer"
            class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-50 dark:bg-slate-800 border border-border-light dark:border-border-dark hover:border-primary text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:text-primary dark:hover:text-blue-300 transition-colors max-w-full"
          >
            <span class="material-symbols-outlined text-xs flex-shrink-0">open_in_new</span>
            <span class="truncate max-w-[220px]">${escapeHtml(src.title)}</span>
          </a>
        `
      )
      .join("");
    groundingSourcesSection.classList.remove("hidden");
  }

  function getAverageScore(laptop) {
    if (!laptop || !laptop.skor || typeof laptop.skor !== "object") return null;
    const vals = [
      laptop.skor.performa,
      laptop.skor.portabilitas,
      laptop.skor.baterai,
      laptop.skor.layar,
      laptop.skor.value,
    ].filter((v) => typeof v === "number" && !isNaN(v));
    if (vals.length === 0) return null;
    const avg = vals.reduce((sum, v) => sum + v, 0) / vals.length;
    return avg.toFixed(1);
  }

  function getBrandBadgeMeta(brand) {
    const normalized = String(brand || "").toLowerCase().trim();
    const presets = {
      apple: {
        label: "APPLE",
        classes: "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 border-slate-800 dark:border-slate-200",
      },
      asus: {
        label: "ASUS",
        classes: "bg-blue-50 text-blue-700 dark:bg-blue-950/70 dark:text-blue-300 border-blue-200 dark:border-blue-800",
      },
      rog: {
        label: "ROG",
        classes: "bg-rose-50 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300 border-rose-200 dark:border-rose-800",
      },
      lenovo: {
        label: "LNV",
        classes: "bg-red-50 text-red-700 dark:bg-red-950/70 dark:text-red-300 border-red-200 dark:border-red-800",
      },
      legion: {
        label: "LGN",
        classes: "bg-red-50 text-red-700 dark:bg-red-950/70 dark:text-red-300 border-red-200 dark:border-red-800",
      },
      hp: {
        label: "HP",
        classes: "bg-sky-50 text-sky-700 dark:bg-sky-950/70 dark:text-sky-300 border-sky-200 dark:border-sky-800",
      },
      dell: {
        label: "DELL",
        classes: "bg-sky-50 text-sky-800 dark:bg-sky-950/70 dark:text-sky-300 border-sky-200 dark:border-sky-800",
      },
      alienware: {
        label: "AW",
        classes: "bg-cyan-50 text-cyan-800 dark:bg-cyan-950/70 dark:text-cyan-300 border-cyan-200 dark:border-cyan-800",
      },
      acer: {
        label: "ACER",
        classes: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800",
      },
      predator: {
        label: "PRD",
        classes: "bg-teal-50 text-teal-700 dark:bg-teal-950/70 dark:text-teal-300 border-teal-200 dark:border-teal-800",
      },
      msi: {
        label: "MSI",
        classes: "bg-red-50 text-red-700 dark:bg-red-950/70 dark:text-red-300 border-red-200 dark:border-red-800",
      },
      samsung: {
        label: "SMS",
        classes: "bg-indigo-50 text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800",
      },
      microsoft: {
        label: "MS",
        classes: "bg-blue-50 text-blue-700 dark:bg-blue-950/70 dark:text-blue-300 border-blue-200 dark:border-blue-800",
      },
      infinix: {
        label: "INFX",
        classes: "bg-lime-50 text-lime-800 dark:bg-lime-950/70 dark:text-lime-300 border-lime-200 dark:border-lime-800",
      },
      advan: {
        label: "ADVN",
        classes: "bg-orange-50 text-orange-700 dark:bg-orange-950/70 dark:text-orange-300 border-orange-200 dark:border-orange-800",
      },
      axioo: {
        label: "AXIOO",
        classes: "bg-cyan-50 text-cyan-700 dark:bg-cyan-950/70 dark:text-cyan-300 border-cyan-200 dark:border-cyan-800",
      },
      huawei: {
        label: "HW",
        classes: "bg-rose-50 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300 border-rose-200 dark:border-rose-800",
      },
      zyrex: {
        label: "ZYRX",
        classes: "bg-amber-50 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300 border-amber-200 dark:border-amber-800",
      },
    };

    if (Object.hasOwn(presets, normalized)) {
      return presets[normalized];
    }

    const lettersOnly = normalized.replace(/[^a-z0-9]/g, "").toUpperCase();
    return {
      label: lettersOnly ? lettersOnly.slice(0, 4) : "PC",
      classes: "bg-slate-100 text-slate-700 dark:bg-slate-700/70 dark:text-slate-200 border-border-light dark:border-border-dark",
    };
  }

  function renderRecommendations(recommendations) {
    recommendationsList.innerHTML = "";
    const hasResults = Array.isArray(recommendations) && recommendations.length > 0;
    noResultsDiv.classList.toggle("hidden", hasResults);
    chartSection.classList.toggle("hidden", !hasResults);

    if (!hasResults) return;

    const cardsHtml = recommendations
      .map((laptop, index) => {
        const safeName = escapeHtml(laptop.nama || "Laptop Rekomendasi");
        const safeBrandTitle = escapeHtml(laptop.brand || "Laptop");
        const brandBadge = getBrandBadgeMeta(laptop.brand);
        const safeBadgeLabel = escapeHtml(brandBadge.label);
        const badgeTextSize = brandBadge.label.length >= 5 ? "text-[10px]" : "text-xs";

        const safePrice = escapeHtml(formatHargaRange(laptop));
        const safePriceSource = escapeHtml(laptop.sumber_harga || "Marketplace ID");
        const safeCpu = escapeHtml(laptop.spesifikasi?.CPU || "-");
        const safeGpu = escapeHtml(laptop.spesifikasi?.GPU || "-");
        const safeRam = escapeHtml(laptop.spesifikasi?.RAM || "-");
        const safeStorage = escapeHtml(laptop.spesifikasi?.Penyimpanan || "-");
        const safeVerdict = escapeHtml(
          laptop.penjelasan || "Pilihan optimal sesuai dengan profil anggaran dan kebutuhan Anda."
        );

        const avgScore = getAverageScore(laptop);
        const scorePillHtml = avgScore
          ? `<span class="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 font-bold text-[10px] tracking-wide">
               <span class="material-symbols-outlined text-[12px]">star</span>
               <span>${escapeHtml(avgScore)}/10</span>
             </span>`
          : "";

        const osPillHtml = laptop.sistem_operasi
          ? `<span class="inline-block px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-700/70 text-slate-600 dark:text-slate-300 font-semibold text-[10px]">
               ${escapeHtml(laptop.sistem_operasi)}
             </span>`
          : "";

        const encodedQuery = encodeURIComponent(laptop.nama || "laptop");
        const defaultTokoLink = `https://www.tokopedia.com/search?q=${encodedQuery}`;
        const defaultLazadaLink = `https://www.lazada.co.id/catalog/?q=${encodedQuery}`;
        const tokolink = escapeHtml(
          sanitizeHttpUrl(laptop.link_tokopedia, defaultTokoLink, ALLOWED_TOKOPEDIA_HOSTS)
        );
        const lazadaLink = escapeHtml(
          sanitizeHttpUrl(laptop.link_lazada, defaultLazadaLink, ALLOWED_LAZADA_HOSTS)
        );

        return `
          <div class="bg-card-light dark:bg-card-dark rounded-2xl border border-border-light dark:border-border-dark p-5 shadow-sm hover:shadow-md transition-all duration-200 fade-in">
            <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-border-light dark:border-border-dark">
              <div class="flex items-center gap-3">
                <div
                  class="w-12 h-12 rounded-xl border flex items-center justify-center flex-shrink-0 font-extrabold tracking-tight select-none ${badgeTextSize} ${brandBadge.classes}"
                  title="Merek: ${safeBrandTitle}"
                  aria-label="Merek ${safeBrandTitle}"
                >
                  ${safeBadgeLabel}
                </div>
                <div>
                  <div class="flex flex-wrap items-center gap-1.5 mb-1">
                    <span class="inline-block px-2 py-0.5 rounded-full bg-blue-50 dark:bg-blue-950/70 text-primary dark:text-blue-300 font-bold text-[10px] uppercase tracking-wider">
                      Pilihan #${index + 1}
                    </span>
                    ${scorePillHtml}
                    ${osPillHtml}
                  </div>
                  <h3 class="font-bold text-slate-900 dark:text-white text-base leading-snug">
                    ${safeName}
                  </h3>
                </div>
              </div>

              <div class="sm:text-right flex-shrink-0">
                <p class="font-extrabold text-primary dark:text-blue-400 text-lg">
                  ${safePrice}
                </p>
                <p class="text-[11px] text-slate-400 dark:text-slate-400 italic">
                  ${safePriceSource}
                </p>
              </div>
            </div>

            <!-- Technical Specifications Grid -->
            <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 my-4">
              <div class="bg-slate-50 dark:bg-slate-700/40 p-2.5 rounded-xl border border-border-light dark:border-border-dark">
                <span class="text-[10px] uppercase font-bold text-slate-400 block mb-0.5">CPU</span>
                <span class="text-xs font-semibold text-slate-800 dark:text-slate-200 line-clamp-1" title="${safeCpu}">${safeCpu}</span>
              </div>
              <div class="bg-slate-50 dark:bg-slate-700/40 p-2.5 rounded-xl border border-border-light dark:border-border-dark">
                <span class="text-[10px] uppercase font-bold text-slate-400 block mb-0.5">GPU</span>
                <span class="text-xs font-semibold text-slate-800 dark:text-slate-200 line-clamp-1" title="${safeGpu}">${safeGpu}</span>
              </div>
              <div class="bg-slate-50 dark:bg-slate-700/40 p-2.5 rounded-xl border border-border-light dark:border-border-dark">
                <span class="text-[10px] uppercase font-bold text-slate-400 block mb-0.5">RAM</span>
                <span class="text-xs font-semibold text-slate-800 dark:text-slate-200 line-clamp-1" title="${safeRam}">${safeRam}</span>
              </div>
              <div class="bg-slate-50 dark:bg-slate-700/40 p-2.5 rounded-xl border border-border-light dark:border-border-dark">
                <span class="text-[10px] uppercase font-bold text-slate-400 block mb-0.5">Storage</span>
                <span class="text-xs font-semibold text-slate-800 dark:text-slate-200 line-clamp-1" title="${safeStorage}">${safeStorage}</span>
              </div>
            </div>

            <!-- AI Verdict Box -->
            <div class="bg-blue-50/60 dark:bg-blue-950/30 border border-blue-100 dark:border-blue-900/30 p-3.5 rounded-xl mb-4">
              <p class="text-xs font-bold text-primary dark:text-blue-300 flex items-center gap-1 mb-1">
                <span class="material-symbols-outlined text-sm">auto_awesome</span>
                <span>Analisis AI:</span>
              </p>
              <p class="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                ${safeVerdict}
              </p>
            </div>

            <!-- Marketplace CTA Buttons -->
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <a
                href="${tokolink}"
                target="_blank"
                rel="noopener noreferrer"
                class="flex items-center justify-center gap-1.5 w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-2.5 px-4 rounded-xl shadow-sm hover:shadow transition-all text-xs"
              >
                <span class="material-symbols-outlined text-base">shopping_cart</span>
                <span>Cek di Tokopedia</span>
              </a>
              <a
                href="${lazadaLink}"
                target="_blank"
                rel="noopener noreferrer"
                class="flex items-center justify-center gap-1.5 w-full bg-indigo-600 hover:bg-indigo-700 text-white font-bold py-2.5 px-4 rounded-xl shadow-sm hover:shadow transition-all text-xs"
              >
                <span class="material-symbols-outlined text-base">storefront</span>
                <span>Cek di Lazada</span>
              </a>
            </div>
          </div>
        `;
      })
      .join("");

    recommendationsList.innerHTML = cardsHtml;
  }

  // ----- COMPARISON CHART (CHART.JS) -----
  const colorPalette = [
    { bg: "rgba(0, 88, 190, 0.25)", border: "#0058be" },     // Blue
    { bg: "rgba(16, 185, 129, 0.25)", border: "#10b981" },   // Emerald
    { bg: "rgba(249, 115, 22, 0.25)", border: "#f97316" },   // Orange
    { bg: "rgba(168, 85, 247, 0.25)", border: "#a855f7" },   // Purple
    { bg: "rgba(236, 72, 153, 0.25)", border: "#ec4899" },   // Pink
  ];

  function getMetricsFromLaptop(laptop, index) {
    if (laptop.skor && typeof laptop.skor === "object") {
      return [
        laptop.skor.performa ?? 8.0,
        laptop.skor.portabilitas ?? 7.5,
        laptop.skor.baterai ?? 7.5,
        laptop.skor.layar ?? 8.0,
        laptop.skor.value ?? 8.5,
      ];
    }
    const base = Number((7.5 + (index === 0 ? 1.0 : index === 1 ? 0.5 : 0)).toFixed(1));
    return [base, base, base, base, base];
  }

  function renderComparisonChart(recommendations, type = "radar") {
    const canvas = document.getElementById("comparisonChart");
    if (!canvas || !recommendations || recommendations.length === 0) return;

    if (typeof Chart !== "function") {
      if (chartSection) chartSection.classList.add("hidden");
      return;
    }

    if (comparisonChartInstance) {
      comparisonChartInstance.destroy();
      comparisonChartInstance = null;
    }

    const isDarkMode = document.documentElement.classList.contains("dark");
    const textColor = isDarkMode ? "#cbd5e1" : "#475569";
    const gridColor = isDarkMode ? "rgba(255, 255, 255, 0.08)" : "rgba(0, 0, 0, 0.07)";

    const labels = [
      "Performa",
      "Portabilitas",
      "Daya Baterai",
      "Kualitas Layar",
      "Value for Money",
    ];

    const datasets = recommendations.map((laptop, i) => {
      const palette = colorPalette[i % colorPalette.length];
      const data = getMetricsFromLaptop(laptop, i);
      const rawName = String(laptop.nama || `Laptop #${i + 1}`);
      const shortName = rawName.length > 20 ? rawName.substring(0, 18) + "..." : rawName;

      return {
        label: shortName,
        data: data,
        backgroundColor: palette.bg,
        borderColor: palette.border,
        borderWidth: 2,
        pointBackgroundColor: palette.border,
        pointBorderColor: "#fff",
        pointHoverBackgroundColor: "#fff",
        pointHoverBorderColor: palette.border,
        pointRadius: 3.5,
      };
    });

    const ctx = canvas.getContext("2d");

    if (type === "radar") {
      comparisonChartInstance = new Chart(ctx, {
        type: "radar",
        data: { labels, datasets },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: {
              position: "top",
              labels: {
                color: textColor,
                font: { family: "Inter", size: 11, weight: "600" },
                padding: 12,
                usePointStyle: true,
              },
            },
            tooltip: {
              callbacks: {
                label: (ctx) => ` ${ctx.dataset.label}: ${ctx.formattedValue} / 10`,
              },
            },
          },
          scales: {
            r: {
              min: 0,
              max: 10,
              ticks: {
                stepSize: 2,
                color: textColor,
                backdropColor: "transparent",
                font: { size: 9 },
              },
              grid: { color: gridColor },
              angleLines: { color: gridColor },
              pointLabels: {
                color: textColor,
                font: { family: "Inter", size: 11, weight: "600" },
              },
            },
          },
        },
      });
    } else {
      comparisonChartInstance = new Chart(ctx, {
        type: "bar",
        data: { labels, datasets },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: {
              position: "top",
              labels: {
                color: textColor,
                font: { family: "Inter", size: 11, weight: "600" },
                padding: 12,
                usePointStyle: true,
              },
            },
            tooltip: {
              callbacks: {
                label: (ctx) => ` ${ctx.dataset.label}: ${ctx.formattedValue} / 10`,
              },
            },
          },
          scales: {
            x: {
              grid: { color: gridColor },
              ticks: {
                color: textColor,
                font: { family: "Inter", size: 11, weight: "600" },
              },
            },
            y: {
              min: 0,
              max: 10,
              ticks: { stepSize: 2, color: textColor },
              grid: { color: gridColor },
            },
          },
        },
      });
    }
  }

  // Chart Switcher Buttons
  if (chartRadarBtn && chartBarBtn) {
    chartRadarBtn.addEventListener("click", () => {
      currentChartType = "radar";
      chartRadarBtn.setAttribute("aria-pressed", "true");
      chartBarBtn.setAttribute("aria-pressed", "false");
      chartRadarBtn.className =
        "px-3 py-1 text-xs font-semibold rounded-lg bg-white dark:bg-slate-800 text-primary dark:text-blue-400 shadow-sm transition-all cursor-pointer";
      chartBarBtn.className =
        "px-3 py-1 text-xs font-semibold rounded-lg text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-all cursor-pointer";
      if (currentRecommendations.length > 0) {
        renderComparisonChart(currentRecommendations, "radar");
      }
    });

    chartBarBtn.addEventListener("click", () => {
      currentChartType = "bar";
      chartBarBtn.setAttribute("aria-pressed", "true");
      chartRadarBtn.setAttribute("aria-pressed", "false");
      chartBarBtn.className =
        "px-3 py-1 text-xs font-semibold rounded-lg bg-white dark:bg-slate-800 text-primary dark:text-blue-400 shadow-sm transition-all cursor-pointer";
      chartRadarBtn.className =
        "px-3 py-1 text-xs font-semibold rounded-lg text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-all cursor-pointer";
      if (currentRecommendations.length > 0) {
        renderComparisonChart(currentRecommendations, "bar");
      }
    });
  }
});

import { auth } from "./firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import { loadDashboardRecords } from "./data.js";

const CAD = new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD" });
const CAD_WHOLE = new Intl.NumberFormat("en-CA", {
  style: "currency",
  currency: "CAD",
  maximumFractionDigits: 0
});
const CATEGORY_COLORS = ["#536dff", "#9b6bff", "#55d4e8", "#ff6b6b", "#aeb9d8"];
const CATEGORY_ICONS = ["⌂", "▧", "↗", "☕", "•"];

const stateMessage = document.querySelector("#dashboard-data-message");
const stateText = stateMessage?.querySelector("[data-dashboard-message]");
const retryButton = stateMessage?.querySelector("[data-dashboard-retry]");
const transactionList = document.querySelector("[data-recent-transactions]");
const budgetList = document.querySelector("[data-budget-list]");
const goalsList = document.querySelector("[data-goals-list]");
const chartBars = document.querySelector("[data-chart-bars]");
const chartYLabels = document.querySelector("[data-chart-y-labels]");
const chartXLabels = document.querySelector("[data-chart-x-labels]");
const chartGrid = document.querySelector("[data-week-chart]");
const weeklyTotal = document.querySelector("[data-weekly-expenses]");
const weeklyEmpty = document.querySelector("[data-week-empty]");
const categoryChart = document.querySelector("[data-category-chart]");
const categoryLegend = document.querySelector("[data-category-legend]");
const categoryEmpty = document.querySelector("[data-category-empty]");
const chartPeriodTitle = document.querySelector("[data-chart-period-title]");
const calendarFilter = document.querySelector("[data-calendar-filter]");
const calendarToggle = document.querySelector("[data-calendar-toggle]");
const calendarMenu = document.querySelector("[data-calendar-menu]");
const rangeStartInput = document.querySelector("[data-range-start]");
const rangeEndInput = document.querySelector("[data-range-end]");
const rangeError = document.querySelector("[data-range-error]");
const periodFilter = document.querySelector("[data-period-filter]");
const periodToggle = document.querySelector("[data-period-toggle]");
const periodMenu = document.querySelector("[data-period-menu]");
const periodLabel = document.querySelector("[data-period-label]");
const periodOptions = [...document.querySelectorAll("[data-period-option]")];

let activeUser = null;
let validTransactions = [];
let dashboardBudgets = [];
let dashboardGoals = [];
let dashboardRecordsLoaded = false;
let activePeriod = "this-week";
let activeRange = getPresetRange(activePeriod);

function amountToCents(value) {
  const amount = Number(value);
  return Number.isFinite(amount) && amount > 0 ? Math.round(amount * 100) : 0;
}

function formatMoney(cents) {
  return CAD.format(cents / 100);
}

function dateFromValue(value) {
  if (value == null) return null;
  const date = value && typeof value.toDate === "function" ? value.toDate() : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function normalizeTransactions(records) {
  return records.flatMap((record) => {
    const date = dateFromValue(record.date);
    const amountCents = amountToCents(record.amount);
    const type = record.type === "income" || record.type === "expense" ? record.type : null;
    const category = typeof record.category === "string" ? record.category.trim() : "";
    const description = typeof record.description === "string" ? record.description.trim() : "";

    if (!date || !amountCents || !type || !category || !description) return [];
    return [{ ...record, date, amountCents, type, category, description }];
  });
}

function isSameMonth(date, year, month) {
  return date.getFullYear() === year && date.getMonth() === month;
}

function monthKeyFor(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function startOfDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function getPresetRange(period, now = new Date()) {
  const today = startOfDay(now);
  const monday = new Date(today);
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));

  if (period === "this-week") {
    const end = new Date(monday);
    end.setDate(end.getDate() + 6);
    return { start: monday, end };
  }
  if (period === "last-week") {
    const end = new Date(monday);
    end.setDate(end.getDate() - 1);
    const start = new Date(end);
    start.setDate(start.getDate() - 6);
    return { start, end };
  }
  if (period === "this-month") {
    return {
      start: new Date(today.getFullYear(), today.getMonth(), 1),
      end: new Date(today.getFullYear(), today.getMonth() + 1, 0)
    };
  }
  const previousMonth = new Date(today.getFullYear(), today.getMonth() - 1, 1);
  return {
    start: previousMonth,
    end: new Date(previousMonth.getFullYear(), previousMonth.getMonth() + 1, 0)
  };
}

function toDateInputValue(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function dateFromInput(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day ? date : null;
}

function rangeEndExclusive(range) {
  const exclusive = new Date(range.end);
  exclusive.setDate(exclusive.getDate() + 1);
  return exclusive;
}

function transactionsInRange(transactions, range) {
  const exclusiveEnd = rangeEndExclusive(range);
  return transactions.filter((record) => record.date >= range.start && record.date < exclusiveEnd);
}

function periodDescription() {
  const labels = {
    "this-week": "this week",
    "last-week": "last week",
    "this-month": "this month",
    "last-month": "last month"
  };
  return labels[activePeriod] || "the selected period";
}

function metricPeriodDescription() {
  return activePeriod === "custom" ? "for the selected period" : periodDescription();
}

function updatePeriodControls() {
  const label = activePeriod === "custom"
    ? "Custom range"
    : periodOptions.find((option) => option.dataset.periodOption === activePeriod)?.textContent || "This Week";
  periodLabel.textContent = label;
  periodOptions.forEach((option) => {
    option.setAttribute("aria-pressed", String(option.dataset.periodOption === activePeriod));
  });
  chartPeriodTitle.textContent = activePeriod === "custom"
    ? "Spending · Custom range"
    : `Spending ${label.toLowerCase()}`;
}

function updateCalendarInputs() {
  rangeStartInput.value = toDateInputValue(activeRange.start);
  rangeEndInput.value = toDateInputValue(activeRange.end);
  rangeStartInput.max = rangeEndInput.value;
  rangeEndInput.min = rangeStartInput.value;
  rangeError.hidden = true;
  rangeError.textContent = "";
}

function closeFilter(toggle, menu) {
  menu.hidden = true;
  toggle.setAttribute("aria-expanded", "false");
}

function openFilter(toggle, menu, otherToggle, otherMenu) {
  const shouldOpen = menu.hidden;
  closeFilter(otherToggle, otherMenu);
  menu.hidden = !shouldOpen;
  toggle.setAttribute("aria-expanded", String(shouldOpen));
  if (shouldOpen && menu === calendarMenu) updateCalendarInputs();
}

function setState(message, mode = "info", canRetry = false) {
  if (!stateMessage || !stateText) return;
  stateText.textContent = message;
  stateMessage.hidden = !message;
  stateMessage.classList.toggle("is-error", mode === "error");
  stateMessage.classList.toggle("is-warning", mode === "warning");
  if (retryButton) retryButton.hidden = !canRetry;
}

function setMetric(name, value, caption, positive = false) {
  const valueNode = document.querySelector(`[data-dashboard-value="${name}"]`);
  const captionNode = document.querySelector(`[data-dashboard-caption="${name}"]`);
  if (valueNode) valueNode.textContent = value;
  if (captionNode) {
    captionNode.textContent = caption;
    captionNode.classList.toggle("positive", positive);
  }
}

function showEmpty(container, message) {
  if (!container) return;
  const item = document.createElement(container.tagName === "UL" ? "li" : "p");
  item.className = "dashboard-empty-state";
  item.textContent = message;
  container.replaceChildren(item);
}

function formatDate(date) {
  return new Intl.DateTimeFormat("en-CA", { month: "short", day: "numeric" }).format(date);
}

function renderRecentTransactions(transactions) {
  if (!transactionList) return;
  const recent = [...transactions].sort((a, b) => b.date - a.date).slice(0, 4);
  if (!recent.length) {
    showEmpty(transactionList, `No transactions in ${periodDescription()}.`);
    return;
  }

  const fragment = document.createDocumentFragment();
  for (const transaction of recent) {
    const row = document.createElement("article");
    row.className = "transaction";

    const icon = document.createElement("span");
    icon.className = `transaction-icon ${transaction.type === "income" ? "income" : categoryIconClass(transaction.category)}`;
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = transaction.type === "income" ? "+" : categoryIcon(transaction.category);

    const details = document.createElement("div");
    const title = document.createElement("strong");
    title.textContent = transaction.description;
    const metadata = document.createElement("small");
    metadata.textContent = `${transaction.category} · ${formatDate(transaction.date)}`;
    details.append(title, metadata);

    const value = document.createElement("strong");
    value.className = `transaction-value${transaction.type === "income" ? " income" : ""}`;
    value.textContent = `${transaction.type === "income" ? "+" : "−"}${formatMoney(transaction.amountCents)}`;
    row.append(icon, details, value);
    fragment.append(row);
  }
  transactionList.replaceChildren(fragment);
}

function categoryIcon(category) {
  const normalized = category.toLowerCase();
  if (/rent|housing|bill/.test(normalized)) return CATEGORY_ICONS[0];
  if (/food|grocer/.test(normalized)) return CATEGORY_ICONS[1];
  if (/transport|transit/.test(normalized)) return CATEGORY_ICONS[2];
  if (/coffee|dining|restaurant/.test(normalized)) return CATEGORY_ICONS[3];
  return CATEGORY_ICONS[4];
}

function categoryIconClass(category) {
  const normalized = category.toLowerCase();
  if (/rent|housing|bill/.test(normalized)) return "rent";
  if (/food|grocer/.test(normalized)) return "groceries";
  if (/transport|transit/.test(normalized)) return "transit";
  if (/coffee|dining|restaurant/.test(normalized)) return "coffee";
  return "";
}

function chartBucketsForRange(range) {
  const first = startOfDay(range.start);
  const endExclusive = rangeEndExclusive(range);
  const durationDays = Math.round((endExclusive - first) / 86400000);
  const buckets = [];

  if (durationDays <= 14) {
    for (let date = new Date(first); date < endExclusive; date.setDate(date.getDate() + 1)) {
      const start = new Date(date);
      const end = new Date(start);
      end.setDate(end.getDate() + 1);
      buckets.push({ start, end, label: new Intl.DateTimeFormat("en-CA", { weekday: "narrow" }).format(start) });
    }
    return buckets;
  }

  if (durationDays <= 90) {
    for (let start = new Date(first); start < endExclusive;) {
      const end = new Date(start);
      end.setDate(end.getDate() + 7);
      const clippedEnd = end < endExclusive ? end : endExclusive;
      buckets.push({
        start: new Date(start),
        end: clippedEnd,
        label: new Intl.DateTimeFormat("en-CA", { month: "short", day: "numeric" }).format(start)
      });
      start = clippedEnd;
    }
    return buckets;
  }

  for (let month = new Date(first.getFullYear(), first.getMonth(), 1); month < endExclusive;) {
    const nextMonth = new Date(month.getFullYear(), month.getMonth() + 1, 1);
    const start = month < first ? first : month;
    const end = nextMonth < endExclusive ? nextMonth : endExclusive;
    buckets.push({
      start: new Date(start),
      end: new Date(end),
      label: new Intl.DateTimeFormat("en-CA", { month: "short" }).format(month)
    });
    month = nextMonth;
  }
  return buckets;
}

function renderSpendingChart(transactions, range) {
  if (!chartBars || !chartYLabels || !chartXLabels) return;
  const buckets = chartBucketsForRange(range);
  const expenseTotals = buckets.map((bucket) => transactions
    .filter((record) => record.type === "expense" && record.date >= bucket.start && record.date < bucket.end)
    .reduce((sum, record) => sum + record.amountCents, 0));
  const max = Math.max(...expenseTotals);
  const weeklyCents = expenseTotals.reduce((sum, value) => sum + value, 0);

  weeklyTotal.textContent = weeklyCents ? formatMoney(weeklyCents) : "—";
  weeklyEmpty.textContent = `No expense transactions in ${periodDescription()}.`;
  weeklyEmpty.hidden = weeklyCents > 0;
  chartBars.classList.toggle("is-empty", weeklyCents === 0);
  chartBars.replaceChildren();
  chartXLabels.replaceChildren();
  chartYLabels.replaceChildren();

  for (let index = 0; index < buckets.length; index += 1) {
    const bucket = buckets[index];
    const label = document.createElement("span");
    label.textContent = bucket.label;
    const bucketEnd = new Date(bucket.end);
    bucketEnd.setDate(bucketEnd.getDate() - 1);
    label.title = bucket.start.getTime() === bucketEnd.getTime()
      ? new Intl.DateTimeFormat("en-CA", { weekday: "long", month: "short", day: "numeric", year: "numeric" }).format(bucket.start)
      : `${formatDate(bucket.start)} – ${formatDate(bucketEnd)}`;
    chartXLabels.append(label);

    const bar = document.createElement("i");
    const height = max ? Math.max(4, Math.round(expenseTotals[index] / max * 100)) : 0;
    bar.style.setProperty("--bar", `${height}%`);
    bar.title = `${label.title}: ${formatMoney(expenseTotals[index])}`;
    bar.setAttribute("aria-hidden", "true");
    chartBars.append(bar);
  }

  for (const fraction of [1, 2 / 3, 1 / 3, 0]) {
    const tick = document.createElement("span");
    tick.textContent = max ? CAD_WHOLE.format(Math.round(max * fraction) / 100) : "$0";
    chartYLabels.append(tick);
  }

  chartGrid.setAttribute("aria-label", weeklyCents
    ? `Expense totals for ${periodDescription()}, ${formatMoney(weeklyCents)} in total`
    : `No expense transactions in ${periodDescription()}`);
}

function renderCategoryChart(periodTransactions) {
  if (!categoryChart || !categoryLegend) return;
  const totals = new Map();
  for (const record of periodTransactions) {
    if (record.type !== "expense") continue;
    totals.set(record.category, (totals.get(record.category) || 0) + record.amountCents);
  }
  const totalCents = [...totals.values()].reduce((sum, amount) => sum + amount, 0);
  categoryChart.classList.toggle("is-empty", totalCents === 0);
  categoryEmpty.textContent = `No expense transactions in ${periodDescription()}.`;
  categoryEmpty.hidden = totalCents > 0;
  categoryLegend.replaceChildren();

  if (!totalCents) {
    categoryChart.style.background = "";
    categoryChart.querySelector("span").textContent = "—";
    categoryChart.setAttribute("aria-label", `No spending data in ${periodDescription()}`);
    return;
  }

  categoryChart.querySelector("span").textContent = formatMoney(totalCents);
  const sorted = [...totals.entries()].sort((a, b) => b[1] - a[1]);
  const visible = sorted.length > 4
    ? [...sorted.slice(0, 3), ["Other", sorted.slice(3).reduce((sum, entry) => sum + entry[1], 0)]]
    : sorted;
  let start = 0;
  const stops = [];
  const description = [];

  visible.forEach(([name, cents], index) => {
    const percentage = cents / totalCents * 100;
    const end = start + percentage;
    const color = CATEGORY_COLORS[index % CATEGORY_COLORS.length];
    stops.push(`${color} ${start}% ${end}%`);

    const item = document.createElement("li");
    const swatch = document.createElement("i");
    swatch.className = "legend";
    swatch.style.backgroundColor = color;
    const text = document.createElement("span");
    text.textContent = name;
    const amount = document.createElement("strong");
    amount.textContent = `${Math.round(percentage)}%`;
    item.append(swatch, text, amount);
    categoryLegend.append(item);
    description.push(`${name} ${Math.round(percentage)} percent`);
    start = end;
  });

  categoryChart.style.background = `conic-gradient(${stops.join(", ")})`;
  categoryChart.setAttribute("aria-label", `Spending by category: ${description.join(", ")}`);
}

function renderBudgets(records, transactions, monthKey) {
  if (!budgetList) return;
  const currentBudgets = records
    .filter((budget) => budget.monthKey === monthKey && typeof budget.category === "string" && amountToCents(budget.monthlyLimit))
    .sort((a, b) => a.category.localeCompare(b.category));
  if (!currentBudgets.length) {
    showEmpty(budgetList, "No budgets set for this month yet.");
    return;
  }

  const fragment = document.createDocumentFragment();
  for (const budget of currentBudgets.slice(0, 5)) {
    const limit = amountToCents(budget.monthlyLimit);
    const spent = transactions
      .filter((record) => record.type === "expense" && record.category.toLowerCase() === budget.category.toLowerCase())
      .reduce((sum, record) => sum + record.amountCents, 0);
    const row = document.createElement("li");
    const category = document.createElement("span");
    category.textContent = budget.category;
    const amount = document.createElement("strong");
    amount.append(document.createTextNode(formatMoney(spent)));
    const limitText = document.createElement("small");
    limitText.textContent = ` / ${formatMoney(limit)}`;
    amount.append(limitText);
    const bar = document.createElement("i");
    bar.style.setProperty("--fill", `${Math.min(100, spent / limit * 100)}%`);
    row.append(category, amount, bar);
    fragment.append(row);
  }
  budgetList.replaceChildren(fragment);
}

function renderGoals(records) {
  if (!goalsList) return;
  const goals = records.filter((goal) => typeof goal.name === "string" && amountToCents(goal.targetAmount));
  if (!goals.length) {
    showEmpty(goalsList, "No savings goals yet.");
    return;
  }

  const fragment = document.createDocumentFragment();
  goals.slice(0, 5).forEach((goal, index) => {
    const target = amountToCents(goal.targetAmount);
    const saved = amountToCents(goal.savedAmount);
    const row = document.createElement("li");
    const icon = document.createElement("span");
    icon.className = "goal-icon";
    icon.textContent = ["✳", "▤", "✈", "⌂", "▱"][index % 5];
    const details = document.createElement("span");
    details.append(document.createTextNode(goal.name));
    const subline = document.createElement("small");
    subline.textContent = `${formatMoney(saved)} of ${formatMoney(target)}`;
    details.append(subline);
    const percentage = document.createElement("strong");
    percentage.textContent = `${Math.round(saved / target * 100)}%`;
    row.append(icon, details, percentage);
    fragment.append(row);
  });
  goalsList.replaceChildren(fragment);
}

function renderMetrics(transactions, periodTransactions) {
  const allIncome = transactions.filter((record) => record.type === "income").reduce((sum, record) => sum + record.amountCents, 0);
  const allExpenses = transactions.filter((record) => record.type === "expense").reduce((sum, record) => sum + record.amountCents, 0);
  if (!transactions.length) {
    for (const metric of ["balance", "income", "expenses", "savings"]) {
      setMetric(metric, "—", "No recorded transactions yet");
    }
    return;
  }

  const income = periodTransactions.filter((record) => record.type === "income").reduce((sum, record) => sum + record.amountCents, 0);
  const expenses = periodTransactions.filter((record) => record.type === "expense").reduce((sum, record) => sum + record.amountCents, 0);
  const savings = income - expenses;
  setMetric("balance", formatMoney(allIncome - allExpenses), "Net from all recorded transactions");
  setMetric("income", formatMoney(income), `Income ${metricPeriodDescription()}`, income > 0);
  setMetric("expenses", formatMoney(expenses), `Expenses ${metricPeriodDescription()}`);
  setMetric("savings", formatMoney(savings), `Income minus expenses ${metricPeriodDescription()}`, savings >= 0);
}

function clearChartsAfterError() {
  weeklyTotal.textContent = "—";
  weeklyEmpty.hidden = false;
  chartBars.replaceChildren();
  chartBars.classList.add("is-empty");
  chartXLabels.replaceChildren();
  chartYLabels.replaceChildren();
  chartGrid.setAttribute("aria-label", "Spending chart unavailable");

  categoryChart.classList.add("is-empty");
  categoryChart.style.background = "";
  categoryChart.querySelector("span").textContent = "—";
  categoryChart.setAttribute("aria-label", "Spending categories unavailable");
  categoryLegend.replaceChildren();
  categoryEmpty.hidden = false;
}

function updateIdentity(user) {
  const name = user.displayName?.trim() || user.email?.split("@")[0] || "Student";
  const firstName = name.split(/\s+/)[0];
  const greeting = document.querySelector("[data-dashboard-greeting]");
  const userName = document.querySelector("[data-user-name]");
  const avatar = document.querySelector("[data-user-avatar]");
  if (greeting) greeting.textContent = `Good morning, ${firstName}!`;
  if (userName) userName.textContent = name;
  if (avatar) avatar.textContent = name.split(/\s+/).slice(0, 2).map((part) => part.charAt(0).toUpperCase()).join("");
}

function renderSelectedPeriod() {
  if (!dashboardRecordsLoaded) return;
  const periodTransactions = transactionsInRange(validTransactions, activeRange);
  const now = new Date();
  const currentMonthTransactions = validTransactions.filter((record) => isSameMonth(record.date, now.getFullYear(), now.getMonth()));

  updatePeriodControls();
  renderMetrics(validTransactions, periodTransactions);
  renderRecentTransactions(periodTransactions);
  renderSpendingChart(periodTransactions, activeRange);
  renderCategoryChart(periodTransactions);
  renderBudgets(dashboardBudgets, currentMonthTransactions, monthKeyFor(now));
}

function applyPresetPeriod(period) {
  activePeriod = period;
  activeRange = getPresetRange(period);
  updateCalendarInputs();
  updatePeriodControls();
  closeFilter(calendarToggle, calendarMenu);
  closeFilter(periodToggle, periodMenu);
  renderSelectedPeriod();
  periodToggle.focus();
}

calendarToggle?.addEventListener("click", () => {
  openFilter(calendarToggle, calendarMenu, periodToggle, periodMenu);
});

periodToggle?.addEventListener("click", () => {
  openFilter(periodToggle, periodMenu, calendarToggle, calendarMenu);
});

periodOptions.forEach((option) => {
  option.addEventListener("click", () => applyPresetPeriod(option.dataset.periodOption));
});

rangeStartInput?.addEventListener("change", () => {
  rangeEndInput.min = rangeStartInput.value;
  rangeError.hidden = true;
});

rangeEndInput?.addEventListener("change", () => {
  rangeStartInput.max = rangeEndInput.value;
  rangeError.hidden = true;
});

calendarMenu?.addEventListener("submit", (event) => {
  event.preventDefault();
  const start = dateFromInput(rangeStartInput.value);
  const end = dateFromInput(rangeEndInput.value);
  if (!start || !end || start > end) {
    rangeError.textContent = "Choose a valid date range with the start date before or equal to the end date.";
    rangeError.hidden = false;
    return;
  }

  activePeriod = "custom";
  activeRange = { start, end };
  updatePeriodControls();
  closeFilter(calendarToggle, calendarMenu);
  renderSelectedPeriod();
  calendarToggle.focus();
});

document.addEventListener("click", (event) => {
  if (!calendarFilter?.contains(event.target)) closeFilter(calendarToggle, calendarMenu);
  if (!periodFilter?.contains(event.target)) closeFilter(periodToggle, periodMenu);
});

document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  if (!calendarMenu.hidden) {
    closeFilter(calendarToggle, calendarMenu);
    calendarToggle.focus();
  }
  if (!periodMenu.hidden) {
    closeFilter(periodToggle, periodMenu);
    periodToggle.focus();
  }
});

async function loadDashboard() {
  if (!activeUser) return;
  setState("Loading your financial data…");
  try {
    const records = await loadDashboardRecords();
    validTransactions = normalizeTransactions(records.transactions);
    dashboardBudgets = records.budgets;
    dashboardGoals = records.goals;
    dashboardRecordsLoaded = true;
    const invalidCount = records.transactions.length - validTransactions.length;

    renderSelectedPeriod();
    renderGoals(dashboardGoals);

    if (invalidCount) {
      setState("Some transaction records are incomplete and were left out of your totals.", "warning");
    } else {
      setState("");
    }
  } catch (error) {
    console.error("PocketPal dashboard data load failed:", error);
    setMetric("balance", "—", "Data unavailable");
    setMetric("income", "—", "Data unavailable");
    setMetric("expenses", "—", "Data unavailable");
    setMetric("savings", "—", "Data unavailable");
    showEmpty(transactionList, "Could not load transactions.");
    showEmpty(budgetList, "Could not load budgets.");
    showEmpty(goalsList, "Could not load savings goals.");
    clearChartsAfterError();
    setState("We couldn't load your financial data. Check your connection and Firestore access rules, then retry.", "error", true);
  }
}

retryButton?.addEventListener("click", loadDashboard);

onAuthStateChanged(auth, (user) => {
  if (!user) return;
  activeUser = user;
  updateIdentity(user);
  loadDashboard();
});

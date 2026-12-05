import { auth } from "./firebase.js";
import { listUserRecords } from "./data.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";

const CAD = new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD" });
const CATEGORY_COLORS = ["#6477ff", "#9b6bff", "#54c9e8", "#ff7185", "#43d6a0"];
const $ = (selector) => document.querySelector(selector);

const periodSelect = $("[data-report-period]");
const stateNode = $("[data-reports-state]");
const errorNode = $("[data-reports-error]");
const contentNode = $("[data-reports-content]");
const monthBarsNode = $("[data-month-bars]");
const monthLabelsNode = $("[data-month-labels]");
const chartNode = $("[data-income-expense-chart]");
const categoryListNode = $("[data-report-categories]");
const categoryEmptyNode = $("[data-category-chart-empty]");
const chartEmptyNode = $("[data-chart-empty]");
const insightsNode = $("[data-report-insights]");

let activeUser = null;
let allTransactions = [];
let allBudgets = [];

function dateFromValue(value) {
  if (value == null) return null;
  const date = value && typeof value.toDate === "function" ? value.toDate() : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function toCents(value) {
  const amount = Number(value);
  return Number.isFinite(amount) && amount > 0 ? Math.round(amount * 100) : 0;
}

function money(cents) {
  return CAD.format(cents / 100);
}

function monthKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function shiftMonth(date, amount) {
  return new Date(date.getFullYear(), date.getMonth() + amount, 1);
}

function monthLabel(date, short = false) {
  return new Intl.DateTimeFormat("en-CA", { month: short ? "short" : "long", ...(short ? {} : { year: "numeric" }) }).format(date);
}

function makePeriod(size, now = new Date()) {
  const currentMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  const start = shiftMonth(currentMonth, 1 - size);
  const endExclusive = shiftMonth(currentMonth, 1);
  const months = Array.from({ length: size }, (_, index) => shiftMonth(start, index));
  const previousStart = shiftMonth(start, -size);
  return { size, start, endExclusive, months, previousStart, label: size === 1 ? monthLabel(currentMonth) : `Last ${size} months` };
}

function inRange(date, start, endExclusive) {
  return date >= start && date < endExclusive;
}

function transactionsInRange(transactions, start, endExclusive) {
  return transactions.filter((record) => inRange(record.date, start, endExclusive));
}

function sumType(transactions, type) {
  return transactions.filter((record) => record.type === type).reduce((sum, record) => sum + record.amountCents, 0);
}

function setIdentity(user) {
  const name = user.displayName?.trim() || user.email?.split("@")[0] || "Student";
  const nameNode = $("[data-user-name]");
  const avatar = $("[data-user-avatar]");
  if (nameNode) nameNode.textContent = name;
  if (avatar) avatar.textContent = name.split(/\s+/).slice(0, 2).map((part) => part.charAt(0).toUpperCase()).join("");
}

function setLoading() {
  stateNode.textContent = "Loading your reports…";
  stateNode.className = "reports-state";
  stateNode.hidden = false;
  errorNode.hidden = true;
  contentNode.hidden = true;
}

function setError() {
  stateNode.hidden = true;
  errorNode.hidden = false;
  contentNode.hidden = true;
}

function setPeriodMessage(period, hasAnyTransactions) {
  stateNode.replaceChildren();
  if (!hasAnyTransactions) {
    stateNode.append(document.createTextNode("No transactions yet. Add income or expenses to see your reports. "));
    const link = document.createElement("a");
    link.href = "expenses.html";
    link.textContent = "Go to Expenses";
    stateNode.append(link);
    stateNode.classList.add("is-empty");
    stateNode.hidden = false;
    return;
  }
  const hasPeriodTransactions = transactionsInRange(allTransactions, period.start, period.endExclusive).length > 0;
  if (hasPeriodTransactions) {
    stateNode.hidden = true;
    return;
  }
  stateNode.textContent = `No transactions were recorded in ${period.label.toLocaleLowerCase()}.`;
  stateNode.className = "reports-state is-empty";
  stateNode.hidden = false;
}

function renderSummary(period, currentTransactions, previousTransactions) {
  const income = sumType(currentTransactions, "income");
  const expenses = sumType(currentTransactions, "expense");
  const previousIncome = sumType(previousTransactions, "income");
  const previousExpenses = sumType(previousTransactions, "expense");
  $("[data-report-income]").textContent = money(income);
  $("[data-report-expenses]").textContent = money(expenses);
  $("[data-report-net]").textContent = money(income - expenses);
  $("[data-report-income-compare]").textContent = comparisonCaption(income, previousIncome, "income", period);
  $("[data-report-expenses-compare]").textContent = expenses > 0
    ? `Expenses were recorded in ${period.label.toLocaleLowerCase()}.`
    : "No expenses recorded in the selected period.";
  $("[data-report-net-caption]").textContent = `Net for ${period.label.toLocaleLowerCase()}`;
}

function comparisonCaption(current, previous, metric, period) {
  const priorLabel = period.size === 1 ? "last month" : `previous ${period.size} months`;
  if (previous === 0) return current > 0 ? `No ${metric} recorded in the ${priorLabel}` : `No ${metric} in the ${priorLabel}`;
  const change = ((current - previous) / previous) * 100;
  const direction = change > 0 ? "up" : change < 0 ? "down" : "unchanged";
  return direction === "unchanged"
    ? `Unchanged from the ${priorLabel}`
    : `${Math.abs(Math.round(change))}% ${direction} from the ${priorLabel}`;
}

function totalsByMonth(transactions, months) {
  return months.map((month) => {
    const key = monthKey(month);
    const inMonth = transactions.filter((record) => monthKey(record.date) === key);
    return { month, income: sumType(inMonth, "income"), expenses: sumType(inMonth, "expense") };
  });
}

function renderMonthlyChart(currentTransactions, period) {
  const monthlyTotals = totalsByMonth(currentTransactions, period.months);
  const maximum = Math.max(0, ...monthlyTotals.flatMap((item) => [item.income, item.expenses]));
  monthBarsNode.replaceChildren();
  monthLabelsNode.replaceChildren();
  const accessibleDescription = [];

  monthlyTotals.forEach(({ month, income, expenses }) => {
    const group = document.createElement("div");
    group.className = "report-month-group";
    const pair = document.createElement("div");
    pair.className = "report-bar-pair";
    for (const [type, amount] of [["income", income], ["expense", expenses]]) {
      const bar = document.createElement("span");
      bar.className = `report-bar ${type}`;
      const height = maximum ? Math.max(amount > 0 ? 3 : 0, amount / maximum * 100) : 0;
      bar.style.height = `${height}%`;
      bar.title = `${type === "income" ? "Income" : "Expenses"}, ${monthLabel(month)}: ${money(amount)}`;
      pair.append(bar);
    }
    group.append(pair);
    monthBarsNode.append(group);

    const label = document.createElement("span");
    label.textContent = monthLabel(month, true);
    label.title = monthLabel(month);
    monthLabelsNode.append(label);
    accessibleDescription.push(`${monthLabel(month)}: income ${money(income)}, expenses ${money(expenses)}`);
  });

  const hasSpending = monthlyTotals.some((item) => item.income > 0 || item.expenses > 0);
  chartNode.setAttribute("aria-label", hasSpending ? accessibleDescription.join(". ") : "No income or expense transactions in this period.");
  chartEmptyNode.hidden = hasSpending;
}

function categoryTotals(transactions) {
  const totals = new Map();
  for (const record of transactions) {
    if (record.type !== "expense") continue;
    const category = record.category.trim() || "Uncategorized";
    totals.set(category, (totals.get(category) || 0) + record.amountCents);
  }
  return [...totals.entries()].sort((a, b) => b[1] - a[1]);
}

function renderCategories(currentTransactions) {
  const sorted = categoryTotals(currentTransactions);
  categoryListNode.replaceChildren();
  categoryEmptyNode.hidden = sorted.length > 0;
  if (!sorted.length) return;

  const visible = sorted.length > 5
    ? [...sorted.slice(0, 4), ["Other", sorted.slice(4).reduce((sum, [, value]) => sum + value, 0)]]
    : sorted;
  const max = visible[0][1];
  visible.forEach(([category, amount], index) => {
    const row = document.createElement("div");
    row.className = "report-category-row";
    row.style.setProperty("--category-color", CATEGORY_COLORS[index % CATEGORY_COLORS.length]);
    const labelRow = document.createElement("div");
    labelRow.className = "report-category-label-row";
    const name = document.createElement("span");
    name.textContent = category;
    const value = document.createElement("strong");
    value.textContent = money(amount);
    labelRow.append(name, value);
    const track = document.createElement("div");
    track.className = "report-category-track";
    track.setAttribute("role", "progressbar");
  track.setAttribute("aria-label", `${category} spending compared with the highest-spending category`);
    track.setAttribute("aria-valuemin", "0");
    track.setAttribute("aria-valuemax", "100");
    const share = amount / max * 100;
    track.setAttribute("aria-valuenow", String(Math.round(share)));
    const fill = document.createElement("span");
    fill.style.width = `${share}%`;
    track.append(fill);
    row.append(labelRow, track);
    categoryListNode.append(row);
  });
}

function addInsight(tone, title, detail, link = null) {
  const card = document.createElement("article");
  card.className = "report-insight-card";
  card.dataset.tone = tone;
  const kicker = document.createElement("span");
  kicker.className = "report-insight-kicker";
  kicker.textContent = "✧  INSIGHT";
  const heading = document.createElement("h3");
  heading.textContent = title;
  const copy = document.createElement("p");
  copy.textContent = detail;
  card.append(kicker, heading, copy);
  if (link) {
    const action = document.createElement("a");
    action.href = link.href;
    action.textContent = link.label;
    card.append(action);
  }
  insightsNode.append(card);
}

function renderInsights(currentTransactions, previousTransactions, period) {
  insightsNode.replaceChildren();
  const categories = categoryTotals(currentTransactions);
  if (categories.length) {
    const [category, amount] = categories[0];
    const total = categories.reduce((sum, [, value]) => sum + value, 0);
    const share = Math.round(amount / total * 100);
    addInsight("green", `${category} is your top spending category.`, `${money(amount)} of expenses in ${period.label.toLocaleLowerCase()} (${share}% of your spending).`);
  } else {
    addInsight("green", "No spending to rank yet.", "Expense categories will appear here after you record a transaction.");
  }

  const currentExpenses = sumType(currentTransactions, "expense");
  const previousExpenses = sumType(previousTransactions, "expense");
  if (previousExpenses > 0) {
    const change = Math.round(Math.abs((currentExpenses - previousExpenses) / previousExpenses * 100));
    const comparisonPeriod = period.size === 1 ? "last month" : `the previous ${period.size} months`;
    if (currentExpenses === previousExpenses) {
      addInsight("coral", "Your expenses stayed the same.", `No change compared with ${comparisonPeriod}.`);
    } else {
      const relation = currentExpenses < previousExpenses ? "decreased" : "increased";
      addInsight("coral", `Your expenses ${relation} by ${change}%.`, `Compared with ${comparisonPeriod}.`);
    }
  } else {
    addInsight("coral", "No previous spending to compare.", "A comparison will appear after you have transactions in both periods.");
  }

  const periodKeys = new Set(period.months.map(monthKey));
  const budgets = allBudgets.filter((budget) => periodKeys.has(budget.monthKey));
  if (budgets.length) {
    const limits = budgets.reduce((sum, budget) => sum + budget.limitCents, 0);
    addInsight("blue", `You set ${budgets.length} budget limit${budgets.length === 1 ? "" : "s"}.`, `${money(limits)} in category limits across ${period.label.toLocaleLowerCase()}.`, { href: "budgets.html", label: "Review budgets →" });
  } else {
    addInsight("blue", "No budgets in this period.", "Add category limits to compare planned spending with your actual expenses.", { href: "budgets.html", label: "Create a budget →" });
  }
}

function renderReports() {
  const size = Number(periodSelect.value);
  const period = makePeriod(size);
  const currentTransactions = transactionsInRange(allTransactions, period.start, period.endExclusive);
  const previousTransactions = transactionsInRange(allTransactions, period.previousStart, period.start);
  renderSummary(period, currentTransactions, previousTransactions);
  renderMonthlyChart(currentTransactions, period);
  renderCategories(currentTransactions);
  renderInsights(currentTransactions, previousTransactions, period);
  setPeriodMessage(period, allTransactions.length > 0);
  contentNode.hidden = false;
  errorNode.hidden = true;
}

async function loadReports() {
  if (!activeUser) return;
  setLoading();
  try {
    const [transactionRecords, budgetRecords] = await Promise.all([
      listUserRecords("transactions"),
      listUserRecords("budgets")
    ]);
    allTransactions = transactionRecords.flatMap((record) => {
      const date = dateFromValue(record.date);
      const amountCents = toCents(record.amount);
      const category = typeof record.category === "string" ? record.category.trim() : "";
      if (!date || !amountCents || !["income", "expense"].includes(record.type)) return [];
      return [{ ...record, date, amountCents, category }];
    });
    allBudgets = budgetRecords.flatMap((record) => {
      const limitCents = toCents(record.monthlyLimit);
      if (!limitCents || typeof record.monthKey !== "string" || typeof record.category !== "string") return [];
      return [{ ...record, limitCents }];
    });
    renderReports();
  } catch (error) {
    console.error("PocketPal reports data load failed:", error);
    setError();
  }
}

periodSelect.addEventListener("change", renderReports);
$("[data-retry-reports]").addEventListener("click", loadReports);

onAuthStateChanged(auth, (user) => {
  if (!user) return;
  activeUser = user;
  setIdentity(user);
  loadReports();
});

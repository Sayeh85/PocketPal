import { auth } from "./firebase.js";
import {
  createUserRecord,
  deleteUserRecord,
  listUserRecords,
  serverTimestamp,
  updateUserRecord
} from "./data.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";

const CAD = new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD" });
const $ = (selector) => document.querySelector(selector);

const monthInput = $("[data-selected-month]");
const stateNode = $("[data-budgets-state]");
const errorNode = $("[data-budgets-error]");
const summaryNode = $("[data-monthly-summary]");
const cardsNode = $("[data-budget-cards]");
const dialog = $("[data-budget-dialog]");
const form = $("[data-budget-form]");
const formFeedback = $("[data-budget-form-feedback]");
const saveButton = $("[data-save-budget]");

let activeUser = null;
let budgets = [];
let expenses = [];
let editingId = null;

function monthKeyFromDate(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function monthLabel(monthKey) {
  const [year, month] = monthKey.split("-").map(Number);
  return new Intl.DateTimeFormat("en-CA", { month: "long", year: "numeric" }).format(new Date(year, month - 1, 1));
}

function dateFromValue(value) {
  if (value == null) return null;
  const date = value && typeof value.toDate === "function" ? value.toDate() : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function money(amount) {
  return CAD.format(amount);
}

function percentage(spent, limit) {
  return limit > 0 ? spent / limit * 100 : 0;
}

function amountHasCentPrecision(amount) {
  const remainder = (amount * 100) % 1;
  return remainder < 0.000001 || remainder > 0.999999;
}

function setLoading() {
  stateNode.textContent = "Loading your budgets…";
  stateNode.hidden = false;
  errorNode.hidden = true;
  summaryNode.hidden = true;
  cardsNode.replaceChildren();
}

function setError() {
  stateNode.hidden = true;
  errorNode.hidden = false;
  summaryNode.hidden = true;
  cardsNode.replaceChildren();
}

function updateIdentity(user) {
  const name = user.displayName?.trim() || user.email?.split("@")[0] || "Student";
  const nameNode = $("[data-user-name]");
  const avatar = $("[data-user-avatar]");
  if (nameNode) nameNode.textContent = name;
  if (avatar) avatar.textContent = name.split(/\s+/).slice(0, 2).map((part) => part.charAt(0).toUpperCase()).join("");
}

function getMonthBudgets() {
  return budgets.filter((budget) => budget.monthKey === monthInput.value)
    .sort((a, b) => a.category.localeCompare(b.category));
}

function spentForCategory(category, monthKey) {
  return expenses
    .filter((record) => record.type === "expense"
      && monthKeyFromDate(record.date) === monthKey
      && record.category.trim().toLocaleLowerCase() === category.trim().toLocaleLowerCase())
    .reduce((total, record) => total + record.amount, 0);
}

function makeProgressTrack(spent, limit, label) {
  const track = document.createElement("div");
  track.className = "budget-progress-track";
  track.setAttribute("role", "progressbar");
  track.setAttribute("aria-label", label);
  track.setAttribute("aria-valuemin", "0");
  track.setAttribute("aria-valuemax", "100");
  const used = percentage(spent, limit);
  track.setAttribute("aria-valuenow", String(Math.min(100, Math.round(used))));
  track.setAttribute("aria-valuetext", `${Math.round(used)} percent used`);
  const fill = document.createElement("span");
  fill.className = used >= 100 ? "is-over" : used >= 80 ? "is-near-limit" : "";
  fill.style.width = `${Math.min(100, used)}%`;
  track.append(fill);
  return track;
}

function makeBudgetCard(budget, monthKey) {
  const spent = spentForCategory(budget.category, monthKey);
  const remaining = budget.monthlyLimit - spent;
  const used = percentage(spent, budget.monthlyLimit);
  const card = document.createElement("article");
  card.className = "budget-category-card";

  const heading = document.createElement("div");
  heading.className = "budget-category-card-heading";
  const category = document.createElement("h3");
  category.textContent = budget.category;
  heading.append(category);

  const limitRow = document.createElement("div");
  limitRow.className = "budget-limit-row";
  const limitLabel = document.createElement("span");
  limitLabel.textContent = "Monthly limit";
  const limitValue = document.createElement("strong");
  limitValue.textContent = money(budget.monthlyLimit);
  limitRow.append(limitLabel, limitValue);

  const spentRow = document.createElement("div");
  spentRow.className = "budget-spent-row";
  const spentValue = document.createElement("strong");
  spentValue.textContent = `${money(spent)} spent`;
  const percentValue = document.createElement("span");
  percentValue.className = used >= 100 ? "is-over" : used >= 80 ? "is-near-limit" : "";
  percentValue.textContent = `${Math.round(used)}% used`;
  spentRow.append(spentValue, percentValue);

  const progress = makeProgressTrack(spent, budget.monthlyLimit, `${budget.category} budget used`);
  const remainingLine = document.createElement("p");
  remainingLine.className = remaining < 0 ? "budget-remaining is-over" : "budget-remaining";
  remainingLine.textContent = remaining < 0 ? `Over budget by ${money(Math.abs(remaining))}` : `${money(remaining)} remaining`;

  const actions = document.createElement("div");
  actions.className = "budget-card-actions";
  const edit = document.createElement("button");
  edit.type = "button";
  edit.className = "budget-card-link";
  edit.dataset.editBudget = budget.id;
  edit.textContent = "Edit budget";
  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "budget-card-link is-delete";
  remove.dataset.deleteBudget = budget.id;
  remove.textContent = "Delete";
  remove.setAttribute("aria-label", `Delete ${budget.category} budget`);
  actions.append(edit, remove);

  card.append(heading, limitRow, spentRow, progress, remainingLine, actions);
  return card;
}

function renderSummary(monthBudgets) {
  if (!monthBudgets.length) {
    summaryNode.hidden = true;
    return;
  }

  const totalLimit = monthBudgets.reduce((sum, budget) => sum + budget.monthlyLimit, 0);
  const uniqueCategories = [...new Set(monthBudgets.map((budget) => budget.category.toLocaleLowerCase()))];
  const totalSpent = uniqueCategories.reduce((sum, category) => {
    const budget = monthBudgets.find((item) => item.category.toLocaleLowerCase() === category);
    return sum + (budget ? spentForCategory(budget.category, monthInput.value) : 0);
  }, 0);
  const remaining = totalLimit - totalSpent;
  const used = percentage(totalSpent, totalLimit);
  $("[data-total-budget]").textContent = money(totalLimit);
  $("[data-total-spent]").textContent = money(totalSpent);
  $("[data-total-remaining-copy]").textContent = remaining < 0
    ? `Over budget by ${money(Math.abs(remaining))}`
    : `${money(remaining)} remaining`;
  const totalProgress = $("[data-total-progress]");
  totalProgress.setAttribute("aria-valuenow", String(Math.min(100, Math.round(used))));
  totalProgress.setAttribute("aria-valuetext", `${Math.round(used)} percent of the monthly budget used`);
  $("[data-total-progress-fill]").style.width = `${Math.min(100, used)}%`;
  $("[data-total-progress-fill]").classList.toggle("is-over", used >= 100);
  $("[data-total-progress-fill]").classList.toggle("is-near-limit", used >= 80 && used < 100);
  $("[data-total-progress-label]").textContent = remaining < 0
    ? `${Math.round(used)}% of your monthly budget used · over limit`
    : `${Math.round(used)}% of your monthly budget used`;
  summaryNode.hidden = false;
}

function renderBudgets() {
  const monthKey = monthInput.value;
  const monthBudgets = getMonthBudgets();
  renderSummary(monthBudgets);
  stateNode.replaceChildren();
  if (!monthBudgets.length) {
    const copy = document.createElement("span");
    copy.textContent = `No budgets for ${monthLabel(monthKey)} yet. Create a category budget to get started.`;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "button-primary empty-budget-button";
    button.dataset.openBudget = "";
    button.textContent = "Create your first budget";
    stateNode.append(copy, button);
    stateNode.className = "budgets-state is-empty";
    stateNode.hidden = false;
    cardsNode.replaceChildren();
    return;
  }

  stateNode.hidden = true;
  cardsNode.replaceChildren(...monthBudgets.map((budget) => makeBudgetCard(budget, monthKey)));
}

async function loadBudgetData() {
  if (!activeUser) return;
  setLoading();
  try {
    const [budgetRecords, transactionRecords] = await Promise.all([
      listUserRecords("budgets"),
      listUserRecords("transactions")
    ]);
    budgets = budgetRecords.filter((record) => typeof record.category === "string"
      && record.category.trim()
      && typeof record.monthKey === "string"
      && Number.isFinite(Number(record.monthlyLimit))
      && Number(record.monthlyLimit) > 0)
      .map((record) => ({ ...record, category: record.category.trim(), monthlyLimit: Number(record.monthlyLimit) }));
    expenses = transactionRecords.flatMap((record) => {
      const date = dateFromValue(record.date);
      const amount = Number(record.amount);
      if (!date || record.type !== "expense" || !Number.isFinite(amount) || amount <= 0 || typeof record.category !== "string") return [];
      return [{ ...record, date, amount, category: record.category.trim() }];
    });
    renderBudgets();
  } catch (error) {
    console.error("PocketPal budgets data load failed:", error);
    setError();
  }
}

function openBudget(budget = null) {
  editingId = budget?.id || null;
  form.reset();
  formFeedback.textContent = "";
  formFeedback.classList.remove("is-error");
  $("[data-budget-dialog-title]").textContent = editingId ? "Edit budget" : "Create budget";
  saveButton.textContent = editingId ? "Save changes" : "Save budget";
  form.elements.namedItem("category").value = budget?.category || "";
  form.elements.namedItem("monthlyLimit").value = budget ? budget.monthlyLimit.toFixed(2) : "";
  $("[data-budget-form-month]").textContent = monthLabel(monthInput.value);
  dialog.showModal();
  form.elements.namedItem("category").focus();
}

function showFormError(message) {
  formFeedback.textContent = message;
  formFeedback.classList.add("is-error");
}

function validateBudget(categoryValue, amountValue, currentId = null) {
  const category = categoryValue.trim();
  if (!category || category.length > 80) return "Category must be between 1 and 80 characters.";
  const amount = Number(amountValue);
  if (!Number.isFinite(amount) || amount < 0.01 || amount > 10000000) return "Enter a monthly limit between $0.01 and $10,000,000.";
  if (!amountHasCentPrecision(amount)) return "Enter a monthly limit in whole cents, such as 250.00.";
  const duplicate = budgets.some((budget) => budget.id !== currentId
    && budget.monthKey === monthInput.value
    && budget.category.toLocaleLowerCase() === category.toLocaleLowerCase());
  if (duplicate) return "A budget for this category already exists for this month.";
  return null;
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!form.reportValidity() || !activeUser) return;
  const category = form.elements.namedItem("category").value.trim();
  const amountValue = form.elements.namedItem("monthlyLimit").value;
  const validationError = validateBudget(category, amountValue, editingId);
  if (validationError) {
    showFormError(validationError);
    return;
  }

  const isEditing = Boolean(editingId);
  const fields = {
    category,
    monthlyLimit: Number(amountValue),
    monthKey: monthInput.value,
    updatedAt: serverTimestamp()
  };
  saveButton.disabled = true;
  saveButton.textContent = isEditing ? "Saving…" : "Creating…";
  formFeedback.textContent = "";
  formFeedback.classList.remove("is-error");
  try {
    if (editingId) await updateUserRecord("budgets", editingId, fields);
    else await createUserRecord("budgets", fields);
    editingId = null;
    dialog.close();
    await loadBudgetData();
  } catch (error) {
    console.error("PocketPal budget save failed:", error);
    showFormError("We couldn’t save this budget. Check the category, amount, and Firestore access, then try again.");
  } finally {
    saveButton.disabled = false;
    saveButton.textContent = isEditing ? "Save changes" : "Save budget";
  }
});

document.addEventListener("click", async (event) => {
  if (event.target.closest("[data-open-budget]")) {
    openBudget();
    return;
  }
  if (event.target.closest("[data-close-budget]")) {
    dialog.close();
    return;
  }
  const editButton = event.target.closest("[data-edit-budget]");
  if (editButton) {
    const budget = budgets.find((item) => item.id === editButton.dataset.editBudget);
    if (budget) openBudget(budget);
    return;
  }
  const deleteButton = event.target.closest("[data-delete-budget]");
  if (deleteButton) {
    const budget = budgets.find((item) => item.id === deleteButton.dataset.deleteBudget);
    if (!budget || !window.confirm(`Delete the ${budget.category} budget for ${monthLabel(budget.monthKey)}? This cannot be undone.`)) return;
    deleteButton.disabled = true;
    try {
      await deleteUserRecord("budgets", budget.id);
      await loadBudgetData();
    } catch (error) {
      console.error("PocketPal budget delete failed:", error);
      setError();
    }
  }
});

monthInput.addEventListener("change", () => {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(monthInput.value)) return;
  renderBudgets();
});
$("[data-retry-budgets]").addEventListener("click", loadBudgetData);
dialog.addEventListener("click", (event) => {
  if (event.target === dialog) dialog.close();
});

monthInput.value = monthKeyFromDate(new Date());
onAuthStateChanged(auth, (user) => {
  if (!user) return;
  activeUser = user;
  updateIdentity(user);
  loadBudgetData();
});

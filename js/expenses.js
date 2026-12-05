import { auth } from "./firebase.js";
import { createUserRecord, deleteUserRecord, listUserRecords, updateUserRecord } from "./data.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";

const CAD = new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD" });
const PAGE_SIZE = 10;
const $ = (selector) => document.querySelector(selector);

const tableWrap = $("[data-expenses-table-wrap]");
const rowsNode = $("[data-transaction-rows]");
const stateNode = $("[data-expenses-state]");
const errorNode = $("[data-expenses-error]");
const paginationNode = $("[data-expenses-pagination]");
const paginationSummary = $("[data-pagination-summary]");
const paginationControls = $("[data-pagination-controls]");
const searchInput = $("[data-transaction-search]");
const typeFilter = $("[data-type-filter]");
const categoryFilter = $("[data-category-filter]");
const dateFilter = $("[data-date-filter]");
const customDateRange = $("[data-custom-date-range]");
const dateFrom = $("[data-date-from]");
const dateTo = $("[data-date-to]");
const dialog = $("[data-transaction-dialog]");
const form = $("[data-transaction-form]");
const formFeedback = $("[data-form-feedback]");
const submitButton = $("[data-save-transaction]");

let activeUser = null;
let transactions = [];
let currentPage = 1;
let editingId = null;

function dateFromValue(value) {
  if (value == null) return null;
  const date = value && typeof value.toDate === "function" ? value.toDate() : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function dateInputValue(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function dateKey(date) {
  return dateInputValue(date);
}

function formatDate(date) {
  const now = new Date();
  const today = dateKey(date) === dateKey(now);
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  const prefix = today ? "Today" : dateKey(date) === dateKey(yesterday) ? "Yesterday" : new Intl.DateTimeFormat("en-CA", { month: "short", day: "numeric" }).format(date);
  const time = new Intl.DateTimeFormat("en-CA", { hour: "numeric", minute: "2-digit" }).format(date);
  return `${prefix}, ${time}`;
}

function money(value) {
  return CAD.format(value);
}

function formatAmount(amount) {
  const value = Number(amount);
  return Number.isFinite(value) ? money(value) : "—";
}

function normalizeTransaction(record) {
  const date = dateFromValue(record.date);
  const amount = Number(record.amount);
  const type = record.type === "income" || record.type === "expense" ? record.type : null;
  const description = typeof record.description === "string" ? record.description.trim() : "";
  const category = typeof record.category === "string" ? record.category.trim() : "";
  const paymentMethod = typeof record.paymentMethod === "string" ? record.paymentMethod.trim() : "";
  if (!date || !Number.isFinite(amount) || amount <= 0 || !type || !description || !category) return null;
  return { ...record, date, amount, type, description, category, paymentMethod };
}

function setLoading(message) {
  stateNode.textContent = message;
  stateNode.hidden = false;
  stateNode.className = "expenses-state";
  tableWrap.hidden = true;
  paginationNode.hidden = true;
  errorNode.hidden = true;
}

function setError() {
  $("[data-summary-spent]").textContent = "—";
  $("[data-summary-count]").textContent = "—";
  $("[data-summary-category]").textContent = "—";
  $("[data-summary-category-total]").textContent = "Data unavailable";
  stateNode.hidden = true;
  tableWrap.hidden = true;
  paginationNode.hidden = true;
  errorNode.hidden = false;
}

function setEmptyMessage(message, showAdd = false) {
  stateNode.replaceChildren();
  const text = document.createElement("span");
  text.textContent = message;
  stateNode.append(text);
  if (showAdd) {
    const button = document.createElement("button");
    button.className = "button-primary empty-add-button";
    button.type = "button";
    button.dataset.openTransaction = "";
    button.textContent = "Add your first transaction";
    stateNode.append(button);
  }
  stateNode.hidden = false;
  stateNode.className = "expenses-state is-empty";
  tableWrap.hidden = true;
  paginationNode.hidden = true;
}

function updateIdentity(user) {
  const name = user.displayName?.trim() || user.email?.split("@")[0] || "Student";
  const userName = $("[data-user-name]");
  const avatar = $("[data-user-avatar]");
  if (userName) userName.textContent = name;
  if (avatar) avatar.textContent = name.split(/\s+/).slice(0, 2).map((part) => part.charAt(0).toUpperCase()).join("");
}

function renderSummary(records) {
  const now = new Date();
  const monthly = records.filter((record) => record.date.getFullYear() === now.getFullYear() && record.date.getMonth() === now.getMonth());
  const spent = monthly.filter((record) => record.type === "expense").reduce((sum, record) => sum + record.amount, 0);
  const categoryTotals = new Map();
  for (const record of monthly) {
    if (record.type !== "expense") continue;
    categoryTotals.set(record.category, (categoryTotals.get(record.category) || 0) + record.amount);
  }
  const topCategory = [...categoryTotals.entries()].sort((a, b) => b[1] - a[1])[0];
  $("[data-summary-spent]").textContent = money(spent);
  $("[data-summary-count]").textContent = String(monthly.length);
  $("[data-summary-category]").textContent = topCategory?.[0] || "—";
  $("[data-summary-category-total]").textContent = topCategory ? money(topCategory[1]) : "No expenses this month";
}

function updateCategoryOptions() {
  const selected = categoryFilter.value;
  const categories = [...new Set(transactions.map((record) => record.category).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b));
  categoryFilter.replaceChildren(new Option("All categories", "all"));
  for (const category of categories) categoryFilter.add(new Option(category, category));
  if (categories.includes(selected)) categoryFilter.value = selected;
}

function dateMatches(record, filter, now) {
  const key = dateKey(record.date);
  if (filter === "today") return key === dateKey(now);
  if (filter === "7days" || filter === "30days") {
    const days = filter === "7days" ? 7 : 30;
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - (days - 1));
    return record.date >= start && record.date <= now;
  }
  if (filter === "month") return record.date.getFullYear() === now.getFullYear() && record.date.getMonth() === now.getMonth();
  if (filter === "custom") {
    return (!dateFrom.value || key >= dateFrom.value) && (!dateTo.value || key <= dateTo.value);
  }
  return true;
}

function getFilteredTransactions() {
  const query = searchInput.value.trim().toLocaleLowerCase();
  const type = typeFilter.value;
  const category = categoryFilter.value;
  const range = dateFilter.value;
  const now = new Date();
  return transactions.filter((record) => {
    if (type !== "all" && record.type !== type) return false;
    if (category !== "all" && record.category !== category) return false;
    if (!dateMatches(record, range, now)) return false;
    if (query && ![record.description, record.category, record.paymentMethod, record.type].join(" ").toLocaleLowerCase().includes(query)) return false;
    return true;
  }).sort((a, b) => b.date - a.date);
}

function makeCell(className, content) {
  const cell = document.createElement("td");
  if (className) cell.className = className;
  if (content instanceof Node) cell.append(content);
  else cell.textContent = content;
  return cell;
}

function renderRow(record) {
  const row = document.createElement("tr");
  row.dataset.transactionId = record.id;

  const time = document.createElement("time");
  time.dateTime = record.date.toISOString();
  time.textContent = formatDate(record.date);
  row.append(makeCell("transaction-date-cell", time));

  const description = document.createElement("div");
  description.className = "transaction-description-cell";
  const title = document.createElement("strong");
  title.textContent = record.description;
  const kind = document.createElement("small");
  kind.className = `transaction-kind-label ${record.type}`;
  kind.textContent = record.type === "income" ? "Income" : "Expense";
  description.append(title, kind);
  row.append(makeCell("", description));
  row.append(makeCell("", record.category));
  row.append(makeCell("payment-cell", record.paymentMethod || "—"));
  row.append(makeCell(`amount-column ${record.type === "income" ? "income-amount" : ""}`, `${record.type === "income" ? "+" : "−"}${formatAmount(record.amount)}`));

  const actions = document.createElement("div");
  actions.className = "transaction-row-actions";
  const edit = document.createElement("button");
  edit.type = "button";
  edit.className = "row-action";
  edit.dataset.editTransaction = record.id;
  edit.setAttribute("aria-label", `Edit ${record.description}`);
  edit.textContent = "Edit";
  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "row-action is-delete";
  remove.dataset.deleteTransaction = record.id;
  remove.setAttribute("aria-label", `Delete ${record.description}`);
  remove.textContent = "Delete";
  actions.append(edit, remove);
  row.append(makeCell("", actions));
  return row;
}

function renderPagination(total, pageCount, start, end) {
  paginationNode.hidden = false;
  paginationSummary.textContent = `Showing ${start + 1}–${end} of ${total} transactions`;
  paginationControls.replaceChildren();
  const previous = document.createElement("button");
  previous.className = "page-control";
  previous.type = "button";
  previous.dataset.page = String(currentPage - 1);
  previous.disabled = currentPage === 1;
  previous.textContent = "Previous";
  paginationControls.append(previous);
  for (let page = 1; page <= pageCount; page += 1) {
    const button = document.createElement("button");
    button.className = "page-control page-number";
    button.type = "button";
    button.dataset.page = String(page);
    button.textContent = String(page);
    if (page === currentPage) {
      button.classList.add("is-current");
      button.setAttribute("aria-current", "page");
    }
    paginationControls.append(button);
  }
  const next = document.createElement("button");
  next.className = "page-control";
  next.type = "button";
  next.dataset.page = String(currentPage + 1);
  next.disabled = currentPage === pageCount;
  next.textContent = "Next";
  paginationControls.append(next);
}

function renderTransactions() {
  const filtered = getFilteredTransactions();
  if (!transactions.length) {
    setEmptyMessage("No transactions yet. Add an income or expense to get started.", true);
    return;
  }
  if (!filtered.length) {
    setEmptyMessage("No transactions match these filters. Try changing your search or filters.");
    return;
  }

  currentPage = Math.min(currentPage, Math.ceil(filtered.length / PAGE_SIZE));
  const start = (currentPage - 1) * PAGE_SIZE;
  const pageRecords = filtered.slice(start, start + PAGE_SIZE);
  rowsNode.replaceChildren(...pageRecords.map(renderRow));
  stateNode.hidden = true;
  errorNode.hidden = true;
  tableWrap.hidden = false;
  renderPagination(filtered.length, Math.ceil(filtered.length / PAGE_SIZE), start, start + pageRecords.length);
}

async function loadTransactions() {
  if (!activeUser) return;
  setLoading("Loading transactions…");
  try {
    const records = await listUserRecords("transactions");
    transactions = records.map(normalizeTransaction).filter(Boolean);
    renderSummary(transactions);
    updateCategoryOptions();
    currentPage = 1;
    renderTransactions();
  } catch (error) {
    console.error("PocketPal expenses data load failed:", error);
    setError();
  }
}

function openTransaction(record = null) {
  editingId = record?.id || null;
  form.reset();
  formFeedback.textContent = "";
  formFeedback.classList.remove("is-error");
  $("[data-dialog-title]").textContent = editingId ? "Edit transaction" : "Add transaction";
  submitButton.textContent = editingId ? "Save changes" : "Save transaction";
  form.elements.namedItem("type").value = record?.type || "expense";
  form.elements.namedItem("amount").value = record ? record.amount.toFixed(2) : "";
  form.elements.namedItem("description").value = record?.description || "";
  form.elements.namedItem("category").value = record?.category || "";
  form.elements.namedItem("paymentMethod").value = record?.paymentMethod || "";
  form.elements.namedItem("date").value = record ? dateInputValue(record.date) : dateInputValue(new Date());
  dialog.showModal();
  form.elements.namedItem("description").focus();
}

function setFormError(message) {
  formFeedback.textContent = message;
  formFeedback.classList.add("is-error");
}

function validateTransaction(fields) {
  if (fields.type !== "income" && fields.type !== "expense") return "Choose income or expense.";
  const amount = Number(fields.amount);
  if (!Number.isFinite(amount) || amount < 0.01 || amount > 10000000) return "Enter an amount between $0.01 and $10,000,000.";
  const cents = amount * 100;
  const centsRemainder = cents % 1;
  if (centsRemainder >= 0.000001 && centsRemainder <= 0.999999) return "Enter an amount in whole cents, such as 12.50.";
  if (!fields.description || fields.description.length > 200) return "Description must be between 1 and 200 characters.";
  if (!fields.category || fields.category.length > 80) return "Category must be between 1 and 80 characters.";
  if (!fields.paymentMethod || fields.paymentMethod.length > 80) return "Payment method must be between 1 and 80 characters.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fields.date)) return "Choose a valid transaction date.";
  const [year, month, day] = fields.date.split("-").map(Number);
  const date = new Date(year, month - 1, day, 12, 0, 0);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return "Choose a valid transaction date.";
  return null;
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!form.reportValidity() || !activeUser) return;

  const fields = Object.fromEntries(new FormData(form));
  fields.description = fields.description.trim();
  fields.category = fields.category.trim();
  fields.paymentMethod = fields.paymentMethod.trim();
  const error = validateTransaction(fields);
  if (error) {
    setFormError(error);
    return;
  }

  const [year, month, day] = fields.date.split("-").map(Number);
  const data = {
    type: fields.type,
    amount: Number(fields.amount),
    description: fields.description,
    category: fields.category,
    paymentMethod: fields.paymentMethod,
    date: new Date(year, month - 1, day, 12, 0, 0)
  };
  submitButton.disabled = true;
  submitButton.textContent = editingId ? "Saving…" : "Adding…";
  formFeedback.textContent = "";
  formFeedback.classList.remove("is-error");
  try {
    if (editingId) await updateUserRecord("transactions", editingId, data);
    else await createUserRecord("transactions", data);
    dialog.close();
    await loadTransactions();
  } catch (saveError) {
    console.error("PocketPal transaction save failed:", saveError);
    setFormError("We couldn’t save this transaction. Check the fields and your Firestore access, then try again.");
  } finally {
    submitButton.disabled = false;
    submitButton.textContent = editingId ? "Save changes" : "Save transaction";
  }
});

document.addEventListener("click", async (event) => {
  const openButton = event.target.closest("[data-open-transaction]");
  if (openButton) {
    openTransaction();
    return;
  }
  const closeButton = event.target.closest("[data-close-dialog]");
  if (closeButton) {
    dialog.close();
    return;
  }
  const editButton = event.target.closest("[data-edit-transaction]");
  if (editButton) {
    const record = transactions.find((item) => item.id === editButton.dataset.editTransaction);
    if (record) openTransaction(record);
    return;
  }
  const deleteButton = event.target.closest("[data-delete-transaction]");
  if (deleteButton) {
    const record = transactions.find((item) => item.id === deleteButton.dataset.deleteTransaction);
    if (!record || !window.confirm(`Delete “${record.description}”? This cannot be undone.`)) return;
    deleteButton.disabled = true;
    try {
      await deleteUserRecord("transactions", record.id);
      await loadTransactions();
    } catch (error) {
      console.error("PocketPal transaction delete failed:", error);
      setError();
    }
    return;
  }
  const pageButton = event.target.closest("[data-page]");
  if (pageButton && !pageButton.disabled) {
    currentPage = Number(pageButton.dataset.page);
    renderTransactions();
  }
});

function handleFilterChange() {
  currentPage = 1;
  renderTransactions();
}

searchInput.addEventListener("input", handleFilterChange);
typeFilter.addEventListener("change", handleFilterChange);
categoryFilter.addEventListener("change", handleFilterChange);
dateFilter.addEventListener("change", () => {
  customDateRange.hidden = dateFilter.value !== "custom";
  handleFilterChange();
});
dateFrom.addEventListener("change", handleFilterChange);
dateTo.addEventListener("change", handleFilterChange);
$("[data-retry-transactions]").addEventListener("click", loadTransactions);
dialog.addEventListener("click", (event) => {
  if (event.target === dialog) dialog.close();
});

onAuthStateChanged(auth, (user) => {
  if (!user) return;
  activeUser = user;
  updateIdentity(user);
  loadTransactions();
});

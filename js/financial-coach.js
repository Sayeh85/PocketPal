import { auth } from "./firebase.js";
import { listUserRecords } from "./data.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import {
  buildCoachSnapshot,
  makePrivateObservations,
  makeRuleSuggestion,
  makeSafeQuestion,
  isZeroGpuQuotaError,
  requestCoachResponse
} from "./financial-coach-core.js";

const $ = (selector) => document.querySelector(selector);
const form = $(`[data-coach-form]`);
const questionField = $(`#coach-question`);
const messageList = $(`[data-coach-messages]`);
const submitButton = $(`[data-coach-send]`);
const loadingLabel = $(`[data-coach-loading]`);
const consentCheckbox = $(`[data-coach-consent]`);
const enableAiButton = $(`[data-enable-ai]`);
const disableAiButton = $(`[data-disable-ai]`);
const modeStatus = $(`[data-coach-mode]`);
const dataState = $(`[data-coach-data-state]`);
const snapshotState = $(`[data-snapshot-state]`);
const snapshotValues = $(`[data-snapshot-values]`);
const CAD = new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD" });

let activeUid = null;
let recordsLoaded = false;
let recordsError = false;
let snapshot = null;
let aiConsent = false;
let submitting = false;
let activeAiController = null;
const QUOTA_SESSION_KEY = "pocketpal-hf-zerogpu-quota-exhausted";
let zeroGpuQuotaExhausted = readQuotaState();
const QUOTA_MESSAGE = "The free shared Hugging Face ZeroGPU quota has been exhausted. AI is temporarily unavailable. Continue with local Rule-based suggestions; PocketPal will not retry AI again in this tab session.";

function updateIdentity(user) {
  const name = user.displayName?.trim() || user.email?.split("@")[0] || "Student";
  const nameNode = $(`[data-user-name]`);
  const avatar = $(`[data-user-avatar]`);
  if (nameNode) nameNode.textContent = name;
  if (avatar) avatar.textContent = name.split(/\s+/).slice(0, 2).map((part) => part.charAt(0).toUpperCase()).join("");
}

function setMode(message) {
  modeStatus.textContent = message;
}

function readQuotaState() {
  try { return window.sessionStorage.getItem(QUOTA_SESSION_KEY) === "1"; }
  catch { return false; }
}

function markQuotaExhausted() {
  zeroGpuQuotaExhausted = true;
  try { window.sessionStorage.setItem(QUOTA_SESSION_KEY, "1"); } catch { /* Keep the in-memory guard if storage is unavailable. */ }
  consentCheckbox.disabled = true;
  enableAiButton.disabled = true;
  document.querySelectorAll(".coach-retry-button").forEach((button) => button.remove());
  setMode(QUOTA_MESSAGE);
}

function renderSnapshot() {
  if (!snapshot) return;
  if (!snapshot.hasCurrentTransactions && !snapshot.hasCurrentBudgets) {
    snapshotState.textContent = "No current-month records yet. Your snapshot will appear here when you add transactions or budgets.";
    snapshotState.hidden = false;
    snapshotValues.hidden = true;
    return;
  }
  snapshotState.hidden = true;
  snapshotValues.hidden = false;
  $(`[data-snapshot-expenses]`).textContent = CAD.format(snapshot.expensesCents / 100);
  $(`[data-snapshot-budget]`).textContent = snapshot.hasCurrentBudgets
    ? CAD.format(snapshot.budgetRemainingCents / 100)
    : "No monthly budgets";
  $(`[data-snapshot-net]`).textContent = CAD.format(snapshot.netCents / 100);
}

function setDataLoading(message) {
  dataState.textContent = message;
  dataState.hidden = false;
  snapshotState.textContent = "Loading your data…";
  snapshotState.hidden = false;
  snapshotValues.hidden = true;
}

async function loadRecords() {
  if (!auth.currentUser) return;
  recordsLoaded = false;
  recordsError = false;
  setDataLoading("Loading your PocketPal records…");
  try {
    const [transactions, budgets] = await Promise.all([
      listUserRecords("transactions"),
      listUserRecords("budgets")
    ]);
    if (auth.currentUser?.uid !== activeUid) return;
    snapshot = buildCoachSnapshot(transactions, budgets);
    recordsLoaded = true;
    recordsError = false;
    dataState.textContent = snapshot.hasCurrentTransactions || snapshot.hasCurrentBudgets
      ? "Your current-month information is ready. Figures below are calculated locally."
      : "No current-month transactions or budgets yet. Add real records to see a personalized snapshot.";
    dataState.hidden = false;
    renderSnapshot();
  } catch (error) {
    console.error("Could not load Financial Coach records", error);
    recordsError = true;
    recordsLoaded = false;
    dataState.textContent = "We couldn’t load your records. Check your connection and Firestore access, then try Refresh.";
    dataState.hidden = false;
    snapshotState.textContent = "Your financial snapshot could not be loaded.";
    snapshotState.hidden = false;
    snapshotValues.hidden = true;
  }
}

function updateMessage(article, kind, label, text, retrySafeQuestion = null) {
  article.className = `coach-message ${kind}`;
  const heading = document.createElement("strong");
  heading.className = "coach-message-label";
  heading.textContent = label;
  const body = document.createElement("p");
  body.textContent = text;
  article.replaceChildren(heading, body);
  if (retrySafeQuestion && !zeroGpuQuotaExhausted && aiConsent) {
    const retry = document.createElement("button");
    retry.className = "coach-retry-button";
    retry.type = "button";
    retry.textContent = "Retry AI response";
    const originalTopic = retrySafeQuestion;
    retry.addEventListener("click", () => {
      if (submitting || zeroGpuQuotaExhausted) return;
      void answerQuestion("", { retrySafeQuestion: originalTopic, replyNode: article });
    });
    article.append(retry);
  }
  if (article.parentNode !== messageList) messageList.append(article);
  messageList.scrollTop = messageList.scrollHeight;
}

function appendMessage(kind, label, text) {
  messageList.querySelector(".coach-empty-message")?.remove();
  const article = document.createElement("article");
  updateMessage(article, kind, label, text);
  return article;
}

function setBusy(busy) {
  submitting = busy;
  submitButton.disabled = busy;
  questionField.disabled = busy;
  enableAiButton.disabled = busy || zeroGpuQuotaExhausted || !consentCheckbox.checked;
  document.querySelectorAll("[data-coach-prompt]").forEach((button) => { button.disabled = busy; });
  loadingLabel.hidden = !busy;
}

function fallbackText(safeQuestion) {
  if (!recordsLoaded && !recordsError) {
    return "Your PocketPal records are still loading. Wait a moment and try again for a personalized rule-based suggestion.";
  }
  if (recordsError || !snapshot) {
    return "PocketPal couldn’t load your financial records, so I can’t personalize a rule-based suggestion. Refresh your data and try again.";
  }
  return makeRuleSuggestion(snapshot, safeQuestion);
}

async function answerQuestion(rawQuestion, { retrySafeQuestion = null, replyNode = null } = {}) {
  if (submitting) return;
  if (!auth.currentUser || auth.currentUser.uid !== activeUid) {
    setMode("Your PocketPal session is no longer active. Sign in again to use the Coach.");
    return;
  }
  const safeQuestion = retrySafeQuestion || makeSafeQuestion(rawQuestion);
  const visibleQuestion = String(rawQuestion || "").trim();
  if (visibleQuestion) appendMessage("user", "You", visibleQuestion);
  if (!safeQuestion) {
    appendMessage("local", "Rule-based suggestion", "I can help with general topics about saving, expenses, budgeting, emergency funds, or planning for a purchase. Try rephrasing your question around one of those topics. Your typed text was not sent to Hugging Face.");
    return;
  }

  const reply = replyNode || appendMessage("pending", "PocketPal Coach", "Preparing a suggestion…");
  if (zeroGpuQuotaExhausted) {
    setMode(QUOTA_MESSAGE);
    updateMessage(reply, "local", "Rule-based suggestion", fallbackText(safeQuestion));
    return;
  }
  if (!aiConsent) {
    updateMessage(reply, "local", "Rule-based suggestion", fallbackText(safeQuestion));
    return;
  }

  setBusy(true);
  const observations = recordsLoaded && snapshot ? makePrivateObservations(snapshot) : [];
  updateMessage(reply, "pending", "PocketPal Coach", "Waiting for a response…");

  try {
    activeAiController = new AbortController();
    const response = await requestCoachResponse({ safeQuestion, observations, signal: activeAiController.signal });
    if (!aiConsent) {
      setMode("AI was turned off. Local rule-based suggestions are active; the request was cancelled where possible.");
      updateMessage(reply, "local", "Rule-based suggestion", fallbackText(safeQuestion));
      return;
    }
    setMode("AI is enabled for this tab. A request sends only the locally rewritten topic and broad non-numeric observations.");
    updateMessage(reply, "ai", "AI-generated · educational suggestion", response);
  } catch (error) {
    console.warn("Hugging Face response was unavailable", error);
    if (!aiConsent && error.name === "AbortError") {
      setMode("AI was turned off. Local rule-based suggestions are active; the request was cancelled where possible.");
      updateMessage(reply, "local", "Rule-based suggestion", fallbackText(safeQuestion));
      return;
    }
    if (isZeroGpuQuotaError(error)) {
      markQuotaExhausted();
      updateMessage(reply, "local", "Rule-based suggestion", fallbackText(safeQuestion));
      return;
    }
    setMode(`AI is temporarily unavailable (${error.message}). You can retry or use local mode.`);
    updateMessage(reply, "local", "Rule-based suggestion", fallbackText(safeQuestion), safeQuestion);
  } finally {
    activeAiController = null;
    setBusy(false);
  }
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!form.reportValidity()) return;
  const rawQuestion = questionField.value;
  questionField.value = "";
  void answerQuestion(rawQuestion);
});

document.querySelectorAll("[data-coach-prompt]").forEach((button) => {
  button.addEventListener("click", () => void answerQuestion(button.textContent));
});

consentCheckbox.addEventListener("change", () => {
  enableAiButton.disabled = !consentCheckbox.checked || submitting || zeroGpuQuotaExhausted;
});

enableAiButton.addEventListener("click", () => {
  if (!consentCheckbox.checked || zeroGpuQuotaExhausted) return;
  aiConsent = true;
  enableAiButton.hidden = true;
  disableAiButton.hidden = false;
  consentCheckbox.disabled = true;
  setMode("AI is enabled for this tab. A request sends only the locally rewritten topic and broad non-numeric observations. No request is sent until you submit a question.");
});

disableAiButton.addEventListener("click", () => {
  aiConsent = false;
  activeAiController?.abort(new DOMException("AI consent was withdrawn.", "AbortError"));
  consentCheckbox.checked = false;
  consentCheckbox.disabled = false;
  enableAiButton.hidden = false;
  enableAiButton.disabled = zeroGpuQuotaExhausted || !consentCheckbox.checked;
  disableAiButton.hidden = true;
  setMode(zeroGpuQuotaExhausted ? QUOTA_MESSAGE : "Local mode is active. No information will be sent to Hugging Face.");
});

$(`[data-coach-retry]`).addEventListener("click", () => void loadRecords());

if (zeroGpuQuotaExhausted) {
  consentCheckbox.disabled = true;
  enableAiButton.disabled = true;
  setMode(QUOTA_MESSAGE);
}

onAuthStateChanged(auth, (user) => {
  if (!user) return;
  if (activeUid === user.uid) return;
  activeUid = user.uid;
  updateIdentity(user);
  void loadRecords();
});

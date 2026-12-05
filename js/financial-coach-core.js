const SPACE_POST_URL = "https://zacheus10-free-ai-chat.hf.space/gradio_api/call/v2/generate";
const SPACE_RESULT_URL = "https://zacheus10-free-ai-chat.hf.space/gradio_api/call/generate/";

function toDate(value) {
  if (value == null) return null;
  const result = value && typeof value.toDate === "function" ? value.toDate() : new Date(value);
  return Number.isNaN(result.getTime()) ? null : result;
}

function toCents(value) {
  const amount = Number(value);
  return Number.isFinite(amount) && amount > 0 ? Math.round(amount * 100) : 0;
}

function monthKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

export function buildCoachSnapshot(transactions, budgets, now = new Date()) {
  const key = monthKey(now);
  const currentTransactions = (Array.isArray(transactions) ? transactions : []).flatMap((record) => {
    const date = toDate(record.date);
    const amountCents = toCents(record.amount);
    const type = record.type === "income" || record.type === "expense" ? record.type : null;
    const category = typeof record.category === "string" ? record.category.trim() : "";
    if (!date || !amountCents || !type || !category || monthKey(date) !== key) return [];
    return [{ date, amountCents, type, category }];
  });

  const currentBudgets = (Array.isArray(budgets) ? budgets : []).flatMap((budget) => {
    const limitCents = toCents(budget.monthlyLimit);
    const category = typeof budget.category === "string" ? budget.category.trim() : "";
    return budget.monthKey === key && category && limitCents ? [{ category, limitCents }] : [];
  });

  const incomeCents = currentTransactions
    .filter((record) => record.type === "income")
    .reduce((sum, record) => sum + record.amountCents, 0);
  const expensesCents = currentTransactions
    .filter((record) => record.type === "expense")
    .reduce((sum, record) => sum + record.amountCents, 0);
  const categoryTotals = new Map();
  for (const record of currentTransactions) {
    if (record.type !== "expense") continue;
    const group = categoryGroup(record.category);
    categoryTotals.set(group, (categoryTotals.get(group) || 0) + record.amountCents);
  }

  const budgetsWithSpend = currentBudgets.map((budget) => {
    const spentCents = currentTransactions
      .filter((record) => record.type === "expense" && record.category.toLocaleLowerCase() === budget.category.toLocaleLowerCase())
      .reduce((sum, record) => sum + record.amountCents, 0);
    return { limitCents: budget.limitCents, spentCents };
  });
  const budgetRemainingCents = budgetsWithSpend.reduce((sum, budget) => sum + budget.limitCents - budget.spentCents, 0);

  return {
    hasCurrentTransactions: currentTransactions.length > 0,
    hasCurrentExpenses: expensesCents > 0,
    hasCurrentIncome: incomeCents > 0,
    hasCurrentBudgets: currentBudgets.length > 0,
    incomeCents,
    expensesCents,
    netCents: incomeCents - expensesCents,
    budgetRemainingCents,
    nearOrOverBudget: budgetsWithSpend.some((budget) => budget.spentCents >= budget.limitCents * 0.8),
    categoryGroups: [...categoryTotals.entries()].sort((a, b) => b[1] - a[1]).map(([group]) => group)
  };
}

function categoryGroup(category) {
  const value = category.toLocaleLowerCase();
  if (/food|grocer|dining|restaurant|coffee/.test(value)) return "food";
  if (/rent|housing|bill|utilit/.test(value)) return "housing and bills";
  if (/transport|transit|gas|parking/.test(value)) return "transportation";
  if (/tuition|education|school|book/.test(value)) return "education";
  if (/health|medical|wellness/.test(value)) return "health";
  if (/subscription|entertainment|shopping|personal/.test(value)) return "personal and leisure";
  return "other spending";
}

export function makeSafeQuestion(rawQuestion) {
  const value = String(rawQuestion || "").trim().toLocaleLowerCase();
  if (!value || value.length > 500) return null;
  if (/\b(emergency|rainy day|unexpected expense)\b/.test(value)) {
    return "Give general, non-numeric ideas for starting an emergency fund on a student budget.";
  }
  if (/\b(save|saving|savings|set aside)\b/.test(value)) {
    return "Give a simple, general savings habit suitable for a student.";
  }
  if (/\b(reduce|cut|lower|spend|spending|expense|expenses|costs?)\b/.test(value)) {
    return "Give general ideas for reviewing flexible spending and reducing unnecessary expenses.";
  }
  if (/\b(purchase|buy|afford|large purchase)\b/.test(value)) {
    return "Explain a general way to plan for a large purchase without calculating affordability.";
  }
  if (/\b(budget|plan|organize)\b/.test(value)) {
    return "Suggest a simple, general budgeting routine for a student.";
  }
  return null;
}

export function makePrivateObservations(snapshot) {
  const observations = [];
  if (!snapshot.hasCurrentTransactions) observations.push("No current-month transactions are recorded.");
  else {
    if (snapshot.netCents < 0) observations.push("Recorded expenses exceed recorded income this month.");
    else if (snapshot.netCents > 0) observations.push("Recorded income is higher than recorded expenses this month.");
    if (snapshot.categoryGroups[0]) observations.push(`The largest broad spending group is ${snapshot.categoryGroups[0]}.`);
  }
  if (!snapshot.hasCurrentBudgets) observations.push("No budgets are recorded for this month.");
  else if (snapshot.nearOrOverBudget) observations.push("At least one current monthly budget is close to or above its limit.");
  else observations.push("Current monthly budgets are below their limits so far.");
  return observations;
}

export function makeRuleSuggestion(snapshot, safeQuestion) {
  if (!snapshot.hasCurrentTransactions && !snapshot.hasCurrentBudgets) {
    return "There are no current-month transactions or budgets to personalize a suggestion yet. Add your real activity in PocketPal, then check back. No figures have been estimated.";
  }
  if (!snapshot.hasCurrentTransactions && snapshot.hasCurrentBudgets) {
    return "Your current-month budgets are available, but there is no recorded spending to compare with them yet. Add transactions as they happen, then review each budget's progress.";
  }
  if (!snapshot.hasCurrentTransactions) {
    return "There is no current-month activity to personalize a suggestion yet. Add real transactions in PocketPal, then check back.";
  }
  if (!snapshot.hasCurrentExpenses) {
    return "Your current-month records do not include expenses yet. Once you record them, review the categories regularly so your plan reflects your activity.";
  }
  if (snapshot.nearOrOverBudget) {
    return "At least one monthly budget is getting close to or has passed its limit. Review upcoming needs in that category and consider adjusting the rest of the month's plan.";
  }
  if (safeQuestion?.includes("emergency fund")) {
    return "Start by choosing a repeatable savings routine that fits your actual budget. Review it regularly and adjust it when your real expenses change.";
  }
  if (safeQuestion?.includes("large purchase")) {
    return "Before a large purchase, compare it with your upcoming needs and current budget. Decide what you would postpone or change first; PocketPal's local figures can help you review the plan.";
  }
  if (safeQuestion?.includes("reducing unnecessary expenses") && snapshot.categoryGroups[0]) {
    return `Your largest broad spending group this month is ${snapshot.categoryGroups[0]}. Review upcoming purchases in that group and look for one flexible choice to change.`;
  }
  if (snapshot.netCents < 0) {
    return "Recorded expenses are higher than recorded income this month. Review flexible categories and upcoming costs, then make a small adjustment that fits your circumstances.";
  }
  return "Your recorded income is higher than expenses this month. Consider assigning part of the available amount to a specific savings goal, then review the plan regularly.";
}

function parseSseEvents(buffer, onData) {
  const normalized = buffer.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const parts = normalized.split("\n\n");
  const remainder = parts.pop() ?? "";
  for (const part of parts) consumeSseEvent(part, onData);
  return remainder;
}

function consumeSseEvent(eventText, onData) {
  const data = eventText.split("\n")
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trimStart())
    .join("\n");
  if (data) onData(data);
}

export function isZeroGpuQuotaError(error, depth = 0) {
  if (depth > 3 || error == null) return false;
  if (typeof error === "object") {
    return [error.message, error.error, error.detail, error.details]
      .some((part) => isZeroGpuQuotaError(part, depth + 1));
  }
  const message = String(error);
  return /you have exceeded your zerogpu runs limit|exceeded.{0,100}zerogpu.{0,100}runs? limit|zerogpu.{0,100}(?:runs? limit|quota)|(?:runs? limit|quota).{0,100}zerogpu/i.test(message);
}

function spaceErrorMessage(value) {
  if (typeof value === "string") return value;
  if (value && typeof value === "object") {
    const keys = ["message", "error", "detail", "details"];
    for (const key of keys) {
      if (value[key] != null && value[key] !== "" && isZeroGpuQuotaError(value[key])) {
        return spaceErrorMessage(value[key]);
      }
    }
    for (const key of keys) {
      if (value[key] == null || value[key] === "") continue;
      const message = spaceErrorMessage(value[key]);
      if (message) return message;
    }
  }
  return String(value || "The Space returned an unknown error.");
}

export async function readGradioSse(response) {
  if (!response.ok) {
    const responseText = await response.text().catch(() => "");
    if (isZeroGpuQuotaError(responseText)) throw new Error(responseText);
    throw new Error(response.status === 429 ? `The public Space is rate limited. ${responseText}` : `The Space returned HTTP ${response.status}. ${responseText}`);
  }
  const decoder = new TextDecoder();
  let buffer = "";
  let generated = null;
  const handleData = (value) => {
    if (isZeroGpuQuotaError(value)) throw new Error(value);
    let parsed;
    try { parsed = JSON.parse(value); } catch { return; }
    if (Array.isArray(parsed) && typeof parsed[0] === "string" && parsed[0].trim()) generated = parsed[0].trim();
    if (typeof parsed === "string" && isZeroGpuQuotaError(parsed)) throw new Error(parsed);
    if (parsed && !Array.isArray(parsed) && typeof parsed === "object" && parsed.error) {
      throw new Error(spaceErrorMessage(parsed.error));
    }
    if (parsed && !Array.isArray(parsed) && isZeroGpuQuotaError(parsed)) {
      throw new Error(spaceErrorMessage(parsed));
    }
  };

  if (response.body?.getReader) {
    const reader = response.body.getReader();
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      buffer = parseSseEvents(buffer, handleData);
    }
    buffer += decoder.decode();
  } else {
    buffer = parseSseEvents(await response.text(), handleData);
  }
  if (buffer.trim()) consumeSseEvent(buffer.replace(/\r\n/g, "\n"), handleData);
  if (!generated) throw new Error("The Space response did not contain a valid generated-text result.");
  return generated;
}

function containsFinancialFigures(text) {
  return /\d|[$€£¥%]|\b(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|hundred|thousand|million|dollars?|cents?|percent(?:age)?|CAD|USD)\b/i.test(text);
}

export async function requestCoachResponse({ safeQuestion, observations, fetchImpl = fetch, timeoutMs = 45000, signal }) {
  if (typeof safeQuestion !== "string" || !safeQuestion.trim()) throw new TypeError("A privacy-safe topic is required.");
  const message = [
    "You are a general educational budgeting assistant for a student project. Give a short response.",
    "Use only the broad observations below. Do not calculate, state or invent financial figures, personal facts, exact recommendations, or professional financial advice.",
    "If a question asks for a calculation or affordability decision, say PocketPal displays its actual figures locally and offer a general planning idea.",
    `Broad observations: ${observations.length ? observations.join(" ") : "No financial observations are available."}`,
    `General topic: ${safeQuestion}`
  ].join("\n");

  const controller = new AbortController();
  const timeoutError = new Error("The Hugging Face Space timed out while queued or generating.");
  let timedOut = false;
  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort(timeoutError);
  }, timeoutMs);
  const forwardAbort = () => controller.abort(signal?.reason || new Error("The request was cancelled."));
  if (signal?.aborted) forwardAbort();
  else signal?.addEventListener("abort", forwardAbort, { once: true });
  try {
    if (signal?.aborted) throw signal.reason || new Error("The request was cancelled.");
    const post = await fetchImpl(SPACE_POST_URL, {
      method: "POST",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ message, max_new_tokens: 128, temperature: 0.4 }),
      signal: controller.signal
    });
    if (!post.ok) {
      const responseText = await post.text().catch(() => "");
      if (isZeroGpuQuotaError(responseText)) throw new Error(responseText);
      throw new Error(post.status === 429 ? `The public Space is rate limited. ${responseText}` : `The Space request failed with HTTP ${post.status}. ${responseText}`);
    }
    const payload = await post.json();
    if (isZeroGpuQuotaError(payload)) throw new Error(spaceErrorMessage(payload));
    if (payload?.error) throw new Error(spaceErrorMessage(payload.error));
    const eventId = payload?.event_id;
    if (typeof eventId !== "string" || !eventId.trim() || eventId.length > 300) {
      throw new Error("The Space returned a malformed event ID.");
    }
    const result = await fetchImpl(`${SPACE_RESULT_URL}${encodeURIComponent(eventId)}`, {
      method: "GET",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      headers: { Accept: "text/event-stream" },
      signal: controller.signal
    });
    const generated = await readGradioSse(result);
    if (containsFinancialFigures(generated)) {
      throw new Error("The model response included a financial figure and was withheld.");
    }
    return generated;
  } catch (error) {
    if (timedOut) throw timeoutError;
    if (signal?.aborted) throw signal.reason || new Error("The request was cancelled.");
    throw error;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener("abort", forwardAbort);
  }
}

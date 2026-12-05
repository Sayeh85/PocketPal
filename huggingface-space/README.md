---
title: PocketPal Financial Coach
emoji: 💸
colorFrom: indigo
colorTo: purple
sdk: gradio
sdk_version: 6.33.0
python_version: 3.12
app_file: app.py
pinned: false
---

# PocketPal Financial Coach Space

This Gradio Space runs `HuggingFaceTB/SmolLM2-360M-Instruct` on Hugging Face ZeroGPU. It accepts a Firebase ID token and a small, client-calculated financial summary. It does not connect to Firestore, save conversations, or need a Hugging Face token or Firebase service-account key.

## Files to upload

Upload only these files from this folder to the root of the new Space repository:

- `README.md`
- `app.py`
- `requirements.txt`

## Create the Space

1. Sign in to Hugging Face and create a new Space under your personal account.
2. Choose **Gradio** as the SDK and **Public** visibility. The Space endpoint is public, but the model callback rejects requests without a valid PocketPal Firebase ID token.
3. Select **ZeroGPU** hardware in the creation flow or Space Settings. Do not select paid CPU or GPU hardware. A free personal account must be in good standing, have a verified email, and be at least 30 days old to host a ZeroGPU Space. Free accounts can host up to two. If ZeroGPU is unavailable for your account, stop here; this project has no paid fallback.
4. Upload the three files above to the root of the Space. Hugging Face will build the Space and download the public model on first startup.
5. In **Settings → Variables and secrets**, add a non-secret **Variable**:

   - Name: `FIREBASE_PROJECT_ID`
   - Value: `pocketpal-80062`

   No secrets are required for this design. In particular, do not add an HF token or Firebase service-account key.

## Test the Space independently

The Space's own Gradio page is a test interface for the same authenticated callback PocketPal will use later.

1. Sign in to PocketPal in a local Live Server tab and open the browser developer console on that authenticated page.
2. Retrieve a short-lived Firebase ID token for your current session by running:

   ```js
   const { auth } = await import("./js/firebase.js");
   const idToken = await auth.currentUser.getIdToken();
   console.log(idToken);
   ```

   Do not share the token or paste it into a public discussion. It is a temporary bearer token for your signed-in account.
3. Open your Space page over HTTPS. Paste the token into the password field. Leave the financial summary blank to test general guidance without sending any financial figures, or provide a JSON summary calculated from your own PocketPal data. Do not enter names, email addresses, raw transactions, or fabricated values.
4. Ask a short question and submit. The Space should return a model-generated response. Invalid or expired Firebase tokens are rejected before GPU inference is requested.
5. Clear the token field and close the Space tab when finished. Firebase tokens expire and refresh automatically in PocketPal.

The financial summary field accepts only these optional keys:

- `dataStatus`: `"ready"` or `"empty"`
- `currency`: currency code, such as `"CAD"`
- `periodLabel`: short label such as `"This month"`
- `totalIncome`, `totalExpenses`, `netForPeriod`, `budgetRemaining`: finite numbers or `null`
- `spendingByCategory`: up to eight `{ "category": string, "amount": number }` entries

PocketPal must calculate these values in JavaScript from the signed-in user's Firestore records. The Space validates and forwards the supplied summary as context; it does not calculate or verify financial arithmetic. The model is instructed not to invent or calculate amounts, but generated text can still be wrong and must be presented as suggestions.

## Free-tier limits and limitations

- ZeroGPU is shared hardware. Requests can queue, become temporarily unavailable, or be rejected after quota is used.
- Hugging Face documents a 5-minute daily ZeroGPU allowance for a free authenticated Hugging Face account and a smaller shared allowance for unauthenticated callers. PocketPal's Firebase token does not authenticate a caller to Hugging Face, so the browser-to-Space integration uses the unauthenticated shared pool unless the request design changes. Do not add an HF token to frontend code to work around this.
- SmolLM2-360M-Instruct is a small model intended for lightweight instruction tasks. Its suggestions may be generic, inaccurate, or inconsistent. It is not a source of financial facts.
- This Space is a college-project demo, not a commercial or professional financial service.

# PocketPal

PocketPal is a personal finance web app I built for students. It brings together expense tracking, monthly budgets, reports, and basic money guidance in one place.

## The problem and who it's for

It can be hard to keep track of money while studying, especially when income and expenses change from month to month. PocketPal lets students record what they earn and spend, set budget limits, and review their activity without relying on a spreadsheet.

The app is intended for post-secondary students who want a clearer picture of their day-to-day finances. It's a college project, not a banking product or a source of professional financial advice.

## What PocketPal can do

- Show a public landing page and account creation and login pages.
- Sign users in with Firebase email and password. The code also includes Google sign-in, password reset, and logout. Google sign-in needs to be enabled in Firebase Console.
- Keep each user's transactions, budgets, savings goals, support messages, and profile data in their own Firestore user path.
- Show Dashboard totals and charts calculated in JavaScript from that user's Firestore records. The date controls filter period-based views; the balance remains all-time and the budget overview remains monthly.
- Add, edit, delete, and filter income and expense transactions.
- Create, edit, and delete monthly budgets. Spending is calculated from expenses in the budget's month and category.
- Show monthly reports, including income compared with expenses, category spending, and date-period filters.
- Save profile information and preferences to Firestore. Password changes use Firebase Authentication.
- Save Contact form messages to Firestore as support messages.
- Offer an opt-in AI Financial Coach and a separate, clearly labeled rule-based suggestion.

Some numbers and chat text in the Landing page previews are examples for the design. They are not connected to an account.

## Technologies and tools

- HTML, CSS, and JavaScript modules in the browser.
- Firebase Authentication and Cloud Firestore, using the Firebase JavaScript SDK from Google's CDN.
- Firestore security rules in `firestore.rules`.
- Hugging Face Spaces and the Gradio API for the browser-based Financial Coach.
- Python, Gradio, PyTorch, and Transformers in `huggingface-space/` for a separate Space implementation (explained below).
- Inter font from Google Fonts.
- Figma design references and SVG avatar assets.
- Visual Studio Code Live Server for local previewing.

There is no package manager or build step in this project.

## Financial Coach and Hugging Face

The Coach in PocketPal sends requests to the public Hugging Face Space `Zacheus10/free-ai-chat` through its Gradio API. The Space's source identifies its model as Qwen3-4B-Instruct-2507. I chose Hugging Face Spaces because my instructor recommended them, and I needed a free way to demonstrate real language-model responses without putting a private token in browser code.

AI is off until the user opts in. PocketPal rewrites supported questions into a general topic and calculates broad, non-numeric observations locally. It does not send the user's typed question or chat history, name, email, user ID, Firebase token, raw transactions, or exact amounts to the Space. PocketPal calculates financial figures itself; the model is only used for general suggestions. AI responses are labeled as educational and are not professional advice. If AI is unavailable or the user does not opt in, a separate rule-based suggestion can be used.

The Space runs on shared ZeroGPU resources. It may queue, become unavailable, or run out of free shared quota. PocketPal recognizes the quota error and stops retrying AI for the rest of that tab session, while keeping the local suggestion option available. Since this is a public Space run by someone else, its availability is outside my control.

**There is also a separate implementation in `huggingface-space/`.** Its `app.py` describes a Gradio app using SmolLM2-360M-Instruct and Firebase ID-token verification. The PocketPal browser page does not call that app; it currently calls the public Qwen3 Space above. The files in `huggingface-space/` should not be mistaken for a deployed backend connected to PocketPal.

## AI-generated logo and image prompts

## AI-generated logo

I used an AI tool to generate the initial logo concept for PocketPal. I then brought the generated design into Figma, where I recreated and refined it to fit the project's visual identity. The final logo was used throughout the PocketPal website to keep the branding consistent.

## How I worked with Codex

I worked through the project with Codex in stages. I reviewed the work and approved each development stage before moving on. Here are the main prompts and what we worked on; these are summaries, not exact copies of the prompts.

| Prompt or stage | What we worked on |
|---|---|
| Audit the existing project, handoff, and Figma screens before coding | Reviewed the files, Firebase setup, existing features, gaps, and an implementation plan before making changes. |
| Stage 2: build the shared design foundation from Figma | Added shared colors and styles, reusable components, and the authenticated page layout. |
| Stage 3: implement the public Landing, Login, and Create Account pages | Completed the public pages and their Firebase authentication flows. Follow-up prompts added the remaining Landing sections and corrected CTA button sizing. |
| Stage 4, Part 1: connect Dashboard data to the shared Firestore layer | Connected Dashboard views to the signed-in user's data and added loading, empty, and error states. Reviewed the user ownership rules. |
| Stage 4, Parts 2–4: implement Expenses, Budgets, and Reports | Added transaction management, monthly budgets based on real expenses, and reports based on Firestore data. |
| Stage 4, Part 5: add the Financial Coach with Hugging Face | Reviewed the architecture, then connected the Coach to a public Gradio Space with consent, safe observations, AI responses, and a local fallback. |
| Fix ZeroGPU quota handling and Coach retries | Added a specific quota message and fixed retry behavior so it doesn't keep retrying or add duplicate fallback messages. |
| Connect the Contact form to Firestore | Added validation and duplicate-submit protection. The form now reports success only after Firestore saves the message. |
| Implement the Profile Figma frame and editable preferences | Added a separate Profile page with Firebase user details, saved preferences, password changes, and logout. |
| Improve typography across the Landing and main pages | Increased smaller text sizes while keeping the existing visual design. |
| Fix the Dashboard calendar and period controls | Added custom date ranges and This Week, Last Week, This Month, and Last Month filters using transaction data. |

## Challenges I worked through

- **Building on an existing project:** I kept the existing structure and added features in place, reusing the shared styles, JavaScript modules, and Firebase helpers.
- **Keeping financial data scoped to each user:** The data helpers use `users/{uid}` paths, and the local Firestore rules check that the signed-in user owns the path. PocketPal calculates totals in JavaScript instead of asking AI to calculate them.
- **Getting a free AI demo:** My Hugging Face account was too new to host its own free ZeroGPU Space, so I used an existing public Space. Its shared quota can run out, so the app reports that and offers a local fallback.
- **Reading Gradio's response:** The Space returns a request event ID and then a server-sent event stream. The browser code handles both steps and has separate error handling for quota failures.
- **Git setup on this Mac:** Git was blocked by the unaccepted Xcode license, and this project folder has no `.git` repository. There are no local commits or GitHub remote configured here, so setting up version control is still outstanding if the assignment requires it.

## Run PocketPal locally
### Live website

PocketPal is deployed using Firebase Hosting and can be accessed here:

https://pocketpal-80062.web.app

1. Open this project folder in Visual Studio Code.
2. Install or enable the **Live Server** extension if needed.
3. In the Explorer, right-click `index.html` and choose **Open with Live Server**.
4. Use the local web address that Live Server opens. Don't open the page directly as a `file://` URL; the Firebase JavaScript modules need an HTTP server.
5. Create an account or log in to open the application pages. An internet connection is needed for Firebase, Google Fonts, and Hugging Face.

There is no `package.json`, build command, or local backend server. The `huggingface-space/` folder is not needed to preview the current browser app.

## Firebase setup notes

The Firebase web configuration is in `js/firebase.js`. If you connect PocketPal to a different Firebase project, replace it with that project's web app configuration. The browser API key in this file is a client identifier, not a Firebase Admin credential. Don't add service-account JSON, private keys, passwords, Hugging Face tokens, or Firebase ID tokens to the repository or frontend code.

For Firebase features to work in a new project:

1. Enable Email/Password in Firebase Authentication. Enable Google sign-in if you want to use that option.
2. Add your Live Server host and any deployment host to Firebase Authentication's authorized domains.
3. Create or select a Cloud Firestore database.
4. Review `firestore.rules` and publish the rules you intend to use in Firebase Console. The local file can't confirm what is currently published there.
5. Test signup, reading and writing records, password reset, and access between two different users.

Signup creates `users/{uid}`. The app stores `transactions`, `budgets`, `goals`, and `supportMessages` as subcollections under that user document. Profile preferences are saved in its `preferences` map. Passwords are handled by Firebase Authentication and are not stored in Firestore.

## Testing and current limitations

During the final checks, I tested the following features on the deployed website:

- The Landing page loads successfully.
- Firebase login works on the live website.
- User records are created and stored separately in Firestore.
- The Financial Coach interface works, although AI availability depends on the public Hugging Face Space and its shared quota.
- The Firestore security rules were reviewed to check user-based data access.

These were manual tests. The project does not include an automated test suite. Not every feature has been tested through a complete automated or regression testing process.

- The logo is AI-generated, but the tool and original prompt are unknown.
- The profile saves a notifications preference, but PocketPal does not send push or email notifications.
- The Contact page saves messages to Firestore, but there is no support inbox or staff response workflow in this project.
- Some footer policy labels and contact details are placeholders; they do not link to actual policy pages or staffed support.
- PocketPal is an educational project and does not provide professional financial advice.

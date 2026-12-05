import { auth, db, serverTimestamp } from "./firebase.js";
import {
  browserLocalPersistence,
  browserSessionPersistence,
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  onAuthStateChanged,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import { doc, setDoc } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";

const loginForm = document.querySelector("#login-panel");
const signupForm = document.querySelector("#signup-panel");
const forgotButton = document.querySelector("[data-forgot]");
const googleButton = document.querySelector("[data-google-signin]");
const logoutButton = document.querySelector("[data-logout]");
const requiresAuth = document.body.hasAttribute("data-auth-required");

function showMessage(form, message, isError = false) {
  const feedback = form?.querySelector(".form-feedback");
  if (!feedback) return;
  feedback.textContent = message;
  feedback.classList.toggle("is-error", isError);
}

function readableAuthError(error) {
  const messages = {
    "auth/email-already-in-use": "An account with this email already exists. Try logging in instead.",
    "auth/invalid-email": "Enter a valid email address.",
    "auth/weak-password": "Choose a stronger password with at least 8 characters.",
    "auth/invalid-credential": "The email or password is incorrect.",
    "auth/user-not-found": "The email or password is incorrect.",
    "auth/wrong-password": "The email or password is incorrect.",
    "auth/too-many-requests": "Too many attempts. Wait a little and try again.",
    "auth/network-request-failed": "Could not reach Firebase. Check your internet connection and try again.",
    "auth/operation-not-allowed": "This sign-in method is not enabled in Firebase Authentication yet.",
    "auth/unauthorized-domain": "This preview domain is not authorized in Firebase Authentication. Add it in Firebase Console.",
    "auth/popup-blocked": "Your browser blocked the Google sign-in popup. Allow popups for this site and try again.",
    "auth/popup-closed-by-user": "Google sign-in was cancelled. You can try again when ready."
  };
  return messages[error.code] || "Something went wrong. Please try again.";
}

function setBusy(form, busy, busyText) {
  const submit = form?.querySelector('[type="submit"]');
  if (!submit) return () => {};
  const originalText = submit.textContent;
  submit.disabled = busy;
  submit.textContent = busy ? busyText : submit.dataset.originalText || originalText;
  if (!submit.dataset.originalText) submit.dataset.originalText = originalText;
  return () => {
    submit.disabled = false;
    submit.textContent = submit.dataset.originalText;
  };
}

loginForm?.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!loginForm.reportValidity()) return;
  showMessage(loginForm, "");
  const restoreButton = setBusy(loginForm, true, "Logging in…");

  try {
    const email = loginForm.elements.email.value.trim();
    const password = loginForm.elements.password.value;
    const persistence = loginForm.elements.remember?.checked ? browserLocalPersistence : browserSessionPersistence;
    await setPersistence(auth, persistence);
    await signInWithEmailAndPassword(auth, email, password);
    window.location.assign("dashboard.html");
  } catch (error) {
    showMessage(loginForm, readableAuthError(error), true);
    restoreButton();
  }
});

signupForm?.addEventListener("submit", async (event) => {
  event.preventDefault();
  const nameInput = signupForm.elements.name;
  const name = nameInput.value.trim();
  const password = signupForm.elements.password.value;
  const confirmPassword = signupForm.elements.confirmPassword;
  nameInput.setCustomValidity(name ? "" : "Enter your full name.");
  confirmPassword.setCustomValidity(password === confirmPassword.value ? "" : "Passwords do not match.");
  if (!signupForm.reportValidity()) {
    const message = !name ? "Enter your full name." : password !== confirmPassword.value ? "Your passwords do not match." : "Check the highlighted fields and try again.";
    showMessage(signupForm, message, true);
    return;
  }
  showMessage(signupForm, "");
  const restoreButton = setBusy(signupForm, true, "Creating account…");

  try {
    const email = signupForm.elements.email.value.trim();
    const credential = await createUserWithEmailAndPassword(auth, email, password);
    await updateProfile(credential.user, { displayName: name });

    await setDoc(doc(db, "users", credential.user.uid), {
      uid: credential.user.uid,
      email: credential.user.email,
      name,
      createdAt: serverTimestamp()
    });

    window.location.assign("dashboard.html");
  } catch (error) {
    const firestoreDenied = error.code === "permission-denied" || error.code === "firestore/permission-denied";
    const message = firestoreDenied
      ? "Your account was created, but Firestore blocked the profile save. Check your Firestore rules, then log in again."
      : readableAuthError(error);
    showMessage(signupForm, message, true);
    restoreButton();
  }
});

signupForm?.elements.name?.addEventListener("input", () => {
  signupForm.elements.name.setCustomValidity("");
});

signupForm?.elements.confirmPassword?.addEventListener("input", () => {
  signupForm.elements.confirmPassword.setCustomValidity("");
});

googleButton?.addEventListener("click", async () => {
  if (!loginForm) return;
  showMessage(loginForm, "");
  googleButton.disabled = true;
  const originalText = googleButton.textContent;
  googleButton.textContent = "Connecting to Google…";
  try {
    await signInWithPopup(auth, new GoogleAuthProvider());
    window.location.assign("dashboard.html");
  } catch (error) {
    showMessage(loginForm, readableAuthError(error), true);
    googleButton.disabled = false;
    googleButton.textContent = originalText;
  }
});

forgotButton?.addEventListener("click", async () => {
  const emailInput = loginForm?.elements.email;
  if (!emailInput?.value.trim()) {
    showMessage(loginForm, "Enter your email address first, then choose Forgot Password.", true);
    emailInput?.focus();
    return;
  }
  if (!emailInput.checkValidity()) {
    emailInput.reportValidity();
    return;
  }

  forgotButton.disabled = true;
  try {
    await sendPasswordResetEmail(auth, emailInput.value.trim());
    showMessage(loginForm, "If an account is registered with that email, password reset instructions will be sent.");
  } catch (error) {
    showMessage(loginForm, readableAuthError(error), true);
  } finally {
    forgotButton.disabled = false;
  }
});

logoutButton?.addEventListener("click", async () => {
  logoutButton.disabled = true;
  try {
    await signOut(auth);
    window.location.replace("login.html");
  } catch (error) {
    logoutButton.disabled = false;
    logoutButton.textContent = readableAuthError(error);
  }
});

if (requiresAuth) {
  document.body.dataset.authCheck = "pending";
  onAuthStateChanged(auth, (user) => {
    if (!user) {
      window.location.replace("login.html");
      return;
    }
    delete document.body.dataset.authCheck;
  });
}

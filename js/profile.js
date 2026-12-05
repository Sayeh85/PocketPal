import { auth } from "./firebase.js";
import { loadUserProfile, saveUserPreferences, saveUserProfile } from "./data.js";
import {
  EmailAuthProvider,
  onAuthStateChanged,
  reauthenticateWithCredential,
  updatePassword,
  updateProfile
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";

const profileGrid = document.querySelector("[data-profile-grid]");
const profileState = document.querySelector("[data-profile-state]");
const retryProfileButton = document.querySelector("[data-retry-profile]");
const profileForm = document.querySelector("[data-profile-form]");
const profileFields = document.querySelector("[data-profile-fields]");
const saveButton = document.querySelector("[data-profile-save]");
const feedback = document.querySelector("[data-profile-feedback]");
const preferencesForm = document.querySelector("[data-preferences-form]");
const preferencesFeedback = document.querySelector("[data-preferences-feedback]");
const preferencesSaveButton = document.querySelector("[data-preferences-save]");
const currencySelect = preferencesForm.elements.currency;
const languageSelect = preferencesForm.elements.language;
const notificationsToggle = preferencesForm.elements.notificationsEnabled;
const notificationsLabel = document.querySelector("[data-notifications-label]");
const passwordDialog = document.querySelector("[data-password-dialog]");
const passwordForm = document.querySelector("[data-password-form]");
const passwordFeedback = document.querySelector("[data-password-feedback]");
const passwordSubmit = document.querySelector("[data-password-submit]");
const openPasswordButton = document.querySelector("[data-open-password]");
const passwordUnavailable = document.querySelector("[data-password-unavailable]");
let profileLoaded = false;
let savingProfile = false;
let savingPreferences = false;
let changingPassword = false;
let currentUser = null;

function setFeedback(node, message, isError = false) {
  if (!node) return;
  node.textContent = message;
  node.classList.toggle("is-error", isError);
}

function describeError(error, context) {
  if (error?.code === "permission-denied" || error?.code === "firestore/permission-denied") {
    return context === "password"
      ? "Firebase could not update the password. Sign in again and retry."
      : "Firebase rules blocked this save. Check the Firestore rules and try again.";
  }
  if (error?.code === "auth/wrong-password" || error?.code === "auth/invalid-credential") {
    return "The current password is incorrect.";
  }
  if (error?.code === "auth/weak-password") {
    return "Choose a stronger password with at least 8 characters.";
  }
  if (error?.code === "auth/requires-recent-login") {
    return "For security, sign in again before changing your password.";
  }
  if (error?.code === "auth/too-many-requests") {
    return "Too many attempts. Wait a little and try again.";
  }
  if (error?.code === "auth/network-request-failed" || error?.code === "unavailable") {
    return "Could not reach Firebase. Check your internet connection and try again.";
  }
  if (error?.message === "A name and email address are required to create your profile record.") {
    return "Your account is missing a name or email required to create its profile record.";
  }
  return context === "password"
    ? "Could not update your password. Check your details and try again."
    : "Could not load or save your profile. Check your connection and try again.";
}

function initials(name) {
  return name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0].toUpperCase()).join("") || "?";
}

function setProfileState(message, isError = false) {
  profileState.textContent = message;
  profileState.classList.toggle("is-error", isError);
  profileState.hidden = !message;
}

function populatePreferences(profile) {
  const saved = profile?.preferences && typeof profile.preferences === "object"
    ? profile.preferences
    : {
        currency: profile?.currency,
        language: profile?.language,
        notificationsEnabled: profile?.notificationsEnabled
      };
  currencySelect.value = ["CAD", "USD", "EUR"].includes(saved.currency) ? saved.currency : "";
  languageSelect.value = ["English", "French"].includes(saved.language) ? saved.language : "";
  notificationsToggle.checked = saved.notificationsEnabled === true;
  notificationsLabel.textContent = typeof saved.notificationsEnabled === "boolean"
    ? (saved.notificationsEnabled ? "Enabled" : "Disabled")
    : "Not set";
}

function setPreferenceControlsDisabled(disabled) {
  currencySelect.disabled = disabled;
  languageSelect.disabled = disabled;
  notificationsToggle.disabled = disabled;
  preferencesSaveButton.disabled = disabled;
}

function populateSecurity(user) {
  const methods = [...new Set(user.providerData.map((provider) => provider.providerId))];
  const labels = methods.map((provider) => {
    if (provider === "password") return "Email and password";
    if (provider === "google.com") return "Google";
    return provider;
  });
  document.querySelector("[data-sign-in-method]").textContent = labels.join(", ") || "Not available";

  const supportsPasswordChange = methods.includes("password") && Boolean(user.email);
  openPasswordButton.hidden = !supportsPasswordChange;
  passwordUnavailable.hidden = supportsPasswordChange;
  if (!supportsPasswordChange) {
    passwordUnavailable.textContent = methods.includes("google.com")
      ? "Password changes are managed by Google."
      : "Password changes are not available for this sign-in method.";
  }
}

function updateHeader(user, name) {
  const displayName = name || user.displayName?.trim() || "Student";
  const nameNode = document.querySelector("[data-user-name]");
  const avatar = document.querySelector("[data-user-avatar]");
  if (nameNode) nameNode.textContent = displayName;
  if (avatar) avatar.textContent = initials(displayName);
}

async function loadProfile() {
  const user = auth.currentUser;
  if (!user) return;

  profileLoaded = false;
  profileGrid.hidden = true;
  retryProfileButton.hidden = true;
  setProfileState("Loading your profile…");
  saveButton.disabled = true;
  profileFields.disabled = true;

  try {
    const profile = await loadUserProfile();
    currentUser = user;
    const name = user.displayName?.trim() || profile?.name?.trim() || "";
    profileForm.elements.name.value = name;
    profileForm.elements.email.value = user.email || "";
    profileForm.elements.country.value = typeof profile?.country === "string" ? profile.country : "";
    profileForm.elements.studyStatus.value = typeof profile?.studyStatus === "string" ? profile.studyStatus : "";
    document.querySelector("[data-profile-avatar]").textContent = initials(name);
    updateHeader(user, name);
    populatePreferences(profile);
    setPreferenceControlsDisabled(false);
    populateSecurity(user);
    setFeedback(feedback, "");
    setProfileState("");
    profileGrid.hidden = false;
    profileFields.disabled = false;
    saveButton.disabled = false;
    profileLoaded = true;
  } catch (error) {
    setProfileState(describeError(error, "profile"), true);
    retryProfileButton.hidden = false;
  }
}

profileForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!profileLoaded || savingProfile || !currentUser) return;

  const name = profileForm.elements.name.value.trim();
  const country = profileForm.elements.country.value.trim();
  const studyStatus = profileForm.elements.studyStatus.value.trim();
  profileForm.elements.name.setCustomValidity(
    name.length > 0 && name.length <= 120 ? "" : "Enter a name up to 120 characters."
  );
  if (!profileForm.reportValidity()) return;

  savingProfile = true;
  const originalAuthName = currentUser.displayName || "";
  saveButton.disabled = true;
  profileFields.disabled = true;
  saveButton.textContent = "Saving…";
  setFeedback(feedback, "");

  try {
    if (currentUser.displayName !== name) {
      await updateProfile(currentUser, { displayName: name });
    }
    await saveUserProfile({ name, country, studyStatus });
    document.querySelector("[data-profile-avatar]").textContent = initials(name);
    updateHeader(currentUser, name);
    setFeedback(feedback, "Your profile changes were saved.");
  } catch (error) {
    if (currentUser.displayName === name && originalAuthName !== name) {
      try {
        await updateProfile(currentUser, { displayName: originalAuthName });
      } catch {
        setFeedback(feedback, "Firestore could not save your profile, and your account name could not be restored. Reload the page to check the saved values.", true);
        return;
      }
    }
    setFeedback(feedback, describeError(error, "profile"), true);
  } finally {
    savingProfile = false;
    profileFields.disabled = false;
    saveButton.disabled = false;
    saveButton.textContent = "Save Changes";
  }
});

profileForm.elements.name.addEventListener("input", () => {
  profileForm.elements.name.setCustomValidity("");
  setFeedback(feedback, "");
});

retryProfileButton.addEventListener("click", loadProfile);

openPasswordButton.addEventListener("click", () => {
  setFeedback(passwordFeedback, "");
  passwordForm.reset();
  passwordDialog.showModal();
  passwordForm.elements.currentPassword.focus();
});

document.querySelectorAll("[data-close-password]").forEach((button) => {
  button.addEventListener("click", () => {
    if (!changingPassword) passwordDialog.close();
  });
});

passwordDialog.addEventListener("click", (event) => {
  if (event.target === passwordDialog && !changingPassword) passwordDialog.close();
});

passwordForm.elements.confirmPassword.addEventListener("input", () => {
  passwordForm.elements.confirmPassword.setCustomValidity("");
});

passwordForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (changingPassword || !currentUser?.email) return;

  const currentPassword = passwordForm.elements.currentPassword.value;
  const nextPassword = passwordForm.elements.newPassword.value;
  const confirmation = passwordForm.elements.confirmPassword;
  confirmation.setCustomValidity(
    nextPassword === confirmation.value ? "" : "The new passwords do not match."
  );
  if (!passwordForm.reportValidity()) return;

  changingPassword = true;
  passwordSubmit.disabled = true;
  passwordSubmit.textContent = "Updating…";
  setFeedback(passwordFeedback, "");

  try {
    const credential = EmailAuthProvider.credential(currentUser.email, currentPassword);
    await reauthenticateWithCredential(currentUser, credential);
    await updatePassword(currentUser, nextPassword);
    passwordForm.reset();
    passwordDialog.close();
    setFeedback(feedback, "Your password was updated.");
  } catch (error) {
    setFeedback(passwordFeedback, describeError(error, "password"), true);
  } finally {
    changingPassword = false;
    passwordSubmit.disabled = false;
    passwordSubmit.textContent = "Update password";
  }
});

notificationsToggle.addEventListener("change", () => {
  notificationsLabel.textContent = notificationsToggle.checked ? "Enabled" : "Disabled";
  setFeedback(preferencesFeedback, "");
});

preferencesForm.addEventListener("change", () => setFeedback(preferencesFeedback, ""));

preferencesForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!profileLoaded || savingPreferences || !currentUser) return;
  if (!preferencesForm.reportValidity()) return;

  savingPreferences = true;
  setPreferenceControlsDisabled(true);
  preferencesSaveButton.textContent = "Saving…";
  setFeedback(preferencesFeedback, "");

  try {
    await saveUserPreferences({
      currency: currencySelect.value,
      language: languageSelect.value,
      notificationsEnabled: notificationsToggle.checked
    }, profileForm.elements.name.value.trim());
    setFeedback(preferencesFeedback, "Your preferences were saved.");
  } catch (error) {
    setFeedback(preferencesFeedback, describeError(error, "preferences"), true);
  } finally {
    savingPreferences = false;
    setPreferenceControlsDisabled(false);
    preferencesSaveButton.textContent = "Save Preferences";
  }
});

onAuthStateChanged(auth, (user) => {
  if (!user) return;
  currentUser = user;
  void loadProfile();
});


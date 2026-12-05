import { auth } from "./firebase.js";
import { createUserRecord } from "./data.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";

const form = document.querySelector("[data-contact-firestore]");
const feedback = document.querySelector("#contact-feedback");
const submitButton = document.querySelector("[data-contact-submit]");
const nameInput = form.elements.name;
const emailInput = form.elements.email;
const subjectInput = form.elements.subject;
const messageInput = form.elements.message;
let submitting = false;

function setFeedback(message, isError = false) {
  feedback.textContent = message;
  feedback.classList.toggle("is-error", isError);
}

function validateForm() {
  const name = nameInput.value.trim();
  const email = emailInput.value.trim();
  const subject = subjectInput.value.trim();
  const message = messageInput.value.trim();
  const user = auth.currentUser;

  nameInput.setCustomValidity(name.length > 0 && name.length <= 120 ? "" : "Enter a name up to 120 characters.");
  emailInput.setCustomValidity(email && email.length <= 254 ? "" : "Enter a valid email address.");
  subjectInput.setCustomValidity(subject && subject.length <= 160 ? "" : "Choose a subject.");
  messageInput.setCustomValidity(message.length > 0 && message.length <= 5000 ? "" : "Enter a message up to 5,000 characters.");

  if (user?.email && email !== user.email) {
    emailInput.setCustomValidity("Use the email address for your signed-in PocketPal account.");
  }

  if (!form.reportValidity()) return null;
  return { name, email, subject, message };
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (submitting) return;
  setFeedback("");

  const user = auth.currentUser;
  if (!user) {
    setFeedback("Please sign in to send a support message.", true);
    return;
  }

  const fields = validateForm();
  if (!fields) return;

  submitting = true;
  const originalLabel = submitButton.textContent;
  submitButton.disabled = true;
  submitButton.textContent = "Sending…";
  form.setAttribute("aria-busy", "true");

  try {
    await createUserRecord("supportMessages", {
      ...fields,
      status: "new"
    });
    setFeedback("Your message was sent successfully.");
    subjectInput.selectedIndex = 0;
    messageInput.value = "";
    messageInput.setCustomValidity("");
  } catch (error) {
    console.error("Could not save support message", error.code || "unknown error");
    const message = error.code === "permission-denied"
      ? "We couldn’t save your message. Confirm your signed-in email is correct and try again."
      : "We couldn’t send your message. Check your connection and try again.";
    setFeedback(message, true);
  } finally {
    submitting = false;
    submitButton.disabled = false;
    submitButton.textContent = originalLabel;
    form.removeAttribute("aria-busy");
  }
});

onAuthStateChanged(auth, (user) => {
  if (!user) return;
  if (!nameInput.value.trim() && user.displayName) nameInput.value = user.displayName;
  if (user.email) {
    emailInput.value = user.email;
    emailInput.readOnly = true;
  }
  const name = user.displayName?.trim() || "Student";
  const nameNode = document.querySelector("[data-user-name]");
  const avatar = document.querySelector("[data-user-avatar]");
  if (nameNode) nameNode.textContent = name;
  if (avatar) avatar.textContent = name.split(/\s+/).slice(0, 2).map((part) => part.charAt(0).toUpperCase()).join("");
});

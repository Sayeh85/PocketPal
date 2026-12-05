import { auth, db } from "./firebase.js";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  getDoc,
  runTransaction,
  serverTimestamp,
  updateDoc
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";

const USER_COLLECTIONS = new Set(["transactions", "budgets", "goals", "supportMessages"]);
const PROFILE_FIELDS = new Set(["name", "country", "studyStatus"]);
const PROFILE_CURRENCIES = new Set(["CAD", "USD", "EUR"]);
const PROFILE_LANGUAGES = new Set(["English", "French"]);

function getUserDocument() {
  const user = auth.currentUser;
  if (!user) throw new Error("Sign in is required to access your profile.");
  return { user, reference: doc(db, "users", user.uid) };
}

/** Load the signed-in user's root profile document, if it exists. */
export async function loadUserProfile() {
  const { reference } = getUserDocument();
  const snapshot = await getDoc(reference);
  return snapshot.exists() ? snapshot.data() : null;
}

/** Update only supported profile fields on the signed-in user's document. */
export async function saveUserProfile(fields) {
  if (!fields || typeof fields !== "object" || Array.isArray(fields)) {
    throw new TypeError("Profile changes must be a plain data object.");
  }
  const keys = Object.keys(fields);
  if (!keys.length || keys.some((key) => !PROFILE_FIELDS.has(key))) {
    throw new TypeError("Only name, country, and study status can be updated here.");
  }

  await writeUserDocumentFields(fields);
}

/** Save the preferences map without changing other user document fields. */
export async function saveUserPreferences(preferences, profileName = "") {
  if (!preferences || typeof preferences !== "object" || Array.isArray(preferences)) {
    throw new TypeError("Preferences must be a plain data object.");
  }
  const keys = Object.keys(preferences).sort();
  if (keys.join(",") !== "currency,language,notificationsEnabled"
    || !PROFILE_CURRENCIES.has(preferences.currency)
    || !PROFILE_LANGUAGES.has(preferences.language)
    || typeof preferences.notificationsEnabled !== "boolean") {
    throw new TypeError("Choose a supported currency and language and set notifications on or off.");
  }

  await writeUserDocumentFields({
    "preferences.currency": preferences.currency,
    "preferences.language": preferences.language,
    "preferences.notificationsEnabled": preferences.notificationsEnabled
  }, { name: profileName.trim(), preferences: { ...preferences } });
}

async function writeUserDocumentFields(fields, createFields = fields) {
  const { user, reference } = getUserDocument();
  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(reference);
    if (snapshot.exists()) {
      transaction.update(reference, fields);
      return;
    }

    const candidateName = typeof fields.name === "string" ? fields.name : createFields.name;
    const name = typeof candidateName === "string" && candidateName.trim()
      ? candidateName.trim()
      : user.displayName?.trim();
    if (!name || !user.email) {
      throw new Error("A name and email address are required to create your profile record.");
    }
    transaction.set(reference, {
      uid: user.uid,
      email: user.email,
      name,
      createdAt: serverTimestamp(),
      ...createFields
    });
  });
}

function getScopedCollection(name) {
  if (!USER_COLLECTIONS.has(name)) throw new Error(`Unsupported user data collection: ${name}`);

  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error("Sign in is required to load financial records.");

  return collection(db, "users", uid, name);
}

/** Read only records owned by the currently authenticated user. */
export async function listUserRecords(name) {
  const snapshot = await getDocs(getScopedCollection(name));
  return snapshot.docs.map((record) => ({ id: record.id, ...record.data() }));
}

export async function createUserRecord(name, fields) {
  if (!fields || typeof fields !== "object" || Array.isArray(fields)) {
    throw new TypeError("A record must be a plain data object.");
  }
  return addDoc(getScopedCollection(name), { ...fields, createdAt: serverTimestamp() });
}

export async function updateUserRecord(name, recordId, fields) {
  if (!recordId || !fields || typeof fields !== "object" || Array.isArray(fields)) {
    throw new TypeError("A record ID and update object are required.");
  }
  return updateDoc(doc(getScopedCollection(name), recordId), fields);
}

export async function deleteUserRecord(name, recordId) {
  if (!recordId) throw new TypeError("A record ID is required.");
  return deleteDoc(doc(getScopedCollection(name), recordId));
}

export { serverTimestamp };

export async function loadDashboardRecords() {
  const [transactions, budgets, goals] = await Promise.all([
    listUserRecords("transactions"),
    listUserRecords("budgets"),
    listUserRecords("goals")
  ]);

  return { transactions, budgets, goals };
}

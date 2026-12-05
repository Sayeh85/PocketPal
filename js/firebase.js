import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import { getFirestore, serverTimestamp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyDURzF5MU6oAPBa5fhjelAoWERYEt3ao9s",
  authDomain: "pocketpal-80062.firebaseapp.com",
  projectId: "pocketpal-80062",
  storageBucket: "pocketpal-80062.firebasestorage.app",
  messagingSenderId: "348679994086",
  appId: "1:348679994086:web:202dadf25dfb59eb8a5927",
  measurementId: "G-YT36ND6CYS"
};

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
export { serverTimestamp };

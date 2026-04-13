import { initializeApp, getApps, getApp } from "firebase/app";

const firebaseConfig = {
  apiKey: "AIzaSyAIjCMz7L6AiOmb52Ip4jP-7SLdx2q3NZM",
  authDomain: "zappit-9305d.firebaseapp.com",
  projectId: "zappit-9305d",
  storageBucket: "zappit-9305d.firebasestorage.app",
  messagingSenderId: "92905647697",
  appId: "1:92905647697:web:631a7a8d56d59354619270"
};

const app = !getApps().length ? initializeApp(firebaseConfig) : getApp();

export default app;
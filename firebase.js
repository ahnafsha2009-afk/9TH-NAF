// Import the functions you need from the SDKs you need
import { initializeApp } from "firebase/app";
import { getAnalytics } from "firebase/analytics";
// TODO: Add SDKs for Firebase products that you want to use
// https://firebase.google.com/docs/web/setup#available-libraries

// Your web app's Firebase configuration
// For Firebase JS SDK v7.20.0 and later, measurementId is optional
const firebaseConfig = {
  apiKey: "AIzaSyCHBKtWgFEzWcKaWxtZto6NEPu0HE4GpA4",
  authDomain: "th-naf.firebaseapp.com",
  projectId: "th-naf",
  storageBucket: "th-naf.firebasestorage.app",
  messagingSenderId: "1088427923527",
  appId: "1:1088427923527:web:c9626bb34bbb5748b43962",
  measurementId: "G-XC7JHB6MJB"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
const analytics = getAnalytics(app);
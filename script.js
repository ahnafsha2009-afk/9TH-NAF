import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth, onAuthStateChanged, signOut, signInWithPopup, GoogleAuthProvider,
  signInWithEmailAndPassword, createUserWithEmailAndPassword
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  getFirestore, collection, addDoc, query, where, getDocs, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

/* =====================================================
   FIREBASE
   ===================================================== */
const app = initializeApp({
  apiKey: "AIzaSyCHBKtWgFEzWcKaWxtZto6NEPu0HE4GpA4",
  authDomain: "th-naf.firebaseapp.com",
  projectId: "th-naf",
  storageBucket: "th-naf.firebasestorage.app",
  messagingSenderId: "1088427923527",
  appId: "1:1088427923527:web:c9626bb34bbb5748b43962"
});
const auth = getAuth(app);
const db = getFirestore(app);

/* =====================================================
   SETTINGS: edit this part only
   ===================================================== */
const CONFIG = {
  currency: "৳",
  payment: {
    bKash:  "Send money to 01999242241 (Personal), then enter the transaction ID below.",
    Nagad:  "Send money to 01999242241 (Personal), then enter the transaction ID below.",
    Rocket: "Send money to 01999242241, then enter the transaction ID below."
  },
  ORDER_ENDPOINT: "https://script.google.com/macros/s/AKfycbxVjSmCFAS2E8S8CdopAZ2CYHNVe9cy82vo59TseZ1e3dckOqJa65_d8agouE4m_M1c/exec"
};

const SEGMENTS = [
  { id: "trek", name: "Trek Challenge", date: "26 March 2027", time: "9:00 AM", price: 500, seats: 100, description: "Description coming soon." },
  { id: "orienteering", name: "Orienteering", date: "26 March 2027", time: "2:00 PM", price: 300, seats: 80, description: "Description coming soon." },
  { id: "rope", name: "Rope & Rappelling", date: "27 March 2027", time: "10:00 AM", price: 400, seats: 60, description: "Description coming soon." },
  { id: "pass", name: "Full Festival Pass", date: "26–27 March 2027", time: "All day", price: 1000, seats: 300, description: "Description coming soon." }
];

/* =====================================================
   CODE: no need to edit below
   ===================================================== */
const $ = (s) => document.querySelector(s);
const money = (n) => CONFIG.currency + n.toLocaleString("en-US");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
let current = null, user = null, pendingSegment = null;

/* ---------- Click sound (made in the browser, no mp3 needed) ---------- */
let ac;
function beep(freq = 700, dur = 0.12) {
  try {
    ac = ac || new (window.AudioContext || window.webkitAudioContext)();
    if (ac.state === "suspended") ac.resume();
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = "triangle"; o.frequency.value = freq;
    g.gain.setValueAtTime(0.5, ac.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + dur);
    o.connect(g); g.connect(ac.destination);
    o.start(); o.stop(ac.currentTime + dur);
  } catch (e) { console.error("sound error", e); }
}
document.addEventListener("pointerdown", (e) => {
  if (e.target.closest("button, .btn")) beep();
});

function shake(el) {
  el.classList.remove("shake"); void el.offsetWidth; el.classList.add("shake");
}

/* ---------- Visitor tracking (unchanged) ---------- */
let visitorId = "";
try {
  visitorId = localStorage.getItem("naf_vid") || "v" + Math.random().toString(36).slice(2, 10);
  localStorage.setItem("naf_vid", visitorId);
} catch (e) { visitorId = "v" + Math.random().toString(36).slice(2, 10); }

function track(event, segmentId) {
  if (!CONFIG.ORDER_ENDPOINT) return;
  fetch(CONFIG.ORDER_ENDPOINT, {
    method: "POST", mode: "no-cors", keepalive: true, headers: { "Content-Type": "text/plain" },
    body: JSON.stringify({ type: "click", event, segmentId, visitorId })
  }).catch(() => {});
}

/* ---------- Segment cards ---------- */
$("#segment-grid").innerHTML = SEGMENTS.map((s) => `
  <article class="card reveal ${s.seats <= 0 ? "soldout" : ""}">
    <h3>${s.name}</h3>
    <p class="when">${s.date} · ${s.time}</p>
    <p class="desc">${s.description}</p>
    <div class="foot">
      <div><div class="price">${money(s.price)}</div><div class="left">${s.seats > 0 ? s.seats + " tickets left" : "Sold out"}</div></div>
      <button class="btn btn-sm" data-buy="${s.id}" ${s.seats <= 0 ? "disabled" : ""}>Buy ticket</button>
    </div>
  </article>`).join("");

const io = "IntersectionObserver" in window
  ? new IntersectionObserver((en) => en.forEach((x) => { if (x.isIntersecting) { x.target.classList.add("in"); io.unobserve(x.target); } }), { threshold: 0.15 })
  : null;
document.querySelectorAll(".reveal").forEach((el, i) => {
  el.style.transitionDelay = (i % 4) * 80 + "ms";
  io ? io.observe(el) : el.classList.add("in");
});

/* ---------- Login ---------- */
const authErrors = {
  "auth/invalid-credential": "❌ Wrong email or password",
  "auth/wrong-password": "❌ Wrong password",
  "auth/user-not-found": "❌ No account with this email",
  "auth/email-already-in-use": "⚠️ This email already has an account. Please login.",
  "auth/weak-password": "⚠️ Password must be at least 6 characters",
  "auth/invalid-email": "⚠️ Email is not valid",
  "auth/missing-password": "⚠️ Enter your password",
  "auth/too-many-requests": "⚠️ Too many wrong tries. Please wait a while.",
  "auth/popup-closed-by-user": "Google window was closed",
  "auth/unauthorized-domain": "⚠️ This website is not allowed in Firebase yet"
};
function authError(e) {
  const el = $("#auth-error");
  el.textContent = authErrors[e.code] || "Something went wrong. Try again.";
  el.hidden = false;
  shake($("#auth-dialog"));
  beep(180, 0.25);
}
function openAuth(msg) {
  $("#auth-error").hidden = true;
  $("#auth-msg").textContent = msg || "Log in to buy tickets and see your purchases.";
  $("#auth-dialog").showModal();
}
$("#login-btn").onclick = () =>
  signInWithEmailAndPassword(auth, $("#auth-email").value.trim(), $("#auth-pass").value).catch(authError);
$("#signup-btn").onclick = () =>
  createUserWithEmailAndPassword(auth, $("#auth-email").value.trim(), $("#auth-pass").value).catch(authError);
$("#google-btn").onclick = () =>
  signInWithPopup(auth, new GoogleAuthProvider()).catch(authError);
$("#auth-btn").onclick = () => (user ? signOut(auth) : openAuth());

onAuthStateChanged(auth, (u) => {
  user = u;
  $("#auth-btn").textContent = u ? "Logout" : "Login";
  $("#mine-btn").hidden = !u;
  if (u) {
    $("#auth-dialog").open && $("#auth-dialog").close();
    $("#auth-pass").value = "";
    if (pendingSegment) { const id = pendingSegment; pendingSegment = null; openCheckout(id); }
  }
});

/* ---------- My tickets ---------- */
const statusText = { pending: "⏳ Waiting for payment check", approved: "✅ Approved", rejected: "❌ Rejected" };
$("#mine-btn").onclick = async () => {
  const list = $("#mine-list");
  list.textContent = "Loading…";
  $("#mine-dialog").showModal();
  try {
    const snap = await getDocs(query(collection(db, "purchases"), where("uid", "==", user.uid)));
    const rows = snap.docs.map((d) => d.data()).sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
    list.innerHTML = rows.length ? rows.map((r) => `
      <div class="mine-item">
        <b>${esc(r.segment)}</b>
        <span>Reg. ID: ${esc(r.ticketId)}</span>
        <span>${money(Number(r.total) || 0)} · ${esc(r.method)} · TrxID ${esc(r.trx)}</span>
        <span>${r.createdAt ? new Date(r.createdAt.seconds * 1000).toLocaleString() : ""}</span>
        <em>${statusText[r.status] || esc(r.status)}</em>
      </div>`).join("") : "<p class='sub'>You have not bought any ticket yet.</p>";
  } catch (e) { list.textContent = "Could not load your tickets. Try again."; }
};

/* ---------- Checkout ---------- */
document.addEventListener("click", (e) => {
  const buy = e.target.closest("[data-buy]");
  if (buy) {
    if (!user) { pendingSegment = buy.dataset.buy; openAuth("Please login first to buy a ticket."); }
    else openCheckout(buy.dataset.buy);
  }
  if (e.target.closest("[data-close]")) e.target.closest("dialog").close();
});

const form = $("#order-form");

function openCheckout(id) {
  current = SEGMENTS.find((s) => s.id === id);
  track("buy_click", id);
  $("#co-title").textContent = current.name;
  $("#co-meta").textContent = `${current.date} · ${current.time} · ${money(current.price)} per ticket`;
  form.reset();
  form.email.value = user.email || "";
  $("#form-error").hidden = true;
  updateTotal();
  $("#checkout").showModal();
}

function updateTotal() {
  $("#co-total").textContent = money(current.price);
  $("#pay-note").textContent = CONFIG.payment[form.method.value] || "";
}
form.method.addEventListener("change", updateTotal);

function showError(msg) {
  const el = $("#form-error");
  el.textContent = msg;
  el.hidden = false;
  shake($("#checkout"));
  beep(180, 0.25);
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!user) return showError("Please login first.");
  const d = Object.fromEntries(new FormData(form));
  if (!d.name.trim() || !/^\S+@\S+\.\S+$/.test(d.email)) return showError("Enter your name and a valid email address.");
  if (!/^[0-9+\-\s]{8,}$/.test(d.phone)) return showError("Enter a valid phone number.");
  if (!d.college.trim() || !d.roll.trim() || !d.batch.trim()) return showError("Enter your college name, roll and batch.");
  if (!d.trx.trim()) return showError("Enter the transaction ID from your payment.");

  const order = {
    type: "order", visitorId, uid: user.uid,
    ticketId: "NAF27-" + Math.random().toString(36).slice(2, 8).toUpperCase(),
    segmentId: current.id, segment: current.name, date: current.date, time: current.time,
    qty: 1, total: current.price,
    name: d.name.trim(), email: d.email.trim(), phone: d.phone.trim(),
    college: d.college.trim(), roll: d.roll.trim(), batch: d.batch.trim(),
    method: d.method, trx: d.trx.trim()
  };

  const btn = $("#submit-btn");
  const reset = () => { btn.disabled = false; btn.textContent = "Confirm and get ticket"; };
  btn.disabled = true; btn.textContent = "Processing…";

  if (CONFIG.ORDER_ENDPOINT) {
    try {
      const res = await fetch(CONFIG.ORDER_ENDPOINT, { method: "POST", headers: { "Content-Type": "text/plain" }, body: JSON.stringify(order) });
      const out = await res.json();
      if (!out.ok) { reset(); return showError(out.error || "Your order could not be saved. Try again."); }
      order.ticketId = out.ticketId; order.total = out.total;
    } catch (err) {
      reset();
      return showError("Could not send your order. Check your connection and try again.");
    }
  }

  // Save the purchase record to the user's account (status is always "pending" until you approve it)
  let saved = true;
  try {
    await addDoc(collection(db, "purchases"), {
      uid: user.uid, ticketId: order.ticketId, segmentId: order.segmentId, segment: order.segment,
      qty: order.qty, total: order.total, method: order.method, trx: order.trx,
      name: order.name, email: order.email, phone: order.phone,
      college: order.college, roll: order.roll, batch: order.batch,
      status: "pending", createdAt: serverTimestamp()
    });
  } catch (err) { saved = false; console.error(err); }

  reset();
  $("#checkout").close();
  showReceived(order, saved);
});

function showReceived(o, saved) {
  $("#ticket-title").textContent = "Order received";
  $("#ticket-msg").textContent = `We will check your payment and then email your ticket to ${o.email}. Keep your Reg. ID.` +
    (saved ? " You can also see it in My tickets." : "");
  $("#ticket").innerHTML = `
    <h4>${esc(o.segment)}</h4>
    <dl>
      <dt>Reg. ID</dt><dd><b>${esc(o.ticketId)}</b></dd>
      <dt>Amount</dt><dd>${money(o.total)}</dd>
      <dt>Status</dt><dd>Waiting for payment check</dd>
    </dl>`;
  $("#ticket-dialog").showModal();
}

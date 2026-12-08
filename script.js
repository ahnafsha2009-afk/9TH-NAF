/* =====================================================
   SETTINGS: edit this part only
   ===================================================== */
const CONFIG = {
  currency: "৳",
  // Payment instructions shown in the checkout form
  payment: {
    bKash:  "Send money to 01999242241 (Personal), then enter the transaction ID below.",
    Nagad:  "Send money to 01999242241 (Personal), then enter the transaction ID below.",
    Rocket: "Send money to 01999242241, then enter the transaction ID below."
  },
  // Paste your Google Apps Script / backend URL here to save orders and email tickets.
  // Leave empty for demo mode (ticket only shows on screen).
  ORDER_ENDPOINT: "https://script.google.com/macros/s/AKfycbxVjSmCFAS2E8S8CdopAZ2CYHNVe9cy82vo59TseZ1e3dckOqJa65_d8agouE4m_M1c/exec"
};

/* =====================================================
   SEGMENTS: add a new segment by copying one block
   ===================================================== */
const SEGMENTS = [
  {
    id: "trek",
    name: "Trek Challenge",
    date: "26 March 2027",
    time: "9:00 AM",
    price: 500,
    seats: 100,
    description: "Description coming soon."
  },
  {
    id: "orienteering",
    name: "Orienteering",
    date: "26 March 2027",
    time: "2:00 PM",
    price: 300,
    seats: 80,
    description: "Description coming soon."
  },
  {
    id: "rope",
    name: "Rope & Rappelling",
    date: "27 March 2027",
    time: "10:00 AM",
    price: 400,
    seats: 60,
    description: "Description coming soon."
  },
  {
    id: "pass",
    name: "Full Festival Pass",
    date: "26–27 March 2027",
    time: "All day",
    price: 1000,
    seats: 300,
    description: "Description coming soon."
  }
];

/* =====================================================
   CODE: no need to edit below
   ===================================================== */
const $ = (s) => document.querySelector(s);
const money = (n) => CONFIG.currency + n.toLocaleString("en-US");
let current = null;

// Anonymous visitor id, so the sheet can count clicks per person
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

// Render segment cards
$("#segment-grid").innerHTML = SEGMENTS.map((s) => `
  <article class="card ${s.seats <= 0 ? "soldout" : ""}">
    <h3>${s.name}</h3>
    <p class="when">${s.date} · ${s.time}</p>
    <p class="desc">${s.description}</p>
    <div class="foot">
      <div><div class="price">${money(s.price)}</div><div class="left">${s.seats > 0 ? s.seats + " tickets left" : "Sold out"}</div></div>
      <button class="btn btn-sm" data-buy="${s.id}" ${s.seats <= 0 ? "disabled" : ""}>Buy ticket</button>
    </div>
  </article>`).join("");

// Open checkout
document.addEventListener("click", (e) => {
  const buy = e.target.closest("[data-buy]");
  if (buy) openCheckout(buy.dataset.buy);
  if (e.target.closest("[data-close]")) e.target.closest("dialog").close();
});

const form = $("#order-form");

function openCheckout(id) {
  current = SEGMENTS.find((s) => s.id === id);
  track("buy_click", id);
  $("#co-title").textContent = current.name;
  $("#co-meta").textContent = `${current.date} · ${current.time} · ${money(current.price)} per ticket`;
  form.reset();
  $("#form-error").hidden = true;
  updateTotal();
  $("#checkout").showModal();
}

function updateTotal() {
  $("#co-total").textContent = money(current.price); // one registration = one participant
  $("#pay-note").textContent = CONFIG.payment[form.elements["method"].value] || "";
}
form.elements["method"].addEventListener("change", updateTotal);

function showError(msg) {
  const el = $("#form-error");
  el.textContent = msg;
  el.hidden = false;
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const d = Object.fromEntries(new FormData(form));
  if (!d.name.trim() || !/^\S+@\S+\.\S+$/.test(d.email)) return showError("Enter your name and a valid email address.");
  if (!/^[0-9+\-\s]{8,}$/.test(d.phone)) return showError("Enter a valid phone number.");
  if (!d.college.trim() || !d.roll.trim() || !d.batch.trim()) return showError("Enter your college name, roll and batch.");
  if (!d.trx.trim()) return showError("Enter the transaction ID from your payment.");

  const qty = Math.min(10, Math.max(1, parseInt(d.qty) || 1));
  const order = {
    type: "order", visitorId,
    ticketId: "NAF27-" + Math.random().toString(36).slice(2, 8).toUpperCase(), // demo only; the server makes the real one
    segmentId: current.id, segment: current.name, date: current.date, time: current.time,
    qty, total: qty * current.price,
    name: d.name.trim(), email: d.email.trim(), phone: d.phone.trim(),
    college: d.college.trim(), roll: d.roll.trim(), batch: d.batch.trim(),
    method: d.method, trx: d.trx.trim()
  };

  const btn = $("#submit-btn");
  const reset = () => { btn.disabled = false; btn.textContent = "Confirm and get ticket"; };
  btn.disabled = true; btn.textContent = "Processing…";
  let emailed = false;
  if (CONFIG.ORDER_ENDPOINT) {
    try {
      // text/plain avoids a CORS preflight with Google Apps Script
      const res = await fetch(CONFIG.ORDER_ENDPOINT, { method: "POST", headers: { "Content-Type": "text/plain" }, body: JSON.stringify(order) });
      const out = await res.json();
      if (!out.ok) { reset(); return showError(out.error || "Your order could not be saved. Try again."); }
      order.ticketId = out.ticketId; order.total = out.total; emailed = out.emailed !== false;
    } catch (err) {
      reset();
      return showError("Could not send your order. Check your connection and try again.");
    }
  }
  reset();
  $("#checkout").close();
  if (CONFIG.ORDER_ENDPOINT) showReceived(order);
  else showTicket(order, emailed);
});

// Real mode: the ticket is emailed after the organisers verify the payment
function showReceived(o) {
  $("#ticket-title").textContent = "Order received";
  $("#ticket-msg").textContent = `We will check your payment and then email your ticket to ${o.email}. Keep your Reg. ID.`;
  $("#print-btn").hidden = true;
  $("#ticket").innerHTML = `
    <h4>${o.segment}</h4>
    <dl>
      <dt>Reg. ID</dt><dd><b>${o.ticketId}</b></dd>
      <dt>Amount</dt><dd>${money(o.total)}</dd>
      <dt>Status</dt><dd>Waiting for payment check</dd>
    </dl>`;
  $("#ticket-dialog").showModal();
}

// Demo mode (no ORDER_ENDPOINT yet): shows a sample ticket on screen
function showTicket(o, emailed) {
  $("#ticket-title").textContent = "Your ticket is ready";
  $("#print-btn").hidden = false;
  $("#ticket-msg").textContent = "Demo mode: email sending is not connected yet.";
  $("#ticket").innerHTML = `
    <h4>9th National Adventure Festival 2027</h4>
    <dl>
      <dt>Segment</dt><dd>${o.segment}</dd>
      <dt>Date</dt><dd>${o.date}, ${o.time}</dd>
      <dt>Venue</dt><dd>Notre Dame College, Dhaka</dd>
      <dt>Name</dt><dd></dd>
      <dt>Tickets</dt><dd>${o.qty}</dd>
    </dl>
    <div class="qr" id="qr"></div>
    <div class="code">${o.ticketId}</div>`;
  $("#ticket dl dd:nth-of-type(4)").textContent = o.name; // set as text to keep it safe
  if (window.QRCode) new QRCode($("#qr"), { text: o.ticketId, width: 150, height: 150 });
  $("#ticket-dialog").showModal();
}

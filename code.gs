/**
 * NAF 2027 backend (Google Apps Script)
 * Paste this whole file in: Google Sheet > Extensions > Apps Script.
 * It saves orders, counts clicks, checks the amount, and emails the ticket
 * ONLY after you set an order's Status to "Verified" in the Orders sheet.
 *
 * SEGMENTS below must match script.js (same ids, names, prices, seats).
 * If you change a price, change it in BOTH places.
 * "prefix" is the letter in the Reg. ID (S -> S001, S002...). Use a different letter per segment.
 */
const SITE_URL = ""; // your website address with a trailing slash, e.g. "https://username.github.io/naf-website/" (used for the logo in the email)
const SEGMENTS = {
  trek:         { name: "Trek Challenge",     prefix: "T", price: 500,  seats: 100 },
  orienteering: { name: "Orienteering",       prefix: "O", price: 300,  seats: 80 },
  rope:         { name: "Rope & Rappelling",  prefix: "R", price: 400,  seats: 60 },
  pass:         { name: "Full Festival Pass", prefix: "P", price: 1000, seats: 300 }
};
const EVENT = { title: "9th National Adventure Festival 2027", venue: "Notre Dame College, Dhaka", dates: "26–27 March 2027" };
const MAX_PER_ORDER = 10;

// Column order of the Orders sheet
const HEAD_ORDERS = ["Time", "Reg ID", "Segment", "Qty", "Amount", "Name", "Email", "Phone", "College", "Roll", "Batch",
  "Payment method", "Transaction ID", "Visitor ID", "Status", "Note", "Event date", "Event time", "Ticket sent"];
const HEAD_CLICKS = ["Time", "Visitor ID", "Segment", "Event"];

/** Run this ONCE from the editor to create the sheets. */
function setup() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const get = (n, head) => {
    let sh = ss.getSheetByName(n) || ss.insertSheet(n);
    if (head) { sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight("bold"); sh.setFrozenRows(1); }
    return sh;
  };
  const orders = get("Orders", HEAD_ORDERS);
  get("Clicks", HEAD_CLICKS);
  const sum = get("Summary", ["Segment", "Buy-button clicks", "Unique visitors", "Orders", "Tickets sold", "Revenue", "Verified revenue"]);
  const per = get("Who clicked", null);

  // Status dropdown
  orders.getRange("O2:O2000").setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(["Pending", "Verified", "Rejected"], true).build());

  // Summary formulas
  const names = Object.values(SEGMENTS).map((s) => s.name);
  names.forEach((n, i) => {
    const r = i + 2;
    sum.getRange(r, 1).setValue(n);
    sum.getRange(r, 2, 1, 6).setFormulas([[
      `=COUNTIF(Clicks!C:C,A${r})`,
      `=IFERROR(COUNTA(UNIQUE(FILTER(Clicks!B2:B,Clicks!C2:C=A${r}))),0)`,
      `=COUNTIFS(Orders!C:C,A${r},Orders!O:O,"<>Rejected")`,
      `=SUMIFS(Orders!D:D,Orders!C:C,A${r},Orders!O:O,"<>Rejected")`,
      `=SUMIFS(Orders!E:E,Orders!C:C,A${r},Orders!O:O,"<>Rejected")`,
      `=SUMIFS(Orders!E:E,Orders!C:C,A${r},Orders!O:O,"Verified")`
    ]]);
  });
  const t = names.length + 2;
  sum.getRange(t, 1).setValue("Total").setFontWeight("bold");
  ["B", "D", "E", "F", "G"].forEach((col) => sum.getRange(`${col}${t}`).setFormula(`=SUM(${col}2:${col}${t - 1})`).setFontWeight("bold"));
  sum.autoResizeColumns(1, 7);

  // Clicks per person per segment
  per.getRange("A1").setFormula(
    `=QUERY(Clicks!A:D,"select B, C, count(B) where B is not null group by B, C order by count(B) desc label B 'Visitor ID', C 'Segment', count(B) 'Clicks'",1)`);
  per.getRange("D1").setValue("Name (if they bought)").setFontWeight("bold");
  per.getRange("D2").setFormula(
    `=ARRAYFORMULA(IF(A2:A="","",IFERROR(VLOOKUP(A2:A,{Orders!N:N,Orders!F:F},2,FALSE),"not bought yet")))`);
  per.getRange("A1:C1").setFontWeight("bold");
}

function doPost(e) {
  try {
    const d = JSON.parse(e.postData.contents);
    if (d.type === "click") return logClick(d);
    if (d.type === "order") return saveOrder(d);
    return out({ ok: false, error: "Unknown request." });
  } catch (err) {
    return out({ ok: false, error: "Server error. Try again." });
  }
}

function doGet() { return out({ ok: true, status: "NAF backend is running" }); }

function out(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
function sheet(n) { return SpreadsheetApp.getActiveSpreadsheet().getSheetByName(n); }
function clean(v, max) { return String(v == null ? "" : v).trim().slice(0, max || 120); }

function logClick(d) {
  const seg = SEGMENTS[d.segmentId];
  if (!seg) return out({ ok: false });
  sheet("Clicks").appendRow([new Date(), clean(d.visitorId, 30), seg.name, clean(d.event, 20) || "buy_click"]);
  return out({ ok: true });
}

function saveOrder(d) {
  const seg = SEGMENTS[d.segmentId];
  if (!seg) return out({ ok: false, error: "Unknown segment." });
  const qty = Math.min(MAX_PER_ORDER, Math.max(1, parseInt(d.qty) || 1));
  const o = {
    name: clean(d.name), email: clean(d.email), phone: clean(d.phone, 30), college: clean(d.college),
    roll: clean(d.roll, 30), batch: clean(d.batch, 30), method: clean(d.method, 20), trx: clean(d.trx, 60)
  };
  if (!o.name || !/^\S+@\S+\.\S+$/.test(o.email) || !o.trx || !o.college || !o.roll || !o.batch)
    return out({ ok: false, error: "Some details are missing. Check the form." });

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sh = sheet("Orders");
    const last = sh.getLastRow();
    const rows = last > 1 ? sh.getRange(2, 1, last - 1, 15).getValues() : [];
    let sold = 0;
    let serial = 0; // highest number already used in this segment
    for (const r of rows) {
      const m = String(r[1]).match(/^([A-Z]+)(\d+)$/);
      if (m && m[1] === seg.prefix) serial = Math.max(serial, parseInt(m[2], 10));
      if (String(r[12]).toLowerCase() === o.trx.toLowerCase())
        return out({ ok: false, error: "This transaction ID was already used. Check the ID or contact the organisers." });
      if (r[2] === seg.name && r[14] !== "Rejected") sold += Number(r[3]) || 0;
    }
    if (sold + qty > seg.seats) {
      const left = Math.max(0, seg.seats - sold);
      return out({ ok: false, error: left ? `Only ${left} ticket(s) left for this segment.` : "This segment is sold out." });
    }
    // Reg ID: segment letter + serial for THAT segment (S001, S002, ... T001, T002, ...)
    const ticketId = seg.prefix + String(serial + 1).padStart(3, "0");

    const total = qty * seg.price; // amount is always calculated here, never trusted from the browser
    sh.appendRow([new Date(), ticketId, seg.name, qty, total, o.name, o.email, o.phone, o.college, o.roll, o.batch,
      o.method, o.trx, clean(d.visitorId, 30), "Pending", "", clean(d.date, 40), clean(d.time, 30), ""]);
    // No email yet. The ticket is sent when you set Status to "Verified" (see onStatusEdit).
    return out({ ok: true, ticketId: ticketId, total: total });
  } finally {
    lock.releaseLock();
  }
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function sendTicket(regId, segName, o) {
  const up = (s) => esc(String(s).toUpperCase());
  const logo = SITE_URL ? `<img src="${SITE_URL}assets/naf-logo.png" width="90" alt="NAF" style="display:block">` : "";
  const row = (label, value) => `
    <tr>
      <td width="38%" style="background:#8a0420;color:#ffffff;font:bold 18px Arial,sans-serif;padding:16px 14px;border-bottom:8px solid #3a0420">${label}</td>
      <td style="background:#f0a0a8;color:#1a0008;font:20px Arial,sans-serif;padding:16px;border-bottom:8px solid #3a0420">${value}</td>
    </tr>`;
  const html = `
  <div style="background:#3a0420;padding:28px 16px;font-family:Arial,sans-serif">
    <table align="center" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px">
      <tr><td align="center" style="padding-bottom:26px">
        <table cellpadding="0" cellspacing="0"><tr>
          <td style="padding-right:16px">${logo}</td>
          <td style="color:#ffffff;font:bold 20px/1.3 Arial,sans-serif;letter-spacing:2px">9TH NATIONAL<br>ADVENTURE<br>FESTIVAL <span style="color:#ff2d55">2027</span></td>
        </tr></table>
      </td></tr>
      <tr><td>
        <table width="100%" cellpadding="0" cellspacing="0">
          ${row("NAME", up(o.name))}${row("INSTITUTION", up(o.college))}${row("EVENT", up(segName))}${row("REG. ID", esc(regId))}
        </table>
      </td></tr>
      <tr><td align="center" style="color:#ffffff;font:bold 22px Arial,sans-serif;padding-top:24px">WELCOME TO 9TH NAF</td></tr>
      <tr><td align="center" style="color:#d9b9c6;font:13px Arial,sans-serif;padding-top:8px">${esc(EVENT.dates)} · ${esc(EVENT.venue)}</td></tr>
    </table>
  </div>`;
  MailApp.sendEmail({
    to: o.email,
    subject: "Your NAF 2027 ticket: " + segName + " (" + regId + ")",
    htmlBody: html,
    name: "NAF 2027"
  });
}

/** Run this ONCE (after setup) so tickets are emailed when you mark an order Verified. */
function installTrigger() {
  ScriptApp.getProjectTriggers().forEach((t) => {
    if (t.getHandlerFunction() === "onStatusEdit") ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger("onStatusEdit").forSpreadsheet(SpreadsheetApp.getActiveSpreadsheet()).onEdit().create();
}

/** Runs on every edit. When Status (column O) becomes "Verified", email the ticket once. */
function onStatusEdit(e) {
  const sh = e.range.getSheet();
  if (sh.getName() !== "Orders" || e.range.getColumn() > 15 || e.range.getLastColumn() < 15) return;
  const first = Math.max(2, e.range.getRow());
  const lastRow = e.range.getLastRow();
  for (let row = first; row <= lastRow; row++) {
    const r = sh.getRange(row, 1, 1, 19).getValues()[0];
    if (r[14] !== "Verified" || r[18]) continue; // not verified, or ticket already sent
    const o = { name: r[5], email: r[6], college: r[8] };
    try {
      sendTicket(r[1], r[2], o);
      sh.getRange(row, 19).setValue(new Date());
      sh.getRange(row, 16).setValue("");
    } catch (err) {
      sh.getRange(row, 16).setValue("Email failed: " + err.message);
    }
  }
}

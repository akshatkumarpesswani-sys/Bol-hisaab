// BolHisaab: voice-first kirana ledger. Runs fully in the browser, no API keys.
const $ = (id) => document.getElementById(id);
const DEFAULT = {
  rates: { chawal: 65, cheeni: 45, atta: 40, dal: 120, tel: 150 },
  stock: { chawal: 100, cheeni: 50, atta: 80, dal: 40, tel: 30 },
  balances: { ramesh: 0, sita: 120, gupta: 0 },
  entries: [],
};
let db = load();
let pending = null; // entry waiting for haan / nahi
let asking = null;  // { e, field } waiting for a missing value

function load() {
  try { return JSON.parse(localStorage.getItem("bolhisaab")) || structuredClone(DEFAULT); }
  catch (err) { return structuredClone(DEFAULT); }
}
function save() { try { localStorage.setItem("bolhisaab", JSON.stringify(db)); } catch (err) {} }
const cap = (w) => (w ? w[0].toUpperCase() + w.slice(1) : "");

// Devanagari output from Hindi speech recognition is mapped to Hinglish words.
const DEV = {
  "चावल": "chawal", "चीनी": "cheeni", "आटा": "atta", "दाल": "dal", "तेल": "tel",
  "किलो": "kilo", "लीटर": "litre", "दिया": "diya", "दिए": "diye", "दिये": "diye",
  "मिले": "mile", "मिला": "mila", "मिली": "mili", "उधार": "udhaar", "बाकी": "baaki",
  "कितना": "kitna", "आया": "aaya", "रेट": "rate", "अब": "ab", "को": "ko", "ने": "ne",
  "हिसाब": "hisaab", "आज": "aaj", "का": "ka", "रुपये": "rupaye", "रुपए": "rupaye",
  "रमेश": "ramesh", "सीता": "sita", "गुप्ता": "gupta", "हाँ": "haan", "हां": "haan",
  "नहीं": "nahi", "सही": "sahi", "ठीक": "theek", "है": "hai", "सामान": "saman",
  "आधा": "0.5", "हटाओ": "hatao", "पूरे": "poore",
};
const WORDS = { ek: 1, do: 2, teen: 3, char: 4, paanch: 5, chhe: 6, saat: 7, aath: 8, nau: 9, das: 10, bees: 20, pachas: 50, sau: 100 };
const ALIAS = { rice: "chawal", chaaval: "chawal", sugar: "cheeni", oil: "tel", flour: "atta", daal: "dal", udhar: "udhaar" };

function normalize(text) {
  let s = text.toLowerCase().replace(/[₹,।.?!]/g, " ");
  s = s.split(/\s+/).map((w) => DEV[w] || ALIAS[w] || w).join(" ");
  s = s.replace(/\b(aadha|adha)\b/g, "0.5").replace(/\bdedh\b/g, "1.5");
  s = s.replace(/\b(\w+) sau\b/g, (m, w) => (WORDS[w] || Number(w) || 1) * 100);
  s = s.replace(/\b(ek|do|teen|char|paanch|chhe|saat|aath|nau|das|bees|pachas|sau)\b/g, (w) => WORDS[w]);
  return s.trim();
}
function findKey(s, table) {
  for (const w of s.split(" ")) if (w in table) return w;
  return null;
}

// Turn one spoken sentence into a structured entry.
function parse(raw) {
  const s = normalize(raw);
  const item = findKey(s, db.rates);
  let customer = findKey(s, db.balances);
  if (!customer) {
    const m = s.match(/^([a-z]+) (ko|ne|ka)\b/);
    if (m && m[1] !== item && m[1] !== "aaj") customer = m[1];
  }
  const e = { raw, customer, item, nums: (s.match(/\d+(\.\d+)?/g) || []).map(Number) };
  const q = s.match(/(\d+(\.\d+)?) ?(kilo|kg|litre|l|packet)\b/);
  e.qty = q ? Number(q[1]) : null;
  const got = s.match(/(\d+) ?(rupaye|rs)? ?(mile|mila|mili|diye|received)/);
  e.received = got ? Number(got[1]) : null;
  const said = s.match(/(\d+) ?(rupaye|rs)? ?(ka|ke)\b/);
  e.billSaid = said ? Number(said[1]) : null;
  if (/kitna.*baaki|baaki.*kitna|baaki hai/.test(s)) e.type = "query";
  else if (/hisaab/.test(s)) e.type = "today";
  else if (item && /\b(ab|rate)\b/.test(s) && !/diya/.test(s)) e.type = "rate";
  else if (/aaya|mangaya/.test(s)) e.type = "stock";
  else if (customer && /diye|jama/.test(s) && !item && !/udhaar/.test(s)) e.type = "payment";
  else if (customer && /udhaar/.test(s)) e.type = "udhaar";
  else if (customer && /diya|becha|liya/.test(s)) e.type = "sale";
  else e.type = "unknown";
  return e;
}

// Decide what to ask, confirm or answer.
function route(e) {
  if (e.type === "unknown") return reply("Samajh nahi aaya. Jaise boliye: Ramesh ko 1 kilo chawal diya, 40 mile.");
  if (e.type === "query") {
    if (!e.customer || !(e.customer in db.balances)) return reply("Kiska hisaab? Naam boliye.");
    return reply(`${cap(e.customer)} ka baaki ₹${db.balances[e.customer]}.`);
  }
  if (e.type === "today") {
    return reply(`Aaj ₹${todayReceived()} mile aur total udhaar ₹${totalUdhaar()} hai.`);
  }
  if (e.type === "rate") {
    e.rate = e.rate || e.nums[0];
    if (!e.rate) return ask(e, "rate", "Naya rate kya hai?");
    return confirm(e, `${cap(e.item)} ka rate ₹${e.rate} kilo kar dun?`);
  }
  if (e.type === "stock") {
    if (!e.item) return ask(e, "item", "Kaunsa item aaya?");
    if (e.qty == null) return ask(e, "qty", "Kitna kilo aaya?");
    return confirm(e, `${cap(e.item)} ${e.qty} kilo stock mein jodun? Kharcha ₹${e.billSaid || 0}.`);
  }
  if (e.type === "payment") {
    e.amount = e.amount ?? e.received ?? e.nums[0];
    if (e.amount == null) return ask(e, "amount", "Kitne rupaye mile?");
    const left = Math.max(0, (db.balances[e.customer] || 0) - e.amount);
    return confirm(e, `${cap(e.customer)} ne ₹${e.amount} diye, ab baaki ₹${left}.`);
  }
  // sale or udhaar
  if (!e.item && e.billSaid == null) return ask(e, "item", "Kaunsa item?");
  if (e.item && e.qty == null && e.billSaid == null) return ask(e, "qty", "Kitna kilo?");
  const rate = e.item ? db.rates[e.item] : 0;
  e.bill = e.billSaid ?? rate * e.qty;
  if (e.billSaid != null && e.item && e.qty && e.billSaid !== rate * e.qty) e.newRate = Math.round(e.billSaid / e.qty);
  if (e.type === "udhaar" && e.received == null) e.received = 0;
  if (e.received == null) return ask(e, "received", "Kitne rupaye mile?");
  if (e.received === "full") e.received = e.bill;
  e.due = Math.max(0, e.bill - e.received);
  const what = e.item ? `${cap(e.item)} ${e.qty} kilo, ` : "";
  const note = e.newRate ? ` Rate ₹${e.newRate} kilo kar dun?` : "";
  return confirm(e, `${what}₹${e.bill}, mila ₹${e.received}, ${cap(e.customer)} ka baaki ₹${e.due}.${note}`);
}

function ask(e, field, question) { asking = { e, field }; reply(question); }
function fill(text) {
  const { e, field } = asking;
  asking = null;
  const s = normalize(text);
  const n = (s.match(/\d+(\.\d+)?/) || [])[0];
  if (field === "item") e.item = findKey(s, db.rates);
  else if (field === "received" && /poore|pura|full|sab/.test(s)) e.received = "full";
  else if (n != null) e[field] = Number(n);
  route(e);
}
function confirm(e, text) {
  if (e.customer && !(e.customer in db.balances)) text = `Naya customer ${cap(e.customer)}. ` + text;
  pending = e;
  $("cardText").textContent = text + " Sahi hai?";
  $("card").style.display = "block";
  say(text + " Sahi hai?");
  $("status").textContent = "Haan ya nahi boliye.";
}
function answerConfirm(text) {
  const s = normalize(text);
  if (/^(haan|ha|han|theek|sahi|yes|ok|okay)\b/.test(s)) {
    const e = pending; closeCard(); commit(e); return reply("Ho gaya.");
  }
  if (/(nahi|no|galat)/.test(s)) { closeCard(); return reply("Kya galat tha: customer, item ya paise? Dobara boliye."); }
  reply("Haan ya nahi boliye.");
}
function closeCard() { pending = null; $("card").style.display = "none"; }

function commit(e) {
  const c = e.customer;
  if (c && !(c in db.balances)) db.balances[c] = 0;
  if (e.newRate) db.rates[e.item] = e.newRate;
  if (e.type === "rate") { db.rates[e.item] = e.rate; save(); return render(); }
  const row = { date: new Date().toLocaleDateString("en-IN"), type: e.type, customer: c || "", item: e.item || "", qty: e.qty || 0, bill: 0, received: 0, due: 0 };
  if (e.type === "sale" || e.type === "udhaar") {
    Object.assign(row, { bill: e.bill, received: e.received, due: e.due });
    db.balances[c] += e.due;
    if (e.item && e.qty) db.stock[e.item] -= e.qty;
  } else if (e.type === "payment") {
    Object.assign(row, { received: e.amount, due: -e.amount });
    db.balances[c] -= e.amount;
  } else if (e.type === "stock") {
    row.bill = e.billSaid || 0;
    db.stock[e.item] = (db.stock[e.item] || 0) + e.qty;
  }
  db.entries.push(row);
  save(); render();
}
function undo() {
  const r = db.entries.pop();
  if (!r) return reply("Hatane ke liye koi entry nahi hai.");
  if (r.customer) db.balances[r.customer] -= r.due;
  if (r.type === "stock") db.stock[r.item] -= r.qty;
  else if (r.item) db.stock[r.item] += r.qty;
  save(); render();
  reply("Pichhli entry hata di.");
}

function handleText(text) {
  $("transcript").textContent = text;
  if (asking) return fill(text);
  if (pending) return answerConfirm(text);
  if (/hatao|undo/i.test(normalize(text))) return undo();
  if (text.trim().split(/\s+/).length < 2) return reply("Awaaz saaf nahi aayi, dobara boliye.");
  route(parse(text));
}

// Speech in and out (browser built-ins).
function say(text) {
  if (!window.speechSynthesis) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "hi-IN";
  speechSynthesis.speak(u);
}
function reply(text) { $("status").textContent = text; say(text); }
function listen() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) return reply("Is browser mein mic nahi chalta. Neeche type kijiye.");
  const r = new SR();
  r.lang = "hi-IN";
  r.interimResults = true;
  const btn = $("mic");
  btn.classList.add("on");
  r.onresult = (ev) => {
    const res = ev.results[ev.results.length - 1];
    $("transcript").textContent = res[0].transcript;
    if (!res.isFinal) return;
    if (res[0].confidence && res[0].confidence < 0.4) return reply("Awaaz saaf nahi aayi, dobara boliye.");
    handleText(res[0].transcript);
  };
  r.onerror = (ev) => {
    if (ev.error === "not-allowed") reply("Mic ki permission dijiye.");
    else if (ev.error === "no-speech") reply("Awaaz saaf nahi aayi, dobara boliye.");
    else reply("Mic mein dikkat. Neeche type kijiye.");
  };
  r.onend = () => btn.classList.remove("on");
  r.start();
}

// Screen
const todayStr = () => new Date().toLocaleDateString("en-IN");
const todayReceived = () => db.entries.filter((r) => r.date === todayStr()).reduce((a, r) => a + (r.received || 0), 0);
const totalUdhaar = () => Object.values(db.balances).reduce((a, b) => a + Math.max(0, b), 0);
function render() {
  $("tReceived").textContent = "₹" + todayReceived();
  $("tUdhaar").textContent = "₹" + totalUdhaar();
  $("balances").innerHTML = Object.entries(db.balances)
    .map(([n, b]) => `<span class="${b > 0 ? "red" : "green"}">${cap(n)}: ₹${b}</span>`).join(" &nbsp; ");
  $("stock").textContent = Object.entries(db.stock).map(([i, q]) => `${cap(i)} ${q}kg`).join(", ");
  $("rows").innerHTML = db.entries.slice().reverse().map((r) =>
    `<tr><td>${cap(r.customer)}</td><td>${cap(r.item)}</td><td>${r.qty || ""}</td><td>${r.bill || ""}</td><td>${r.received || ""}</td><td>${r.due > 0 ? r.due : ""}</td></tr>`).join("");
}
function downloadCsv() {
  const head = "Date,Customer,Item,Qty,Bill,Received,Baaki,Type\n";
  const body = db.entries.map((r) => [r.date, r.customer, r.item, r.qty, r.bill, r.received, r.due, r.type].join(",")).join("\n");
  const blob = new Blob(["\ufeff" + head + body], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "bolhisaab.csv";
  a.click();
}

$("mic").onclick = listen;
$("yes").onclick = () => answerConfirm("haan");
$("no").onclick = () => answerConfirm("nahi");
$("csv").onclick = downloadCsv;
$("textForm").onsubmit = (ev) => { ev.preventDefault(); const v = $("textIn").value; $("textIn").value = ""; if (v.trim()) handleText(v); };
render();

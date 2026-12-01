// BolHisaab: voice-first kirana ledger. Runs fully in the browser, no API keys.
const $ = (id) => document.getElementById(id);
const DEFAULT = {
  rates: { chawal: 65, cheeni: 45, atta: 40, dal: 120, tel: 150 },
  stock: { chawal: 100, cheeni: 50, atta: 80, dal: 40, tel: 30 },
  balances: {},
  entries: [],
};
let db = load();
let pending = null; // entry waiting for haan / nahi
let asking = null;  // { e, field } waiting for a missing value

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem("bolhisaab"));
    return saved ? Object.assign(structuredClone(DEFAULT), saved) : structuredClone(DEFAULT);
  } catch (err) {
    return structuredClone(DEFAULT);
  }
}
function save() { try { localStorage.setItem("bolhisaab", JSON.stringify(db)); } catch (err) {} }
const cap = (w) => (w ? w[0].toUpperCase() + w.slice(1) : "");
const pick = (list) => list[Math.floor(Math.random() * list.length)];
function example() {
  const names = Object.keys(db.balances);
  const c = names.length ? pick(names) : pick(["Ramesh", "Sita", "Gupta"]);
  const i = pick(Object.keys(db.rates));
  return `${cap(c)} ko ${pick([1, 2, 5])} kilo ${i} diya, ${pick([20, 30, 40, 50])} mile.`;
}

// Devanagari output from Hindi speech recognition is mapped to Hinglish words.
const DEV = {
  "चावल": "chawal", "चीनी": "cheeni", "आटा": "atta", "दाल": "dal", "तेल": "tel",
  "किलो": "kilo", "लीटर": "litre", "दिया": "diya", "दिए": "diye", "दिये": "diye",
  "मिले": "mile", "मिला": "mila", "मिली": "mili", "उधार": "udhaar", "बाकी": "baaki",
  "कितना": "kitna", "आया": "aaya", "रेट": "rate", "अब": "ab", "को": "ko", "ने": "ne",
  "हिसाब": "hisaab", "आज": "aaj", "का": "ka", "रुपये": "rupaye", "रुपए": "rupaye",
  "रमेश": "ramesh", "सीता": "sita", "गुप्ता": "gupta", "हाँ": "haan", "हां": "haan",
  "नहीं": "nahi", "सही": "sahi", "ठीक": "theek", "है": "hai", "सामान": "saman",
  "आधा": "0.5", "हटाओ": "hatao", "पूरे": "poore", "दी": "di", "बेचा": "becha", "बेची": "bechi", "लिया": "liya", "ली": "li",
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
  let item = findKey(s, db.rates);
  if (!item) { // a new item the shop has not used before
    const ni = s.match(/\b(?:kilo|kg|litre|l|packet) ([^\d\s]+) (?:diya|di|becha|bechi|liya|li|aaya|mangaya)\b/) || s.match(/^([^\d\s]+) (?:ab|rate)\b/);
    if (ni) item = ni[1];
  }
  let customer = findKey(s, db.balances);
  if (!customer) {
    const m = s.match(/^(\S+) (ko|ne|ka)\b/);
    if (m && m[1] !== item && m[1] !== "aaj" && !/^\d/.test(m[1])) customer = m[1];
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
  else if (item && /\b(ab|rate)\b/.test(s) && !/\b(diya|di)\b/.test(s)) e.type = "rate";
  else if (/aaya|mangaya/.test(s)) e.type = "stock";
  else if (customer && /diye|jama/.test(s) && !item && !/udhaar/.test(s)) e.type = "payment";
  else if (customer && /udhaar/.test(s)) e.type = "udhaar";
  else if (customer && /\b(diya|di|becha|bechi|liya|li)\b/.test(s)) e.type = "sale";
  else e.type = "unknown";
  return e;
}

// Decide what to ask, confirm or answer.
function route(e) {
  if (e.type === "unknown") return reply("Samajh nahi aaya. Jaise boliye: " + example());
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
  let rate = e.item ? db.rates[e.item] : 0;
  if (e.item && rate == null) { // new item: learn its rate
    if (e.billSaid != null && e.qty) rate = Math.round(e.billSaid / e.qty);
    else if (e.rate) rate = e.rate;
    else return ask(e, "rate", `${cap(e.item)} naya item hai. Iska rate kya hai?`);
    e.newRate = rate;
    e.isNewItem = true;
  }
  e.bill = e.billSaid ?? rate * e.qty;
  if (!e.isNewItem && e.billSaid != null && e.item && e.qty && e.billSaid !== rate * e.qty) e.newRate = Math.round(e.billSaid / e.qty);
  if (e.type === "udhaar" && e.received == null) e.received = 0;
  if (e.received == null) return ask(e, "received", "Kitne rupaye mile?");
  if (e.received === "full") e.received = e.bill;
  e.due = Math.max(0, e.bill - e.received);
  const what = e.item ? `${cap(e.item)} ${e.qty} kilo, ` : "";
  const note = e.isNewItem ? ` Naya item ${cap(e.item)}, rate ₹${e.newRate} kilo.` : e.newRate ? ` Rate ₹${e.newRate} kilo kar dun?` : "";
  return confirm(e, `${what}₹${e.bill}, mila ₹${e.received}, ${cap(e.customer)} ka baaki ₹${e.due}.${note}`);
}

function ask(e, field, question) { asking = { e, field }; reply(question); }
function fill(text) {
  const { e, field } = asking;
  asking = null;
  const s = normalize(text);
  const n = (s.match(/\d+(\.\d+)?/) || [])[0];
  if (field === "item") e.item = findKey(s, db.rates) || s.split(" ")[0] || null;
  else if (field === "received" && /poore|pura|full|sab/.test(s)) e.received = "full";
  else if (n != null) e[field] = Number(n);
  route(e);
}
function confirm(e, text) {
  if (e.customer && !(e.customer in db.balances)) text = `Naya customer ${cap(e.customer)}. ` + text;
  const prev = previewRow(e);
  const dup = ["sale", "udhaar", "payment", "stock"].includes(e.type) &&
    db.entries.some((o) => keyOf(o) === keyOf(prev) && Date.now() - o.id < 10 * 60 * 1000);
  if (dup) text = "Ye entry abhi hi ki thi, dobara? " + text;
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
function closeCard() { pending = null; $("card").style.display = "none"; if (listening && rec) rec.stop(); }

const keyOf = (r) => [r.type, r.customer, r.item, r.qty, r.bill, r.received, r.due].join("|");
function previewRow(e) {
  const r = { type: e.type, customer: e.customer || "", item: e.item || "", qty: e.qty || 0, bill: 0, received: 0, due: 0 };
  if (e.type === "sale" || e.type === "udhaar") Object.assign(r, { bill: e.bill, received: e.received, due: e.due });
  else if (e.type === "payment") Object.assign(r, { received: e.amount, due: -e.amount });
  else if (e.type === "stock") r.bill = e.billSaid || 0;
  return r;
}
// An entry counts as a repeat if the same one was saved within 10 minutes.
function isRepeat(r, i) {
  return db.entries.some((o, j) => j !== i && keyOf(o) === keyOf(r) && Math.abs(o.id - r.id) < 10 * 60 * 1000);
}

function commit(e) {
  const c = e.customer;
  if (c && !(c in db.balances)) db.balances[c] = 0;
  if (e.newRate) db.rates[e.item] = e.newRate;
  if (e.type === "rate") { db.rates[e.item] = e.rate; if (!(e.item in db.stock)) db.stock[e.item] = 0; save(); return render(); }
  const now = new Date();
  const row = Object.assign({
    id: now.getTime(),
    date: now.toLocaleDateString("en-IN"),
    time: now.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }),
  }, previewRow(e));
  if (e.type === "sale" || e.type === "udhaar") {
    db.balances[c] += e.due;
    if (e.item && e.qty) db.stock[e.item] = e.isNewItem ? 0 : (db.stock[e.item] || 0) - e.qty;
  } else if (e.type === "payment") {
    db.balances[c] -= e.amount;
  } else if (e.type === "stock") {
    db.stock[e.item] = (db.stock[e.item] || 0) + e.qty;
  }
  db.entries.push(row);
  save(); render();
}
// Delete one entry and reverse its effect on balances and stock.
function removeAt(i) {
  const r = db.entries.splice(i, 1)[0];
  if (!r) return;
  if (r.customer) db.balances[r.customer] -= r.due;
  if (r.type === "stock") db.stock[r.item] = (db.stock[r.item] || 0) - r.qty;
  else if (r.item) db.stock[r.item] = (db.stock[r.item] || 0) + r.qty;
  save(); render();
  $("status").textContent = "Entry hata di.";
}
function undo() {
  if (!db.entries.length) return reply("Hatane ke liye koi entry nahi hai.");
  removeAt(db.entries.length - 1);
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

// Speech in and out (browser built-ins). One recognizer is reused, so Chrome asks for the mic only once.
let rec = null, listening = false, retries = 0;
const needsAnswer = () => Boolean(pending || asking);
function say(text) {
  const next = () => { if (needsAnswer()) startRec(); }; // keep listening for the owner's answer
  if (!window.speechSynthesis) return next();
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "hi-IN";
  u.onend = next;
  u.onerror = next;
  speechSynthesis.speak(u);
}
function reply(text) { $("status").textContent = text; say(text); }
function getRec() {
  if (rec) return rec;
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) return null;
  rec = new SR();
  rec.lang = "hi-IN";
  rec.interimResults = true;
  rec.onresult = (ev) => {
    const res = ev.results[ev.results.length - 1];
    $("transcript").textContent = res[0].transcript;
    if (!res.isFinal) return;
    retries = 0;
    if (res[0].confidence && res[0].confidence < 0.4) return reply("Awaaz saaf nahi aayi, dobara boliye.");
    handleText(res[0].transcript);
  };
  rec.onerror = (ev) => {
    if (ev.error === "not-allowed") $("status").textContent = "Mic ki permission dijiye (Chrome mein lock icon dabake Allow kijiye).";
    else if (ev.error === "no-speech") {
      retries += 1;
      if (retries <= 1) reply("Awaaz saaf nahi aayi, dobara boliye.");
      else $("status").textContent = "Mic dabake boliye.";
    } else $("status").textContent = "Mic mein dikkat. Neeche type kijiye.";
  };
  rec.onend = () => { listening = false; $("mic").classList.remove("on"); };
  return rec;
}
function startRec() {
  const r = getRec();
  if (!r) { $("status").textContent = "Is browser mein mic nahi chalta. Neeche type kijiye."; return; }
  if (listening) return;
  try { r.start(); listening = true; $("mic").classList.add("on"); } catch (err) {}
}
function listen() {
  if (listening && rec) { rec.stop(); return; }
  retries = 0;
  if (window.speechSynthesis) speechSynthesis.cancel();
  startRec();
}

// Screen
const todayStr = () => new Date().toLocaleDateString("en-IN");
const todayReceived = () => db.entries.filter((r) => r.date === todayStr()).reduce((a, r) => a + (r.received || 0), 0);
const totalUdhaar = () => Object.values(db.balances).reduce((a, b) => a + Math.max(0, b), 0);
function render() {
  $("tReceived").textContent = "₹" + todayReceived();
  $("tUdhaar").textContent = "₹" + totalUdhaar();
  const balEntries = Object.entries(db.balances);
  $("balances").innerHTML = balEntries.length
    ? balEntries.map(([n, b]) => `<span class="${b > 0 ? "red" : "green"}">${cap(n)}: ₹${b}</span>`).join(" &nbsp; ")
    : "Abhi koi baaki nahi";
  $("stock").textContent = Object.entries(db.stock).map(([i, q]) => `${cap(i)} ${q}kg`).join(", ");
  $("rows").innerHTML = db.entries.map((r, i) => ({ r, i })).reverse().map(({ r, i }) =>
    `<tr><td>${r.date}<br>${r.time || ""}${isRepeat(r, i) ? '<br><span class="rep">Repeat?</span>' : ""}</td><td>${cap(r.customer)}</td><td>${cap(r.item)}</td><td>${r.qty || ""}</td><td>${r.bill || ""}</td><td>${r.received || ""}</td><td>${r.due > 0 ? r.due : ""}</td><td><button class="del" onclick="removeAt(${i})" aria-label="Delete entry">🗑</button></td></tr>`).join("");
}
function downloadCsv() {
  const head = "Date,Time,Customer,Item,Qty,Bill,Received,Baaki,Type\n";
  const body = db.entries.map((r) => [r.date, r.time || "", r.customer, r.item, r.qty, r.bill, r.received, r.due, r.type].join(",")).join("\n");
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
$("status").textContent = "Jaise boliye: " + example();

// =====================================================================
//  Vanguard oGX · Features.gs
//  Needs Code.gs for: SHEET_ID, TABS, ADMINS, MMS, key(), readTeams(), readPerformance()  (EXTRA_MEMBERS is optional).
// =====================================================================

// ===== Settings =====
const TEAM_TABS = ["NUBI", "Sawy", "Sakr", "Marty"];   // tabs that hold the EPs (header row 4: EP Manager, EP ID, EP Name ...)
const HEADER_ROW = 4;
const READ_COLS = 18;                                  // columns A..R are enough (keeps it fast on 1,700-row tabs)
const IR_SHEET = "IR Calls", FU_SHEET = "Follow Ups", PHOTO_FOLDER = "oGX IR Call Photos";
const MAX_PHOTOS = 8;
const DB_SHEET = "Database";                 // master list: "EP ID", "campaign Tag", "Responsible" (the member Performance counts for)
const REASSIGN_ROLES = ["admin", "mm"];      // who may change an EP's assigned member
const DREAM = { enabled: true, campaign: "New Capital Event 29/8", showFrom: "2026-10-16", until: "2026-10-17" };

// true = a follow-up counts for the person who WROTE it (when the writer is not the EP's own member; the sheet already credits the member)
const COUNT_APP_FOLLOWUPS = true;

// Statuses only the admin may set from the app. Empty = everyone can set any status.
const ADMIN_ONLY_STATUSES = [];

// ===== IR Call =====
const IR_TRACKER_TAB = "IRs Tracker";        // MC in column A, LC in column B (header "MC" is found automatically)
const ONE_PER_LC_PER_DAY = true;             // same member + same LC + same day counts once
const USE_MANUAL_IR_TOTALS = false;          // true = ALSO add the old hand-typed IR totals from Performance row 2
const IR_TYPES = ["TL2TL", "VP2VP", "P2P", "M2M", "Mixed"];
// type: choice | text | long | number | url | yesno | mc | lc      (* = required)      col = column title in the "IR Calls" sheet
const IR_QUESTIONS = [
  { id: "type", col: "Type", label: "Type", type: "choice", options: IR_TYPES, required: true },
  { id: "mc", col: "MC", label: "MC (country)", type: "mc", required: true },
  { id: "lc", col: "LC Name", label: "LC name", type: "lc", required: true, hint: "Pick it from the list. If it isn't there, just type it." },

  { section: "Projects" },
  { id: "projects", col: "Projects", label: "What projects do you have?", type: "long", required: true },
  { id: "where", col: "Project location", label: "Where are the projects, and how far from the LC base?", type: "long" },
  { id: "orgType", col: "Organisation type", label: "What is the type of organisation that provides each project?", type: "long" },
  { id: "jobs", col: "Job descriptions", label: "Job description of every project", type: "long", required: true },
  { id: "projPics", col: "Project pictures", label: "Pictures of the projects and the country (Drive link)", type: "url" },

  { section: "Fee & process time" },
  { id: "tnFee", col: "TN fee", label: "How much is the TN fee?", type: "text", hint: "Ask for discounts." },
  { id: "process", col: "Process time", label: "Process time", type: "text", required: true, hint: "Mention that we expect 2 days at most." },

  { section: "Accommodation" },
  { id: "accType", col: "Accommodation type", label: "Accommodation type", type: "text", required: true },
  { id: "perRoom", col: "EPs per room", label: "Number of EPs per room", type: "number", required: true },
  { id: "accPhotos", col: "Accommodation photos", label: "Accommodation photos (Drive link)", type: "url", required: true },
  { id: "testi", col: "Testimonials", label: "Testimonials link", type: "url" },

  { section: "Values, criteria & visa" },
  { id: "values", col: "Values mentioned", label: "Did you mention our values?", type: "yesno", required: true, hint: "Transparency (if an EP is rejected) and fast responses." },
  { id: "criteria", col: "Criteria", label: "Criteria", type: "long", required: true, hint: "EP personal requirements and what the LC requires." },
  { id: "visa", col: "Visa", label: "Visa", type: "text", required: true, hint: "e.g. visa booklet" },
  { id: "state", col: "LC state", label: "LC state", type: "text", required: true, hint: "e.g. no comp & no rezo" }
];
// Used only if the Status / Contact Status columns have no dropdown to read.
const FALLBACK = {
  contact: ["Yes", "No", "No answer", "Busy", "Out of Service", "Not Interested", "Don't Call Me Again"],
  interested: ["Yes", "No"],
  status: ["Parents Approval", "Applied", "Out of process"],
  reason: ["Not Interested", "Bad Lead", "Other Plans"]
};

// =====================================================================
//  Server cache (shared by everyone, compressed + chunked). cached_(name, seconds, fn, group)
//  Group "eps" is bumped automatically after every save / assignment. Hand edits in the sheet show up when the time runs out.
//  To force fresh data: run clearCaches() in the editor.
// =====================================================================
const CV_ = {};
function cver_(g) { if (!(g in CV_)) CV_[g] = PropertiesService.getScriptProperties().getProperty("cv_" + g) || "0"; return CV_[g]; }
function cbump_(g) { const v = String(Date.now()); PropertiesService.getScriptProperties().setProperty("cv_" + g, v); CV_[g] = v; }
function clearCaches() { cbump_("all"); cbump_("eps"); }
function cput_(k, obj, ttl) {
  try {
    const s = Utilities.base64Encode(Utilities.gzip(Utilities.newBlob(JSON.stringify(obj), "text/plain", "x")).getBytes()), CH = 90000, n = Math.ceil(s.length / CH);
    if (n > 60) return;
    const put = {}; for (let i = 0; i < n; i++) put[k + "~" + i] = s.slice(i * CH, (i + 1) * CH);
    put[k] = String(n); CacheService.getScriptCache().putAll(put, ttl);
  } catch (e) { console.error("cput_: " + e); }
}
function cget_(k) {
  try {
    const c = CacheService.getScriptCache(), n = +c.get(k); if (!n) return null;
    const keys = []; for (let i = 0; i < n; i++) keys.push(k + "~" + i);
    const got = c.getAll(keys); let s = "";
    for (const kk of keys) { if (got[kk] == null) return null; s += got[kk]; }
    return JSON.parse(Utilities.ungzip(Utilities.newBlob(Utilities.base64Decode(s), "application/x-gzip")).getDataAsString());
  } catch (e) { return null; }
}
function cached_(name, ttl, fn, group) {
  const k = "c" + cver_(group || "all") + "_" + name, hit = cget_(k);
  if (hit && "d" in hit) return hit.d;
  const d = fn(); cput_(k, { d }, ttl); return d;
}

// ===== Page: glues Extra.html into Index.html (doGet just calls this) =====
function renderPage_() {
  let extra = HtmlService.createHtmlOutputFromFile("Extra").getContent(), shim = "";
  const m = extra.match(/<script id="vg-shim">[\s\S]*?<\/script>/);       // the code-sign-in shim must run BEFORE Index.html's own script
  if (m) { shim = m[0]; extra = extra.replace(m[0], ""); }
  let html = HtmlService.createHtmlOutputFromFile("Index").getContent();
  const bt = html.match(/<body[^>]*>/);
  if (bt && shim) html = html.replace(bt[0], () => bt[0] + shim);
  const i = html.lastIndexOf("</body>");
  html = i < 0 ? html + extra : html.slice(0, i) + extra + html.slice(i);
  return HtmlService.createHtmlOutput(html).setTitle("oGX Leaderboards")
    .addMetaTag("viewport", "width=device-width, initial-scale=1");
}

// ===== Helpers =====
const first_ = s => key(s).split(" ")[0];
const same_ = (a, b) => !!key(a) && (key(a) === key(b) || first_(a) === first_(b));
const fmtD_ = ss => Utilities.formatDate(new Date(), ss.getSpreadsheetTimeZone(), "dd-MMM-yy");
const MON_ = "JanFebMarAprMayJunJulAugSepOctNovDec";
// "15-Oct-26" or "15-Oct-2026" -> Date (or null)
const pdate_ = s => {
  const m = String(s).match(/(\d{1,2})-(\w{3})\w*-(\d{2,4})/); if (!m) return null;
  const mo = MON_.indexOf(m[2]); if (mo < 0) return null;
  const y = +m[3]; return new Date(y < 100 ? 2000 + y : y, mo / 3, +m[1]);
};

function ctx_() {
  const ss = SpreadsheetApp.openById(SHEET_ID);
  const tn = TABS.teams.find(n => ss.getSheetByName(n));
  const T = tn ? readTeams(cached_("teams", 60, () => ss.getSheetByName(tn).getDataRange().getDisplayValues())) : { teamMap: {}, emails: {}, mmNames: new Set() };
  const email = who_();
  const extra = typeof EXTRA_MEMBERS !== "undefined" ? EXTRA_MEMBERS : {};
  let role = null, me = "";
  if (ADMINS[email]) { role = "admin"; me = T.emails[email] || ADMINS[email]; }
  else if (MMS[email]) { role = "mm"; me = T.emails[email] || MMS[email]; }
  else if (extra[email]) { role = "member"; me = extra[email]; }
  else if (T.emails[email]) { role = "member"; me = T.emails[email]; }
  if (!role) throw new Error("Your account is not registered.");
  return { ss, T, email, role, me };
}

function cols_(H) {
  H = H.map(key);
  const f = fn => H.findIndex(fn);
  return {
    mgr: f(h => h === "ep manager"), id: f(h => h === "ep id"), name: f(h => h === "ep name"),
    phone: f(h => /phone|mobile/.test(h)), cs: f(h => h === "contact status"), inter: f(h => h === "interested"),
    cm: f(h => h === "comment"), fuc: f(h => h.includes("flow up") || h.includes("follow up")),
    vp: f(h => h.includes("vp") && h.includes("comment")), st: f(h => h === "status" || h === "ep status"),
    why: f(h => h === "out of process"), su: f(h => h === "su date"), prod: f(h => h === "product")
  };
}

// Who may see and work on an EP, judged by its "EP Manager":
//  admin = everyone's EPs, MM = own EPs + every member of their team (Data tab "Team Leader" column), member = own EPs.
function scope_(x) {
  if (x.role === "admin") return () => true;
  if (x.role === "mm") {
    const nt = s => String(s || "").replace(/\s+/g, "").toLowerCase(), my = nt(x.T.teamMap[key(x.me)]);
    const firsts = new Set([first_(x.me)]);
    if (my) Object.keys(x.T.teamMap).forEach(n => { if (nt(x.T.teamMap[n]) === my) firsts.add(first_(n)); });
    return m => !!key(m) && firsts.has(first_(m));
  }
  return m => same_(m, x.me);
}
// "2026-09-19 00:00" / Date / "19-Sep-26" / "19/09/2026"  ->  "2026-09-19" ("" if unreadable)
function suIso_(v, tz) {
  if (v instanceof Date) return Utilities.formatDate(v, tz, "yyyy-MM-dd");
  const s = String(v || "").trim(); let m;
  const p2 = n => ("0" + n).slice(-2);
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return m[1] + "-" + p2(m[2]) + "-" + p2(m[3]);
  if ((m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/))) return m[3] + "-" + p2(m[2]) + "-" + p2(m[1]);
  const d = pdate_(s); return d ? d.getFullYear() + "-" + p2(d.getMonth() + 1) + "-" + p2(d.getDate()) : "";
}
// EP ID -> campaign name, from the Database tab ("-" and empty mean no campaign)
function campaignMap_(ss) {
  const sh = ss.getSheetByName(DB_SHEET), m = {};
  if (!sh || sh.getLastRow() < 2) return m;
  const H = sh.getRange(1, 1, 1, sh.getLastColumn()).getDisplayValues()[0].map(key);
  const ci = H.indexOf("campaign tag"), ii = H.indexOf("ep id"); if (ci < 0 || ii < 0) return m;
  const n = sh.getLastRow() - 1, ids = sh.getRange(2, ii + 1, n, 1).getDisplayValues(), cs = sh.getRange(2, ci + 1, n, 1).getDisplayValues();
  for (let i = 0; i < n; i++) { const id = String(ids[i][0]).trim(), c = String(cs[i][0]).trim(); if (id && c && c !== "-") m[id] = c; }
  return m;
}
function readEPs_(ss, canSee) {
  const out = [], tz = ss.getSpreadsheetTimeZone(), camp = campaignMap_(ss);
  TEAM_TABS.forEach(tab => {
    const sh = ss.getSheetByName(tab); if (!sh) return;
    const last = sh.getLastRow(); if (last <= HEADER_ROW) return;
    const v = sh.getRange(HEADER_ROW, 1, last - HEADER_ROW + 1, Math.min(READ_COLS, sh.getLastColumn())).getDisplayValues();
    const c = cols_(v[0]); if (c.id < 0) return;
    const sus = c.su >= 0 ? sh.getRange(HEADER_ROW + 1, c.su + 1, last - HEADER_ROW, 1).getValues() : [];
    for (let i = 1; i < v.length; i++) {
      const w = v[i], g = k => (k >= 0 ? String(w[k] || "").trim() : "");
      if (!g(c.id)) continue;
      if (canSee && !canSee(g(c.mgr))) continue;
      out.push({ tab, row: HEADER_ROW + i, id: g(c.id), name: g(c.name), phone: g(c.phone), mgr: g(c.mgr), contact: g(c.cs),
        interested: g(c.inter), product: g(c.prod), comment: g(c.cm), fu: g(c.fuc), vp: g(c.vp), status: g(c.st), why: g(c.why),
        su: c.su >= 0 ? suIso_(sus[i - 1] ? sus[i - 1][0] : "", tz) : "", campaign: camp[g(c.id)] || "" });
    }
  });
  return out;
}
// All team-tab EPs, cached (shared); the caller filters by scope
const teamEPs_ = ss => cached_("eps", 90, () => readEPs_(ss), "eps");

function listOf_(sh, ci) {
  if (!sh || ci < 0) return null;
  const dv = sh.getRange(HEADER_ROW + 1, ci + 1).getDataValidation();
  if (!dv) return null;
  const t = dv.getCriteriaType(), a = dv.getCriteriaValues(), D = SpreadsheetApp.DataValidationCriteria;
  if (t === D.VALUE_IN_LIST) return a[0];
  if (t === D.VALUE_IN_RANGE) return a[0].getValues().flat().map(String).filter(String);
  return null;
}
function opts_(ss, role) {
  const cache = CacheService.getScriptCache(), hit = cache.get("opts_v2");
  let o = hit ? JSON.parse(hit) : null;
  if (!o) {
    const sh = ss.getSheetByName(TEAM_TABS[0]);
    const c = sh ? cols_(sh.getRange(HEADER_ROW, 1, 1, sh.getLastColumn()).getDisplayValues()[0]) : {};
    o = {
      contact: listOf_(sh, c.cs) || FALLBACK.contact, interested: listOf_(sh, c.inter) || FALLBACK.interested,
      status: listOf_(sh, c.st) || FALLBACK.status, reason: listOf_(sh, c.why) || FALLBACK.reason
    };
    cache.put("opts_v2", JSON.stringify(o), 600);
  }
  return Object.assign({}, o, { status: role === "admin" ? o.status : o.status.filter(s => !ADMIN_ONLY_STATUSES.includes(key(s))) });
}

// Locks, finds the EP row again, and checks the EP really belongs to the person saving.
function withEP_(u, fn, opt) {
  const x = ctx_(), lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    if (!TEAM_TABS.includes(u.tab)) throw new Error("Unknown tab");
    if (!(u.row > HEADER_ROW)) throw new Error("Bad row");
    const sh = x.ss.getSheetByName(u.tab), c = cols_(sh.getRange(HEADER_ROW, 1, 1, sh.getLastColumn()).getDisplayValues()[0]);
    const row = sh.getRange(u.row, 1, 1, sh.getLastColumn()).getDisplayValues()[0];
    if (String(row[c.id]).trim() !== String(u.id)) throw new Error("This EP moved in the sheet. Reload the tab and try again.");
    const ep = { row: u.row, id: u.id, name: String(row[c.name]), mgr: String(row[c.mgr]), phone: c.phone >= 0 ? String(row[c.phone]) : "", status: c.st >= 0 ? String(row[c.st]) : "" };
    if (!(opt && opt.anyScope) && !scope_(x)(ep.mgr)) throw new Error("This EP is not assigned to you or your team.");
    const r = fn(sh, c, ep, x); cbump_("eps"); return r;
  } finally { lock.releaseLock(); }
}
const stamp_ = x => fmtD_(x.ss) + " · " + x.me.split(" ")[0] + " → ";
function appendCell_(sh, row, col, text, x) {
  const g = sh.getRange(row, col + 1), old = String(g.getDisplayValue()).trim(), t = stamp_(x) + text;
  const v = old ? old + "\n" + t : t; g.setValue(v); return v;
}

// ===== New Calls =====
const RETRY = ["no answer", "busy", "out of service", "sent whatsapp"];   // called before but still need another call
function getNewCalls() {
  const x = ctx_();
  const eps = readEPsAll_(x.ss, scope_(x)).filter(e => !e.contact || RETRY.includes(key(e.contact)));
  return Object.assign({ eps: eps.slice(0, 4000), total: eps.length, opts: opts_(x.ss, x.role), multi: x.role !== "member", retry: RETRY }, reassignInfo_(x));
}
function writeCall_(sh, c, ep, x, u) {
  const o = opts_(x.ss, x.role), status = u.status || "", why = u.reason || "";
  if (!u.contact && !status) throw new Error("Choose the call result");
  if (u.contact && !o.contact.includes(u.contact)) throw new Error("Choose the call result");
  if (u.interested && !o.interested.includes(u.interested)) throw new Error("Bad 'Interested' value");
  if (status && !o.status.includes(status)) throw new Error("You can't set the status \"" + status + "\" from the app");
  if (key(status) === "out of process" && !why) throw new Error("Choose the reason for Out of process");
  if (why && !o.reason.includes(why)) throw new Error("Bad reason");
  if (u.contact) sh.getRange(ep.row, c.cs + 1).setValue(u.contact);
  if (u.interested && c.inter >= 0) sh.getRange(ep.row, c.inter + 1).setValue(u.interested);
  if (status && c.st >= 0) sh.getRange(ep.row, c.st + 1).setValue(status);
  if (why && c.why >= 0) sh.getRange(ep.row, c.why + 1).setValue(why);
  const t = String(u.comment || "").trim();
  let comment = null;
  if (t && c.cm >= 0) comment = appendCell_(sh, ep.row, c.cm, t, x);
  return { ok: true, comment };
}
function saveNewCall(u) {
  u = ensureEP_(u);
  const r = withEP_(u, (sh, c, ep, x) => writeCall_(sh, c, ep, x, u));
  return Object.assign({ tab: u.tab, row: u.row }, r);
}

// ===== Follow Ups =====
function fuSheet_(ss) {
  let s = ss.getSheetByName(FU_SHEET);
  if (!s) { s = ss.insertSheet(FU_SHEET); s.appendRow(["EP ID", "EP Name", "Member", "Team", "Status", "Phone"]); s.setFrozenRows(1); }
  return s;
}
function getFollowUps() {
  const x = ctx_(), v = cached_("fu", 90, () => fuSheet_(x.ss).getDataRange().getDisplayValues(), "eps"), hist = {}, can = scope_(x);
  v.slice(1).forEach(r => { const h = r.slice(6).filter(String); hist[r[0]] = { n: h.length, last: h[h.length - 1] || "" }; });
  const eps = teamEPs_(x.ss).filter(e => can(e.mgr) && /^yes/i.test(e.interested))
    .map(e => Object.assign({}, e, { n: (hist[e.id] || {}).n || 0, last: (hist[e.id] || {}).last || "" }));
  return Object.assign({ eps, opts: opts_(x.ss, x.role), multi: x.role !== "member" }, reassignInfo_(x));
}
function saveFollowUp(u) {
  u = ensureEP_(u);
  return withEP_(u, (sh, c, ep, x) => {
    const o = opts_(x.ss, x.role), text = String(u.comment || "").trim(), status = u.status || "", why = u.reason || "";
    if (!text && !status) throw new Error("Write a follow-up comment or choose a status");
    if (status && !o.status.includes(status)) throw new Error("You can't set the status \"" + status + "\" from the app");
    if (key(status) === "out of process" && !why) throw new Error("Choose the reason for Out of process");
    if (why && !o.reason.includes(why)) throw new Error("Bad reason");
    const f = fuSheet_(x.ss), v = f.getDataRange().getValues();
    let r = v.findIndex((row, i) => i > 0 && String(row[0]) === String(ep.id));
    if (r < 0) { f.appendRow([ep.id, ep.name, ep.mgr, sh.getName(), status, ep.phone]); r = f.getLastRow() - 1; }
    const row = f.getRange(r + 1, 1, 1, Math.max(f.getLastColumn(), 7)).getValues()[0];
    let col = 6; while (col < row.length && row[col] !== "") col++;
    f.getRange(1, col + 1).setValue("Follow-up " + (col - 5));
    f.getRange(r + 1, col + 1).setNumberFormat("@").setValue(fmtD_(x.ss) + " · " + (status || "update") + " · " + x.me + "\n" + text);
    if (status) f.getRange(r + 1, 5).setValue(status);
    // Write to the team tab so the sheet's own formulas count it (V = Follow up, W/X/Y = Applied/Accepted/APD).
    let wrote = [], fu = null;
    if (text && c.fuc >= 0) { fu = appendCell_(sh, ep.row, c.fuc, text, x); wrote.push("Flow Up Comment"); }
    if (status && c.st >= 0) { sh.getRange(ep.row, c.st + 1).setValue(status); wrote.push("Status"); }
    if (why && c.why >= 0) { sh.getRange(ep.row, c.why + 1).setValue(why); wrote.push("Out of Process"); }
    return { ok: true, status: status || ep.status, wrote, fu, tab: u.tab, row: u.row };
  });
}

// ===== IR Calls =====
const irQs_ = () => IR_QUESTIONS.filter(q => q.id);
const irCol_ = q => q.col || q.label;
function irSheet_(ss) {
  let s = ss.getSheetByName(IR_SHEET);
  const base = ["Timestamp", "Date", "Member", "Team", "Email"], want = base.concat(irQs_().map(irCol_), ["In tracker?", "Photos"]);
  if (!s) { s = ss.insertSheet(IR_SHEET); s.appendRow(want); s.setFrozenRows(1); }
  const H = s.getRange(1, 1, 1, s.getLastColumn()).getValues()[0];
  want.forEach(h => { if (!H.includes(h)) { s.getRange(1, H.length + 1).setValue(h); H.push(h); } });
  return { s, H };
}
// MC -> [LC, ...] from the IRs Tracker tab (MC in A, LC in B; header row is the one whose column A says "MC").
function readTracker_(ss) {
  const sh = ss.getSheetByName(IR_TRACKER_TAB), out = { mcs: [], lcs: {} };
  if (!sh || sh.getLastRow() < 2) return out;
  const v = sh.getRange(1, 1, sh.getLastRow(), 2).getDisplayValues();
  let h = v.findIndex(r => key(r[0]) === "mc"); if (h < 0) h = 3;
  let mc = "";
  for (let i = h + 1; i < v.length; i++) {
    const a = String(v[i][0]).trim(), b = String(v[i][1]).trim();
    if (a && !/^\d+$/.test(a)) mc = a;            // the "11" under the MC header is a counter, not a country
    if (!b || !mc) continue;
    (out.lcs[mc] = out.lcs[mc] || []);
    if (!out.lcs[mc].includes(b)) out.lcs[mc].push(b);
  }
  out.mcs = Object.keys(out.lcs).sort();
  return out;
}
function getIRForm() {
  const x = ctx_(), tr = readTracker_(x.ss);
  let history = [];
  const s = x.ss.getSheetByName(IR_SHEET);
  if (s && s.getLastRow() > 1) {
    const v = s.getDataRange().getDisplayValues(), H = v[0], ix = h => H.indexOf(h);
    const iE = ix("Email"), iD = ix("Date"), iL = ix("LC Name"), iM = ix("MC"), iT = ix("Type"), iP = ix("Photos");
    history = v.slice(1).filter(r => key(r[iE]) === x.email).slice(-10).reverse().map(r => ({
      date: r[iD], lc: iL >= 0 ? r[iL] : "", mc: iM >= 0 ? r[iM] : "", type: iT >= 0 ? r[iT] : "",
      photos: iP >= 0 ? String(r[iP]).split("\n").filter(String).map(u => ({ url: u, id: (u.match(/[-\w]{25,}/) || [""])[0] })) : []
    }));
  }
  return { questions: IR_QUESTIONS, photoRequired: true, maxPhotos: MAX_PHOTOS, tracker: tr, history };
}
function submitIRCall(p) {
  const x = ctx_(), a = p.answers || {}, photos = (p.photos || []).slice(0, MAX_PHOTOS), val = {};
  irQs_().forEach(q => {
    let t = String(a[q.id] == null ? "" : a[q.id]).trim().slice(0, 3000);
    if (q.required && !t) throw new Error("Please answer: " + q.label);
    if (t && q.type === "choice" && !q.options.includes(t)) throw new Error("Choose a valid option for: " + q.label);
    if (t && q.type === "yesno" && !/^(Yes|No)$/.test(t)) throw new Error("Choose Yes or No for: " + q.label);
    if (t && q.type === "url" && !/^https?:\/\/\S+$/i.test(t)) throw new Error("Paste a full link (https://…) for: " + q.label);
    if (t && q.type === "number" && !(parseFloat(t) >= 0)) throw new Error("Enter a number for: " + q.label);
    val[irCol_(q)] = t;
  });
  if (!photos.length) throw new Error("Add the IR call picture (at least one photo)");
  photos.forEach(ph => { if (!/^image\/(jpeg|png|webp)$/.test(ph.mime || "") || String(ph.data || "").length > 4e6) throw new Error("A photo is too large or not an image"); });
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const cache = CacheService.getScriptCache(), tk = "ir_" + x.email + "_" + String(p.token || "");
    if (p.token && cache.get(tk)) return { ok: true, photos: photos.length, duplicate: true };   // double tap / retry
    const { s, H } = irSheet_(x.ss), today = fmtD_(x.ss);
    if (ONE_PER_LC_PER_DAY && s.getLastRow() > 1) {
      const v = s.getDataRange().getDisplayValues(), iE = v[0].indexOf("Email"), iD = v[0].indexOf("Date"), iL = v[0].indexOf("LC Name");
      if (v.slice(1).some(r => key(r[iE]) === x.email && r[iD] === today && key(r[iL]) === key(val["LC Name"])))
        throw new Error("You already submitted an IR call for " + val["LC Name"] + " today.");
    }
    const tr = readTracker_(x.ss), known = (tr.lcs[val["MC"]] || []).some(l => key(l) === key(val["LC Name"]));
    let dir = DriveApp.getFoldersByName(PHOTO_FOLDER); dir = dir.hasNext() ? dir.next() : DriveApp.createFolder(PHOTO_FOLDER);
    const safe = x.me.replace(/[^\w]+/g, "_");
    const links = photos.map((ph, i) => {
      const f = dir.createFile(Utilities.newBlob(Utilities.base64Decode(ph.data), ph.mime, safe + "_" + Date.now() + "_" + (i + 1) + ".jpg"));
      try { f.setSharing(DriveApp.Access.DOMAIN_WITH_LINK, DriveApp.Permission.VIEW); } catch (e) {}
      return f.getUrl();
    });
    Object.assign(val, { "Timestamp": new Date(), "Date": today, "Member": x.me, "Team": x.T.teamMap[key(x.me)] || x.T.teamMap[first_(x.me)] || "",
      "Email": x.email, "In tracker?": known ? "Yes" : "No", "Photos": links.join("\n") });
    s.appendRow(H.map(h => val[h] === undefined ? "" : val[h]));
    s.getRange(s.getLastRow(), H.indexOf("Date") + 1).setNumberFormat("@").setValue(today);   // keep dd-MMM-yy as text so the page can read it
    if (p.token) cache.put(tk, "1", 600);
    return { ok: true, photos: links.length };
  } finally { lock.releaseLock(); }
}

// ===== Competition counts (called from getData; never breaks the leaderboard) =====
function mergeAppCounts_(perf, ss) {
  try {
    const byTime = {}; perf.dates.forEach(d => { const t = pdate_(d); if (t) byTime[+t] = d; });
    const add = (name, date, m) => {
      const t = pdate_(date); if (!t || !name) return;
      const p = perf.people.find(q => same_(q.name, name)); if (!p) return;
      const d = byTime[+t] || (byTime[+t] = date, perf.dates.push(date), date);
      const o = p.byDate[d] = p.byDate[d] || {}; o[m] = (o[m] || 0) + 1;
    };
    const ir = ss.getSheetByName(IR_SHEET);
    if (ir && ir.getLastRow() > 1) {
      const v = ir.getDataRange().getDisplayValues(), d = v[0].indexOf("Date"), m = v[0].indexOf("Member");
      if (d >= 0 && m >= 0) v.slice(1).forEach(r => add(r[m], r[d], "ircall"));
    }
    const fu = ss.getSheetByName(FU_SHEET);
    if (fu && COUNT_APP_FOLLOWUPS && fu.getLastRow() > 1)
      fu.getDataRange().getDisplayValues().slice(1).forEach(r => r.slice(6).forEach(c => {
        const m = String(c).match(/^(\d{1,2}-\w{3}-\d{2,4}) · [^·\n]* · ([^\n]+)\n([\s\S]+)/);   // date · status · writer \n comment
        if (m && m[3].trim() && !same_(m[2], r[2])) add(m[2].trim(), m[1], "followup");          // writer is not the EP's member: credit the writer
      }));
    perf.dates.sort((a, b) => (pdate_(a) || 0) - (pdate_(b) || 0));
  } catch (e) { console.error("mergeAppCounts_: " + e); }
}

// ===== VP comment -> email to the responsible member =====
function installTriggers() {   // run once from the editor
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === "onVpEdit_").forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger("onVpEdit_").forSpreadsheet(SHEET_ID).onEdit().create();
}
function onVpEdit_(e) {
  if (!e || !e.range) return;
  const sh = e.range.getSheet(); if (!TEAM_TABS.includes(sh.getName())) return;
  const c = cols_(sh.getRange(HEADER_ROW, 1, 1, sh.getLastColumn()).getDisplayValues()[0]);
  if (c.vp < 0 || e.range.getColumn() > c.vp + 1 || e.range.getLastColumn() < c.vp + 1) return;
  const n = e.range.getNumRows();
  for (let r = Math.max(e.range.getRow(), HEADER_ROW + 1); r <= e.range.getLastRow() && r < e.range.getRow() + 30; r++) {
    const txt = String(sh.getRange(r, c.vp + 1).getDisplayValue()).trim();
    if (!txt || (n === 1 && String(e.oldValue || "").trim() === txt)) continue;
    const w = sh.getRange(r, 1, 1, sh.getLastColumn()).getDisplayValues()[0], g = i => (i >= 0 ? String(w[i]) : "");
    notifyVp_(g(c.mgr), g(c.name), g(c.id), g(c.phone), txt, sh.getName());
  }
}
function notifyVp_(member, epName, epId, phone, text, tab) {
  const ss = SpreadsheetApp.openById(SHEET_ID), tn = TABS.teams.find(n => ss.getSheetByName(n));
  const extra = typeof EXTRA_MEMBERS !== "undefined" ? EXTRA_MEMBERS : {};
  const emails = Object.assign({}, tn ? readTeams(cached_("teams", 60, () => ss.getSheetByName(tn).getDataRange().getDisplayValues())).emails : {}, extra, MMS, ADMINS);
  const hits = Object.keys(emails).filter(k => same_(emails[k], member));
  const to = hits.find(k => /@aiesec\.net$/.test(k)) || hits[0];   // prefer the AIESEC address
  if (!to) return;
  const q = s => String(s).replace(/[&<>]/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[ch]));
  MailApp.sendEmail({ to, name: "Vanguard · oGX", subject: "VP comment on " + epName + " (" + epId + ")",
    htmlBody: "<p>Hi " + q(member) + ",</p><p>The VP left a comment on one of your EPs:</p><p><b>EP:</b> " + q(epName) + "<br><b>ID:</b> " + q(epId) +
      "<br><b>Phone:</b> " + q(phone) + "<br><b>Tab:</b> " + q(tab) + "</p><p><b>VP comment:</b><br>" + q(text).replace(/\n/g, "<br>") +
      "</p><p><a href='" + ScriptApp.getService().getUrl() + "'>Open the app → Follow Ups</a></p>" });
}

// =====================================================================
//  Reassign: change the member an EP is assigned to
//  Writes "EP Manager" in the team tab AND "Responsible" in the Database tab (Performance counts by Database).
// =====================================================================
const canReassign_ = x => REASSIGN_ROLES.includes(x.role);
// The members each team tab allows = the dropdown already on its "EP Manager" column (cached 5 min).
function assignees_(ss, tab) { return cached_("assg_" + tab, 300, () => assigneesRaw_(ss, tab)); }
function assigneesRaw_(ss, tab) {
  const sh = ss.getSheetByName(tab); if (!sh) return [];
  const c = cols_(sh.getRange(HEADER_ROW, 1, 1, sh.getLastColumn()).getDisplayValues()[0]);
  const l = listOf_(sh, c.mgr);
  if (l && l.length) return [...new Set(l.map(s => String(s).trim()).filter(String))];
  return [...new Set(readEPs_(ss).filter(e => e.tab === tab).map(e => e.mgr).filter(String))];   // fallback: who already has EPs there
}
function reassignInfo_(x) {
  if (!canReassign_(x)) return { canReassign: false, assignees: {}, canVp: x.role === "admin" };
  const a = {}; TEAM_TABS.forEach(t => { a[t] = assignees_(x.ss, t); });
  return { canReassign: true, assignees: a, canVp: x.role === "admin" };
}
function dbSetResponsible_(ss, pairs) {   // pairs: [[epId, member], ...]  -> true if the Database was updated
  const sh = ss.getSheetByName(DB_SHEET); if (!sh || sh.getLastRow() < 2) return false;
  const H = sh.getRange(1, 1, 1, sh.getLastColumn()).getDisplayValues()[0].map(key);
  const ii = H.indexOf("ep id"), ri = H.indexOf("responsible"); if (ii < 0 || ri < 0) return false;
  const ids = sh.getRange(2, ii + 1, sh.getLastRow() - 1, 1).getDisplayValues(), at = {};
  ids.forEach((r, i) => { at[String(r[0]).trim()] = i + 2; });
  let n = 0; pairs.forEach(([id, to]) => { if (at[id]) { sh.getRange(at[id], ri + 1).setValue(to); n++; } });
  return n === pairs.length;
}
function logAssign_(ss, x, rows) {   // rows: [[epId, epName, tab, from, to], ...]
  let s = ss.getSheetByName("Assignment Log");
  if (!s) { s = ss.insertSheet("Assignment Log"); s.appendRow(["Timestamp", "Changed by", "EP ID", "EP Name", "Tab", "From", "To"]); s.setFrozenRows(1); }
  rows.forEach(r => s.appendRow([new Date(), x.me].concat(r)));
}
function reassignOne(u) {
  let mat = false;
  if (!u.tab && u.id) {
    const x0 = ctx_(); if (!canReassign_(x0)) throw new Error("You can't change the assigned member.");
    u = Object.assign({}, u, materialize_(x0, u.id, String(u.to || "").trim())); mat = true;
  }
  return withEP_(u, (sh, c, ep, x) => {
    if (!canReassign_(x)) throw new Error("You can't change the assigned member.");
    if (c.mgr < 0) throw new Error("This tab has no EP Manager column");
    const to = String(u.to || "").trim();
    if (!assignees_(x.ss, u.tab).includes(to)) throw new Error(to + " is not a member of the " + u.tab + " tab");
    if (key(to) === key(ep.mgr) && !mat) return { ok: true, to, unchanged: true, tab: u.tab, row: u.row };
    if (key(to) !== key(ep.mgr)) sh.getRange(ep.row, c.mgr + 1).setValue(to);
    const db = dbSetResponsible_(x.ss, [[ep.id, to]]);
    logAssign_(x.ss, x, [[ep.id, ep.name, u.tab, mat ? "(unassigned)" : ep.mgr, to]]);
    return { ok: true, to, db, tab: u.tab, row: u.row };
  });
}
function reassignMany(p) {
  const x = ctx_(); if (!canReassign_(x)) throw new Error("You can't change the assigned member.");
  const to = String(p.to || "").trim(), items = (p.items || []).slice(0, 300);
  if (!to || !items.length) throw new Error("Choose a member and at least one EP");
  const skipped = [], matPairs = [], matLog = [];
  items.forEach(it => {                                  // Database-only EPs: create their team-tab row first
    if (it.tab || !it.id) return;
    try {
      const nm = (dbIndex_(x.ss)[String(it.id)] || {}).name || "", m = materialize_(x, it.id, to);
      it.tab = m.tab; it.row = m.row; matPairs.push([String(it.id), to]); matLog.push([String(it.id), nm, m.tab, "(unassigned)", to]);
    } catch (e) { it.skip = true; skipped.push({ id: it.id, why: e.message }); }
  });
  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    const done = [], pairs = matPairs.slice(), logRows = matLog.slice(), can = scope_(x), byTab = {};
    items.forEach(it => { if (!it.skip && TEAM_TABS.includes(it.tab) && it.row > HEADER_ROW) (byTab[it.tab] = byTab[it.tab] || []).push(it); });
    Object.keys(byTab).forEach(tab => {
      const sh = x.ss.getSheetByName(tab), H = sh.getRange(HEADER_ROW, 1, 1, sh.getLastColumn()).getDisplayValues()[0], c = cols_(H);
      if (!assignees_(x.ss, tab).includes(to)) { byTab[tab].forEach(it => skipped.push({ id: it.id, why: to + " is not in the " + tab + " tab" })); return; }
      byTab[tab].forEach(it => {
        const w = sh.getRange(it.row, 1, 1, Math.max(c.id, c.mgr, c.name) + 1).getDisplayValues()[0];
        if (String(w[c.id]).trim() !== String(it.id)) return skipped.push({ id: it.id, why: "moved in the sheet" });
        if (!can(String(w[c.mgr]))) return skipped.push({ id: it.id, why: "not in your scope" });
        if (key(w[c.mgr]) !== key(to)) { sh.getRange(it.row, c.mgr + 1).setValue(to); pairs.push([it.id, to]); logRows.push([it.id, w[c.name], tab, w[c.mgr], to]); }
        done.push(it.id);
      });
    });
    const db = pairs.length ? dbSetResponsible_(x.ss, pairs) : true;
    if (logRows.length) logAssign_(x.ss, x, logRows);
    cbump_("eps");
    return { ok: true, to, done, skipped, db };
  } finally { lock.releaseLock(); }
}

// =====================================================================
//  New Calls / Follow Ups read the WHOLE Database
//  EPs that exist only in the Database (not in any team tab yet) are listed too. The first time somebody saves a call / follow-up /
//  assignment on one of them, the app creates its row in the team tab of the member it belongs to (Database "Responsible"/"Assigned to").
// =====================================================================
let DBIDX_ = null, TIDX_ = null;
const FREE_ = {};

// Database: EP ID -> {row, id, name, phone, suIso, product, campaign, member}   (cached)
function dbIndex_(ss) { return DBIDX_ || (DBIDX_ = cached_("dbidx", 90, () => buildDbIndex_(ss), "eps")); }
function buildDbIndex_(ss) {
  const sh = ss.getSheetByName(DB_SHEET), m = {}, tz = ss.getSpreadsheetTimeZone();
  if (!sh || sh.getLastRow() < 2) return m;
  const v = sh.getRange(1, 1, sh.getLastRow(), sh.getLastColumn()).getValues(), H = v[0].map(key), f = fn => H.findIndex(fn);
  const ci = { id: f(h => h === "ep id"), name: f(h => h === "ep name"), phone: f(h => /phone|mobile/.test(h)), su: f(h => /signed up|su date/.test(h)),
    prod: f(h => h === "program" || h === "product"), camp: f(h => h === "campaign tag"), asg: f(h => /^assigned to/.test(h)), resp: f(h => h === "responsible") };
  if (ci.id < 0) return m;
  const g = (r, k) => (k >= 0 ? String(r[k] == null ? "" : r[k]).trim() : "");
  for (let i = 1; i < v.length; i++) {
    const r = v[i], id = g(r, ci.id); if (!id) continue;
    const camp = g(r, ci.camp);
    m[id] = { row: i + 1, id, name: g(r, ci.name), phone: g(r, ci.phone), suIso: ci.su >= 0 ? suIso_(r[ci.su], tz) : "",
      product: g(r, ci.prod), campaign: camp === "-" ? "" : camp, member: g(r, ci.resp) || g(r, ci.asg) };
  }
  return m;
}
// Team tabs: EP ID -> {tab, row}   (only the ID column is read; cached)
function teamIdx_(ss) { return TIDX_ || (TIDX_ = cached_("tidx", 90, () => buildTeamIdx_(ss), "eps")); }
function buildTeamIdx_(ss) {
  const m = {};
  TEAM_TABS.forEach(tab => {
    const sh = ss.getSheetByName(tab); if (!sh) return;
    const last = sh.getLastRow(); if (last <= HEADER_ROW) return;
    const c = cols_(sh.getRange(HEADER_ROW, 1, 1, sh.getLastColumn()).getDisplayValues()[0]); if (c.id < 0) return;
    sh.getRange(HEADER_ROW + 1, c.id + 1, last - HEADER_ROW, 1).getDisplayValues().forEach((r, i) => { const id = String(r[0]).trim(); if (id) m[id] = { tab, row: HEADER_ROW + 1 + i }; });
  });
  return m;
}
// Team-tab EPs (cached) + every Database EP that is not in a team tab yet
function readEPsAll_(ss, canSee) {
  const all = teamEPs_(ss), out = canSee ? all.filter(e => canSee(e.mgr)) : all.slice(), tix = teamIdx_(ss), db = dbIndex_(ss);
  Object.keys(db).forEach(id => {
    if (tix[id]) return;
    const d = db[id]; if (canSee && !canSee(d.member)) return;
    out.push({ tab: "", row: 0, dbOnly: true, id, name: d.name, phone: d.phone, mgr: d.member, contact: "", interested: "", product: d.product,
      comment: "", fu: "", vp: "", status: "", why: "", su: d.suIso, campaign: d.campaign });
  });
  return out;
}
function takeFreeRow_(sh, c) {
  const k = sh.getName();
  if (!FREE_[k]) {
    const n = sh.getMaxRows() - HEADER_ROW, free = [];
    if (n > 0) sh.getRange(HEADER_ROW + 1, c.id + 1, n, 1).getDisplayValues().forEach((r, i) => { if (!String(r[0]).trim()) free.push(HEADER_ROW + 1 + i); });
    FREE_[k] = free;
  }
  if (!FREE_[k].length) { sh.insertRowAfter(sh.getMaxRows()); return sh.getMaxRows(); }
  return FREE_[k].shift();
}
// Makes sure the EP has a row in a team tab. Returns {tab,row}.
function materialize_(x, id, memberOverride) {
  id = String(id || "").trim();
  const ex = teamIdx_(x.ss)[id]; if (ex) return ex;
  const d = dbIndex_(x.ss)[id]; if (!d) throw new Error("This EP is not in the Database");
  const member = String(memberOverride || d.member || "").trim();
  if (!member) throw new Error("This EP is not assigned to anyone yet. Ask an admin to assign it first.");
  if (d.member && !scope_(x)(d.member)) throw new Error("This EP is not assigned to you or your team.");
  let tab = "", mname = member;
  for (const pass of [0, 1]) {                                    // exact name first, then first-name match
    for (const t of TEAM_TABS) {
      const a = assignees_(x.ss, t).find(n => (pass ? same_(n, member) : n === member));
      if (a) { tab = t; mname = a; break; }
    }
    if (tab) break;
  }
  if (!tab) throw new Error(member + " is not a member of any team tab. Assign the EP to a team-tab member first.");
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const sh = x.ss.getSheetByName(tab), c = cols_(sh.getRange(HEADER_ROW, 1, 1, sh.getLastColumn()).getDisplayValues()[0]);
    if (c.id < 0) throw new Error("This tab has no EP ID column");
    const row = takeFreeRow_(sh, c), rng = sh.getRange(row, 1, 1, sh.getLastColumn());
    const fm = rng.getFormulas()[0], vl = rng.getValues()[0], arr = vl.map((v, i) => fm[i] || v);   // keep the row's own formulas
    const set = (ci, v) => { if (ci >= 0) arr[ci] = v; };
    set(c.mgr, mname); set(c.id, /^\d+$/.test(id) ? +id : id); set(c.name, d.name); set(c.phone, d.phone);
    set(c.su, d.suIso ? new Date(+d.suIso.slice(0, 4), +d.suIso.slice(5, 7) - 1, +d.suIso.slice(8, 10)) : ""); set(c.prod, d.product);
    rng.setValues([arr]);
    const r = { tab, row }; teamIdx_(x.ss)[id] = r; return r;
  } finally { lock.releaseLock(); }
}
const ensureEP_ = u => (u.tab || !u.id ? u : Object.assign({}, u, materialize_(ctx_(), u.id)));

// =====================================================================
//  Dream OPS day page: every SU of one campaign, shared by everyone, writes into the team tabs
// =====================================================================
function dreamOpen_(ss) {
  if (!DREAM.enabled) return false;
  const today = Utilities.formatDate(new Date(), "Africa/Cairo", "yyyy-MM-dd");
  return today >= DREAM.showFrom && today <= DREAM.until;
}
function getMeta() {
  const x = ctx_();
  return { dream: dreamOpen_(x.ss), dreamName: "Dream OPS", role: x.role };
}
function getDreamOps() {
  const x = ctx_(); if (!dreamOpen_(x.ss)) throw new Error("Dream OPS is closed.");
  const eps = teamEPs_(x.ss).filter(e => key(e.campaign) === key(DREAM.campaign));
  const cm = campaignMap_(x.ss), inDb = Object.keys(cm).filter(id => key(cm[id]) === key(DREAM.campaign)).length;
  return Object.assign({ eps, total: eps.length, notInTabs: Math.max(0, inDb - eps.length), campaign: DREAM.campaign, opts: opts_(x.ss, x.role),
    multi: true, retry: [], keep: true }, reassignInfo_(x));
}
function saveDreamCall(u) {
  const x0 = ctx_(); if (!dreamOpen_(x0.ss)) throw new Error("Dream OPS is closed.");
  return withEP_(u, (sh, c, ep, x) => {
    if (key(campaignMap_(x.ss)[ep.id]) !== key(DREAM.campaign)) throw new Error("This EP is not part of the " + DREAM.campaign + " campaign");
    return writeCall_(sh, c, ep, x, u);
  }, { anyScope: true });
}

// =====================================================================
//  Sign in by email code  (for people whose Google account is NOT shared with the script, e.g. Gmail users)
//  Works on a SECOND deployment ("Execute as: Me", "Who has access: Anyone"). The normal AIESEC deployment is unchanged.
// =====================================================================
const OTP_SALT = "vanguard-ogx-otp-v1";       // any text; only used to hash codes
const TOKEN_DAYS = 30;                        // how long a code sign-in lasts on that browser
let TOKEN_ = "";                              // set per request by api()

// Who is calling: the Google account if Google shares it, otherwise the email behind a valid sign-in token.
function who_() {
  const g = key(Session.getActiveUser().getEmail());
  return g || tokenEmail_(TOKEN_);
}
function tokenEmail_(t) {
  t = String(t || ""); if (t.length < 32) return "";
  const P = PropertiesService.getScriptProperties(), raw = P.getProperty("tok_" + t); if (!raw) return "";
  try { const o = JSON.parse(raw); if (o.x > Date.now()) return o.e; } catch (e) {}
  P.deleteProperty("tok_" + t); return "";
}
function isRegistered_(email) {
  const ss = SpreadsheetApp.openById(SHEET_ID), tn = TABS.teams.find(n => ss.getSheetByName(n));
  const T = tn ? readTeams(cached_("teams", 60, () => ss.getSheetByName(tn).getDataRange().getDisplayValues())) : { emails: {} };
  const extra = typeof EXTRA_MEMBERS !== "undefined" ? EXTRA_MEMBERS : {};
  return !!(ADMINS[email] || MMS[email] || extra[email] || T.emails[email]);
}
const hash_ = (code, email) => Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, code + "|" + email + "|" + OTP_SALT));

function requestCode(email) {
  email = key(email);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error("Enter a valid email address.");
  const cache = CacheService.getScriptCache();
  if (cache.get("otpw_" + email)) throw new Error("Please wait a minute before asking for another code.");
  const hr = parseInt(cache.get("otph_" + email) || "0", 10); if (hr >= 5) throw new Error("Too many codes requested. Try again in an hour.");
  cache.put("otpw_" + email, "1", 60); cache.put("otph_" + email, String(hr + 1), 3600);
  if (!isRegistered_(email)) return { ok: true };            // same answer either way: don't reveal who is registered
  const code = ("000000" + (parseInt(Utilities.getUuid().replace(/-/g, "").slice(0, 8), 16) % 1000000)).slice(-6);
  cache.put("otp_" + email, JSON.stringify({ h: hash_(code, email), n: 0 }), 600);
  MailApp.sendEmail({ to: email, name: "Vanguard · oGX", subject: "Your Vanguard sign-in code: " + code,
    htmlBody: "<p>Your sign-in code is</p><p style='font-size:28px;letter-spacing:6px'><b>" + code + "</b></p><p>It works for 10 minutes. If you didn't ask for it, ignore this email.</p>" });
  return { ok: true };
}
function verifyCode(email, code) {
  email = key(email); code = String(code || "").trim();
  const cache = CacheService.getScriptCache(), rec = cache.get("otp_" + email);
  if (!rec) throw new Error("That code expired or was never sent. Ask for a new one.");
  const o = JSON.parse(rec);
  if (o.n >= 5) { cache.remove("otp_" + email); throw new Error("Too many wrong tries. Ask for a new code."); }
  if (o.h !== hash_(code, email)) { o.n++; cache.put("otp_" + email, JSON.stringify(o), 600); throw new Error("Wrong code. Check the email and try again."); }
  cache.remove("otp_" + email);
  const P = PropertiesService.getScriptProperties(), now = Date.now(), all = P.getProperties();
  Object.keys(all).forEach(k => { if (k.indexOf("tok_") === 0) { try { if (JSON.parse(all[k]).x < now) P.deleteProperty(k); } catch (e) { P.deleteProperty(k); } } });   // tidy expired
  const token = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, "");
  P.setProperty("tok_" + token, JSON.stringify({ e: email, x: now + TOKEN_DAYS * 864e5 }));
  return { ok: true, token };
}
function signOutToken(token) { PropertiesService.getScriptProperties().deleteProperty("tok_" + String(token || "")); return { ok: true }; }

// The page sends every call through here when it holds a sign-in token. Only these functions can be called.
const API_ = {
  getData: () => getData(), getMeta: () => getMeta(), getNewCalls: () => getNewCalls(), getFollowUps: () => getFollowUps(),
  getDreamOps: () => getDreamOps(), getIRForm: () => getIRForm(), getOgvFlowFromSheet: () => getOgvFlowFromSheet(),
  saveNewCall: u => saveNewCall(u), saveFollowUp: u => saveFollowUp(u), saveDreamCall: u => saveDreamCall(u), submitIRCall: p => submitIRCall(p),
  reassignOne: u => reassignOne(u), reassignMany: p => reassignMany(p), getMaster: () => getMaster(), saveVpComment: u => saveVpComment(u),
  getMyPerformance: () => getMyPerformance(), getOpportunities: () => getOpportunities(), getCVForm: () => getCVForm(), submitCV: p => submitCV(p)
};
function api(token, fn, argsJson) {
  TOKEN_ = String(token || "");
  if (!Object.prototype.hasOwnProperty.call(API_, fn)) throw new Error("Unknown call");
  const args = argsJson ? JSON.parse(argsJson) : [];
  return API_[fn].apply(null, args);
}

// =====================================================================
//  OGV Flow: reads the whole "oGV Flow" tab and returns every text block it finds.
//  Each block's title = the closest short text above it in the same column.
// =====================================================================
const OGV_TAB = "oGV Flow";
function getOgvFlowFromSheet() {
  const ss = SpreadsheetApp.openById(SHEET_ID);
  const sh = ss.getSheetByName(OGV_TAB) || ss.getSheets().find(s => /ogv.*flow/i.test(s.getName()));
  if (!sh) throw new Error('Tab "' + OGV_TAB + '" not found. Tabs in this file: ' + ss.getSheets().map(s => s.getName()).join(", "));
  const v = cached_("ogv", 120, () => sh.getDataRange().getDisplayValues()), cards = [];
  const col = n => { let s = ""; for (n++; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + (n - 1) % 26) + s; return s; };
  for (let r = 0; r < v.length; r++) for (let c = 0; c < v[r].length; c++) {
    const t = String(v[r][c]).trim();
    if (t.length < 30 && t.indexOf("\n") < 0) continue;                 // only real text blocks (scripts, rules, templates)
    let title = "";
    for (let k = r - 1; k >= 0 && k >= r - 15; k--) {
      const h = String(v[k][c]).trim();
      if (h && h.length <= 60 && h.indexOf("\n") < 0) { title = h; break; }
    }
    cards.push({ title: title || "Text " + (cards.length + 1), text: t, cell: col(c) + (r + 1) });
  }
  return { cards, tab: sh.getName(), rows: v.length };
}

// =====================================================================
//  Master (admin only): EVERY row of the Database tab (all columns) + the team-tab columns joined by EP ID
// =====================================================================
const MASTER_MAX_COLS = 60;
function getMaster() {
  const x = ctx_(); if (x.role !== "admin") throw new Error("Master is for admins only.");
  const db = x.ss.getSheetByName(DB_SHEET); if (!db) throw new Error('Tab "' + DB_SHEET + '" not found');
  const cols = [], idx = {}, rows = [], byId = {};
  const addCol = h => { const k = key(h); if (!(k in idx)) { idx[k] = cols.length; cols.push(String(h).trim()); } return idx[k]; };

  // 1) Database: every row, every column
  const lastR = db.getLastRow(), lastC = Math.min(db.getLastColumn(), MASTER_MAX_COLS);
  const dv = db.getRange(1, 1, lastR, lastC).getDisplayValues();
  let hi = dv.slice(0, 10).findIndex(r => r.some(c => key(c) === "ep id")); if (hi < 0) hi = 0;
  const dH = dv[hi].map(h => String(h).trim()), dMap = dH.map(h => (h ? addCol(h) : -1)), idCol = dH.findIndex(h => key(h) === "ep id");
  const dbKeys = new Set(Object.keys(idx));
  for (let i = hi + 1; i < dv.length; i++) {
    const w = dv[i]; if (!w.some(c => String(c).trim())) continue;
    const a = []; dMap.forEach((j, ci) => { if (j >= 0) a[j] = w[ci]; });
    const row = { t: "", r: 0, v: a }; rows.push(row);
    const id = idCol >= 0 ? String(w[idCol]).trim() : ""; if (id) byId[id] = row;
  }

  // 2) Team tabs: add their columns (same-named columns from the Database keep the Database value; the tab's own go to "<name> (team tab)")
  let vpI = -1;
  const tabCol = h => { const k = key(h); return dbKeys.has(k) && k !== "ep id" && k !== "ep name" ? addCol(h + " (team tab)") : addCol(h); };
  TEAM_TABS.forEach(tab => {
    const sh = x.ss.getSheetByName(tab); if (!sh) return;
    const last = sh.getLastRow(), lc = Math.min(sh.getLastColumn(), MASTER_MAX_COLS);
    if (last <= HEADER_ROW || lc < 1) return;
    const v = sh.getRange(HEADER_ROW, 1, last - HEADER_ROW + 1, lc).getDisplayValues();
    const H = v[0].map(h => String(h).trim()), c = cols_(H); if (c.id < 0) return;
    const map = H.map(h => (h ? tabCol(h) : -1));
    if (vpI < 0 && c.vp >= 0) vpI = map[c.vp];
    for (let i = 1; i < v.length; i++) {
      const w = v[i], id = String(w[c.id]).trim(); if (!id) continue;
      let row = byId[id];
      if (!row) { row = { t: "", r: 0, v: [] }; rows.push(row); byId[id] = row; }          // in a team tab but not in the Database
      row.t = tab; row.r = HEADER_ROW + i;
      map.forEach((j, ci) => { if (j >= 0 && (row.v[j] == null || row.v[j] === "")) row.v[j] = w[ci]; });
    }
  });
  const gi = k => (k in idx ? idx[k] : -1);
  return { cols, rows, idI: gi("ep id"), nmI: gi("ep name"), mgI: "ep manager" in idx ? idx["ep manager"] : gi("responsible"), vpI };
}
// VP comment from the app: appended (date · admin → text) to the VP Comment column and emailed to the responsible member.
// Database-only EPs get their team-tab row created first; the tab and row are returned so the page can follow the EP.
function saveVpComment(u) {
  u = ensureEP_(u);
  const r = withEP_(u, (sh, c, ep, x) => {
    if (x.role !== "admin") throw new Error("Only an admin can write VP comments.");
    if (c.vp < 0) throw new Error("This tab has no VP comment column");
    const t = String(u.comment || "").trim(); if (!t) throw new Error("Write the VP comment first");
    const vp = appendCell_(sh, ep.row, c.vp, t, x);
    try { notifyVp_(ep.mgr, ep.name, ep.id, ep.phone, t, u.tab); } catch (e) { console.error("notifyVp_: " + e); }
    return { ok: true, vp };
  }, { anyScope: true });
  return Object.assign({ tab: u.tab, row: u.row }, r);
}

// =====================================================================
//  Streak without a limit · My Performance · Opportunities Bank · CV Pool
// =====================================================================

// ---------- Streak ----------
const STREAK_FROM_SHEET = false;          // false = the app counts the streak itself (no limit, keeps growing). true = old behaviour (read it from the sheet)
const STREAK_MIN_CALLS = 1;               // calls needed in a day for the day to count
const STREAK_SKIP_WEEKDAYS = [];          // days that never break a streak, 0=Sun ... 5=Fri 6=Sat. Example: [5] if Friday is a day off
function computeStreaks_(people) {
  const dn = t => Math.round(Date.UTC(t.getFullYear(), t.getMonth(), t.getDate()) / 864e5);
  const ts = Utilities.formatDate(new Date(), "Africa/Cairo", "yyyy-MM-dd").split("-");
  const today = Math.round(Date.UTC(+ts[0], +ts[1] - 1, +ts[2]) / 864e5);
  const skip = n => STREAK_SKIP_WEEKDAYS.indexOf((n + 4) % 7) >= 0;                 // 1970-01-01 was a Thursday
  const gapOk = (a, b) => { for (let n = a + 1; n < b; n++) if (!skip(n)) return false; return true; };
  people.forEach(p => {
    const days = new Set();
    Object.keys(p.byDate || {}).forEach(d => { const t = pdate_(d); if (t && ((p.byDate[d].call || 0) >= STREAK_MIN_CALLS)) days.add(dn(t)); });
    let cur = 0, c = days.has(today) ? today : today - 1;                           // today not done yet does not break the streak
    for (;;) { if (days.has(c)) { cur++; c--; } else if (skip(c)) c--; else break; }
    const arr = [...days].sort((a, b) => a - b); let best = 0, run = 0;
    arr.forEach((v, i) => { run = i && gapOk(arr[i - 1], v) ? run + 1 : 1; if (run > best) best = run; });
    p.streak = cur; p.best = best;
  });
}

// ---------- My Performance (reads the Performance tab on its own) ----------
function getMyPerformance() {
  const x = ctx_(), sh = x.ss.getSheetByName(TABS.performance);
  if (!sh) throw new Error('Tab "' + TABS.performance + '" not found');
  const perf = readPerformance(cached_("sheet:" + TABS.performance, 60, () => sh.getDataRange().getDisplayValues()));
  mergeAppCounts_(perf, x.ss);
  const W = Object.assign({ call: 1, followup: 3, interested: 2, ircall: 3, app: 10, acc: 15, apd: 25 }, perf.weights);   // the sheet's own points (row 2) win
  const dates = perf.dates.slice().sort((a, b) => (pdate_(a) || 0) - (pdate_(b) || 0));
  const all = perf.people.map(p => {
    const tot = {}, daily = []; let pts = 0;
    dates.forEach(d => {
      const o = p.byDate[d]; if (!o) return;
      let dp = 0, any = false;
      Object.keys(o).forEach(m => { if (o[m]) any = true; tot[m] = (tot[m] || 0) + o[m]; dp += (W[m] || 0) * o[m]; });
      if (any) daily.push({ d, m: o, p: dp }); pts += dp;
    });
    return { name: p.name, tot, pts, daily, streak: p.streak, best: p.best };
  });
  const ranked = all.slice().sort((a, b) => b.pts - a.pts);
  all.forEach(p => { p.rank = ranked.findIndex(q => q.pts === p.pts) + 1; });
  const people = x.role === "member" ? all.filter(p => same_(p.name, x.me)) : all.sort((a, b) => a.name.localeCompare(b.name));
  return { me: x.me, role: x.role, total: all.length, weights: W, people };
}

// ---------- Opportunities Bank ----------
const OPP_SHEET = "Opportunities Bank";    // add your opportunities here, one per row. Any columns you like; a "Status" column with Closed/Filled hides a row
function getOpportunities() {
  const x = ctx_(); let s = x.ss.getSheetByName(OPP_SHEET);
  if (!s) {
    s = x.ss.insertSheet(OPP_SHEET);
    s.appendRow(["Opportunity", "Country", "LC / Organisation", "Product", "Field", "Job Title", "Duration", "Deadline", "Link", "Notes", "Status"]); s.setFrozenRows(1);
  }
  const v = cached_("opp", 120, () => s.getDataRange().getDisplayValues());
  return { cols: v[0] || [], rows: v.slice(1).filter(r => r.some(c => String(c).trim())).slice(0, 3000) };
}

// ---------- CV Pool -> "EP scoring Trackers" ----------
const CV_TAB = "EP scoring Trackers";     // exact tab name of the tracker (header row has: EP manager, EP Name, Mobile Number, Email, ...)
const CV_FOLDER = "oGX EP CVs";           // Drive folder the CV files are saved in
const CV_PRODUCTS = ["Talent", "Teacher"];
const CV_FIELDS = ["IT", "BA", "BD", "MKT", "Eng", "Languages", "Subject teaching", "Other"];
function cvLocate_(ss) {
  const sh = ss.getSheetByName(CV_TAB) || ss.getSheets().find(s => /scoring/i.test(s.getName()));
  if (!sh) throw new Error('Tab "' + CV_TAB + '" not found. Set CV_TAB at the top of the CV section.');
  const top = sh.getRange(1, 1, Math.min(25, sh.getMaxRows()), sh.getLastColumn()).getDisplayValues();
  const hi = top.findIndex(r => r.some(c => key(c) === "ep manager") && r.some(c => key(c) === "ep name"));
  if (hi < 0) throw new Error('Could not find the header row (EP manager / EP Name) in "' + sh.getName() + '"');
  const H = top[hi].map(key), f = fn => H.findIndex(fn);
  return { sh, hdr: hi + 1, c: {
    mgr: f(h => h === "ep manager"), name: f(h => h === "ep name"), phone: f(h => /mobile|phone/.test(h)), email: f(h => h === "email" || h === "ep email"),
    dob: f(h => /birth|dob/.test(h)), uni: f(h => h === "university"), major: f(h => h === "major"), prod: f(h => h === "product"),
    sub: f(h => /sub.?product/.test(h)), job: f(h => h === "job title"), cv: f(h => h === "cv"), port: f(h => /portfolio/.test(h)) } };
}
function cvRows_(L) {
  const { sh, hdr, c } = L, n = Math.max(1, Math.min(sh.getMaxRows() - hdr, 3000));
  const w = Math.max(c.mgr, c.name, c.phone, c.cv, c.prod, c.job) + 1;
  return { n, v: sh.getRange(hdr + 1, 1, n, w).getDisplayValues() };
}
function getCVForm() {
  const x = ctx_(), L = cvLocate_(x.ss), c = L.c, { v } = cvRows_(L);
  const history = [];
  v.forEach(r => { if (String(r[c.name]).trim() && same_(r[c.mgr], x.me)) history.push({ name: r[c.name], product: c.prod >= 0 ? r[c.prod] : "", job: c.job >= 0 ? r[c.job] : "", cv: c.cv >= 0 ? r[c.cv] : "" }); });
  return { products: CV_PRODUCTS, fields: CV_FIELDS, history: history.slice(-10).reverse() };
}
function submitCV(p) {
  const x = ctx_(), t = (k, n) => String(p[k] == null ? "" : p[k]).trim().slice(0, n || 300);
  const name = t("name"), phone = t("phone", 40), uni = t("uni"), major = t("major"), job = t("job");
  const prods = (p.products || []).filter(s => CV_PRODUCTS.includes(s)), flds = (p.fields || []).filter(s => CV_FIELDS.includes(s)), f = p.file || {};
  if (!name) throw new Error("Write the EP name");
  if (!/\d{7,}/.test(phone.replace(/\D/g, ""))) throw new Error("Write a valid phone number");
  if (!prods.length) throw new Error("Choose the product");
  if (!flds.length) throw new Error("Choose the field");
  if (!uni || !major) throw new Error("Write the university and the major");
  if (!job) throw new Error("Write the job title");
  if (!f.data) throw new Error("Attach the CV file");
  if (!/^(application\/pdf|application\/msword|application\/vnd\.openxmlformats-officedocument\.wordprocessingml\.document|image\/(jpeg|png|webp))$/.test(f.mime || "")) throw new Error("The CV must be a PDF, Word file or an image");
  if (String(f.data).length > 9e6) throw new Error("The CV file is too big (max about 6 MB)");
  if (t("portfolio") && !/^https?:\/\/\S+$/i.test(t("portfolio"))) throw new Error("Paste the portfolio as a full link (https://…)");
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const L = cvLocate_(x.ss), c = L.c, sh = L.sh, { n, v } = cvRows_(L);
    const d9 = s => String(s).replace(/\D/g, "").slice(-9), mine = d9(phone);
    const dup = v.findIndex(r => c.phone >= 0 && d9(r[c.phone]) === mine && mine.length >= 7);
    if (dup >= 0) throw new Error("This EP is already in the CV pool (" + String(v[dup][c.name]) + ", row " + (L.hdr + 1 + dup) + ")");
    let free = v.findIndex(r => !String(r[c.name]).trim() && !String(r[c.phone]).trim());
    let row = free >= 0 ? L.hdr + 1 + free : L.hdr + 1 + n; if (row > sh.getMaxRows()) sh.insertRowAfter(sh.getMaxRows());
    let dir = DriveApp.getFoldersByName(CV_FOLDER); dir = dir.hasNext() ? dir.next() : DriveApp.createFolder(CV_FOLDER);
    const ext = /pdf/.test(f.mime) ? "pdf" : /word/.test(f.mime) ? "docx" : /png/.test(f.mime) ? "png" : /webp/.test(f.mime) ? "webp" : "jpg";
    const file = dir.createFile(Utilities.newBlob(Utilities.base64Decode(f.data), f.mime, name.replace(/[^\w]+/g, "_") + "_" + Date.now() + "." + ext));
    try { file.setSharing(DriveApp.Access.DOMAIN_WITH_LINK, DriveApp.Permission.VIEW); } catch (e) {}
    const put = (ci, val, text) => { if (ci < 0) return false; const g = sh.getRange(row, ci + 1); if (text) g.setNumberFormat("@"); g.setValue(val); return true; };
    const missing = [];
    [["EP manager", c.mgr, x.me], ["EP Name", c.name, name], ["Mobile Number", c.phone, phone, 1], ["Email", c.email, t("email")], ["Date of Birth", c.dob, t("dob"), 1],
     ["University", c.uni, uni], ["Major", c.major, major], ["Product", c.prod, prods.join(", ")], ["Sub-Product", c.sub, flds.join(", ")],
     ["Job Title", c.job, job], ["CV", c.cv, file.getUrl()], ["Portfolio", c.port, t("portfolio")]]
      .forEach(a => { if (!put(a[1], a[2], a[3]) && a[2]) missing.push(a[0]); });
    return { ok: true, row, missing };
  } finally { lock.releaseLock(); }
}
// Vangaurd ogx. Code.gs
// The spreadsheet to read: the long text between /d/ and /edit in its address bar.
const SHEET_ID = "YOUR_SHEET_ID";

// Tab names must match your sheet tabs exactly.
const TABS = {
  performance: "Performance",
  teams: ["Teams", "Data"]   // first one that exists is used: columns "Name", "Team Leader", "Role" (+ optional "Email")
};

// ============ WHO CAN SIGN IN ============
// Admin: sees everything (all 3 pages).
const ADMINS = { "admin@example.org": "Admin" };
// MMs: see all 3 pages. They are hidden from the member pages.
const MMS = {
  "mm@example.org": "MM"
};
// Members who sign in with a non-AIESEC address: email (lowercase) -> name.
// The name must match their name in the Data and Performance tabs.
const EXTRA_MEMBERS = {
  "member@example.org": "Member"
};
// Members: read from an "Email" column in the Data/Teams tab (header must contain "mail").
// ==========================================

const key = s => String(s || "").trim().toLowerCase().replace(/\s+/g, " ");

function doGet() {
  return renderPage_();   // Index.html + Extra.html (see Features.gs)
}

const metricOf = h => {
  h = key(h);
  return h.includes("assigned") ? null
    : h.includes("follow") ? "followup"
    : /^ir\b/.test(h) ? "ircall"
    : h.includes("call") ? "call"
    : h.includes("interest") ? "interested"
    : (h.includes("approv") || h === "apd") ? "apd"
    : (h.includes("appl") || h === "app") ? "app"
    : (h.includes("accept") || h === "acc") ? "acc"
    : null;
};

function readPerformance(rows) {
  // One block per member side by side: names in row 4, headers in row 7, TOTAL/streak in row 8, best in row 9, daily rows from row 10.
  const nameRow = rows[3] || [], head = rows[6] || [], totalRow = rows[7] || [], bestRow = rows[8] || [];

  // Scoring table: action names in row 1, points in row 2, left of the "Member" label.
  // IR Call tracker: member names in row 1 after the "Member" label, IR Call totals in row 2.
  const r1 = rows[0] || [], r2 = rows[1] || [];
  const stop = r1.findIndex(h => key(h) === "member");
  const weights = {}, irMap = {};
  const lim = stop < 0 ? r1.length : stop;
  for (let c = 0; c < lim; c++) {
    const m = metricOf(r1[c]), v = parseFloat(String(r2[c]).replace(",", "."));
    if (m && !isNaN(v)) weights[m] = v;
  }
  if (stop >= 0) {
    for (let c = stop + 1; c < r1.length; c++) {
      const n = key(r1[c]);
      if (n) irMap[n] = parseInt(r2[c], 10) || 0;
    }
  }

  const cols = [], streakCols = [];
  let cur = "";
  for (let c = 0; c < Math.max(nameRow.length, head.length); c++) {
    if (String(nameRow[c] || "").trim()) cur = String(nameRow[c]).trim();
    const h = key(head[c]);
    if (!h) { cur = ""; continue; }
    if (h === "streak") streakCols.push({ c, name: cur });
    else { const m = metricOf(h); if (m) cols.push({ c, m, name: cur }); }
  }
  const people = {}, dates = [];
  const get = n => people[key(n)] = people[key(n)] || { name: n, byDate: {}, streak: 0, best: 0 };
  cols.forEach(x => { if (x.name) get(x.name); });
  rows.slice(9).forEach(r => {
    const date = String(r[0] || "").trim();
    if (!date) return;
    dates.push(date);
    cols.forEach(({ c, m, name }) => {
      if (!name) return;
      const p = get(name);
      const o = p.byDate[date] = p.byDate[date] || {};
      o[m] = (o[m] || 0) + (parseInt(r[c], 10) || 0);
    });
  });
  streakCols.forEach(({ c, name }) => {
    if (!name) return;
    const a = String(totalRow[c] || "").match(/\d+/), b = String(bestRow[c] || "").match(/\d+/);
    const p = get(name);
    p.streak = a ? parseInt(a[0], 10) : 0;
    p.best = b ? parseInt(b[0], 10) : 0;
  });
 const ppl = Object.values(people);
    if (!STREAK_FROM_SHEET) computeStreaks_(ppl);   // streak counted by the app: no limit
    return { people: ppl, dates: [...new Set(dates)], weights, irMap };
}

// Returns {teamMap, emails, mmNames} from the Data/Teams tab.
function readTeams(rows) {
  const head = (rows[0] || []).map(key);
  const ni = head.indexOf("name");
  const ti = head.findIndex(h => h.includes("team leader"));
  const ri = head.findIndex(h => h === "role");
  const eis = head.map((h, i) => h.includes("mail") ? i : -1).filter(i => i >= 0);   // every email column (@aiesec.net and personal)
  const map = {}, first = {}, emails = {}, mmNames = new Set(), canon = {};
  rows.slice(1).forEach(r => {
    const n = key(r[ni]);
    if (!n) return;
    let t = String(r[ti] || "").trim();
    // "BEN 10 🟩🟩" and "BEN 10🟩🟩" are the same team: reuse the first spelling seen.
    if (t) { const nk = t.replace(/\s+/g, "").toLowerCase(); t = canon[nk] = canon[nk] || t; }
    map[n] = t;
    const f = n.split(" ")[0];
    if (!(f in first)) first[f] = t;
    eis.forEach(ei => { if (String(r[ei] || "").trim()) emails[key(r[ei])] = String(r[ni]).trim(); });
    if (ri >= 0 && /^mm\b/.test(key(r[ri]))) mmNames.add(n);
  });
  for (const f in first) if (!(f in map)) map[f] = first[f];   // "Hana" matches "Hana Eid"
  return { teamMap: map, emails, mmNames };
}

// Which MM leads each team: {teamKey: ["MM name"]}. The team name is the value in the "Team Leader" column.
function teamMMs(people, teamMap, isMM) {
  const out = {};
  people.forEach(p => {
    if (!isMM(p.name)) return;
    const t = teamMap[key(p.name)];
    if (t) (out[key(t)] = out[key(t)] || []).push(p.name);
  });
  return out;
}

function getData() {
  const email = who_();   // Google account if Google shares it, otherwise the email verified by code (see Features.gs)
  const url = ScriptApp.getService().getUrl();
  if (!email) return { denied: "noemail", url };

  const ss = SHEET_ID ? SpreadsheetApp.openById(SHEET_ID) : SpreadsheetApp.getActive();
  const read = name => cached_("sheet:" + name, 60, () => {
      const sh = ss.getSheetByName(name);
      return sh ? sh.getDataRange().getDisplayValues() : [];
    });
  const teamsTab = TABS.teams.find(n => ss.getSheetByName(n));
  const T = teamsTab ? readTeams(read(teamsTab)) : { teamMap: {}, emails: {}, mmNames: new Set() };

  // Work out who is signed in
  let role = null, me = "";
  if (ADMINS[email]) { role = "admin"; me = ADMINS[email]; }
  else if (MMS[email]) { role = "mm"; me = MMS[email]; }
  else if (EXTRA_MEMBERS[email]) { role = "member"; me = EXTRA_MEMBERS[email]; }
  else if (T.emails[email]) { role = "member"; me = T.emails[email]; }
  if (!role) return { denied: "unknown", email, url };

  // MM names = hard-coded list + anyone whose Role starts with "MM" in the sheet
  const mmSet = new Set(Object.values(MMS).map(key));
  T.mmNames.forEach(n => mmSet.add(n));
  const isMM = n => mmSet.has(key(n));

  const perf = readPerformance(read(TABS.performance));
  mergeAppCounts_(perf, ss);   // IR calls (and optionally follow-ups) submitted in the app; see Features.gs
  const out = {
    role, me, email, url,
    dates: perf.dates,
    teamMap: T.teamMap,
    weights: perf.weights,                             // points per action, from the sheet
    irMap: USE_MANUAL_IR_TOTALS ? perf.irMap : {},     // old hand-typed IR totals (off: IR now comes per day from the "IR Calls" sheet)
    teamMM: teamMMs(perf.people, T.teamMap, isMM),     // MM name(s) shown on each team card
    people: perf.people.filter(p => !isMM(p.name)),    // MMs are never in the member streak data
    // Everyone's points data (no streaks) so MMs count for their teams in the competition for all viewers.
    teamPeople: perf.people.map(p => ({ name: p.name, byDate: p.byDate })),
    mm: null
  };
  // MM streak data is only attached for MMs and the admin
  if (role === "mm" || role === "admin") out.mm = perf.people.filter(p => isMM(p.name));
  return out;
}

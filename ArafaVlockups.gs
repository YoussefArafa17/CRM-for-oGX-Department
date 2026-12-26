/***********************
 * CONFIG
 ***********************/
const MAIN_SHEET_NAME = "Database";
const TEAM_SHEETS = ["Marty", "Sakr", "Nubi", "Sawy","EUE"];

const DB_KEY_COL   = 1;     // Database column A = EP ID
const TEAM_KEY_COL = 2;     // Team tab column B = EP ID

const COPY_COL_1    = 1;    // Team column A -> Database N
const SRC_FIRST_COL = 11;   // Team column K -> Database O
const SRC_LAST_COL  = 25;   // Team column Y -> Database AC
const DEST_FIRST_COL = 14;  // Database column N

const NUM_COLS = 1 + (SRC_LAST_COL - SRC_FIRST_COL + 1); // 16 columns (N:AC)

const MAIN_START_ROW = 2;   // Database data starts at row 2
const TEAM_START_ROW = 5;   // Team tabs data starts at row 5 (header is row 4)

/***********************
 * CORE JOB (runs every 5 mins)
 * Writes VALUES ONLY into Database!N:AC
 ***********************/
function refreshMainTeamLookups_valuesOnly() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const main = ss.getSheetByName(MAIN_SHEET_NAME);
  if (!main) throw new Error("❌ Missing sheet: " + MAIN_SHEET_NAME);

  const lastRow = main.getLastRow();
  if (lastRow < MAIN_START_ROW) {
    Logger.log("[Database] No data rows. Nothing to do.");
    return;
  }

  // 1) Build lookup map (keyed by EP ID from team column B)
  const lookupMap = buildTeamLookupMap_(ss);

  // 2) Read Database EP IDs (column A)
  const numRows = lastRow - MAIN_START_ROW + 1;
  const keys = main.getRange(MAIN_START_ROW, DB_KEY_COL, numRows, 1).getValues();

  // 3) Build output rows (16 columns each)
  const emptyRow = Array(NUM_COLS).fill("");
  const output = keys.map(([k]) => {
    const key = (k ?? "").toString().trim();
    if (!key) return emptyRow;
    return lookupMap.get(key) || emptyRow;
  });

  // 4) Write values starting at Column N
  main.getRange(MAIN_START_ROW, DEST_FIRST_COL, output.length, NUM_COLS).setValues(output);

  Logger.log("[OK] Updated " + output.length + " rows in Database!N:AC (values only).");
}

/***********************
 * Build map from Team tabs
 * Precedence: Marty -> Sakr -> Nubi -> Sawy
 ***********************/
function buildTeamLookupMap_(ss) {
  const map = new Map();

  TEAM_SHEETS.forEach((name) => {
    const sh = ss.getSheetByName(name);
    if (!sh) {
      Logger.log("⚠️ Missing team sheet: " + name + " (skipping)");
      return;
    }

    const lastRow = sh.getLastRow();
    if (lastRow < TEAM_START_ROW) {
      Logger.log("⚠️ " + name + " has no data rows (skipping)");
      return;
    }

    // Read columns A through Y
    const numRows = lastRow - TEAM_START_ROW + 1;
    const data = sh.getRange(TEAM_START_ROW, 1, numRows, SRC_LAST_COL).getValues();

    for (const row of data) {
      const key = (row[TEAM_KEY_COL - 1] ?? "").toString().trim(); // column B
      if (!key) continue;
      if (map.has(key)) continue; // earlier sheet wins

      // Column A first, then K..Y
      const picked = [row[COPY_COL_1 - 1]].concat(row.slice(SRC_FIRST_COL - 1, SRC_LAST_COL));
      map.set(key, picked);
    }

    Logger.log("[" + name + "] Loaded " + data.length + " rows");
  });

  Logger.log("[Map] Unique keys loaded: " + map.size);
  return map;
}

/***********************
 * TRIGGER SETUP
 ***********************/
function install5MinTrigger() {
  const fn = "refreshMainTeamLookups_valuesOnly";
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === fn)
    .forEach(t => ScriptApp.deleteTrigger(t));

  ScriptApp.newTrigger(fn).timeBased().everyMinutes(5).create();
  Logger.log("✅ Trigger installed: runs every 5 minutes.");
}

function uninstall5MinTrigger() {
  const fn = "refreshMainTeamLookups_valuesOnly";
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === fn)
    .forEach(t => ScriptApp.deleteTrigger(t));
  Logger.log("🗑️ Trigger removed.");
}
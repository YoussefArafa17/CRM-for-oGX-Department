# Vanguard oGX web app

Google Apps Script web app on top of one Google Sheet: leaderboards, EP calls and follow-ups, IR calls, CV pool.

## Architecture

```mermaid
flowchart TD
  U[Members, MMs, Admins] --> P[Index.html + Extra.html]
  P <-->|google.script.run| S[Code.gs + Features.gs]
  S <--> G[(Google Sheet)]
  S --> E[Drive and Gmail]
  T[ArafaVlockups.gs, every 5 min] --> G
```

## Data flow

```mermaid
flowchart LR
  A[Save in app] --> B[Team tab] --> C[Timestamp formulas S:Y]
  C -->|5 min timer| D[Database W:AC] --> F[Performance] --> L[Leaderboards]
```

## Files

| File | What it does |
| --- | --- |
| Code.gs | Opens the app, roles, leaderboard data |
| Features.gs | Calls, follow-ups, IR calls, reassigning, CVs, sign-in, cache, emails |
| Index.html | Streaks and Competition pages |
| Extra.html | All other pages |
| ArafaVlockups.gs | Copies team-tab values into Database N:AC |
| ogvFlow.html | Standalone page, not used by the app |

## Setup

1. Set `SHEET_ID`, `ADMINS`, `MMS` and `EXTRA_MEMBERS` in `Code.gs`.
2. Add the files to the sheet's Apps Script project.
3. Run `installTriggers` and `install5MinTrigger`, then deploy as a web app.

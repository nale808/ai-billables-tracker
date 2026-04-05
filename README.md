# AI Billables Tracker

A Windows desktop app that passively captures your work activity throughout the day and turns it into properly formatted legal billing entries, ready to review, approve, and export.

Built for attorneys who lose billable time to delayed time entry. Captures activity from Outlook, Word, calendar, and your browser, uses any AI model you already have access to, and presents a clean daily timesheet you can edit, approve, and export as CSV.

---

## What It Does

Most attorneys bill only a fraction of the time they actually work. The main reason is not that they did less work, it is that they forgot to track it, or reconstructing the day from memory at 5pm is painful and inaccurate.

AI Billables Tracker runs quietly in the background. It watches what you are working on, groups related activities into billing entries, and writes the descriptions for you using your preferred AI model. You review the entries throughout the day, adjust anything that needs it, and approve them when they look right. At the end of the day you export a CSV.

---

## Screenshots

### Daily Timesheet

The main view shows all captured entries for the selected day. Each entry shows the matter name and internal matter number, the hours, and whether it is a draft or approved. Entries captured automatically show in real time as you work.

![Timesheet with sample entries](docs/screenshots/timesheet.png)

### Live Tracking

When tracking is active, the header shows a pulsing green dot and the Stop Tracking button turns red. Entries continue to appear as activities are captured.

![Timesheet with active tracking](docs/screenshots/timesheet-tracking.png)

### Bulk Actions

Check any entries to reveal the bulk action bar. You can approve, export, or delete multiple entries at once. The "Select all" button at the top selects or deselects everything visible.

![Bulk selection with action bar](docs/screenshots/timesheet-bulk.png)

### Export Options

Click Export to export today's approved entries directly, or pick a custom date range. The range export lets you pull billing entries across any span of days.

![Export dropdown with date range picker](docs/screenshots/timesheet-export.png)

### Clients and Matters

Set up your clients and matters here. Each matter has a name, internal matter number, and hourly rate. Expand any client to see all of their matters and add new ones.

![Clients and Matters page expanded](docs/screenshots/clients-matters.png)

### Settings

Choose which AI model to use. You can bring your own API key for OpenAI, Anthropic, Google, or OpenRouter, or point it at a local model running in Ollama. Set your default billing rate and daily hour target here as well.

![Settings page](docs/screenshots/settings.png)

---

## How It Works

### 1. Passive Activity Capture

The app watches what you are doing in the background:

- **Outlook** emails sent and received, matched to matters by the email address or domain
- **Word and other documents** tracked by file name and folder path
- **Calendar events** matched to matters by participant names and event title
- **Browser activity** via a companion extension (coming soon)
- **Manual entries** added any time with the Add Entry button or the global hotkey

You do not need to start a timer or remember to log anything. The app does it for you.

### 2. Smart Matter Assignment

When a new activity comes in, the app figures out which client matter it belongs to using three layers:

**Layer 1: Signal matching** — exact matches on email addresses, file paths, or document name patterns that were learned from previous corrections. Fast, local, no API call needed.

**Layer 2: Fuzzy matching** — checks whether the activity content mentions any client or matter name, or whether it happened right after activity on a known matter.

**Layer 3: AI classification** — for anything still ambiguous, sends a short structured prompt to your configured AI model asking which matter it most likely belongs to.

Entries classified with lower confidence show an amber badge so you know to take a look. Click the matter chip on any entry to reassign it. The app learns from every correction.

### 3. AI-Generated Billing Descriptions

Once activities are grouped by matter, the app sends them to your AI model and gets back properly formatted billing descriptions. The descriptions follow standard legal billing conventions:

- Active voice verbs: Review, Draft, Prepare, Telephone conference with, Correspondence regarding
- Specific enough to justify the time, without including privileged substance
- Grouped sensibly so related micro-activities become a single billing line

You can edit any description by clicking it inline. Changes save immediately with no save button required.

### 4. Review and Approve

The timesheet shows everything captured for the current day. You can:

- Click any description to edit it in place
- Click the hours to change them
- Click the matter chip to reassign to a different matter
- Approve individual entries with the checkmark button, or batch approve with Approve All
- Add manual entries for phone calls, court appearances, or anything the app did not capture
- Delete entries that should not be billed

Entries start as drafts. Once you approve them they are ready to export. If you need to pull an approved entry back to draft, use the Unapprove All toggle.

### 5. Export

Export approved entries as a CSV file. The CSV includes date, client, matter, description, hours, rate, and amount for each entry. Two export options:

- **Today's approved entries** - one click, exports what is approved for the current day
- **Date range** - pick a start and end date to pull entries across any period

---

## Getting Started

### Prerequisites

- Windows 10 or 11
- An API key for at least one of: OpenAI, Anthropic, Google, or OpenRouter, OR Ollama running locally

### Run from Source

```bash
# Clone the repo
git clone https://github.com/yourname/ai-billables-tracker.git
cd ai-billables-tracker

# Install dependencies
npm install

# Rebuild native modules for Electron
npx electron-rebuild -f -w better-sqlite3

# Start the app
npm run dev
```

### First-Time Setup

1. Open Settings
2. Select your AI provider and paste your API key
3. Click Test Connection to confirm it works
4. Set your default hourly rate and daily hour target
5. Go to Clients and Matters and add your active clients and matters
6. Return to the Timesheet and click Start Tracking

---

## AI Model Options

| Provider | Models | What You Need |
|---|---|---|
| OpenAI | GPT-4o, GPT-4o-mini, o3-mini | OpenAI API key |
| Anthropic | Claude Sonnet, Claude Haiku | Anthropic API key |
| Google | Gemini 2.5 Pro, Gemini 2.0 Flash | Google AI API key |
| Ollama | Llama 3.1, Mistral, Phi-3, others | Ollama installed locally |
| OpenRouter | 100+ models via one key | OpenRouter API key |
| Custom | Any OpenAI-compatible endpoint | Base URL and key |

For best description quality, GPT-4o or Claude Sonnet 4 are recommended. Local models via Ollama work well for privacy-sensitive practices.

---

## Keyboard Shortcuts

| Action | Shortcut |
|---|---|
| Confirm description edit | Ctrl+Enter |
| Cancel edit | Escape |
| Confirm hours edit | Enter |

---

## Entry Statuses

| Status | Meaning |
|---|---|
| Draft | Captured or created, not yet reviewed |
| Approved | Reviewed and approved, ready to export |
| Exported | Included in a CSV export |

---

## Privacy

All raw activity data stays on your machine. The only data that leaves is what you send to your configured AI provider for classification and description generation, which includes activity type, duration, subject lines, and matter names. No activity data is sent to any server run by this application.

If you use Ollama with a local model, nothing leaves your machine at all.

---

## Tech Stack

- Electron 41 + electron-vite
- React 19 + TypeScript
- Tailwind CSS v4
- SQLite via better-sqlite3
- Zustand for state management
- Lucide React icons

---

## Roadmap

- Microsoft Graph API integration for Outlook and Calendar capture
- Browser extension for web activity tracking
- Global hotkey for quick manual entry from any app
- Merge and split entries
- Gap detection with one-click fill
- Undo / redo for all edits
- LEDES export format
- Clio and Bill4Time direct push

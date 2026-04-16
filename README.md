# GramSetu — India Village Explorer

A full-stack village search platform powered by your CSV data.

## Project Structure

```
village-app/
├── backend/
│   ├── server.js          ← Express API server
│   ├── package.json
│   └── data/
│       ├── villages.csv   ← Your clean CSV data (457K villages)
│       └── additions.json ← User-added villages (auto-created)
└── frontend/
    └── index.html         ← Complete frontend (single file, no build needed)
```

## Setup & Run

### Step 1 — Start the backend

```bash
cd village-app/backend
npm install
npm run dev
# Server starts at http://localhost:3000
```

### Step 2 — Open the frontend

Just open `frontend/index.html` in your browser.
Or serve it with any static server:

```bash
cd village-app/frontend
npx serve .
# Open http://localhost:3001
```

## API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | /api/stats | Total counts |
| GET | /api/states | All states with village counts |
| GET | /api/districts?state=STATE | Districts for a state |
| GET | /api/subdistricts?district=D&state=S | Sub-districts |
| GET | /api/villages?state=S&district=D&page=1 | Paginated villages |
| GET | /api/search?q=query&limit=20 | Full-text search |
| GET | /api/village/:code | Single village detail |
| POST | /api/villages/add | Add new village |
| GET | /api/additions | All user-added villages |
| DELETE | /api/additions/:code | Remove user-added village |
| GET | /api/random | Random village |

## Features

- **Search** — Instant autocomplete across 457K villages
- **Hierarchy** — Village → Sub-District → District → State
- **Explore** — Browse by state/district/sub-district with pagination
- **History** — Last 50 searches stored in localStorage
- **Add Village** — Submit villages missing from the database
- **Deep links** — Share any village via URL (?v=CODE)
- **API preview** — Live JSON response shown for every search
- **User additions** — Persisted in additions.json on the server

import express from 'express';
import cors from 'cors';
import { createReadStream } from 'fs';
import { parse } from 'csv-parse';
import { readFileSync, writeFileSync, existsSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import rateLimit from 'express-rate-limit';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(cors());
app.use(express.json());

// ── Rate limiter ──────────────────────────────────────────────────────
const limiter = rateLimit({ windowMs: 60_000, max: 200, message: { error: 'Too many requests' } });
app.use('/api/', limiter);

// ── Data store ───────────────────────────────────────────────────────
let VILLAGES = [];        // all rows from CSV
let USER_ADDITIONS = [];  // added by users (persisted in additions.json)
const ADDITIONS_FILE = path.join(__dirname, 'data', 'additions.json');

// Load user additions from disk
function loadAdditions() {
  if (existsSync(ADDITIONS_FILE)) {
    USER_ADDITIONS = JSON.parse(readFileSync(ADDITIONS_FILE, 'utf8'));
  }
}
function saveAdditions() {
  writeFileSync(ADDITIONS_FILE, JSON.stringify(USER_ADDITIONS, null, 2));
}

// Load CSV into memory
function loadCSV() {
  return new Promise((resolve, reject) => {
    const rows = [];
    createReadStream(path.join(__dirname, 'data', 'villages.csv'))
      .pipe(parse({ columns: true, skip_empty_lines: true, trim: true }))
      .on('data', row => {
        if (
          row['MDDS PLCN'] && row['MDDS PLCN'] !== '000000' &&
          row['MDDS DTC']  && row['MDDS DTC']  !== '000' &&
          row['MDDS Sub_DT'] && row['MDDS Sub_DT'] !== '00000' &&
          row['Area Name']?.trim()
        ) {
          rows.push({
            code:        row['MDDS PLCN'].trim(),
            village:     row['Area Name'].trim(),
            subdistrict: row['SUB-DISTRICT NAME'].trim(),
            subcode:     row['MDDS Sub_DT'].trim(),
            district:    row['DISTRICT NAME'].trim(),
            distcode:    row['MDDS DTC'].trim(),
            state:       row['STATE NAME'].trim(),
            statecode:   row['MDDS STC'].trim(),
            source:      'official',
          });
        }
      })
      .on('end', () => resolve(rows))
      .on('error', reject);
  });
}

// ── Boot ─────────────────────────────────────────────────────────────
async function boot() {
  console.log('Loading CSV data...');
  VILLAGES = await loadCSV();
  loadAdditions();
  console.log(`✓ Loaded ${VILLAGES.length} villages + ${USER_ADDITIONS.length} user additions`);
}

// ── Helper: merge official + user data ──────────────────────────────
function allData() {
  return [...VILLAGES, ...USER_ADDITIONS];
}

// ── Helper: simple fuzzy match ───────────────────────────────────────
function matches(str, q) {
  return str?.toLowerCase().includes(q.toLowerCase());
}

// ════════════════════════════════════════════════════════════════════
// ROUTES
// ════════════════════════════════════════════════════════════════════

// GET /api/stats — overall counts
app.get('/api/stats', (req, res) => {
  const data = allData();
  const states = new Set(data.map(r => r.state)).size;
  const districts = new Set(data.map(r => r.distcode)).size;
  const subdistricts = new Set(data.map(r => r.subcode)).size;
  res.json({
    villages: data.length,
    states,
    districts,
    subdistricts,
    userAdded: USER_ADDITIONS.length,
  });
});

// GET /api/states — list all states
app.get('/api/states', (req, res) => {
  const data = allData();
  const map = {};
  data.forEach(r => {
    if (!map[r.statecode]) {
      map[r.statecode] = { code: r.statecode, name: r.state, villages: 0, districts: new Set() };
    }
    map[r.statecode].villages++;
    map[r.statecode].districts.add(r.distcode);
  });
  const result = Object.values(map).map(s => ({
    code: s.code, name: s.name,
    villages: s.villages, districts: s.districts.size,
  })).sort((a, b) => a.name.localeCompare(b.name));
  res.json(result);
});

// GET /api/districts?state=STATE_NAME
app.get('/api/districts', (req, res) => {
  const { state } = req.query;
  if (!state) return res.status(400).json({ error: 'state param required' });
  const data = allData().filter(r => r.state.toLowerCase() === state.toLowerCase());
  const map = {};
  data.forEach(r => {
    if (!map[r.distcode]) map[r.distcode] = { code: r.distcode, name: r.district, villages: 0 };
    map[r.distcode].villages++;
  });
  res.json(Object.values(map).sort((a, b) => a.name.localeCompare(b.name)));
});

// GET /api/subdistricts?district=DIST_NAME&state=STATE_NAME
app.get('/api/subdistricts', (req, res) => {
  const { district, state } = req.query;
  if (!district) return res.status(400).json({ error: 'district param required' });
  let data = allData().filter(r => r.district.toLowerCase() === district.toLowerCase());
  if (state) data = data.filter(r => r.state.toLowerCase() === state.toLowerCase());
  const map = {};
  data.forEach(r => {
    if (!map[r.subcode]) map[r.subcode] = { code: r.subcode, name: r.subdistrict, villages: 0 };
    map[r.subcode].villages++;
  });
  res.json(Object.values(map).sort((a, b) => a.name.localeCompare(b.name)));
});

// GET /api/villages?subdistrict=NAME&district=NAME&state=NAME&page=1&limit=50
app.get('/api/villages', (req, res) => {
  const { subdistrict, district, state, page = 1, limit = 50 } = req.query;
  let data = allData();
  if (state)       data = data.filter(r => r.state.toLowerCase() === state.toLowerCase());
  if (district)    data = data.filter(r => r.district.toLowerCase() === district.toLowerCase());
  if (subdistrict) data = data.filter(r => r.subdistrict.toLowerCase() === subdistrict.toLowerCase());
  const total = data.length;
  const start = (parseInt(page) - 1) * parseInt(limit);
  res.json({ total, page: parseInt(page), data: data.slice(start, start + parseInt(limit)) });
});

// GET /api/search?q=query&state=filter&limit=20
app.get('/api/search', (req, res) => {
  const { q, state, limit = 20 } = req.query;
  if (!q || q.trim().length < 2) return res.json([]);
  const start = Date.now();
  let data = allData();
  if (state) data = data.filter(r => r.state.toLowerCase() === state.toLowerCase());
  const results = data
    .filter(r =>
      matches(r.village, q) ||
      matches(r.subdistrict, q) ||
      matches(r.district, q)
    )
    .slice(0, parseInt(limit));
  res.json({ results, took: Date.now() - start, total: results.length });
});

// GET /api/village/:code — single village detail
app.get('/api/village/:code', (req, res) => {
  const row = allData().find(r => r.code === req.params.code);
  if (!row) return res.status(404).json({ error: 'Village not found' });
  res.json(row);
});

// POST /api/villages/add — add new village
app.post('/api/villages/add', (req, res) => {
  const { village, subdistrict, district, state, note } = req.body;
  if (!village || !district || !state) {
    return res.status(400).json({ error: 'village, district and state are required' });
  }
  // Check duplicate
  const exists = allData().find(r =>
    r.village.toLowerCase() === village.toLowerCase() &&
    r.district.toLowerCase() === district.toLowerCase() &&
    r.state.toLowerCase() === state.toLowerCase()
  );
  if (exists) return res.status(409).json({ error: 'Village already exists', existing: exists });

  const newVillage = {
    code:        'USR' + Date.now(),
    village:     village.trim(),
    subdistrict: (subdistrict || district).trim(),
    subcode:     'USR',
    district:    district.trim(),
    distcode:    'USR',
    state:       state.trim(),
    statecode:   'USR',
    source:      'user',
    note:        note || '',
    addedAt:     new Date().toISOString(),
  };
  USER_ADDITIONS.push(newVillage);
  saveAdditions();
  res.status(201).json({ message: 'Village added successfully', village: newVillage });
});

// GET /api/additions — all user-added villages
app.get('/api/additions', (req, res) => {
  res.json({ total: USER_ADDITIONS.length, data: USER_ADDITIONS });
});

// DELETE /api/additions/:code — remove a user-added village
app.delete('/api/additions/:code', (req, res) => {
  const idx = USER_ADDITIONS.findIndex(r => r.code === req.params.code);
  if (idx === -1) return res.status(404).json({ error: 'Not found' });
  const removed = USER_ADDITIONS.splice(idx, 1)[0];
  saveAdditions();
  res.json({ message: 'Removed', village: removed });
});

// GET /api/random — random village (fun feature)
app.get('/api/random', (req, res) => {
  const data = allData();
  const row = data[Math.floor(Math.random() * data.length)];
  res.json(row);
});

// ── Start server ─────────────────────────────────────────────────────
await boot();
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`✓ Server running on http://localhost:${PORT}`));

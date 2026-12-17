// Fodrász-időpontfoglaló REST API – Express + PostgreSQL
const express = require('express');
const { Pool } = require('pg');
const fs = require('fs');
const os = require('os');

const PORT = Number(process.env.PORT || 3000);
const HOST = os.hostname(); // a konténer neve: ebből látszik, melyik replika válaszolt

// ---------- Üzleti szabályok ----------
const SERVICES = [
  'Női hajvágás',
  'Férfi hajvágás',
  'Hajfestés',
  'Szakállvágás',
  'Hajmosás és szárítás',
];
const OPEN_HOUR = 9;     // nyitás
const CLOSE_HOUR = 18;   // zárás (az utolsó időpont 17:30)
const SLOT_MINUTES = 30; // egy időpont hossza
const TIME_ZONE = 'Europe/Budapest';

// ---------- Adatbázis-kapcsolat ----------
function readSecret(fileVar, plainVar) {
  const file = process.env[fileVar];
  if (file && fs.existsSync(file)) return fs.readFileSync(file, 'utf8').trim();
  return process.env[plainVar];
}

const pool = new Pool({
  host: process.env.DB_HOST || 'db',
  port: Number(process.env.DB_PORT || 5432),
  user: process.env.DB_USER || 'todo',
  database: process.env.DB_NAME || 'todo',
  password: readSecret('DB_PASSWORD_FILE', 'DB_PASSWORD'),
  max: 5,
});

// Induláskor létrehozzuk a táblát. A UNIQUE (slot) tiltja a dupla foglalást.
async function initDb(retries = 30) {
  for (let i = 1; i <= retries; i++) {
    try {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS bookings (
          id            SERIAL PRIMARY KEY,
          customer_name VARCHAR(60)  NOT NULL,
          service       VARCHAR(40)  NOT NULL,
          slot          TIMESTAMP    NOT NULL UNIQUE,
          created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
        )`);
      console.log('Adatbázis kész.');
      return;
    } catch (err) {
      console.log(`Adatbázis még nem elérhető (${i}/${retries}): ${err.message}`);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  throw new Error('Az adatbázis nem érhető el.');
}

// ---------- Segédfüggvények az időpontokhoz ----------

// A mostani budapesti idő "ÉÉÉÉ-HH-NN ÓÓ:PP" formában (a konténer UTC-ben fut)
function nowInBudapest() {
  return new Date()
    .toLocaleString('sv-SE', { timeZone: TIME_ZONE })
    .slice(0, 16);
}

// Érvényes-e a dátum (ÉÉÉÉ-HH-NN), és ha igen, a hét hányadik napja (0 = vasárnap)
function weekdayOf(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const [y, m, d] = date.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return dt.getUTCDay();
}

// Az adott nap összes időpontja a nyitvatartás szerint (vasárnap: üres lista)
function allSlots(date) {
  const wd = weekdayOf(date);
  if (wd === null || wd === 0) return [];
  const slots = [];
  for (let min = OPEN_HOUR * 60; min < CLOSE_HOUR * 60; min += SLOT_MINUTES) {
    const hh = String(Math.floor(min / 60)).padStart(2, '0');
    const mm = String(min % 60).padStart(2, '0');
    slots.push(`${hh}:${mm}`);
  }
  return slots;
}

// ---------- Az alkalmazás ----------
const app = express();
app.use(express.json({ limit: '10kb' }));
app.use((req, res, next) => {
  res.set('X-Served-By', HOST);
  next();
});

// Healthcheck
app.get('/health', (req, res) => res.json({ status: 'ok', host: HOST }));

// A választható szolgáltatások listája
app.get('/api/services', (req, res) => {
  res.json({ servedBy: HOST, services: SERVICES });
});

// Egy adott nap szabad időpontjai: /api/slots?date=2027-01-15
app.get('/api/slots', async (req, res, next) => {
  try {
    const date = String(req.query.date || '');
    if (weekdayOf(date) === null) {
      return res.status(400).json({ servedBy: HOST, error: 'Hibás dátum.' });
    }
    const now = nowInBudapest();
    const { rows } = await pool.query(
      `SELECT to_char(slot, 'HH24:MI') AS time FROM bookings WHERE slot::date = $1::date`,
      [date]);
    const booked = new Set(rows.map((r) => r.time));
    const free = allSlots(date).filter((t) => !booked.has(t) && `${date} ${t}` > now);
    res.json({ servedBy: HOST, date, closed: allSlots(date).length === 0, slots: free });
  } catch (err) { next(err); }
});

// A közelgő foglalások időrendben
app.get('/api/bookings', async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, customer_name, service, to_char(slot, 'YYYY-MM-DD HH24:MI') AS slot
         FROM bookings
        WHERE slot >= $1::timestamp
        ORDER BY slot
        LIMIT 100`,
      [nowInBudapest()]);
    res.json({ servedBy: HOST, bookings: rows });
  } catch (err) { next(err); }
});

// Új foglalás
app.post('/api/bookings', async (req, res, next) => {
  try {
    const name = String(req.body?.name ?? '').trim();
    const service = String(req.body?.service ?? '');
    const date = String(req.body?.date ?? '');
    const time = String(req.body?.time ?? '');

    if (name.length < 2 || name.length > 60) {
      return res.status(400).json({ servedBy: HOST, error: 'A név 2–60 karakter legyen.' });
    }
    if (!SERVICES.includes(service)) {
      return res.status(400).json({ servedBy: HOST, error: 'Ismeretlen szolgáltatás.' });
    }
    if (!allSlots(date).includes(time)) {
      return res.status(400).json({ servedBy: HOST, error: 'Erre a napra vagy időpontra nem lehet foglalni.' });
    }
    if (`${date} ${time}` <= nowInBudapest()) {
      return res.status(400).json({ servedBy: HOST, error: 'Múltbeli időpontra nem lehet foglalni.' });
    }

    const { rows } = await pool.query(
      `INSERT INTO bookings (customer_name, service, slot)
       VALUES ($1, $2, $3::timestamp)
       RETURNING id, customer_name, service, to_char(slot, 'YYYY-MM-DD HH24:MI') AS slot`,
      [name, service, `${date} ${time}`]);
    res.status(201).json({ servedBy: HOST, booking: rows[0] });
  } catch (err) {
    // 23505 = egyediségi megkötés sérült: valaki közben már lefoglalta ezt az időpontot
    if (err.code === '23505') {
      return res.status(409).json({ servedBy: HOST, error: 'Ez az időpont már foglalt.' });
    }
    next(err);
  }
});

// Foglalás lemondása
app.delete('/api/bookings/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ servedBy: HOST, error: 'Hibás azonosító.' });
    const { rowCount } = await pool.query('DELETE FROM bookings WHERE id = $1', [id]);
    if (rowCount === 0) return res.status(404).json({ servedBy: HOST, error: 'Nincs ilyen foglalás.' });
    res.json({ servedBy: HOST, deleted: id });
  } catch (err) { next(err); }
});

// Hibakezelés: a részleteket csak naplózzuk, a kliensnek általános üzenet megy
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ servedBy: HOST, error: 'Szerverhiba.' });
});

let server;
initDb()
  .then(() => {
    server = app.listen(PORT, () => console.log(`Backend fut: ${HOST}:${PORT}`));
  })
  .catch((err) => {
    console.error(err.message);
    process.exit(1);
  });

// Leállításkor (skálázás, frissítés) a Swarm SIGTERM-et küld: szabályosan zárunk
process.on('SIGTERM', () => {
  console.log('SIGTERM: leállás...');
  if (server) server.close(() => pool.end().then(() => process.exit(0)));
  else process.exit(0);
});
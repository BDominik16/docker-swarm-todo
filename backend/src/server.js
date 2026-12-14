// Feladatkezelő REST API – Express + PostgreSQL
const express = require('express');
const { Pool } = require('pg');
const fs = require('fs');
const os = require('os');

const PORT = Number(process.env.PORT || 3000);
const HOST = os.hostname(); // a konténer neve: ebből látszik, melyik replika válaszolt

// A jelszót Docker secretből (fájlból) olvassuk, ha van, különben környezeti változóból
function readSecret(fileVar, plainVar) {
  const file = process.env[fileVar];
  if (file && fs.existsSync(file)) return fs.readFileSync(file, 'utf8').trim();
  return process.env[plainVar];
}

const pool = new Pool({
  host: process.env.DB_HOST || 'db', // a Swarm service neve
  port: Number(process.env.DB_PORT || 5432),
  user: process.env.DB_USER || 'todo',
  database: process.env.DB_NAME || 'todo',
  password: readSecret('DB_PASSWORD_FILE', 'DB_PASSWORD'),
  max: 5,
});

// Induláskor létrehozzuk a táblát; ha a db még nem áll készen, újrapróbáljuk
async function initDb(retries = 30) {
  for (let i = 1; i <= retries; i++) {
    try {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS tasks (
          id         SERIAL PRIMARY KEY,
          title      VARCHAR(200) NOT NULL,
          done       BOOLEAN      NOT NULL DEFAULT FALSE,
          created_at TIMESTAMPTZ  NOT NULL DEFAULT NOW()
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

const app = express();
app.use(express.json({ limit: '10kb' }));
app.use((req, res, next) => {
  res.set('X-Served-By', HOST);
  next();
});

// Healthcheck: a folyamat él-e (a Swarm ez alapján dönt az újraindításról)
app.get('/health', (req, res) => res.json({ status: 'ok', host: HOST }));

// Feladatok listázása
app.get('/api/tasks', async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      'SELECT id, title, done, created_at FROM tasks ORDER BY id DESC');
    res.json({ servedBy: HOST, tasks: rows });
  } catch (err) { next(err); }
});

// Új feladat
app.post('/api/tasks', async (req, res, next) => {
  try {
    const title = String(req.body?.title ?? '').trim();
    if (title.length < 1 || title.length > 200) {
      return res.status(400).json({ servedBy: HOST, error: 'A cím 1–200 karakter legyen.' });
    }
    const { rows } = await pool.query(
      'INSERT INTO tasks (title) VALUES ($1) RETURNING id, title, done, created_at', [title]);
    res.status(201).json({ servedBy: HOST, task: rows[0] });
  } catch (err) { next(err); }
});

// Kész / nincs kész állapot váltása
app.patch('/api/tasks/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || typeof req.body?.done !== 'boolean') {
      return res.status(400).json({ servedBy: HOST, error: 'Hibás kérés.' });
    }
    const { rows } = await pool.query(
      'UPDATE tasks SET done = $1 WHERE id = $2 RETURNING id, title, done, created_at',
      [req.body.done, id]);
    if (rows.length === 0) return res.status(404).json({ servedBy: HOST, error: 'Nincs ilyen feladat.' });
    res.json({ servedBy: HOST, task: rows[0] });
  } catch (err) { next(err); }
});

// Feladat törlése
app.delete('/api/tasks/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ servedBy: HOST, error: 'Hibás azonosító.' });
    const { rowCount } = await pool.query('DELETE FROM tasks WHERE id = $1', [id]);
    if (rowCount === 0) return res.status(404).json({ servedBy: HOST, error: 'Nincs ilyen feladat.' });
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
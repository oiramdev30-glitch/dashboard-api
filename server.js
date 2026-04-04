const express = require('express');
const path = require('path');
const db = require('./database');

const app = express();

app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.sendStatus(200);
  next();
});

app.use(express.json());

app.get('/dashboard', (req, res) => {
  res.sendFile('/app/dashboard.html');
});

// TRACK
app.post('/track', (req, res) => {
  const { client_id, event_type } = req.body;
  if (!client_id || !event_type) return res.status(400).json({ error: 'Faltan datos' });
  db.prepare('INSERT INTO events (client_id, event_type) VALUES (?, ?)').run(client_id, event_type);
  res.json({ ok: true });
});

// CLIENTS
app.get('/clients', (req, res) => {
  res.json(db.prepare('SELECT * FROM clients').all());
});

app.post('/clients', (req, res) => {
  const { name, business_type, landing_url, whatsapp_number, color } = req.body;
  const result = db.prepare(
    'INSERT INTO clients (name, business_type, landing_url, whatsapp_number, color) VALUES (?, ?, ?, ?, ?)'
  ).run(name, business_type, landing_url, whatsapp_number, color || '#4f8fff');
  res.json({ ok: true, id: result.lastInsertRowid });
});

app.put('/clients/:id', (req, res) => {
  const { name, business_type, landing_url, whatsapp_number, color, bot_active, hosting_active } = req.body;
  db.prepare(`
    UPDATE clients SET name=?, business_type=?, landing_url=?, whatsapp_number=?, color=?, bot_active=?, hosting_active=?
    WHERE id=?
  `).run(name, business_type, landing_url, whatsapp_number, color, bot_active, hosting_active, req.params.id);
  res.json({ ok: true });
});

// STATS — total del mes
app.get('/stats/:id', (req, res) => {
  const stats = db.prepare(`
    SELECT event_type, COUNT(*) as total
    FROM events
    WHERE client_id = ?
    AND created_at >= date('now', 'start of month')
    GROUP BY event_type
  `).all(req.params.id);
  res.json(stats);
});

// STATS — por día del mes actual
app.get('/stats/daily/:id', (req, res) => {
  const stats = db.prepare(`
    SELECT date(created_at) as day, event_type, COUNT(*) as total
    FROM events
    WHERE client_id = ?
    AND created_at >= date('now', 'start of month')
    GROUP BY day, event_type
    ORDER BY day ASC
  `).all(req.params.id);
  res.json(stats);
});

// STATS — visitas de hoy
app.get('/stats/today/:id', (req, res) => {
  const stats = db.prepare(`
    SELECT event_type, COUNT(*) as total
    FROM events
    WHERE client_id = ?
    AND date(created_at) = date('now')
    GROUP BY event_type
  `).all(req.params.id);
  res.json(stats);
});

// NOTES
app.get('/notes/:id', (req, res) => {
  res.json(db.prepare('SELECT * FROM notes WHERE client_id = ? ORDER BY created_at DESC').all(req.params.id));
});

app.post('/notes', (req, res) => {
  const { client_id, content } = req.body;
  const result = db.prepare('INSERT INTO notes (client_id, content) VALUES (?, ?)').run(client_id, content);
  res.json({ ok: true, id: result.lastInsertRowid });
});

app.put('/notes/:id', (req, res) => {
  db.prepare('UPDATE notes SET done=? WHERE id=?').run(req.body.done, req.params.id);
  res.json({ ok: true });
});

app.delete('/notes/:id', (req, res) => {
  db.prepare('DELETE FROM notes WHERE id=?').run(req.params.id);
  res.json({ ok: true });
});

app.listen(3000, () => console.log('API corriendo en puerto 3000'));

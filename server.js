const express = require('express');
const path = require('path');
const db = require('./database');

const app = express();

app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.sendStatus(200);
  next();
});

app.use(express.json());
app.use(express.static('/app'));

app.get('/dashboard', (req, res) => {
  res.sendFile('/app/dashboard.html');
});

app.post('/track', (req, res) => {
  const { client_id, event_type } = req.body;
  if (!client_id || !event_type) {
    return res.status(400).json({ error: 'Faltan datos' });
  }
  db.prepare('INSERT INTO events (client_id, event_type) VALUES (?, ?)')
    .run(client_id, event_type);
  res.json({ ok: true });
});

app.get('/clients', (req, res) => {
  const clients = db.prepare('SELECT * FROM clients').all();
  res.json(clients);
});

app.post('/clients', (req, res) => {
  const { name, business_type, landing_url, whatsapp_number } = req.body;
  const result = db.prepare(
    'INSERT INTO clients (name, business_type, landing_url, whatsapp_number) VALUES (?, ?, ?, ?)'
  ).run(name, business_type, landing_url, whatsapp_number);
  res.json({ ok: true, id: result.lastInsertRowid });
});

app.get('/stats/:id', (req, res) => {
  const { id } = req.params;
  const stats = db.prepare(`
    SELECT event_type, COUNT(*) as total
    FROM events
    WHERE client_id = ?
    AND created_at >= date('now', 'start of month')
    GROUP BY event_type
  `).all(id);
  res.json(stats);
});

app.get('/notes/:id', (req, res) => {
  const notes = db.prepare('SELECT * FROM notes WHERE client_id = ? ORDER BY created_at DESC').all(req.params.id);
  res.json(notes);
});

app.post('/notes', (req, res) => {
  const { client_id, content } = req.body;
  db.prepare('INSERT INTO notes (client_id, content) VALUES (?, ?)').run(client_id, content);
  res.json({ ok: true });
});

app.listen(3000, () => console.log('API corriendo en puerto 3000'));

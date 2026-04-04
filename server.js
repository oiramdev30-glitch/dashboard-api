const express = require('express');
const db = require('./database');

const app = express();

// ─── CORS ────────────────────────────────────────────────────────────────────
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') return res.sendStatus(200);
  next();
});
app.use(express.json());

// ─── CONFIG ──────────────────────────────────────────────────────────────────
// Cambia el PIN en la variable de entorno DASHBOARD_PIN en Easypanel.
// Si no hay variable de entorno, usa '1783' como default.
const PIN = process.env.DASHBOARD_PIN || '1783';

// Token de sesión: se genera al arrancar el servidor.
// Si reinicias el servidor, los usuarios tienen que volver a iniciar sesión (normal).
const SESSION_TOKEN = 'cmd-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
console.log('🔑 Servidor listo. Token de sesión generado.');

// ─── RATE LIMITING (intentos de login) ───────────────────────────────────────
const loginAttempts = new Map(); // ip → { count, blockedAt }
const MAX_ATTEMPTS = 5;
const BLOCK_MS = 5 * 60 * 1000; // 5 minutos

// ─── MIDDLEWARE DE AUTENTICACIÓN ──────────────────────────────────────────────
function auth(req, res, next) {
  const header = req.headers['authorization'];
  if (header === `Bearer ${SESSION_TOKEN}`) return next();
  res.status(401).json({ error: 'No autorizado' });
}

// ─── DASHBOARD HTML ───────────────────────────────────────────────────────────
app.get('/dashboard', (req, res) => {
  res.sendFile('/app/dashboard.html');
});

// ─── LOGIN ────────────────────────────────────────────────────────────────────
app.post('/auth/login', (req, res) => {
  const { pin } = req.body;
  const ip = req.ip || 'unknown';
  const now = Date.now();

  const rec = loginAttempts.get(ip);

  // ¿Está bloqueado?
  if (rec?.blocked) {
    const elapsed = now - rec.blockedAt;
    if (elapsed < BLOCK_MS) {
      const segundos = Math.ceil((BLOCK_MS - elapsed) / 1000);
      return res.status(429).json({
        error: `Demasiados intentos. Espera ${segundos} segundos.`,
        blocked: true,
        seconds: segundos
      });
    }
    // Bloqueo expirado, limpiamos
    loginAttempts.delete(ip);
  }

  if (pin === PIN) {
    loginAttempts.delete(ip); // éxito: limpiar conteo
    return res.json({ ok: true, token: SESSION_TOKEN });
  }

  // PIN incorrecto: incrementar conteo
  const count = (rec?.count || 0) + 1;
  const blocked = count >= MAX_ATTEMPTS;
  loginAttempts.set(ip, { count, blocked, blockedAt: blocked ? now : null });

  const restantes = MAX_ATTEMPTS - count;
  res.status(401).json({
    error: blocked
      ? 'Cuenta bloqueada por 5 minutos.'
      : `PIN incorrecto. ${restantes} intento${restantes !== 1 ? 's' : ''} restante${restantes !== 1 ? 's' : ''}.`,
    blocked
  });
});

// ─── TRACK (público — lo usan las landing pages de los clientes) ──────────────
app.post('/track', (req, res) => {
  const { client_id, event_type } = req.body;
  if (!client_id || !event_type) return res.status(400).json({ error: 'Faltan datos' });
  db.prepare('INSERT INTO events (client_id, event_type) VALUES (?, ?)').run(client_id, event_type);
  res.json({ ok: true });
});

// ─── RESUMEN GLOBAL (todos los clientes + stats en UNA sola petición) ─────────
// Antes se hacían 3 peticiones por cliente. Ahora una petición devuelve todo.
app.get('/clients/summary', auth, (req, res) => {
  const clients = db.prepare('SELECT * FROM clients ORDER BY name ASC').all();

  const result = clients.map(cl => {
    const getTotal = (arr, type) => arr.find(s => s.event_type === type)?.total || 0;

    const statsMonth = db.prepare(`
      SELECT event_type, COUNT(*) as total FROM events
      WHERE client_id = ? AND created_at >= date('now','start of month')
      GROUP BY event_type
    `).all(cl.id);

    const statsLastMonth = db.prepare(`
      SELECT event_type, COUNT(*) as total FROM events
      WHERE client_id = ?
        AND created_at >= date('now','start of month','-1 month')
        AND created_at <  date('now','start of month')
      GROUP BY event_type
    `).all(cl.id);

    const statsToday = db.prepare(`
      SELECT event_type, COUNT(*) as total FROM events
      WHERE client_id = ? AND date(created_at) = date('now')
      GROUP BY event_type
    `).all(cl.id);

    const statsYesterday = db.prepare(`
      SELECT event_type, COUNT(*) as total FROM events
      WHERE client_id = ? AND date(created_at) = date('now','-1 day')
      GROUP BY event_type
    `).all(cl.id);

    const latestNote = db.prepare(
      'SELECT content FROM notes WHERE client_id = ? AND done = 0 ORDER BY priority DESC, created_at DESC LIMIT 1'
    ).get(cl.id);

    return {
      ...cl,
      stats: {
        pageviews:            getTotal(statsMonth,     'pageview'),
        whatsapp:             getTotal(statsMonth,     'whatsapp_click'),
        leads:                getTotal(statsMonth,     'form_submit'),
        pageviews_today:      getTotal(statsToday,     'pageview'),
        pageviews_yesterday:  getTotal(statsYesterday, 'pageview'),
        pageviews_last_month: getTotal(statsLastMonth, 'pageview'),
        leads_last_month:     getTotal(statsLastMonth, 'form_submit'),
      },
      latest_note: latestNote?.content || null
    };
  });

  res.json(result);
});

// ─── CLIENTES CRUD ────────────────────────────────────────────────────────────
app.get('/clients', auth, (req, res) => {
  res.json(db.prepare('SELECT * FROM clients ORDER BY name ASC').all());
});

app.post('/clients', auth, (req, res) => {
  const { name, business_type, landing_url, whatsapp_number, color } = req.body;
  if (!name) return res.status(400).json({ error: 'El nombre es obligatorio' });
  const result = db.prepare(
    'INSERT INTO clients (name, business_type, landing_url, whatsapp_number, color) VALUES (?, ?, ?, ?, ?)'
  ).run(name, business_type || '', landing_url || '', whatsapp_number || '', color || '#3b82f6');
  res.json({ ok: true, id: result.lastInsertRowid });
});

app.put('/clients/:id', auth, (req, res) => {
  const { name, business_type, landing_url, whatsapp_number, color, bot_active, hosting_active } = req.body;
  const current = db.prepare('SELECT * FROM clients WHERE id = ?').get(req.params.id);

  // Registrar cambios en el historial automáticamente
  if (current) {
    if (Number(current.bot_active) !== Number(bot_active)) {
      db.prepare('INSERT INTO changelog (client_id, field, old_value, new_value) VALUES (?, ?, ?, ?)')
        .run(req.params.id, 'Bot WhatsApp', current.bot_active ? 'Activo' : 'Inactivo', bot_active ? 'Activo' : 'Inactivo');
    }
    if (Number(current.hosting_active) !== Number(hosting_active)) {
      db.prepare('INSERT INTO changelog (client_id, field, old_value, new_value) VALUES (?, ?, ?, ?)')
        .run(req.params.id, 'Hosting', current.hosting_active ? 'Activo' : 'Inactivo', hosting_active ? 'Activo' : 'Inactivo');
    }
  }

  db.prepare(`
    UPDATE clients
    SET name=?, business_type=?, landing_url=?, whatsapp_number=?, color=?, bot_active=?, hosting_active=?
    WHERE id=?
  `).run(name, business_type, landing_url, whatsapp_number, color, bot_active, hosting_active, req.params.id);

  res.json({ ok: true });
});

app.delete('/clients/:id', auth, (req, res) => {
  const id = req.params.id;
  // Borramos todo lo relacionado al cliente antes de borrar el cliente
  db.prepare('DELETE FROM events    WHERE client_id = ?').run(id);
  db.prepare('DELETE FROM notes     WHERE client_id = ?').run(id);
  db.prepare('DELETE FROM changelog WHERE client_id = ?').run(id);
  db.prepare('DELETE FROM clients   WHERE id = ?').run(id);
  res.json({ ok: true });
});

// ─── STATS ────────────────────────────────────────────────────────────────────
app.get('/stats/:id', auth, (req, res) => {
  const stats = db.prepare(`
    SELECT event_type, COUNT(*) as total FROM events
    WHERE client_id = ? AND created_at >= date('now','start of month')
    GROUP BY event_type
  `).all(req.params.id);
  res.json(stats);
});

app.get('/stats/daily/:id', auth, (req, res) => {
  const stats = db.prepare(`
    SELECT date(created_at) as day, event_type, COUNT(*) as total
    FROM events
    WHERE client_id = ? AND created_at >= date('now','start of month')
    GROUP BY day, event_type ORDER BY day ASC
  `).all(req.params.id);
  res.json(stats);
});

app.get('/stats/today/:id', auth, (req, res) => {
  const stats = db.prepare(`
    SELECT event_type, COUNT(*) as total FROM events
    WHERE client_id = ? AND date(created_at) = date('now')
    GROUP BY event_type
  `).all(req.params.id);
  res.json(stats);
});

// ─── EXPORT CSV ───────────────────────────────────────────────────────────────
app.get('/stats/export/:id', auth, (req, res) => {
  const client = db.prepare('SELECT * FROM clients WHERE id = ?').get(req.params.id);
  const rows = db.prepare(`
    SELECT date(created_at) as dia, event_type as evento, COUNT(*) as total
    FROM events WHERE client_id = ?
    GROUP BY dia, evento ORDER BY dia DESC
  `).all(req.params.id);

  let csv = 'Dia,Evento,Total\n';
  rows.forEach(r => { csv += `${r.dia},${r.evento},${r.total}\n`; });

  const filename = encodeURIComponent((client?.name || 'cliente').replace(/\s+/g, '_'));
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}-stats.csv"`);
  res.send('\uFEFF' + csv); // BOM para que Excel lo abra bien
});

// ─── NOTAS ────────────────────────────────────────────────────────────────────
app.get('/notes/:id', auth, (req, res) => {
  res.json(
    db.prepare('SELECT * FROM notes WHERE client_id = ? ORDER BY done ASC, priority DESC, created_at DESC').all(req.params.id)
  );
});

app.post('/notes', auth, (req, res) => {
  const { client_id, content, priority } = req.body;
  if (!client_id || !content) return res.status(400).json({ error: 'Faltan datos' });
  const result = db.prepare('INSERT INTO notes (client_id, content, priority) VALUES (?, ?, ?)')
    .run(client_id, content, priority ?? 0);
  res.json({ ok: true, id: result.lastInsertRowid });
});

app.put('/notes/:id', auth, (req, res) => {
  db.prepare('UPDATE notes SET done=? WHERE id=?').run(req.body.done, req.params.id);
  res.json({ ok: true });
});

app.delete('/notes/:id', auth, (req, res) => {
  db.prepare('DELETE FROM notes WHERE id=?').run(req.params.id);
  res.json({ ok: true });
});

// ─── HISTORIAL DE CAMBIOS ─────────────────────────────────────────────────────
app.get('/changelog/:id', auth, (req, res) => {
  res.json(
    db.prepare('SELECT * FROM changelog WHERE client_id = ? ORDER BY created_at DESC LIMIT 30').all(req.params.id)
  );
});

// ─── START ────────────────────────────────────────────────────────────────────
app.listen(3000, () => {
  console.log('✅ API corriendo en puerto 3000');
  console.log(`🔐 PIN activo: ${PIN} (cámbialo con la variable de entorno DASHBOARD_PIN)`);
});

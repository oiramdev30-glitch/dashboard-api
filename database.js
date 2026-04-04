const Database = require('better-sqlite3');
const db = new Database('./dashboard.db');

db.exec(`
  CREATE TABLE IF NOT EXISTS clients (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    business_type TEXT,
    landing_url TEXT,
    whatsapp_number TEXT,
    color TEXT DEFAULT '#3b82f6',
    bot_active INTEGER DEFAULT 1,
    hosting_active INTEGER DEFAULT 1,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    client_id INTEGER,
    event_type TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (client_id) REFERENCES clients(id)
  );

  CREATE TABLE IF NOT EXISTS notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    client_id INTEGER,
    content TEXT,
    priority INTEGER DEFAULT 0,
    done INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (client_id) REFERENCES clients(id)
  );

  CREATE TABLE IF NOT EXISTS changelog (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    client_id INTEGER,
    field TEXT,
    old_value TEXT,
    new_value TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (client_id) REFERENCES clients(id)
  );
`);

// Migraciones para bases de datos ya existentes.
// Si el campo ya existe, SQLite lanza error — lo ignoramos con try/catch.
const migrations = [
  `ALTER TABLE clients ADD COLUMN color TEXT DEFAULT '#3b82f6'`,
  `ALTER TABLE notes ADD COLUMN priority INTEGER DEFAULT 0`,
  `ALTER TABLE notes ADD COLUMN done INTEGER DEFAULT 0`,
];
migrations.forEach(sql => { try { db.exec(sql); } catch (_) {} });

module.exports = db;

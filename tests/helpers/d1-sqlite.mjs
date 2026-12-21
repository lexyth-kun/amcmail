// Shim minimal API Cloudflare D1 di atas node:sqlite (in-memory) untuk unit test.
import { DatabaseSync } from 'node:sqlite';

class Statement {
  constructor(db, sql, params = []) {
    this.db = db;
    this.sql = sql;
    this.params = params;
  }
  bind(...params) {
    return new Statement(this.db, this.sql, params);
  }
  async first() {
    return this.db.prepare(this.sql).get(...this.params) ?? null;
  }
  async all() {
    return { results: this.db.prepare(this.sql).all(...this.params), success: true };
  }
  async run() {
    const info = this.db.prepare(this.sql).run(...this.params);
    return { success: true, meta: { changes: Number(info.changes), last_row_id: Number(info.lastInsertRowid) } };
  }
}

export function createD1() {
  const db = new DatabaseSync(':memory:');
  return {
    raw: db,
    prepare(sql) {
      return new Statement(db, sql);
    },
    async batch(statements) {
      // Sinkron penuh (tanpa await) agar atomik seperti D1 batch, walau dipanggil paralel.
      const out = [];
      db.exec('BEGIN');
      try {
        for (const st of statements) {
          const info = db.prepare(st.sql).run(...st.params);
          out.push({ success: true, meta: { changes: Number(info.changes) } });
        }
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
      return out;
    },
    async exec(sql) {
      db.exec(sql);
      return { count: 1 };
    },
  };
}

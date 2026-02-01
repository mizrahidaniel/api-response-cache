const Database = require('better-sqlite3');
const crypto = require('crypto');

class CacheStore {
  constructor(dbPath = './cache.db') {
    this.db = new Database(dbPath);
    this.initDatabase();
  }

  initDatabase() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS cache (
        key TEXT PRIMARY KEY,
        url TEXT NOT NULL,
        method TEXT NOT NULL,
        request_hash TEXT NOT NULL,
        status_code INTEGER NOT NULL,
        headers TEXT NOT NULL,
        body BLOB NOT NULL,
        cached_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        hit_count INTEGER DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS idx_url ON cache(url);
      CREATE INDEX IF NOT EXISTS idx_expires ON cache(expires_at);
    `);
  }

  generateKey(method, url, headers = {}, body = null) {
    const matchHeaders = ['authorization', 'content-type'];
    const relevantHeaders = Object.entries(headers)
      .filter(([k]) => matchHeaders.includes(k.toLowerCase()))
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${k}:${v}`)
      .join('|');
    
    const bodyHash = body ? crypto.createHash('md5').update(body).digest('hex') : '';
    const input = `${method}:${url}:${relevantHeaders}:${bodyHash}`;
    return crypto.createHash('sha256').update(input).digest('hex');
  }

  get(key) {
    const now = Date.now();
    const row = this.db.prepare(`
      SELECT * FROM cache WHERE key = ? AND expires_at > ?
    `).get(key, now);

    if (!row) return null;

    // Increment hit count
    this.db.prepare('UPDATE cache SET hit_count = hit_count + 1 WHERE key = ?').run(key);

    return {
      statusCode: row.status_code,
      headers: JSON.parse(row.headers),
      body: row.body,
      cachedAt: row.cached_at,
      expiresAt: row.expires_at,
      hitCount: row.hit_count + 1
    };
  }

  set(key, url, method, requestHash, response, ttl) {
    const now = Date.now();
    const expiresAt = now + (ttl * 1000);

    this.db.prepare(`
      INSERT OR REPLACE INTO cache 
      (key, url, method, request_hash, status_code, headers, body, cached_at, expires_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      key,
      url,
      method,
      requestHash,
      response.statusCode,
      JSON.stringify(response.headers),
      response.body,
      now,
      expiresAt
    );
  }

  invalidate(pattern) {
    const result = this.db.prepare(`
      DELETE FROM cache WHERE url LIKE ?
    `).run(`%${pattern}%`);
    return result.changes;
  }

  clear() {
    const result = this.db.prepare('DELETE FROM cache').run();
    return result.changes;
  }

  stats() {
    const stats = this.db.prepare(`
      SELECT 
        COUNT(*) as total_entries,
        SUM(hit_count) as total_hits,
        SUM(LENGTH(body)) as total_size,
        MIN(cached_at) as oldest_entry,
        MAX(cached_at) as newest_entry
      FROM cache WHERE expires_at > ?
    `).get(Date.now());

    const topEndpoints = this.db.prepare(`
      SELECT url, hit_count, cached_at
      FROM cache 
      WHERE expires_at > ?
      ORDER BY hit_count DESC 
      LIMIT 10
    `).all(Date.now());

    return { ...stats, topEndpoints };
  }

  cleanup() {
    const result = this.db.prepare('DELETE FROM cache WHERE expires_at <= ?').run(Date.now());
    return result.changes;
  }

  close() {
    this.db.close();
  }
}

module.exports = CacheStore;

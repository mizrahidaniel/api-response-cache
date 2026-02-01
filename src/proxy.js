const http = require('http');
const https = require('https');
const { URL } = require('url');
const CacheStore = require('./cache');

class CacheProxy {
  constructor(config = {}) {
    this.config = {
      port: config.port || 8080,
      defaultTTL: config.defaultTTL || 3600,
      dbPath: config.dbPath || './cache.db',
      endpoints: config.endpoints || [],
      verbose: config.verbose || false
    };
    this.cache = new CacheStore(this.config.dbPath);
    this.stats = { requests: 0, hits: 0, misses: 0 };
  }

  getTTL(url) {
    for (const endpoint of this.config.endpoints) {
      const pattern = endpoint.pattern.replace(/\*/g, '.*');
      const regex = new RegExp(pattern);
      if (regex.test(url)) {
        return endpoint.ttl || this.config.defaultTTL;
      }
    }
    return this.config.defaultTTL;
  }

  isCacheable(method, statusCode) {
    return method === 'GET' && statusCode >= 200 && statusCode < 300;
  }

  async forwardRequest(targetUrl, method, headers, body) {
    return new Promise((resolve, reject) => {
      const url = new URL(targetUrl);
      const protocol = url.protocol === 'https:' ? https : http;
      
      const options = {
        hostname: url.hostname,
        port: url.port,
        path: url.pathname + url.search,
        method,
        headers: { ...headers, host: url.hostname }
      };

      delete options.headers['proxy-connection'];

      const req = protocol.request(options, (res) => {
        const chunks = [];
        res.on('data', chunk => chunks.push(chunk));
        res.on('end', () => {
          resolve({
            statusCode: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks)
          });
        });
      });

      req.on('error', reject);
      if (body) req.write(body);
      req.end();
    });
  }

  handleRequest(req, res) {
    this.stats.requests++;
    
    const targetUrl = req.url.startsWith('http') 
      ? req.url 
      : `http://${req.headers.host}${req.url}`;
    
    const cacheKey = this.cache.generateKey(
      req.method,
      targetUrl,
      req.headers
    );

    // Try cache first
    if (req.method === 'GET') {
      const cached = this.cache.get(cacheKey);
      if (cached) {
        this.stats.hits++;
        if (this.config.verbose) {
          console.log(`[CACHE HIT] ${req.method} ${targetUrl} (hit #${cached.hitCount})`);
        }
        res.writeHead(cached.statusCode, {
          ...cached.headers,
          'X-Cache': 'HIT',
          'X-Cache-Age': Math.floor((Date.now() - cached.cachedAt) / 1000)
        });
        res.end(cached.body);
        return;
      }
    }

    // Cache miss - forward request
    this.stats.misses++;
    if (this.config.verbose) {
      console.log(`[CACHE MISS] ${req.method} ${targetUrl}`);
    }

    let body = [];
    req.on('data', chunk => body.push(chunk));
    req.on('end', async () => {
      body = Buffer.concat(body);
      
      try {
        const response = await this.forwardRequest(
          targetUrl,
          req.method,
          req.headers,
          body
        );

        // Cache if appropriate
        if (this.isCacheable(req.method, response.statusCode)) {
          const ttl = this.getTTL(targetUrl);
          this.cache.set(cacheKey, targetUrl, req.method, '', response, ttl);
          if (this.config.verbose) {
            console.log(`[CACHED] ${targetUrl} (TTL: ${ttl}s)`);
          }
        }

        res.writeHead(response.statusCode, {
          ...response.headers,
          'X-Cache': 'MISS'
        });
        res.end(response.body);
      } catch (error) {
        console.error(`[ERROR] ${req.method} ${targetUrl}:`, error.message);
        res.writeHead(502, { 'Content-Type': 'text/plain' });
        res.end('Bad Gateway: ' + error.message);
      }
    });
  }

  start() {
    this.server = http.createServer((req, res) => {
      // Special endpoints
      if (req.url === '/_cache/stats') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          ...this.stats,
          hitRate: this.stats.requests > 0 ? (this.stats.hits / this.stats.requests * 100).toFixed(2) : 0,
          cache: this.cache.stats()
        }, null, 2));
        return;
      }

      if (req.url === '/_cache/clear' && req.method === 'POST') {
        const cleared = this.cache.clear();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ cleared }));
        return;
      }

      this.handleRequest(req, res);
    });

    this.server.listen(this.config.port, () => {
      console.log(`🚀 Cache Proxy listening on http://localhost:${this.config.port}`);
      console.log(`📊 Stats: http://localhost:${this.config.port}/_cache/stats`);
      console.log(`🧹 Clear cache: POST http://localhost:${this.config.port}/_cache/clear`);
    });

    // Cleanup expired entries every hour
    this.cleanupInterval = setInterval(() => {
      const removed = this.cache.cleanup();
      if (removed > 0 && this.config.verbose) {
        console.log(`[CLEANUP] Removed ${removed} expired cache entries`);
      }
    }, 3600000);
  }

  stop() {
    if (this.cleanupInterval) clearInterval(this.cleanupInterval);
    if (this.server) this.server.close();
    this.cache.close();
  }
}

module.exports = CacheProxy;

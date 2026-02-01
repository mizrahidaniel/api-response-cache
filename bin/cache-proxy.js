#!/usr/bin/env node

const { CacheProxy } = require('../src/index');

function printUsage() {
  console.log(`
Cache Proxy - Smart API Response Caching

USAGE:
  cache-proxy [OPTIONS]

OPTIONS:
  --port PORT              Proxy port (default: 8080)
  --ttl SECONDS           Default TTL in seconds (default: 3600)
  --db PATH               Database path (default: ./cache.db)
  --verbose               Enable verbose logging
  --help                  Show this help

EXAMPLES:
  # Start with defaults
  cache-proxy

  # Custom port and TTL
  cache-proxy --port 3000 --ttl 7200

  # Verbose mode
  cache-proxy --verbose

ENVIRONMENT:
  PORT                    Same as --port
  DEFAULT_TTL            Same as --ttl
  DB_PATH                Same as --db
  VERBOSE                Set to 'true' for verbose mode

SPECIAL ENDPOINTS:
  GET  /_cache/stats     View cache statistics
  POST /_cache/clear     Clear all cache entries

CONFIGURATION:
  Point your app at http://localhost:8080 (or your configured port)
  The proxy will forward requests and cache GET responses.
`);
}

function parseArgs() {
  const args = process.argv.slice(2);
  const config = {};

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    
    if (arg === '--help' || arg === '-h') {
      printUsage();
      process.exit(0);
    }
    
    if (arg === '--port') config.port = parseInt(args[++i]);
    else if (arg === '--ttl') config.defaultTTL = parseInt(args[++i]);
    else if (arg === '--db') config.dbPath = args[++i];
    else if (arg === '--verbose') config.verbose = true;
    else {
      console.error(`Unknown argument: ${arg}`);
      printUsage();
      process.exit(1);
    }
  }

  return config;
}

const config = parseArgs();
const proxy = new CacheProxy(config);

process.on('SIGINT', () => {
  console.log('\n👋 Shutting down...');
  proxy.stop();
  process.exit(0);
});

proxy.start();

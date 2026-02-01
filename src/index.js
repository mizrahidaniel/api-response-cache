const CacheProxy = require('./proxy');
const fs = require('fs');

function loadConfig() {
  // Try loading config.yaml if it exists
  if (fs.existsSync('./config.yaml')) {
    console.log('⚠️  YAML config found but parser not installed. Using defaults.');
    console.log('   Run: npm install js-yaml');
  }

  // Environment variable configuration
  const config = {
    port: parseInt(process.env.PORT || '8080'),
    defaultTTL: parseInt(process.env.DEFAULT_TTL || '3600'),
    dbPath: process.env.DB_PATH || './cache.db',
    verbose: process.env.VERBOSE === 'true',
    endpoints: []
  };

  // Example endpoint configuration via env
  if (process.env.GITHUB_TTL) {
    config.endpoints.push({
      pattern: 'api.github.com/*',
      ttl: parseInt(process.env.GITHUB_TTL)
    });
  }

  return config;
}

function main() {
  const config = loadConfig();
  const proxy = new CacheProxy(config);

  process.on('SIGINT', () => {
    console.log('\n👋 Shutting down...');
    proxy.stop();
    process.exit(0);
  });

  proxy.start();
}

if (require.main === module) {
  main();
}

module.exports = { CacheProxy, loadConfig };

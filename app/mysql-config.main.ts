// Connection settings for the lab's MySQL server, which may be any version from
// 5.x to 8.x. Kept apart from main.ts so scripts/test-mysql-login.mjs can use
// them without starting Electron.

function createUniversalMySQLConfig(baseConfig: any) {
  return {
    ...baseConfig,
    // Connection settings (valid for both pools and connections)
    ssl: false,                    // Disable SSL to avoid cert issues
    insecureAuth: true,           // Allow insecure auth for older versions
    // MySQL 8 accounts use caching_sha2_password by default. Without TLS, the
    // password is sent encrypted with a key the server hands over. mysql2 3.26
    // and later refuse to ask for that key unless this is set, and the
    // connection fails.
    allowPublicKeyRetrieval: true,
    supportBigNumbers: true,      // Handle large numbers properly
    bigNumberStrings: true,       // Return big numbers as strings

    // Connection-specific timeout (valid for connections)
    connectTimeout: 10000,        // 10 seconds to connect

    // Date handling (consistent across versions)
    dateStrings: ['DATE', 'DATETIME', 'TIMESTAMP'],

    // Character set (important for MySQL 5.x compatibility)
    charset: 'utf8mb4',

    // SQL mode handling (MySQL 5.x vs 8.x differences)
    typeCast: function (field: any, next: any) {
      // Handle different data types consistently
      if (field.type === 'BIT' && field.length === 1) {
        return field.buffer()[0] === 1;
      }
      return next();
    }
  };
}

export function createUniversalMySQLPoolConfig(baseConfig: any) {
  return {
    ...createUniversalMySQLConfig(baseConfig),
    // Pool-specific settings
    // acquireTimeout: 10000,        // 10 seconds to get connection from pool
    // timeout: 600,                 // Query timeout (pool-specific)
    connectionLimit: 10,
    waitForConnections: true,
    queueLimit: 0
  };
}

// Checks that the tool can still log in to a MySQL 8 server without TLS.
//
// MySQL 8 accounts use caching_sha2_password by default. After a server restart
// it asks for the full password, and a client without TLS must first fetch the
// server's public key. mysql2 3.26 made that fetch opt-in, so a library update
// alone would have cut laboratories off from their database.
//
// The server below speaks only the login part of the protocol. It uses the
// tool's real connection settings and the real mysql2 library.

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
// The copy in app/ is the one an installer carries. CI installs without it.
const shippedMysql = path.join(repoRoot, 'app', 'node_modules', 'mysql2');
const mysql = require(fs.existsSync(shippedMysql) ? shippedMysql : 'mysql2');

const PASSWORD = 'example-password';
const PLUGIN = 'caching_sha2_password';
const FULL_LOGIN_REQUIRED = Buffer.from([1, 4]);
const PUBLIC_KEY_REQUEST = 2;
const OK_PACKET = Buffer.from([0, 0, 0, 2, 0, 0, 0]);

function loadConnectionSettings(outDir) {
  execFileSync(path.join(repoRoot, 'node_modules', '.bin', 'tsc'), [
    path.join(repoRoot, 'app', 'mysql-config.main.ts'),
    '--rootDir', repoRoot,
    '--outDir', outDir,
    '--module', 'node16',
    '--target', 'es2022',
    '--moduleResolution', 'node16',
    '--strict', 'false',
    '--types', 'node',
    '--typeRoots', path.join(repoRoot, 'node_modules', '@types'),
    '--skipLibCheck'
  ], { stdio: 'pipe', cwd: outDir });
  return require(path.join(outDir, 'app', 'mysql-config.main.js'));
}

function packet(sequence, payload) {
  const header = Buffer.alloc(4);
  header.writeUIntLE(payload.length, 0, 3);
  header[3] = sequence;
  return Buffer.concat([header, payload]);
}

function handshake(scramble) {
  // Protocol 4.1, secure connection, plugin authentication, connect with database
  const capabilities = 0x00000001 | 0x00000008 | 0x00000200 | 0x00008000 | 0x00080000;
  const fixed = Buffer.alloc(18);
  fixed.writeUInt16LE(capabilities & 0xffff, 0);
  fixed[2] = 45; // utf8mb4
  fixed.writeUInt16LE(2, 3);
  fixed.writeUInt16LE(capabilities >>> 16, 5);
  fixed[7] = scramble.length + 1;
  return Buffer.concat([
    Buffer.from([10]), Buffer.from('8.4.0\0'), Buffer.from([1, 0, 0, 0]),
    scramble.subarray(0, 8), Buffer.from([0]),
    fixed,
    scramble.subarray(8), Buffer.from([0]), Buffer.from(`${PLUGIN}\0`)
  ]);
}

function startServer(received) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
  });
  const scramble = Buffer.from('abcdefghijklmnopqrst');

  const server = net.createServer(socket => {
    let buffered = Buffer.alloc(0);
    let step = 'login';
    socket.on('error', () => { });
    socket.write(packet(0, handshake(scramble)));
    socket.on('data', chunk => {
      buffered = Buffer.concat([buffered, chunk]);
      while (buffered.length >= 4 && buffered.length >= 4 + buffered.readUIntLE(0, 3)) {
        const end = 4 + buffered.readUIntLE(0, 3);
        const sequence = buffered[3];
        const payload = buffered.subarray(4, end);
        buffered = buffered.subarray(end);

        if (step === 'login') {
          step = 'key';
          socket.write(packet(sequence + 1, FULL_LOGIN_REQUIRED));
        } else if (step === 'key' && payload.length === 1 && payload[0] === PUBLIC_KEY_REQUEST) {
          step = 'password';
          socket.write(packet(sequence + 1, Buffer.concat([Buffer.from([1]), Buffer.from(publicKey)])));
        } else if (step === 'password') {
          step = 'done';
          const masked = crypto.privateDecrypt(
            { key: privateKey, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha1' }, payload);
          received.password = Buffer.from(masked.map((byte, i) => byte ^ scramble[i % scramble.length]))
            .toString('utf8').replace(/\0$/, '');
          socket.write(packet(sequence + 1, OK_PACKET));
        } else {
          received.unexpected = payload;
          socket.destroy();
        }
      }
    });
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server)));
}

const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mysql-login-'));
const received = {};
let server;
let pool;
try {
  const { createUniversalMySQLPoolConfig } = loadConnectionSettings(outDir);
  server = await startServer(received);
  pool = mysql.createPool(createUniversalMySQLPoolConfig({
    host: '127.0.0.1', port: server.address().port, user: 'lab', password: PASSWORD
  }));

  const connection = await new Promise((resolve, reject) =>
    pool.getConnection((error, result) => error ? reject(error) : resolve(result)));
  connection.destroy();

  assert.equal(received.password, PASSWORD, 'the server must receive the password, encrypted with its key');
  console.log('  ok  logs in to a MySQL 8 server that asks for the full password without TLS');
} finally {
  pool?.end(() => { });
  server?.close();
  fs.rmSync(outDir, { recursive: true, force: true });
}
console.log('mysql login: an account with the MySQL 8 default login type can still connect.');

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadDotEnv, parseDotEnv } from '../lib/dotenv.js';

test('parseDotEnv: comentários, aspas, export e espaços', () => {
  const out = parseDotEnv([
    '﻿# definições',
    '',
    'APP_URL=https://workflow.exemplo.pt',
    '  TRUST_PROXY = 1  ',
    'ADMIN_NAME="Ana Silva"',
    "MAIL_FROM='Teoria Workflow <workflow@exemplo.pt>'",
    'export APP_TZ=Europe/Lisbon # fuso',
    'SMTP_PASS="com # cardinal"',
    'linha sem igual',
    '1INVALIDA=x',
  ].join('\r\n'));
  assert.deepEqual(out, {
    APP_URL: 'https://workflow.exemplo.pt',
    TRUST_PROXY: '1',
    ADMIN_NAME: 'Ana Silva',
    MAIL_FROM: 'Teoria Workflow <workflow@exemplo.pt>',
    APP_TZ: 'Europe/Lisbon',
    SMTP_PASS: 'com # cardinal',
  });
});

test('loadDotEnv: não substitui o que já está definido e ignora um ficheiro em falta', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tw-env-'));
  const file = path.join(dir, '.env');
  fs.writeFileSync(file, 'A=do-ficheiro\nB=novo\nC=\n');
  const env = { A: 'do-ambiente' };
  const added = loadDotEnv(file, env);
  assert.deepEqual(added.sort(), ['B', 'C']);
  assert.equal(env.A, 'do-ambiente');
  assert.equal(env.B, 'novo');
  assert.equal(env.C, '');
  assert.deepEqual(loadDotEnv(path.join(dir, 'nao-existe'), {}), []);
  fs.rmSync(dir, { recursive: true });
});

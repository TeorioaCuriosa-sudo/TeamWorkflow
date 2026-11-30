// Lê um ficheiro .env (CHAVE=valor, uma por linha) para o process.env, sem acrescentar dependências.
// Serve os alojamentos cPanel, onde é mais cómodo ter as definições num ficheiro do que na interface.
// Nunca substitui o que já vem definido no ambiente (Docker, systemd, a própria interface do cPanel).

import fs from 'node:fs';

/** Converte o texto de um .env num objeto. Linhas vazias e comentários (#) são ignorados. */
export function parseDotEnv(text) {
  const out = {};
  for (const raw of String(text).replace(/^﻿/, '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!m) continue;
    let value = m[2].trim();
    const quote = value[0];
    if ((quote === '"' || quote === "'") && value.length >= 2 && value.endsWith(quote)) {
      value = value.slice(1, -1);
    } else {
      value = value.replace(/\s+#.*$/, ''); // comentário no fim da linha (só em valores sem aspas)
    }
    out[m[1]] = value;
  }
  return out;
}

/** Carrega o ficheiro, se existir. Devolve as chaves que acrescentou (para registo e testes). */
export function loadDotEnv(file, env = process.env) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return [];
  }
  const added = [];
  for (const [k, v] of Object.entries(parseDotEnv(text))) {
    if (env[k] === undefined) {
      env[k] = v;
      added.push(k);
    }
  }
  return added;
}

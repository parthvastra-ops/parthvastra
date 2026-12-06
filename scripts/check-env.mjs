import { readFile } from 'node:fs/promises';
import { parseEnv } from 'node:util';
import { configFiles, invalidVariables } from './env-rules.mjs';

for (const { path, rules, optional } of configFiles) {
  const label = optional ? path + ' (optional CLI seed)' : path;
  try {
    const content = await readFile(new URL('../' + path, import.meta.url), 'utf8');
    const values = path.endsWith('.json') ? JSON.parse(content) : parseEnv(content);
    if (!values || typeof values !== 'object' || Array.isArray(values)) throw new Error();
    const invalid = invalidVariables(rules, values);
    if (path === 'api/.env' && !values.OWNER_USER_ID && values.ALLOW_UNBOUND_OWNER !== 'true') {
      invalid.push('OWNER_USER_ID (set a UUID or ALLOW_UNBOUND_OWNER=true outside production)');
    }
    if (path === 'owner_app/dart_defines.json' && values.OWNER_EMAIL_LOGIN !== 'true' && values.OWNER_PHONE_LOGIN !== 'true') {
      invalid.push('OWNER_EMAIL_LOGIN / OWNER_PHONE_LOGIN (enable at least one)');
    }
    if (optional && values.OWNER_EMAIL && values.OWNER_PHONE) {
      invalid.push('OWNER_PHONE / OWNER_EMAIL (set at most one)');
    }
    if (invalid.length) {
      console.log('FAIL ' + label + ' — fix ' + invalid.join(', '));
      process.exitCode = 1;
    } else {
      console.log('PASS ' + label);
    }
  } catch {
    console.log('FAIL ' + label + ' — file is missing or unreadable');
    process.exitCode = 1;
  }
}

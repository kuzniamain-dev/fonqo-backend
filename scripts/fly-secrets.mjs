import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

const ENV_FILE = '.env.production';
const LOCAL_ONLY = new Set(['FLY_API_TOKEN']);
const MACHINES_API = 'https://api.machines.dev/v1';

const flags = new Set(process.argv.slice(2));
const stage = flags.has('--stage');
const dryRun = flags.has('--dry-run');

if (!existsSync(ENV_FILE)) fail(`${ENV_FILE} not found next to fly.toml.`);

const env = parseEnv(readFileSync(ENV_FILE, 'utf8'));
const fly = readFlyToml(readFileSync('fly.toml', 'utf8'));
if (!fly.app) fail('fly.toml has no app name.');

const mismatches = Object.entries(fly.env)
  .filter(([key, value]) => env[key] !== value)
  .map(([key, value]) => `  ${key}: fly.toml has "${value}", ${ENV_FILE} has ${key in env ? `"${env[key]}"` : 'nothing'}`);
if (mismatches.length > 0) {
  fail(`fly.toml [env] and ${ENV_FILE} disagree:\n${mismatches.join('\n')}\nMake them match and run this again.`);
}

const secrets = Object.entries(env).filter(
  ([key, value]) => !(key in fly.env) && !LOCAL_ONLY.has(key) && value.trim() !== '',
);
if (secrets.length === 0) fail(`No secrets to send from ${ENV_FILE}.`);

const apiToken = env.FLY_API_TOKEN?.trim();
const staged = stage || Boolean(apiToken);

console.log(
  `${dryRun ? 'Would send' : 'Sending'} ${secrets.length} secrets to ${fly.app}${apiToken ? ' through the Machines API' : ''}${staged ? ' (applied on the next deploy)' : ''}:`,
);
for (const [key] of secrets) console.log(`  ${key}`);
if (dryRun) process.exit(0);

if (apiToken) {
  await sendThroughApi(fly.app, apiToken, secrets);
  process.exit(0);
}

const result = spawnSync('fly', ['secrets', 'import', '-a', fly.app, ...(stage ? ['--stage'] : [])], {
  input: secrets.map(([key, value]) => `${key}=${value}`).join('\n') + '\n',
  stdio: ['pipe', 'inherit', 'inherit'],
});
if (result.error) fail(`Could not run fly: ${result.error.message}`);
process.exit(result.status ?? 1);

function readFlyToml(text) {
  const result = { app: undefined, env: {} };
  let section = '';
  for (const line of text.split('\n')) {
    const header = line.match(/^\s*\[\[?\s*([^\]]+?)\s*\]\]?\s*$/);
    if (header) {
      section = header[1];
      continue;
    }
    const pair = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*"([^"]*)"\s*$/);
    if (!pair) continue;
    if (section === '' && pair[1] === 'app') result.app = pair[2];
    if (section === 'env') result.env[pair[1]] = pair[2];
  }
  return result;
}

async function sendThroughApi(app, token, entries) {
  let response;
  try {
    response = await fetch(`${MACHINES_API}/apps/${encodeURIComponent(app)}/secrets`, {
      method: 'POST',
      headers: {
        authorization: token.startsWith('FlyV1 ') ? token : `Bearer ${token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ values: Object.fromEntries(entries) }),
      signal: AbortSignal.timeout(30_000),
    });
  } catch (error) {
    fail(`Could not reach the Fly API: ${error.message}`);
  }
  if (!response.ok) fail(`The Fly API answered ${response.status}: ${(await response.text()).slice(0, 300)}`);
  const result = await response.json();
  console.log(`Staged as secrets version ${result.version}. Run the "Deploy API" workflow to apply them.`);
}

function fail(message) {
  console.error(message);
  process.exit(1);
}

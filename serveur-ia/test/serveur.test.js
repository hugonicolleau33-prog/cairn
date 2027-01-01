/* Lance le vrai serveur en local, face à une fausse API Claude : aucun appel payant. */
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';

const SITE = 'https://site.exemple', recus = [];
let mode = 'ok';
const faux = http.createServer(async (q, r) => {
  let s = ''; for await (const c of q) s += c;
  recus.push({ h: q.headers, b: JSON.parse(s), url: q.url });
  const fin = (n, o) => { r.writeHead(n, { 'content-type': 'application/json' }); r.end(JSON.stringify(o)); };
  if (mode === 'cle') return fin(401, { type: 'error', error: { type: 'authentication_error', message: 'x' } });
  const m = { id: 'm', type: 'message', role: 'assistant', model: 'x', stop_reason: mode === 'refus' ? 'refusal' : 'end_turn', usage: { input_tokens: 1, output_tokens: 1 },
    content: [{ type: 'thinking', thinking: '', signature: 's' }, { type: 'text', text: '{"t":"Bonjour","r":[],"act":[],"go":"","q":[]}' }] };
  setTimeout(() => fin(200, m), 50);
});
const procs = [];
const lancer = async (port, vars) => {
  const p = spawn('npx', ['wrangler', 'dev', '--port', port, '--inspector-port', port + 1000, '--persist-to', mkdtempSync(tmpdir() + '/cairn-'), '--show-interactive-dev-session=false', ...Object.entries(vars).flatMap(([k, v]) => ['--var', `${k}:${v}`])], { detached: true, env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1' } });
  procs.push(p); let j = ''; p.stdout.on('data', x => j += x); p.stderr.on('data', x => j += x);
  for (let i = 0; i < 120; i++) { try { await fetch(`http://127.0.0.1:${port}/`); return () => j; } catch { await new Promise(r => setTimeout(r, 500)); } }
  throw Error(j);
};
const dem = (port, corps, h = {}) => fetch(`http://127.0.0.1:${port}/`, { method: 'POST', headers: { origin: SITE, 'content-type': 'application/json', 'cf-connecting-ip': '1.1.1.1', ...h }, body: typeof corps === 'string' ? corps : JSON.stringify(corps) });
const bon = { q: 'Bonjour', hist: [], donnees: { patrimoine: 10 } };
let base, journal;
test.before(async () => {
  await new Promise(r => faux.listen(0, '127.0.0.1', r));
  base = { ANTHROPIC_API_KEY: 'cle-essai', MODELE: 'modele-essai', ORIGINES: SITE, ANTHROPIC_BASE_URL: `http://127.0.0.1:${faux.address().port}` };
  [journal] = await Promise.all([lancer(8801, { ...base, PAR_VISITEUR: 3, TOTAL_JOUR: 5 }), lancer(8802, { ORIGINES: SITE }), lancer(8803, { ...base, ACTIF: 'non' }), lancer(8804, { ...base, PAR_VISITEUR: 99, TOTAL_JOUR: 7 })]);
}, { timeout: 90000 });
test.after(() => { faux.close(); faux.closeAllConnections(); for (const p of procs) try { process.kill(-p.pid); } catch {} });

test('dit ce qui manque et refuse de répondre sans clé', async () => {
  assert.deepEqual((await (await fetch('http://127.0.0.1:8802/')).json()).manque, ['ANTHROPIC_API_KEY', 'MODELE']);
  assert.equal((await dem(8802, bon)).status, 503);
});
test('interrupteur', async () => assert.equal((await dem(8803, bon)).status, 503));
test('autre site refusé, préparation du navigateur acceptée', async () => {
  assert.equal((await dem(8801, bon, { origin: 'https://autre.exemple' })).status, 403);
  const r = await fetch('http://127.0.0.1:8801/', { method: 'OPTIONS', headers: { origin: SITE } });
  assert.equal(r.status, 204); assert.equal(r.headers.get('access-control-allow-origin'), SITE);
});
test('demandes mal formées ou trop grosses : refusées sans appel ni décompte', async () => {
  for (const c of ['{', '{}', { q: 'x' }, { q: '', donnees: {} }, { q: 5, donnees: {} }, { q: 'x', donnees: { a: 'y'.repeat(15000) } }]) assert.equal((await dem(8801, c)).status, 400);
  assert.equal((await dem(8801, 'x'.repeat(30000))).status, 413);
  assert.equal(recus.length, 0);
});
test('répond, avec les consignes du serveur', async () => {
  const r = await dem(8801, { ...bon, system: 'PIRATE', model: 'cher', max_tokens: 1e6, q: 'Q'.repeat(900), hist: [{ role: 'assistant', content: 'a' }, { role: 'user', content: 'u' }, { role: 'system', content: 's' }, { role: 'user', content: 'v' }] });
  assert.equal(r.status, 200); assert.equal((await r.json()).t, 'Bonjour');
  const { b, h } = recus.at(-1);
  assert.equal(h.authorization, 'Bearer cle-essai'); assert.equal(b.model, 'modele-essai'); assert.equal(b.max_tokens, 3000);
  assert.match(b.system[0].text, /assistant de Cairn/); assert.ok(!JSON.stringify(b).includes('PIRATE'));
  assert.deepEqual(b.messages.map(m => m.role), ['user', 'assistant', 'user']);
  assert.ok(b.messages.at(-1).content.endsWith('Demande : ' + 'Q'.repeat(300)));
});
test('clé refusée et réponse refusée : erreur nette, rien dans le journal', async () => {
  mode = 'cle'; const a = await dem(8801, bon, { 'cf-connecting-ip': '2.2.2.2' }); mode = 'refus'; const c = await dem(8801, { ...bon, q: 'SECRETDEMANDE' }, { 'cf-connecting-ip': '2.2.2.2' }); mode = 'ok';
  assert.equal(a.status, 502); assert.deepEqual(await a.json(), { erreur: 'service' }); assert.equal(c.status, 502);
  await new Promise(r => setTimeout(r, 300)); assert.match(journal(), /cle refusee/); assert.ok(!/SECRETDEMANDE|cle-essai/.test(journal().replace(/env\..*/g, '')));
});
test('plafond par visiteur, puis plafond du site', async () => {
  const ip = { 'cf-connecting-ip': '2.2.2.2' };
  assert.equal((await dem(8801, bon, ip)).status, 200);
  assert.deepEqual(await (await dem(8801, bon, ip)).json(), { erreur: 'visiteur' });
  assert.equal((await dem(8801, bon, { 'cf-connecting-ip': '3.3.3.3' })).status, 200);
  assert.deepEqual(await (await dem(8801, bon, { 'cf-connecting-ip': '4.4.4.4' })).json(), { erreur: 'complet' });
});
test('vingt demandes en même temps ne dépassent pas le plafond', async () => {
  const n = recus.length, s = (await Promise.all(Array.from({ length: 20 }, (_, i) => dem(8804, bon, { 'cf-connecting-ip': '9.9.9.' + i })))).map(r => r.status);
  assert.equal(s.filter(x => x === 200).length, 7); assert.equal(recus.length - n, 7);
});

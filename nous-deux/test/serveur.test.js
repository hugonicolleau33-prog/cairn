/* Lance le vrai serveur en local. Les envois vers Google sont interceptés et déchiffrés comme le ferait un téléphone. */
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import * as ece from 'http_ece';
import { prochaine, jourLocal, texteDuJour } from '../src/temps.js';
import { abonnementValide } from '../src/push.js';
import { CITATIONS, ATTENTIONS } from '../src/textes.js';
const { Miniflare, convertV4MiniflareOptions, Response: Rep } = createRequire(createRequire(import.meta.url).resolve('wrangler'))('miniflare');

const racine = new URL('..', import.meta.url).pathname, recus = [];
let statut = 201, mf;
const api = async (m, chemin, jeton, corps) => {
  const r = await mf.dispatchFetch('https://nous.exemple/api/' + chemin, { method: m, headers: { authorization: 'Bearer ' + jeton }, body: corps && JSON.stringify(corps) });
  return { s: r.status, ...await r.json() };
};
const telephone = nom => {
  const ec = crypto.createECDH('prime256v1'), auth = crypto.randomBytes(16); ec.generateKeys();
  return { ab: { endpoint: 'https://fcm.googleapis.com/fcm/send/' + nom, keys: { p256dh: ec.getPublicKey('base64url'), auth: auth.toString('base64url') } },
    lire: r => JSON.parse(ece.decrypt(r.corps, { version: 'aes128gcm', privateKey: ec, authSecret: auth.toString('base64url') })) };
};
test.before(async () => {
  const d = mkdtempSync(join(tmpdir(), 'nous-'));
  execFileSync('npx', ['wrangler', 'deploy', '--dry-run', '--outdir', d], { cwd: racine, env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1' } });
  mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: readFileSync(join(d, 'index.js'), 'utf8'), compatibilityDate: '2026-10-01',
    durableObjects: { COUPLE: { className: 'Couple', useSQLite: true }, CLES: { className: 'Cles', useSQLite: true } },
    outboundService: async q => { recus.push({ url: q.url, h: Object.fromEntries(q.headers), corps: Buffer.from(await q.arrayBuffer()) }); return new Rep('', { status: statut }); } }));
  await mf.ready;
});
test.after(() => mf?.dispose());

test('les heures suivent le fuseau et le changement d’heure', () => {
  const p = (h, t) => new Date(prochaine(h, 'Europe/Paris', Date.parse(t))).toISOString();
  assert.equal(p('08:00', '2027-01-01T06:59:00Z'), '2027-01-01T07:00:00.000Z');
  assert.equal(p('08:00', '2027-01-01T07:00:00Z'), '2027-01-02T07:00:00.000Z');
  assert.equal(p('08:00', '2027-03-27T12:00:00Z'), '2027-03-28T06:00:00.000Z');
  assert.equal(p('08:00', '2027-10-30T12:00:00Z'), '2027-10-31T07:00:00.000Z');
  assert.equal(p('00:00', '2027-01-01T22:30:00Z'), '2027-01-01T23:00:00.000Z');
  assert.equal(jourLocal(Date.parse('2027-01-01T23:30:00Z'), 'Europe/Paris') - jourLocal(Date.parse('2027-01-01T22:30:00Z'), 'Europe/Paris'), 1);
});
test('aucun texte ne revient avant que tous soient passés', () => {
  for (const l of [CITATIONS, ATTENTIONS]) {
    assert.equal(new Set(l.map(x => x[0])).size, l.length);
    assert.equal(new Set(l.map((_, j) => texteDuJour(l, 'ABCDEFGH', 20000 + j))).size, l.length);
  }
});
test('seuls les services de notification connus sont acceptés', () => {
  const { ab } = telephone('x');
  assert.ok(abonnementValide(ab)); assert.ok(abonnementValide({ ...ab, endpoint: 'https://web.push.apple.com/abc' }));
  for (const endpoint of ['http://fcm.googleapis.com/x', 'https://evil.com/x', 'https://fcm.googleapis.com.evil.com/x', 'https://evilpush.apple.com/x']) assert.ok(!abonnementValide({ ...ab, endpoint }), endpoint);
  assert.ok(!abonnementValide({}));
});

test('le parcours du couple', async () => {
  const a = await api('POST', 'entrer', '', { prenom: 'Camille', fuseau: 'Europe/Paris' });
  assert.equal(a.s, 200);
  const ea = await api('GET', 'etat', a.jeton);
  assert.equal(ea.autre, null);
  assert.equal((await api('POST', 'entrer', '', { prenom: 'Alex', code: 'ZZZZ-ZZZZ' })).s, 404);
  const b = await api('POST', 'entrer', '', { prenom: 'Alex', fuseau: 'Europe/Paris', code: ea.code.toLowerCase().replace(/^.{4}/, '$&-') });
  const eb = await api('GET', 'etat', b.jeton);
  assert.equal(eb.autre, 'Camille'); assert.deepEqual(eb.citation, ea.citation); assert.deepEqual(eb.attention, ea.attention);
  assert.equal((await api('POST', 'entrer', '', { prenom: 'Intrus', code: ea.code })).s, 409);
  assert.equal((await api('GET', 'etat', a.jeton.slice(0, -1) + (a.jeton.endsWith('A') ? 'B' : 'A'))).s, 401);
  assert.equal((await api('PUT', 'reglages', a.jeton, { citation: '25:00', attention: null, fuseau: 'Europe/Paris' })).s, 400);

  const t = telephone('camille');
  assert.equal((await api('PUT', 'abonnement', a.jeton, { abonnement: { ...t.ab, endpoint: 'https://evil.com' } })).s, 400);
  assert.equal((await api('PUT', 'abonnement', a.jeton, { abonnement: t.ab })).endpoint, t.ab.endpoint);
  assert.equal((await api('POST', 'essai', a.jeton)).s, 200);
  const r = recus.pop();
  assert.deepEqual(t.lire(r), ea.citation);
  const [, jwt, k] = /^vapid t=(.+), k=(.+)$/.exec(r.h.authorization), [x, y, sig] = jwt.split('.');
  assert.equal(k, ea.clePublique);
  const brut = Buffer.from(k, 'base64url'), cle = { kty: 'EC', crv: 'P-256', x: brut.subarray(1, 33).toString('base64url'), y: brut.subarray(33).toString('base64url') };
  assert.ok(crypto.verify('sha256', Buffer.from(x + '.' + y), { key: crypto.createPublicKey({ key: cle, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url')));
  const charge = JSON.parse(Buffer.from(y, 'base64url'));
  assert.equal(charge.aud, 'https://fcm.googleapis.com'); assert.equal(charge.sub, 'https://nous.exemple');

  /* Changement de téléphone : même prénom, l'ancien appareil est débranché. */
  const a2 = await api('POST', 'entrer', '', { prenom: 'camille', code: ea.code });
  assert.equal((await api('GET', 'etat', a.jeton)).s, 401); assert.equal((await api('GET', 'etat', a2.jeton)).autre, 'Alex');

  assert.equal((await api('DELETE', 'membre', a2.jeton)).s, 200); assert.equal((await api('DELETE', 'membre', b.jeton)).s, 200);
  assert.equal((await api('POST', 'entrer', '', { prenom: 'Alex', code: ea.code })).s, 404);
});

test('le rappel part seul à l’heure dite, une seule fois, et un téléphone disparu est oublié', { timeout: 150000 }, async () => {
  const c = await api('POST', 'entrer', '', { prenom: 'Camille', fuseau: 'UTC' }), t = telephone('alarme');
  await api('PUT', 'abonnement', c.jeton, { abonnement: t.ab });
  recus.length = 0; statut = 410;
  const but = Math.ceil((Date.now() + 3000) / 6e4) * 6e4;
  await api('PUT', 'reglages', c.jeton, { citation: null, attention: new Date(but).toISOString().slice(11, 16), fuseau: 'UTC' });
  await new Promise(r => setTimeout(r, but - Date.now() - 1000));
  assert.equal(recus.length, 0);
  await new Promise(r => setTimeout(r, 5000));
  assert.equal(recus.length, 1); assert.equal(t.lire(recus[0]).genre, 'attention');
  assert.equal((await api('GET', 'etat', c.jeton)).endpoint, null);
});

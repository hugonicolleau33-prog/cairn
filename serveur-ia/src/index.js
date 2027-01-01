/* Serveur de l'assistant Cairn : garde la clé, impose les consignes, plafonne les demandes. Aucun contenu n'est enregistré. */
import Anthropic from '@anthropic-ai/sdk';
import { DurableObject } from 'cloudflare:workers';
import { CONSIGNE } from './consigne.js';

const TAILLE = 24000, texte = { type: 'string' }, nombre = { type: 'number' };
const SCHEMA = {
  type: 'object', additionalProperties: false, required: ['t', 'r', 'act', 'go', 'q'],
  properties: {
    t: texte, go: texte, q: { type: 'array', items: texte },
    r: { type: 'array', items: { type: 'array', items: texte } },
    act: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['t'], properties: {
      t: { type: 'string', enum: ['verser', 'achat', 'vente', 'plan', 'stop', 'projet', 'plafond', 'retirer', 'robot'] },
      id: texte, n: texte, c: texte, k: { type: 'string', enum: ['pru', 'equ', 'dyn'] }, a: nombre, p: nombre, y: nombre } } },
  },
};

/* Un seul compteur pour tout le site. L'adresse du visiteur y est brouillée avec un sel tiré au hasard chaque jour, puis oubliée. */
export class Compteur extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS compte(jour TEXT, qui TEXT, n INTEGER, PRIMARY KEY(jour, qui)); CREATE TABLE IF NOT EXISTS sel(jour TEXT PRIMARY KEY, v TEXT)');
  }
  async prendre(ip, parVisiteur, total) {
    const sql = this.ctx.storage.sql, jour = new Date().toISOString().slice(0, 10);
    sql.exec('DELETE FROM compte WHERE jour <> ?', jour);
    sql.exec('DELETE FROM sel WHERE jour <> ?', jour);
    sql.exec('INSERT OR IGNORE INTO sel VALUES(?, ?)', jour, crypto.randomUUID());
    const sel = sql.exec('SELECT v FROM sel WHERE jour = ?', jour).one().v;
    const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sel + ip));
    const qui = [...new Uint8Array(h).slice(0, 12)].map(x => x.toString(16).padStart(2, '0')).join('');
    /* À partir d'ici tout est synchrone : deux demandes simultanées ne peuvent pas dépasser le plafond. */
    const lire = k => sql.exec('SELECT n FROM compte WHERE jour = ? AND qui = ?', jour, k).toArray()[0]?.n ?? 0;
    if (lire('total') >= total) return 'complet';
    if (lire(qui) >= parVisiteur) return 'visiteur';
    for (const k of ['total', qui]) sql.exec('INSERT INTO compte VALUES(?, ?, 1) ON CONFLICT DO UPDATE SET n = n + 1', jour, k);
    return 'ok';
  }
}

/* En IPv6, un foyer dispose d'un bloc entier d'adresses : on compte le bloc. */
export const foyer = ip => {
  if (!ip.includes(':')) return ip;
  const [a, b = ''] = ip.split('::'), g = a ? a.split(':') : [], d = b ? b.split(':') : [];
  return (ip.includes('::') ? [...g, ...Array(Math.max(0, 8 - g.length - d.length)).fill('0'), ...d] : g).slice(0, 4).map(x => x.replace(/^0+(?=.)/, '')).join(':');
};
const plafond = (v, d) => { const n = Number.parseInt(v, 10); return n >= 0 ? n : d; };

/* N'accepte que la forme attendue ; les consignes viennent toujours du serveur. */
const lireDemande = s => {
  const d = JSON.parse(s), ch = (x, n) => typeof x === 'string' ? x.trim().slice(0, n) : '';
  const q = ch(d?.q, 300);
  if (!q || !d.donnees || typeof d.donnees !== 'object') return null;
  const donnees = JSON.stringify(d.donnees);
  if (donnees.length > 14000) return null;
  const messages = [];
  for (const x of (Array.isArray(d.hist) ? d.hist : []).slice(-6)) {
    const role = x?.role === 'user' ? 'user' : 'assistant', content = ch(x?.content, 600);
    if (content && (messages.length ? messages.at(-1).role !== role : role === 'user')) messages.push({ role, content });
  }
  if (messages.at(-1)?.role === 'user') messages.pop();
  return [...messages, { role: 'user', content: `Données : ${donnees}\n\nDemande : ${q}` }];
};

export default {
  async fetch(req, env) {
    const origine = req.headers.get('origin'), admis = (env.ORIGINES || '').split(',').map(x => x.trim()).filter(Boolean);
    const rep = (statut, corps) => new Response(corps && JSON.stringify(corps), { status: statut, headers: {
      'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', vary: 'origin',
      ...(admis.includes(origine) && { 'access-control-allow-origin': origine, 'access-control-allow-methods': 'POST', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400' }) } });
    const manque = ['ANTHROPIC_API_KEY', 'MODELE'].filter(k => !env[k]?.trim());
    if (req.method === 'GET') return rep(200, { service: 'Assistant Cairn', pret: !manque.length && env.ACTIF !== 'non', ...(manque.length && { manque }) });
    if (!admis.includes(origine)) return rep(403, { erreur: 'origine' });
    if (req.method === 'OPTIONS') return rep(204);
    if (req.method !== 'POST') return rep(405, { erreur: 'methode' });
    if (manque.length || env.ACTIF === 'non') return rep(503, { erreur: 'arret' });
    if (Number(req.headers.get('content-length')) > TAILLE) return rep(413, { erreur: 'taille' });
    let messages;
    try { const s = await req.text(); if (s.length > TAILLE) return rep(413, { erreur: 'taille' }); messages = lireDemande(s); } catch {}
    if (!messages) return rep(400, { erreur: 'demande' });

    const droit = await env.COMPTEUR.get(env.COMPTEUR.idFromName('cairn')).prendre(foyer(req.headers.get('cf-connecting-ip') || '?'), plafond(env.PAR_VISITEUR, 15), plafond(env.TOTAL_JOUR, 100));
    if (droit !== 'ok') return rep(429, { erreur: droit });

    const modele = env.MODELE.trim(), secours = !/haiku/.test(modele);
    /* Pas de nouvel essai automatique : une demande du visiteur coûte au plus un appel. */
    const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY.trim(), baseURL: env.ANTHROPIC_BASE_URL || undefined, maxRetries: 0, timeout: 40000 });
    try {
      const m = await client.beta.messages.create({
        model: modele, max_tokens: 3000,
        system: [{ type: 'text', text: CONSIGNE, cache_control: { type: 'ephemeral' } }],
        messages, output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
        ...(secours && { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }),
      });
      if (m.stop_reason !== 'end_turn') { console.warn('reponse inutilisable', m.stop_reason); return rep(502, { erreur: 'reponse' }); }
      return rep(200, JSON.parse(m.content.filter(b => b.type === 'text').map(b => b.text).join('')));
    } catch (e) {
      /* Le motif technique suffit au diagnostic ; jamais la demande ni les chiffres. */
      if (e instanceof Anthropic.AuthenticationError) console.error('cle refusee');
      else if (e instanceof Anthropic.RateLimitError) console.error('limite du compte atteinte');
      else if (e instanceof Anthropic.APIError) console.error('appel refuse', e.status, e.type);
      else console.error('erreur', e?.name);
      return rep(502, { erreur: 'service' });
    }
  },
};

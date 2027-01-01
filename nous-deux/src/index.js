/* Nous deux : garde les réglages du couple et envoie les rappels à l'heure choisie par chacun. */
import { DurableObject } from 'cloudflare:workers';
import { CITATIONS, ATTENTIONS } from './textes.js';
import { fuseauValide, jourLocal, prochaine, texteDuJour } from './temps.js';
import { abonnementValide, b64, creerCles, envoyer } from './push.js';

const RAPPELS = {
  citation: { liste: CITATIONS, titre: 'Votre citation du jour' },
  attention: { liste: ATTENTIONS, titre: 'Votre petite attention du jour' },
};
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const empreinte = async s => b64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
const nouveauJeton = () => b64(crypto.getRandomValues(new Uint8Array(24)));
const nouveauCode = () => {
  let s = '';
  while (s.length < 8) for (const x of crypto.getRandomValues(new Uint8Array(16))) if (x < 248 && s.length < 8) s += ALPHABET[x % 31];
  return s;
};
const rep = (statut, corps) => ({ statut, corps });
const erreur = (statut, message) => rep(statut, { erreur: message });

/* Les clés de signature naissent au premier usage et ne quittent jamais le serveur. */
export class Cles extends DurableObject {
  async lire() {
    const kv = this.ctx.storage.kv;
    if (!kv.get('cles')) { const c = await creerCles(); if (!kv.get('cles')) kv.put('cles', c); }
    return kv.get('cles');
  }
}

export class Couple extends DurableObject {
  lire() { return this.ctx.storage.kv.get('couple'); }

  /* Enregistre, puis programme le réveil du prochain rappel. */
  async garder(c) {
    this.ctx.storage.kv.put('couple', c);
    const t = c.membres.filter(m => m.abonnement).flatMap(m => Object.values(m.prochains));
    if (t.length) await this.ctx.storage.setAlarm(Math.min(...t)); else await this.ctx.storage.deleteAlarm();
  }
  programmer(m) {
    m.essais = {}; m.prochains = {};
    for (const k in RAPPELS) if (m.heures[k]) m.prochains[k] = prochaine(m.heures[k], m.fuseau, Date.now());
  }
  cles() { return this.env.CLES.get(this.env.CLES.idFromName('cles')).lire(); }
  message(c, m, genre, t = Date.now()) {
    const [texte, auteur] = texteDuJour(RAPPELS[genre].liste, c.code + genre, jourLocal(t, m.fuseau));
    return { genre, titre: RAPPELS[genre].titre, texte, auteur };
  }

  async entrer({ code, prenom, fuseau, contact, creer }) {
    const jeton = nouveauJeton(), h = await empreinte(jeton);
    let c = this.lire();
    if (creer ? c : !c) return erreur(creer ? 409 : 404, 'Ce code n’existe pas. Vérifiez les huit caractères.');
    c ??= { code, contact, membres: [] };
    /* Même prénom : la personne revient, après un changement de téléphone par exemple. */
    let m = c.membres.find(x => x.prenom.toLowerCase() === prenom.toLowerCase());
    if (!m && c.membres.length >= 2) return erreur(409, 'Vous êtes déjà deux ici. Pour revenir, reprenez exactement le même prénom.');
    if (!m) c.membres.push(m = { prenom, heures: { citation: '08:00', attention: '18:30' } });
    Object.assign(m, { empreinte: h, fuseau, abonnement: null });
    this.programmer(m);
    await this.garder(c);
    return rep(200, { jeton: `${code}.${jeton}` });
  }

  async agir(jeton, action, d) {
    const h = await empreinte(jeton), cles = await this.cles();
    const c = this.lire(), m = c?.membres.find(x => x.empreinte === h);
    if (!m) return erreur(401, 'Cet appareil n’est plus relié à votre espace.');
    if (action === 'quitter') {
      c.membres = c.membres.filter(x => x !== m);
      if (c.membres.length) await this.garder(c);
      else { await this.ctx.storage.deleteAlarm(); await this.ctx.storage.deleteAll(); }
      return rep(200, {});
    }
    if (action === 'reglages') {
      const bon = x => x === null || /^([01]\d|2[0-3]):[0-5]\d$/.test(x);
      if (!fuseauValide(d.fuseau) || !bon(d.citation) || !bon(d.attention)) return erreur(400, 'Cette heure n’est pas valide.');
      m.heures = { citation: d.citation, attention: d.attention }; m.fuseau = d.fuseau;
      this.programmer(m); await this.garder(c);
    }
    if (action === 'abonnement') {
      if (d.abonnement !== null && !abonnementValide(d.abonnement)) return erreur(400, 'Ce navigateur ne permet pas de recevoir les rappels.');
      m.abonnement = d.abonnement && { endpoint: d.abonnement.endpoint, keys: { p256dh: d.abonnement.keys.p256dh, auth: d.abonnement.keys.auth } };
      this.programmer(m); await this.garder(c);
    }
    if (action === 'essai') {
      if (!m.abonnement) return erreur(409, 'Activez d’abord les rappels.');
      const r = await envoyer(m.abonnement, this.message(c, m, 'citation'), cles, c.contact);
      return r === 'ok' ? rep(200, {}) : erreur(502, 'Le rappel n’est pas parti. Désactivez puis réactivez les rappels.');
    }
    return rep(200, {
      code: c.code, prenom: m.prenom, autre: c.membres.find(x => x !== m)?.prenom ?? null,
      citation: this.message(c, m, 'citation'), attention: this.message(c, m, 'attention'),
      heures: m.heures, fuseau: m.fuseau, endpoint: m.abonnement?.endpoint ?? null, clePublique: cles.publique,
    });
  }

  async alarm() {
    const cles = await this.cles(), c = this.lire(), t = Date.now(), envois = [];
    if (!c) return;
    for (const m of c.membres) for (const k in m.prochains) {
      const prevu = m.prochains[k];
      if (prevu > t) continue;
      /* L'heure suivante est notée avant l'envoi : un redémarrage ne fait jamais sonner deux fois. */
      m.prochains[k] = prochaine(m.heures[k], m.fuseau, t);
      if (m.abonnement && t - prevu < 3 * 36e5) envois.push({ m: { ...m }, k });
    }
    await this.garder(c);
    await Promise.all(envois.map(async ({ m, k }) => {
      const r = await envoyer(m.abonnement, this.message(c, m, k, t), cles, c.contact);
      /* On relit l'état : il a pu changer pendant l'envoi. */
      const n = this.lire(), x = n?.membres.find(y => y.empreinte === m.empreinte);
      if (!x || x.abonnement?.endpoint !== m.abonnement.endpoint) return;
      if (r === 'perdu') x.abonnement = null;
      else if (r === 'echec' && x.heures[k] && (x.essais[k] ?? 0) < 3) { x.essais[k] = (x.essais[k] ?? 0) + 1; x.prochains[k] = Math.min(x.prochains[k], Date.now() + 3e5); }
      else delete x.essais[k];
      await this.garder(n);
    }));
  }
}

const ACTIONS = { 'GET /api/etat': 'etat', 'PUT /api/reglages': 'reglages', 'PUT /api/abonnement': 'abonnement', 'POST /api/essai': 'essai', 'DELETE /api/membre': 'quitter' };
const traiter = async (q, env) => {
  const u = new URL(q.url), route = `${q.method} ${u.pathname}`;
  let d = {};
  if (q.method === 'POST' || q.method === 'PUT') {
    const s = await q.text();
    try { d = s.length < 5000 ? JSON.parse(s || '{}') : null; } catch { d = null; }
    if (!d || typeof d !== 'object') return erreur(400, 'Demande illisible.');
  }
  const couple = code => env.COUPLE.get(env.COUPLE.idFromName(code));
  if (route === 'POST /api/entrer') {
    const prenom = typeof d.prenom === 'string' ? d.prenom.trim().slice(0, 30) : '', creer = d.code === undefined;
    const code = creer ? nouveauCode() : String(d.code).toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!prenom) return erreur(400, 'Indiquez votre prénom.');
    if (code.length !== 8) return erreur(400, 'Le code compte huit caractères.');
    return couple(code).entrer({ code, prenom, creer, contact: `https://${u.host}`, fuseau: fuseauValide(d.fuseau) ? d.fuseau : 'Europe/Paris' });
  }
  if (!ACTIONS[route]) return erreur(404, 'Adresse inconnue.');
  const a = /^Bearer ([A-Z0-9]{8})\.([\w-]{32})$/.exec(q.headers.get('authorization') ?? '');
  return a ? couple(a[1]).agir(a[2], ACTIONS[route], d) : erreur(401, 'Cet appareil n’est plus relié à votre espace.');
};

export default {
  async fetch(q, env) {
    let r;
    try { r = await traiter(q, env); } catch (e) { console.error(e); r = erreur(500, 'Un souci est survenu. Réessayez dans un instant.'); }
    return Response.json(r.corps, { status: r.statut, headers: { 'cache-control': 'no-store' } });
  },
};

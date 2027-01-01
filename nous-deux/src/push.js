/* Notifications Web Push : chiffrement aes128gcm (RFC 8291) et signature VAPID (RFC 8292). */
const enc = new TextEncoder(), EC = { name: 'ECDH', namedCurve: 'P-256' }, SIGNE = { name: 'ECDSA', namedCurve: 'P-256' };
export const b64 = o => btoa(String.fromCharCode(...new Uint8Array(o))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const deB64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const coller = (...a) => { const r = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { r.set(x, i); i += x.length; } return r; };
const hkdf = async (sel, cle, info, n) => new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: sel, info }, await crypto.subtle.importKey('raw', cle, 'HKDF', false, ['deriveBits']), n * 8));

/* Le serveur n'écrit qu'aux services de notification des navigateurs, jamais à une adresse quelconque. */
const SERVICES = /^(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*notify\.windows\.com)$/;
export const abonnementValide = a => {
  try {
    const u = new URL(a.endpoint);
    return u.protocol === 'https:' && !u.port && SERVICES.test(u.hostname) && a.endpoint.length < 2000 && deB64(a.keys.p256dh).length === 65 && deB64(a.keys.auth).length === 16;
  } catch { return false; }
};

export const creerCles = async () => {
  const k = await crypto.subtle.generateKey(SIGNE, true, ['sign', 'verify']);
  return { publique: b64(await crypto.subtle.exportKey('raw', k.publicKey)), privee: await crypto.subtle.exportKey('jwk', k.privateKey) };
};

export const chiffrer = async (texte, { p256dh, auth }) => {
  const eux = deB64(p256dh), sel = crypto.getRandomValues(new Uint8Array(16));
  const moi = await crypto.subtle.generateKey(EC, true, ['deriveBits']);
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', moi.publicKey));
  const secret = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: await crypto.subtle.importKey('raw', eux, EC, false, []) }, moi.privateKey, 256));
  const ikm = await hkdf(deB64(auth), secret, coller(enc.encode('WebPush: info\0'), eux, pub), 32);
  const cle = await hkdf(sel, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16), iv = await hkdf(sel, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const corps = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await crypto.subtle.importKey('raw', cle, 'AES-GCM', false, ['encrypt']), coller(enc.encode(texte), new Uint8Array([2])));
  return coller(sel, new Uint8Array([0, 0, 16, 0, 65]), pub, new Uint8Array(corps));
};

const jeton = async (endpoint, cles, contact) => {
  const p = x => b64(enc.encode(JSON.stringify(x)));
  const s = p({ typ: 'JWT', alg: 'ES256' }) + '.' + p({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 43200, sub: contact });
  const k = await crypto.subtle.importKey('jwk', cles.privee, SIGNE, false, ['sign']);
  return s + '.' + b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, k, enc.encode(s)));
};

/* Rend « ok », « perdu » (abonnement à oublier) ou « echec » (à retenter). */
export const envoyer = async (ab, message, cles, contact) => {
  try {
    const r = await fetch(ab.endpoint, {
      method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(15000), body: await chiffrer(JSON.stringify(message), ab.keys),
      headers: { authorization: `vapid t=${await jeton(ab.endpoint, cles, contact)}, k=${cles.publique}`, 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: '21600', urgency: 'high' },
    });
    if (r.ok) return 'ok';
    console.error('notification refusée', r.status, (await r.text()).slice(0, 200));
    return r.status === 404 || r.status === 410 ? 'perdu' : 'echec';
  } catch (e) { console.error('notification impossible', String(e)); return 'echec'; }
};

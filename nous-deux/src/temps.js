/* Heures locales, changements d'heure compris, et choix du texte du jour. */
const formats = new Map();
const local = (t, fuseau) => {
  if (!formats.has(fuseau)) formats.set(fuseau, new Intl.DateTimeFormat('en-CA', { timeZone: fuseau, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }));
  const p = Object.fromEntries(formats.get(fuseau).formatToParts(t).map(x => [x.type, +x.value]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
};
export const fuseauValide = f => { try { new Intl.DateTimeFormat('en', { timeZone: f }); return typeof f === 'string' && f.length < 60; } catch { return false; } };

/* Numéro du jour (depuis 1970) tel que vécu dans ce fuseau. */
export const jourLocal = (t, fuseau) => Math.floor(local(t, fuseau) / 864e5);

/* Prochain instant, strictement après t, où il sera « HH:MM » dans ce fuseau. */
export const prochaine = (hhmm, fuseau, t) => {
  const [h, m] = hhmm.split(':').map(Number);
  for (let j = jourLocal(t, fuseau); ; j++) {
    const voulu = j * 864e5 + (h * 60 + m) * 6e4;
    let u = voulu;
    for (let i = 0; i < 2; i++) u += voulu - local(u, fuseau);
    if (u > t) return u;
  }
};

/* Mélange propre à chaque couple : les deux lisent le même texte, sans répétition avant d'avoir tout vu. */
export const texteDuJour = (liste, graine, jour) => {
  let h = 2166136261;
  for (const c of graine) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const hasard = () => { h = h + 0x6D2B79F5 | 0; let x = Math.imul(h ^ h >>> 15, 1 | h); x = x + Math.imul(x ^ x >>> 7, 61 | x) ^ x; return ((x ^ x >>> 14) >>> 0) / 4294967296; };
  const ordre = liste.map((_, i) => i);
  for (let i = ordre.length - 1; i > 0; i--) { const k = Math.floor(hasard() * (i + 1)); [ordre[i], ordre[k]] = [ordre[k], ordre[i]]; }
  return liste[ordre[jour % liste.length]];
};

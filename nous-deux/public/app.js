const $ = id => document.getElementById(id), CLE = 'nous-deux';
const fuseau = Intl.DateTimeFormat().resolvedOptions().timeZone;
const iphone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const installee = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const invite = new URLSearchParams(location.search).get('code');
const joli = c => c.slice(0, 4) + '-' + c.slice(4);
let etat = null, minuteur;

const montrer = id => { for (const s of document.querySelectorAll('main > section')) s.hidden = s.id !== id; };
const avis = t => { $('avis').textContent = t; clearTimeout(minuteur); minuteur = setTimeout(() => { $('avis').textContent = ''; }, 5000); };
const api = async (methode, chemin, corps) => {
  const r = await fetch('/api/' + chemin, { method: methode, headers: { authorization: 'Bearer ' + (localStorage.getItem(CLE) ?? ''), 'content-type': 'application/json' }, body: corps && JSON.stringify(corps) })
    .catch(() => { throw Error('Pas de connexion. Réessayez dans un instant.'); });
  const d = await r.json().catch(() => ({ erreur: 'Un souci est survenu. Réessayez dans un instant.' }));
  if (!r.ok) throw Object.assign(Error(d.erreur), { statut: r.status });
  return d;
};
/* Un bouton à la fois, et toute erreur s'affiche. */
const clic = (id, f, ev = 'click') => $(id).addEventListener(ev, async e => {
  e.preventDefault();
  const b = e.submitter ?? e.currentTarget; b.disabled = true;
  try { await f(); } catch (x) { avis(x.message); } finally { b.disabled = false; }
});

const recepteur = 'serviceWorker' in navigator ? navigator.serviceWorker.register('/sw.js').then(() => navigator.serviceWorker.ready) : null;
recepteur?.catch(() => {});
const possible = recepteur && 'PushManager' in window && 'Notification' in window;

const abonner = async () => {
  const pm = (await recepteur).pushManager;
  const cle = Uint8Array.from(atob(etat.clePublique.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  const options = { userVisibleOnly: true, applicationServerKey: cle };
  let a;
  try { a = await pm.subscribe(options); }
  catch { await (await pm.getSubscription())?.unsubscribe(); a = await pm.subscribe(options).catch(() => { throw Error('Ce navigateur n’a pas pu activer les rappels. Essayez avec Chrome, ou Safari sur iPhone.'); }); }
  if (a.endpoint !== etat.endpoint) etat = await api('PUT', 'abonnement', { abonnement: a.toJSON() });
};

const afficher = () => {
  const e = etat, c = e.citation;
  $('date').textContent = new Intl.DateTimeFormat('fr', { weekday: 'long', day: 'numeric', month: 'long' }).format();
  $('noms').textContent = e.autre ? `${e.prenom} et ${e.autre}` : e.prenom;
  $('citation').textContent = c.auteur ? `« ${c.texte} »` : c.texte;
  $('citation').className = c.texte.length > 95 ? 'long' : '';
  $('auteur').textContent = c.auteur ?? '';
  $('attention').textContent = e.attention.texte;
  $('invitation').hidden = !!e.autre;
  $('mon-code').textContent = $('code-pied').textContent = joli(e.code);
  for (const k of ['citation', 'attention']) {
    $('on-' + k).checked = !!e.heures[k];
    $('h-' + k).disabled = !e.heures[k];
    $('h-' + k).value = e.heures[k] ?? ($('h-' + k).value || (k === 'citation' ? '08:00' : '18:30'));
  }
  const actif = !!e.endpoint && possible && Notification.permission === 'granted';
  $('eteints').hidden = actif; $('allumes').hidden = !actif;
  $('bloques').hidden = !(possible && Notification.permission === 'denied');
  montrer('jour');
};

const charger = async () => {
  if (!localStorage.getItem(CLE)) return accueillir();
  try {
    etat = await api('GET', 'etat');
    if (etat.fuseau !== fuseau) etat = await api('PUT', 'reglages', { ...etat.heures, fuseau });
  } catch (x) {
    if (x.statut !== 401) { if (!etat) montrer('panne'); return; }
    localStorage.removeItem(CLE); etat = null; accueillir(); return avis(x.message);
  }
  afficher();
  /* Le téléphone renouvelle parfois son adresse de notification : on la remet à jour ici. */
  if (etat.endpoint && possible && Notification.permission === 'granted') try { await abonner(); } catch { /* nouvel essai à la prochaine ouverture */ }
};

let avecCode = false;
const modeCode = v => {
  avecCode = v; $('zone-code').hidden = !v; $('code').required = v;
  $('valider').textContent = v ? 'Rejoindre notre espace' : 'Créer notre espace';
  $('basculer').textContent = v ? 'Je n’ai pas de code' : 'J’ai déjà un code';
};
const accueillir = () => {
  if (iphone && !installee) {
    if (invite) { $('code-a-noter').hidden = false; $('code-a-noter').querySelector('strong').textContent = invite; }
    return montrer('installer');
  }
  modeCode(!!invite); if (invite) $('code').value = invite;
  montrer('entree');
};

$('basculer').addEventListener('click', () => modeCode(!avecCode));
clic('form-entree', async () => {
  const { jeton } = await api('POST', 'entrer', { prenom: $('prenom').value, fuseau, ...(avecCode && { code: $('code').value }) });
  localStorage.setItem(CLE, jeton); history.replaceState(null, '', '/');
  await charger(); scrollTo(0, 0);
}, 'submit');
clic('activer', async () => {
  if (!possible) throw Error('Ce navigateur ne reçoit pas de rappels. Ouvrez la page dans Chrome, ou dans Safari sur iPhone.');
  const p = await Notification.requestPermission();
  if (p === 'granted') { await abonner(); avis('C’est prêt. Touchez « Recevoir un essai » pour vérifier.'); }
  afficher();
});
clic('essai', async () => { await api('POST', 'essai'); avis('Rappel envoyé. Il arrive dans quelques secondes.'); });
clic('couper', async () => {
  etat = await api('PUT', 'abonnement', { abonnement: null });
  await (await (await recepteur).pushManager.getSubscription())?.unsubscribe();
  afficher(); avis('Les rappels sont coupés sur ce téléphone.');
});
clic('partager', async () => {
  const lien = `${location.origin}/?code=${joli(etat.code)}`, text = `Rejoins-moi sur Nous deux. Notre code : ${joli(etat.code)}`;
  if (navigator.share) return navigator.share({ text, url: lien }).catch(x => { if (x.name !== 'AbortError') throw Error('Le partage n’a pas fonctionné. Donnez-lui le code affiché.'); });
  await navigator.clipboard.writeText(`${text}\n${lien}`); avis('Invitation copiée. Collez-la dans un message.');
});
clic('quitter', async () => {
  if (!confirm('Quitter cet espace ? Vos réglages seront effacés et vous ne recevrez plus de rappels.')) return;
  await api('DELETE', 'membre');
  localStorage.removeItem(CLE); etat = null;
  if (possible) await (await (await recepteur).pushManager.getSubscription())?.unsubscribe();
  accueillir();
});
clic('recharger', charger);
for (const k of ['citation', 'attention']) for (const pre of ['on-', 'h-']) $(pre + k).addEventListener('change', async () => {
  const lire = g => $('on-' + g).checked ? $('h-' + g).value : null;
  const heures = { citation: lire('citation'), attention: lire('attention') };
  if (heures.citation === '' || heures.attention === '') return;
  try { etat = await api('PUT', 'reglages', { ...heures, fuseau }); avis('C’est noté.'); } catch (x) { avis(x.message); }
  afficher();
});
/* L'application reste souvent ouverte en arrière-plan : on recharge le texte du jour au retour. */
document.addEventListener('visibilitychange', () => { if (!document.hidden && etat) charger(); });
charger();

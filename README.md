# Cairn

Simulateur d'épargne et d'investissement. Argent fictif, cours des cryptos réels (Kraken), autres cours simulés, aucun service financier.

- `index.html` : page d'accueil
- `app/index.html` : le simulateur, en un seul fichier
- `mentions-legales.html`, `confidentialite.html` : à mettre à jour avant toute activité commerciale

## Mettre en ligne avec GitHub Pages
1. Dépôt > Settings > Pages
2. Source : « Deploy from a branch », branche `main`, dossier `/ (root)`, puis Save

## Utiliser son propre nom de domaine
1. Settings > Pages > Custom domain : saisir `www.votrenom.fr`
2. Chez le vendeur du domaine, créer un enregistrement CNAME : `www` vers `VOTRE-COMPTE.github.io`
3. Pour `votrenom.fr` sans `www`, quatre enregistrements A : `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153`
4. Cocher « Enforce HTTPS » dès que la case est disponible

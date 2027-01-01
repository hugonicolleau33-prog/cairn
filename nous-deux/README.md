# Nous deux

Une citation et une petite attention chaque jour, les mêmes sur les deux téléphones, à l'heure choisie par chacun. Projet indépendant de Cairn.

## Mettre en ligne (une seule fois)
[![Installer sur Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/hugonicolleau33-prog/cairn/tree/main/nous-deux)

Le bouton fonctionne une fois ce dossier présent sur la branche `main`. Aucune clé à saisir : le serveur crée les siennes. Cloudflare donne une adresse du type `https://nous-deux.votre-compte.workers.dev`.

Depuis un ordinateur : `npm install && npx wrangler deploy`

## Sur les téléphones
1. Ouvrir l'adresse. Sur iPhone (iOS 16.4 ou plus) : Safari, Partager, « Sur l'écran d'accueil », puis ouvrir l'icône. Sur Android : Chrome, menu, « Installer l'application ».
2. Le premier crée l'espace et envoie l'invitation, l'autre saisit le code.
3. Chacun touche « Activer les rappels », puis « Recevoir un essai ».

Nouveau téléphone : saisir le même code et le même prénom. L'ancien est alors débranché.

## Changer les textes
Dans `src/textes.js`, une ligne par texte. Les citations sans auteur ont été écrites pour l'application.

## Ce que le serveur garde
Les prénoms, les heures, le fuseau horaire et l'adresse de notification de chaque téléphone. Tout est effacé quand les deux ont touché « Quitter cet espace ».

## Vérifier
`npm install && npm test` (environ une minute : un test attend un vrai rappel).

# Serveur de l'assistant Cairn

Relie le site à Claude sans jamais montrer la clé. Tant qu'il n'est pas installé, l'assistant calcule sur l'appareil du visiteur.

[![Installer sur Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/hugonicolleau33-prog/cairn/tree/main/serveur-ia)

## Deux valeurs à saisir pendant l'installation
- `ANTHROPIC_API_KEY` : la clé créée sur https://platform.claude.com. À coller uniquement là, jamais dans ce dépôt.
- `MODELE` : le nom du modèle, à choisir dans https://platform.claude.com/docs/en/about-claude/models/overview

Ouvrir ensuite l'adresse du serveur : elle doit afficher `"pret":true`. La mettre dans `adresse.txt` (sans `/` final), puis relancer `build.py`.

## Réglages (Cloudflare > cairn-assistant > Settings > Variables)
- `ACTIF` : `non` coupe Claude tout de suite
- `PAR_VISITEUR` : 15 réponses par jour
- `TOTAL_JOUR` : 100 réponses par jour pour tout le site
- `ORIGINES` : sites autorisés, séparés par des virgules

Les plafonds comptent des réponses, pas des euros. Fixer aussi une limite de dépense mensuelle sur https://platform.claude.com/spending/spend-limits

## Ce qu'il garde
Le nombre de demandes du jour par visiteur, sous une empreinte brouillée et effacée à la première demande du lendemain. Ni les questions, ni les chiffres, ni les réponses.

## Vérifier
`npm install && npm test` lance le serveur face à une fausse API, sans dépense.

## Avant d'activer

L'application parle d'un « prestataire d'IA américain, nommé dans la page Confidentialité ». Ajouter dans `confidentialite.html` le nom du prestataire (Anthropic), ce qui lui est envoyé et la durée de conservation, puis seulement remplir `adresse.txt`.

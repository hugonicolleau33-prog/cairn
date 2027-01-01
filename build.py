"""Fabrique app/index.html à partir du prototype : python3 build.py chemin/vers/index.html"""
import os, re, sys
# Adresse du serveur de l'assistant (voir serveur-ia/). Fichier absent ou vide : l'assistant calcule sur l'appareil.
ia = open('serveur-ia/adresse.txt', encoding='utf-8').read().strip() if os.path.exists('serveur-ia/adresse.txt') else ''
assert not ia or re.fullmatch(r'https://[a-z0-9.-]+', ia), 'adresse du serveur invalide'
s = open(sys.argv[1], encoding='utf-8').read()
def r(a, b):
    global s
    assert s.count(a) == 1, (s.count(a), a)
    s = s.replace(a, b)
s = re.sub(r'<meta name="claude:search"[^>]*>', '<meta name="description" content="Simulateur gratuit d’épargne et d’investissement : argent fictif, cryptos au cours réel.">', s)
r('<title>Cairn épargne et investissement</title>', """<title>Cairn, le simulateur</title>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; manifest-src 'self'; connect-src https://api.kraken.com""" + (ia and ' ' + ia) + """; form-action 'none'; base-uri 'none'">
<link rel="icon" href="../favicon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="../assets/icone-180.png"><link rel="manifest" href="../manifest.webmanifest"><meta name="theme-color" content="#000000">""")
s = re.sub(r'<link rel="stylesheet" href="https://fonts.googleapis[^>]*>', '<link rel="stylesheet" href="../assets/police.css">', s)
r("sans service financier réel ni conseil en investissement.</footer>", "sans service financier réel ni conseil en investissement. <a href=\"../\" style=\"color:inherit\">Accueil du site</a>, <a href=\"../mentions-legales.html\" style=\"color:inherit\">mentions légales</a>, <a href=\"../confidentialite.html\" style=\"color:inherit\">confidentialité</a>.</footer>")
if not ia: r("'Calculé sur votre appareil';if(SRV", "'Calculé sur votre appareil';if(!SRV)$('#ias').insertAdjacentHTML('beforeend',' <a class=\"lk\" style=\"display:inline-block;min-height:0\" href=\"../#claude\">Essayer avec Claude</a>');if(SRV")
if ia: r("const SRV=''", f"const SRV='{ia}'")
assert 'https://' not in re.sub(r'<!--.*?-->', '', s).replace('https://api.kraken.com', '').replace(ia or '\0', ''), 'adresse externe restante'
open('app/index.html', 'w', encoding='utf-8').write(s)

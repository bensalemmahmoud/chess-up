# Chess Analytics : ton rapport Chess.com ou Lichess analysé par Stockfish

Ce script récupère tes parties publiques sur Chess.com ou Lichess, les fait analyser par le moteur Stockfish, et génère un tableau de bord HTML avec :

- **tes résultats** : score par cadence, Blancs contre Noirs, score selon l'écart d'Elo, évolution de l'Elo ;
- **tes ouvertures** : score, et évaluation Stockfish de la position après 12 coups ;
- **ton comportement** : score après une victoire ou une défaite, au fil d'une session, selon l'heure de jeu ;
- **l'analyse Stockfish** : gaffes, erreurs, imprécisions et précision par phase de jeu, résultats par type de finale, motifs tactiques de tes erreurs (fourchettes, clouages, matériel en prise, mats), erreurs selon le temps de réflexion, erreurs en zeitnot, occasions manquées, positions gagnantes non converties, positions perdantes sauvées ;
- **ma semaine** : chaque lundi, des objectifs calculés d'après tes données (rejouer les positions de ta priorité n°1, le cours de la structure où tu te trompes le plus, un objectif de jeu mesuré sur tes parties de la semaine) et un objectif libre, avec leur avancement, le temps d'entraînement que tu choisis et l'historique des semaines ;
- **tes 3 priorités d'entraînement**, classées selon les points qu'elles te coûtent, avec des exemples tirés de tes parties ;
- **les moments critiques** : chaque erreur avec le meilleur coup, et un lien qui ouvre la position sur l'échiquier d'analyse Lichess.
- **l'étude de position** : évaluer une position calme, dire d'où vient l'avantage, repérer ses éléments (structure de pions, sécurité du roi, activité des pièces, pièces en prise), trouver la menace adverse puis choisir son coup, avec un score par thème qui suit ta progression ;
- **les positions où tu te trompes** : ton taux d'erreurs selon ce qu'il y a sur l'échiquier (roi resté au centre, roi adverse exposé…), comparé à ta moyenne ;
- **des cours par structure de pions** (pion isolé, pions pendants, Carlsbad, chaînes française et est-indienne, étau de Maroczy, sicilienne, Stonewall, Londres, centres italien, ouvert…) : le plan de chaque camp, le plan en action dans des parties de grands maîtres (les coups-clés du plan, montrés sur l'échiquier), tes résultats et tes erreurs dans chaque structure, des parties de maîtres à rejouer coup par coup et des vidéos YouTube au bon moment ;
- **des modes d'entraînement** : explication du coup de Stockfish (« Pourquoi ? »), tes parties jouées sur l'échiquier analysées dans le navigateur, deviner le coup sur des parties de joueurs forts, finales de référence contre Stockfish, séries chronométrées sur tes erreurs, calcul et parties à l'aveugle.

Aucun compte ni mot de passe n'est nécessaire : seul l'identifiant Chess.com ou Lichess est utilisé, et les parties sont publiques.

## Installation

Il faut **Python 3.9 ou plus récent** ([python.org](https://www.python.org/downloads/) ; sous Windows, coche « Add Python to PATH » pendant l'installation).

Dans un terminal, depuis le dossier du projet :

```
python -m pip install -r requirements.txt
```

C'est tout. **Stockfish est téléchargé automatiquement** dans le dossier `stockfish/` à la première analyse (Windows, macOS et Linux).

## Utilisation

```
python chess_dashboard_generator.py --user ton_identifiant
```

Le rapport est créé dans `rapports/ton_identifiant/` :

- `chess_dashboard.html` : le tableau de bord, à ouvrir dans un navigateur ;
- `chess_games.csv` : toutes les parties, à ouvrir dans Excel.

Pour des parties **Lichess**, ajoute `--site lichess` :

```
python chess_dashboard_generator.py --site lichess --user ton_identifiant
```

Le rapport est alors créé dans `rapports/lichess_ton_identifiant/`. Les cadences Lichess sont `ultraBullet`, `bullet`, `blitz`, `rapid`, `classical` et `correspondence`. La précision Lichess n'est disponible que pour les parties que tu as fait analyser sur le site.

Si le compte Lichess a été **fermé**, l'API ne donne plus ses parties. Exporte-les en PGN (bouton « Exporter les parties » du profil, ou un fichier envoyé par le joueur), place le fichier dans `pgn/` et ajoute `--pgn` :

```
python chess_dashboard_generator.py --site lichess --user ancien_pseudo --pgn pgn/lichess_ancien_pseudo.pgn --since 2017-01 --cadences all
```

Le fichier est envoyé sur GitHub avec le projet, pour que le site publié puisse le relire. Comme l'export ne contient pas le nom des ouvertures, il est retrouvé d'après la position (base d'ouvertures de Lichess).

Par défaut, le script prend **les 6 derniers mois** et analyse avec Stockfish **les parties rapid** uniquement. Les statistiques de résultats couvrent toutes les cadences.

### Options

| Option | Effet | Exemple |
|---|---|---|
| `--site` | site des parties : `chesscom` (défaut) ou `lichess` | `--site lichess` |
| `--user` | identifiant Chess.com ou Lichess du joueur | `--user magnuscarlsen` |
| `--since` | premier mois pris en compte (AAAA-MM) | `--since 2026-01` |
| `--cadences` | cadences analysées par Stockfish (`rapid`, `blitz`, `bullet`, `daily`, ou `all`) | `--cadences rapid,blitz` |
| `--depth` | profondeur d'analyse : plus haut = plus précis mais plus lent | `--depth 16` |
| `--workers` | nombre de moteurs en parallèle (défaut : nombre de cœurs − 2) | `--workers 4` |
| `--no-analysis` | ne lance pas Stockfish ; utilise seulement les analyses déjà faites | |
| `--refresh` | re-télécharge aussi les parties déjà en cache | |
| `--pgn` | avec `--site lichess` : lit les parties dans un export PGN au lieu de l'API (compte fermé) | `--pgn pgn/lichess_bob.pgn` |
| `--langue` | le rapport existe toujours en français et en anglais : chaque visiteur le voit dans la langue de son navigateur et peut changer avec le sélecteur FR/EN en haut. `--langue` impose la langue de la première visite (et celle de la page d'accueil, en français sinon) | `--langue en` |

### Combien de temps ça prend ?

La première analyse est la plus longue. Sur un PC à 14 cœurs (12 moteurs en parallèle), 350 parties rapid ont pris environ 15 minutes. Sur un portable à 4 cœurs, compte plutôt une heure. Le blitz va plus vite par partie.

Les analyses sont gardées dans `cache/`. **Les exécutions suivantes n'analysent que les nouvelles parties** et prennent quelques secondes. Si tu interromps le script (Ctrl+C), tu peux le relancer : il reprend là où il s'était arrêté.

### Vidéos des cours

Les vidéos des cours par structure sont choisies une fois pour toutes par `videos_cours.py` (outil à part, qui demande `python -m pip install yt-dlp`) : pour chaque structure, il cherche sur YouTube en français et en anglais, garde les vidéos les plus vues dont le titre parle vraiment de la structure, et lit leurs sous-titres pour trouver le moment où elle est expliquée. Seuls l'identifiant de la vidéo, son titre, sa chaîne, son nombre de vues et ce minutage sont écrits dans `cours/videos.json` (à envoyer sur GitHub) : jamais la transcription.

```
python videos_cours.py                                # toutes les structures, 20 000 vues minimum
python videos_cours.py --min-vues 50000 --par-structure 4 --structures pion_isole,carlsbad
```

## Comment lire l'analyse

- **Imprécision, erreur, gaffe** : coup qui fait perdre au moins 10, 20 ou 30 points de pourcentage de chances de gain selon Stockfish. Ce sont les mêmes seuils que Lichess.
- **Phases** : l'ouverture couvre les 12 premiers coups. La finale commence quand il reste peu de pièces : 26 points de matériel ou moins, pions exclus (dame = 9, tour = 5, fou et cavalier = 3). Le milieu de partie est entre les deux.
- **Zeitnot** : coup joué avec moins de 10 % du temps initial à la pendule (et au minimum 15 secondes).
- **Occasion manquée** : l'adversaire vient de faire une grosse erreur, et ton coup ne la punit pas.
- **Position gagnante** : au moins 80 % de chances de gain, soit environ +4. **Position perdante** : 20 % ou moins ; elle est « sauvée » si la partie finit par une nulle ou une victoire.
- **Motifs tactiques** : pour chaque erreur, ce que le meilleur coup gagnait (« manqué ») et ce que la meilleure réponse adverse gagne après ton coup (« subi ») : matériel (prise d'une pièce non défendue ou plus précieuse), fourchette (une pièce attaque deux cibles), clouage sur le roi, mat. La détection ne regarde qu'un coup : une combinaison plus longue apparaît « sans motif ».
- **Type de finale** : selon les pièces restantes à l'entrée en finale (rois et pions exclus). Le score « attendu » est celui que donneraient exactement tes chances de gain à ce moment-là.
- **Session** : parties enchaînées à moins d'une heure d'intervalle.
- **Marge du hasard** : un écart est signalé comme net seulement s'il dépasse deux écarts-types (pour l'objectif +200 Elo, estimés en rééchantillonnant les parties). En dessous, avec ce nombre de parties, il pourrait n'être que de la chance.
- **Temps de réflexion** : temps passé sur le coup, rapporté au temps total d'une partie (temps initial + 40 incréments). En 10 min : « réflexe » = moins de 6 s, « longue réflexion » = 48 s et plus.
- **Priorités** : chaque partie non gagnée est attribuée à une cause principale (pendule, conversion d'une position gagnante, phase de la plus grosse erreur, ou jeu positionnel s'il n'y a pas d'erreur nette). Les causes sont classées selon les points perdus : 1 par défaite, ½ par nulle.

Ce sont des indicateurs statistiques. Ils montrent où regarder ; ils ne remplacent pas l'analyse de tes parties.

## Ce que contient le tableau de bord

| Onglet | Contenu |
|---|---|
| **Accueil** | « Ma semaine » : chaque lundi, 4 objectifs calculés d'après tes données — rejouer des positions du thème de ta priorité n°1, lire le cours de la structure où tu te trompes le plus et y rejouer tes erreurs, et un objectif de jeu mesuré sur tes parties de la semaine (jouer plus de parties lentes si ta cadence analysée se fait rare, aucune défaite au temps, ne pas enchaîner après deux défaites, ou moins de gaffes que ta moyenne) —, des variantes à écrire pour le calcul, deux objectifs de plus (dont la visualisation, ou l'exercice de jugement qui correspond à tes erreurs de calcul) si tu choisis 4 h par semaine, et un objectif libre que tu écris et coches. Le volume suit le temps d'entraînement choisi (1, 2 ou 4 h) ; un objectif atteint devient plus exigeant la semaine suivante, un objectif rempli à moins de la moitié est allégé. Barres d'avancement, bouton « Y aller » vers l'exercice, bilan des semaines précédentes ; le journal d'activité passe dans le lien de synchronisation, donc ton téléphone et ton ordinateur comptent ensemble. « Commencer ma séance » enchaîne les exercices du jour tirés de ces objectifs (environ 20 minutes : positions du thème, cours puis tes erreurs dans sa structure, études…), avec un bandeau qui compte chaque étape et un bilan à la fin. En dessous, trois repères — ton Elo et sa tendance sur 30 jours, l'objectif +200, ta priorité n°1 — qui mènent chacun à sa section du diagnostic. |
| **Diagnostic** | Tout ce qui décrit ton jeu, avec un sommaire et les filtres cadence / période : tes **3 priorités d'entraînement** (classées selon les points qu'elles te coûtent) ; l'**objectif +200 Elo** (tes indicateurs Stockfish comparés à ceux de joueurs 200 points au-dessus de toi dans ta cadence principale, choisis parmi tes adversaires puis parmi les leurs, échantillon renouvelé tous les 30 jours) ; les résultats (chiffres clés, score par cadence, couleur, écart d'Elo, évolution, constats) ; les erreurs (progression mois par mois, phases, causes des défaites, motifs, temps de réflexion, rapid contre blitz, positions où tu te trompes) ; les ouvertures, dont **Mon répertoire** (tes ouvertures coup par coup, ton score dans chaque ligne, les coups où Stockfish recommande mieux, et « Jouer contre Stockfish depuis cette position » pour continuer la ligne, ou jouer les coups adverses contre Stockfish qui joue ta couleur) ; tes finales ; ton comportement (après une défaite, au fil de la session, selon l'heure). |
| **S'entraîner** | Les modes sont rangés en quatre familles, chacun avec une phrase qui dit à quoi il sert : *Mes erreurs* (Trouver le coup, Série chronométrée, Mes parties sur l'échiquier), *Comprendre* (Cours, Étudier la position, Deviner le coup), *Calculer* (Écris ta variante, Visualisation, Juger la position, Calcul à l'aveugle, Partie à l'aveugle) et *Technique* (Finales de référence). Exercices sur tes propres positions, avec répétition espacée. Les autres coups que Stockfish juge presque aussi bons sont acceptés. Après un exercice, « Jouer la suite contre Stockfish » te fait continuer la partie dans le navigateur, au niveau de ton objectif, au tien ou à un niveau plus facile : chacun de tes coups est jugé (meilleur coup, imprécision, erreur, gaffe) et un bilan s'affiche à l'arrêt. Mode « Étudier la position » : une position calme à évaluer (qui est mieux, et de combien), puis dire d'où vient l'avantage, cocher des énoncés sur ses éléments (pour toi et pour l'adversaire, avec explications et cases surlignées), trouver ce que menace l'adversaire et enfin jouer ton coup, jugé par Stockfish dans le navigateur. Les positions sont calmes (l'évaluation ne bouge pas dans les coups suivants) et viennent de tes parties, de celles de joueurs plus forts que toi et de parties longues (cadence classique) de joueurs du haut du classement Lichess, choisies d'abord sur tes thèmes les plus faibles, tes ouvertures et ta phase la moins précise ; ton score par thème et son évolution mensuelle sont suivis. « Pourquoi ? » explique le coup de Stockfish : sa variante (à rejouer sur l'échiquier), ce qu'elle change (matériel, structure de pions, roi, activité des pièces), la menace adverse que le coup pare, et la réfutation du coup joué en partie. « Mes parties sur l'échiquier » : colle une partie jouée en club ou en tournoi (PGN, notation française ou anglaise) ; Stockfish l'analyse dans le navigateur et tes erreurs deviennent un thème d'entraînement, sans rien envoyer nulle part. Mode « Cours » : tes structures de pions classées selon tes erreurs (en rouge quand tu t'y trompes nettement plus que ta moyenne), et pour chacune son cours — l'idée de la structure, le plan du camp que tu joues, le plan en action chez les grands maîtres (les coups-clés de ce plan dans des parties lentes des tournois retransmis sur Lichess, entre joueurs à 2400 Elo et plus, gagnées par le camp qui les joue : un clic montre la position avec le coup en flèche, et un lien ouvre la partie), tes dernières parties dans la structure, tes erreurs à rejouer (thème « Structure : … » de « Trouver le coup »), des parties de maîtres à rejouer dans « Deviner le coup » depuis l'entrée dans la structure, et des vidéos YouTube qui démarrent au moment où la structure est expliquée. Autres modes : « Deviner le coup » (rejouer une partie longue d'un joueur du haut du classement Lichess de son côté, ton coup comparé au sien), « Finales de référence » (Lucena, Philidor, opposition, percée, mats de base… contre Stockfish, d'abord dans les types de finale où tu perds le plus de points, chacun de tes coups jugé), « Série chronométrée » (dix de tes positions à enchaîner le plus vite possible, la même série revenant tant qu'elle n'est pas réussie en entier) et « Calcul à l'aveugle » (lire une suite de coups sans que l'échiquier bouge, puis trouver le meilleur coup de la position d'arrivée). Mode « Partie à l'aveugle » : une partie contre Stockfish, au niveau de ton choix, sans voir les pièces — depuis le début, une position de tes parties, une position de joueur fort ou une position collée (FEN ou coups) ; tu choisis ce que tu vois (jetons de couleur, pions seulement, échiquier vide), tu peux reprendre un coup, les coups impossibles, les coups d'œil et les coups repris sont comptés, et le bilan juge tes coups à la fin. « Continuer à l'aveugle » lance la même chose depuis une position de « Trouver le coup ». Mode « Écris ta variante » : sur une position où tu t'es trompé, sans bouger les pièces, tu notes tes coups candidats, tu écris la suite que tu calcules (au moins 3 de tes coups, réponses adverses comprises, en notation française ou anglaise), des variantes secondaires si tu veux, puis ton évaluation de la position finale ; Stockfish corrige chaque coup, montre les candidats et les défenses que tu n'as pas vus, et retient la cause de la première erreur (candidat oublié, bon coup écarté, défense sous-estimée, position perdue de vue, calcul arrêté trop tôt, évaluation à côté…), avec un bilan de tes causes les plus fréquentes. Mode « Visualisation » : quatre exercices progressifs — connaître l'échiquier sans le voir, reconstruire une position montrée quelques secondes, suivre une suite de coups sur un échiquier figé, puis la suivre quand les pièces s'effacent — dont la difficulté s'adapte à tes réussites. Mode « Juger la position » : cinq exercices courts (trouver tous les échecs et toutes les prises, position calme ou à calculer, faut-il échanger, finale gagnée ou non, laquelle de deux positions est la meilleure), avec un conseil tiré de la cause d'erreur la plus fréquente de tes variantes écrites. « Étudier la position » mesure aussi ton biais d'évaluation : trop optimiste ou trop pessimiste pour ton camp, et dans quelles situations. « Synchroniser mes appareils » transfère ta progression d'un appareil à l'autre par un lien. |
| **Adversaire** | Entre le pseudo d'un adversaire : ses parties récentes sont analysées pour trouver ses ouvertures, ses points forts et ses points faibles. « Tes ouvertures face aux siennes » compare ton score et le sien dans chaque ouverture qu'il joue : à viser, à éviter, ou à préparer si tu ne l'as presque jamais jouée. « T'entraîner contre ses ouvertures » te fait jouer contre lui depuis le premier coup : il répond avec les coups de ses parties, puis Stockfish continue à peu près à son niveau, et chacun de tes coups est jugé. |
| **Parties** | Toutes les parties, avec recherche et export CSV, puis tes moments critiques (chaque erreur avec le meilleur coup) et les positions gagnantes non converties. |
| ⚙ **Réglages** | La langue du rapport et la synchronisation entre appareils (roue dentée en haut de la page). |

La première exécution après une mise à jour peut être plus longue : Stockfish calcule les coups alternatifs des parties déjà analysées, et les parties de l'échantillon de l'objectif.

## Plusieurs joueurs : le fichier `amis.txt`

`amis.txt` liste les joueurs, un par ligne, avec les mêmes options qu'en ligne de commande :

```
--site chesscom --user mahmoud_ben_salem --since 2026-04 --cadences rapid
--site lichess  --user amengaieb         --since 2020-03 --cadences blitz
```

```
python chess_dashboard_generator.py --amis amis.txt
```

génère tous les rapports, puis la page d'accueil `rapports/index.html` avec un lien vers chaque joueur. `amis.txt` reste sur ton PC : il n'est pas envoyé sur GitHub. Les options données en ligne de commande (`--no-analysis`, `--refresh`, `--workers`) s'appliquent à tous les joueurs ; `--langue` impose la langue de première visite des rapports (une ligne peut avoir la sienne) et celle de la page d'accueil.

## Publier les rapports en ligne, chacun avec son mot de passe

Le site est publié gratuitement sur GitHub Pages et mis à jour **chaque nuit**. Chaque rapport est **chiffré** (AES-256) avec le mot de passe de son joueur : sans ce mot de passe, personne ne peut le lire, même en téléchargeant le fichier. Tes amis n'ont rien à installer : ils ouvrent leur lien, entrent leur mot de passe, et peuvent cocher « Se souvenir sur cet appareil ».

### 1. Un mot de passe par joueur

Dans `amis.txt`, chaque ligne se termine par `--mot-de-passe ...`. Pour en créer un solide :

```
python chess_dashboard_generator.py --nouveau-mot-de-passe
```

Transmets à chaque ami son lien et son mot de passe **en privé**. Un mot de passe faible pourrait être deviné.

### 2. Mise en place sur GitHub, une seule fois

1. Crée un dépôt **public** sur GitHub et envoie le projet dessus. `amis.txt`, `rapports/` et `site/` ne sont jamais envoyés (`.gitignore`). `cache/analyses.json` l'est, pour que les analyses déjà faites sur ton PC ne soient pas refaites.
2. **Settings → Secrets and variables → Actions → New repository secret** : nom `AMIS`, valeur = tout le contenu de ton `amis.txt`.
3. **Settings → Pages → Source : GitHub Actions**.
4. Onglet **Actions → Rapports → Run workflow**.

Le lien de chaque joueur est `https://<ton-compte>.github.io/<dépôt>/<joueur>/`, où `<joueur>` est par exemple `mahmoud_ben_salem` (Chess.com) ou `lichess_amengaieb` (Lichess). La page d'accueil du site ne liste aucun nom.

### Ajouter un ami ou changer un mot de passe

Modifie `amis.txt`, puis recopie-le dans le secret `AMIS` (Settings → Secrets → AMIS → Update). La première analyse d'un nouvel ami peut prendre une heure ou plus sur GitHub ; tu peux aussi la lancer sur ton PC avec `--amis amis.txt`, puis envoyer `cache/analyses.json`.

### Ce qui reste visible

Les pseudos suivis apparaissent dans les journaux d'exécution de GitHub (publics), mais jamais les résultats ni les mots de passe. Quiconque a le mot de passe d'un rapport peut le lire.

Pour vérifier en local ce qui sera publié : `python chess_dashboard_generator.py --amis amis.txt --publier` écrit le site dans `site/`.

## Partager un rapport

`chess_dashboard.html` est un fichier autonome : tu peux l'envoyer tel quel par e-mail ou messagerie. Il faut juste une connexion internet pour afficher les graphiques.

## Partager le script

Envoie le dossier **sans** les sous-dossiers `stockfish/`, `cache/`, `rapports/` et `ancienne_version/` : ils sont volumineux ou personnels, et sont recréés automatiquement. Les fichiers utiles sont :

```
chess_dashboard_generator.py
chess_analysis.py
chess_structures.py
videos_cours.py
requirements.txt
README.md
cours/
templates/
tests/
web/
```

Le fichier `.gitignore` exclut déjà ces dossiers si tu publies le projet sur GitHub.

## Tests

```
python -m unittest discover -s tests
```

Ils vérifient les calculs Stockfish, la lecture des parties, le répertoire, l'échantillon de l'objectif et le chiffrement. Sur GitHub, ils sont lancés avant chaque publication : si l'un échoue, le site garde sa version précédente.

`tests/test_dashboard.py` joue aussi le dashboard dans un vrai navigateur, sur des données inventées : onglets, indices, Stockfish du navigateur, partie contre Stockfish, étude, « Deviner le coup », finales, et aucune page plus large que l'écran. Il faut Node 22 ou plus et Edge, Chrome ou Chromium, sinon ce test est ignoré, ainsi qu'une connexion internet (chess.js et Stockfish viennent de CDN). Options : `NAVIGATEUR=<chemin>`, `SANS_MOTEUR=1` (sans Stockfish), `TAILLE=390x844` (écran de téléphone), `CAPTURES=<dossier>` (une capture d'écran par scénario). Pour lancer seulement les scénarios : `node tests/navigateur.mjs <page.html> <navigateur>`.

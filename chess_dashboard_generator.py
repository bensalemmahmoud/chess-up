#!/usr/bin/env python3
# Chess.com / Lichess personal dashboard generator
# Creates rapports/<joueur>/chess_dashboard.html and chess_games.csv (rapports/lichess_<joueur>/ pour Lichess),
# with an optional Stockfish analysis of the games (see chess_analysis.py).
# Requirements: Python 3.9+, requests and chess (python -m pip install -r requirements.txt)
#
# Usage (voir README.md) :
#   python chess_dashboard_generator.py --user <identifiant>    # analyse Stockfish des parties rapid
#   python chess_dashboard_generator.py --site lichess --user <identifiant>   # parties Lichess
#   python chess_dashboard_generator.py --cadences rapid,blitz  # ajoute le blitz (le cache évite de refaire le rapid)
#   python chess_dashboard_generator.py --since 2026-01         # période analysée (défaut : les 6 derniers mois)
#   python chess_dashboard_generator.py --no-analysis           # statistiques seules, sans moteur

import argparse, base64, csv, gzip, hashlib, html, io, json, logging, os, re, secrets, shlex, shutil, sys, time
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
import chess, chess.pgn
import requests

import chess_analysis
import chess_structures

DEFAULT_USERNAME = "mahmoud_ben_salem"   # joueur analysé quand --user n'est pas précisé
DEFAULT_MONTHS = 6                       # période par défaut : le mois en cours et les 5 précédents
BASE_DIR = Path(__file__).resolve().parent
REPORTS_DIR = BASE_DIR / "rapports"
SITE_DIR = BASE_DIR / "site"                 # version publiée (--publier) : rapports chiffrés uniquement
PBKDF2_ITERATIONS = 600_000                  # dérivation de la clé de chiffrement à partir du mot de passe
BUILD = datetime.now().strftime("%Y%m%d%H%M%S")   # version de cette publication (site/version.txt) : les pages plus anciennes se rechargent
TEMPLATES_DIR = BASE_DIR / "templates"
CACHE_DIR = BASE_DIR / "cache"
ANALYSIS_CACHE = CACHE_DIR / "analyses.json"   # partagé entre joueurs : une partie entre deux amis n'est analysée qu'une fois
OBJECTIVES_CACHE = CACHE_DIR / "objectifs.json"   # échantillons de joueurs plus forts, partagés entre joueurs de même niveau
OBJECTIVE_GAP = 200        # objectif : les joueurs de cet écart d'Elo au-dessus du joueur, dans sa cadence principale
OBJECTIVE_PLAYERS = 15     # joueurs de l'échantillon...
OBJECTIVE_GAMES = 6        # ... et parties récentes analysées pour chacun
OBJECTIVE_WIDTH = 75       # « autour de » l'objectif : à ± ce nombre de points
OBJECTIVE_MAX_AGE = 30     # jours avant de renouveler l'échantillon
STUDY_OTHERS_MAX = 300     # positions d'étude tirées des parties de joueurs plus forts
CLASSICAL_CACHE = CACHE_DIR / "classiques.json"   # parties longues de joueurs forts, partagées par tous les rapports
CLASSICAL_PLAYERS = 12     # joueurs du haut du classement Lichess en cadence classique...
CLASSICAL_GAMES = 6        # ... et parties récentes de chacun
MASTERS_CACHE = CACHE_DIR / "maitres.json"         # parties de grands maîtres (retransmissions Lichess), pour les cours par structure
STRUCTURES_CACHE = CACHE_DIR / "structures.json"   # ce qu'ils font dans chaque structure, calculé une fois par échantillon
STRUCTURES_VERSION = 4     # à incrémenter si les règles de chess_structures changent (recalcule structures.json)
MASTER_GAMES = 3000        # parties de maîtres retenues...
MASTER_MIN_ELO = 2400      # ... entre joueurs de ce niveau au moins (Elo FIDE), en cadence lente
MASTER_TOUR_MAX = 250      # au plus ce nombre de parties par tournoi, pour varier les joueurs
MASTER_PAGES = 10          # pages de la liste des tournois récents parcourues au plus (Lichess en donne 5)
MASTER_TOUR_BYTES = 2_000_000   # export PGN d'un tournoi lu au plus jusqu'à cette taille...
MASTER_TOUR_SECONDS = 45   # ... ou pendant ce temps (Lichess envoie lentement ceux des gros tournois)
MASTER_MAX_AGE = 90       # jours avant de renouveler l'échantillon
VIDEOS_FILE = BASE_DIR / "cours" / "videos.json"   # vidéos par structure (outil videos_cours.py), versionné
OPENINGS_CACHE = CACHE_DIR / "ouvertures.json"   # noms d'ouvertures Lichess, pour les exports PGN qui n'en ont pas
OPENINGS_URL = "https://raw.githubusercontent.com/lichess-org/chess-openings/master/{}.tsv"
USERNAME = DEFAULT_USERNAME              # remplacé par --user dans main()
SESSION = requests.Session()
SESSION.headers.update({
    "User-Agent": "PersonalChessStats/1.0 (public-data analysis, https://github.com/official-stockfish/Stockfish)",
    "Accept": "application/json, text/plain, */*",
})

def get_json(url, retries=4):
    for attempt in range(retries):
        response = SESSION.get(url, timeout=45)
        if response.status_code == 429:
            wait = min(60, 5 * (attempt + 1))
            print(f"Limite API atteinte ; pause de {wait}s...")
            time.sleep(wait)
            continue
        response.raise_for_status()
        return response.json()
    raise RuntimeError(f"Impossible de récupérer {url} après plusieurs tentatives")

def month_key_from_url(url):
    m = re.search(r"/games/(\d{4})/(\d{2})$", url)
    return (int(m.group(1)), int(m.group(2))) if m else (0, 0)

def fetch_month(url, refresh):
    """Les mois terminés sont mis en cache localement ; le mois en cours est toujours re-téléchargé."""
    year, month = month_key_from_url(url)
    games_dir = CACHE_DIR / "parties" / USERNAME
    path = games_dir / f"{year:04d}-{month:02d}.json"
    now = datetime.now(timezone.utc)
    finished = (year, month) < (now.year, now.month)
    if finished and path.exists() and not refresh:
        return json.loads(path.read_text(encoding="utf-8")), True
    data = get_json(url)
    games_dir.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data), encoding="utf-8")
    return data, False

def parse_date(game):
    if game.get("end_time"):
        return datetime.fromtimestamp(int(game["end_time"]), tz=timezone.utc).strftime("%Y-%m-%d")
    m = re.search(r'\[UTCDate "(\d{4}\.\d{2}\.\d{2})"\]', game.get("pgn", ""))
    return m.group(1).replace(".", "-") if m else ""

def player_side(game):
    me = USERNAME.lower()
    white = game.get("white", {})
    black = game.get("black", {})
    if white.get("username", "").lower() == me:
        return "Blancs", white, black
    if black.get("username", "").lower() == me:
        return "Noirs", black, white
    return "Inconnu", {}, {}

def result_for_me(game, side):
    mine = game.get("white" if side == "Blancs" else "black", {}).get("result", "")
    if mine == "win":
        return "Victoire"
    if mine in ("agreed", "stalemate", "repetition", "insufficient", "50move", "timevsinsufficient"):
        return "Nulle"
    if mine:
        return "Défaite"
    m = re.search(r'\[Result "([^"]+)"\]', game.get("pgn", ""))
    if m:
        res = m.group(1)
        if res == "1/2-1/2": return "Nulle"
        if res in ("1-0", "0-1"):
            return "Victoire" if (res == "1-0") == (side == "Blancs") else "Défaite"
    return "Inconnue"

def termination(mine, opp):
    """Code de fin de partie Chess.com : celui du perdant, ou celui de la nulle."""
    return opp.get("result", "") if mine.get("result") == "win" else mine.get("result", "")

def opening_name(game):
    pgn = game.get("pgn", "")
    m = re.search(r'\[ECOUrl "([^"]+)"\]', pgn)
    if m:
        return re.sub(r"-+", " ", m.group(1).rstrip("/").split("/")[-1])
    return game.get("eco", "").rsplit("/", 1)[-1] or "Inconnue"

def opening_variant(name):
    """« Caro Kann Defense Exchange Variation 3...cxd5 4.Nf3 » -> « Caro-Kann Defense Exchange Variation »"""
    v = re.split(r"\s*\.\.\.|\s+\d", name)[0].strip()
    v = re.sub(r"\s+(with|and)$", "", v).replace("Caro Kann", "Caro-Kann")
    return v or name

def opening_family(name):
    """« Caro-Kann Defense Exchange Variation » -> « Caro-Kann Defense », « Kings Gambit Declined ... » -> « Kings Gambit Declined »"""
    words = opening_variant(name).split()
    for i, w in enumerate(words):
        if w in ("Defense", "Opening", "Game", "Gambit", "Attack", "System", "Countergambit"):
            j = i + 1
            if j < len(words) and words[j] in ("Accepted", "Declined"):
                j += 1
            return " ".join(words[:j])
    return " ".join(words[:3]) or name

def first_moves(pgn, n=chess_analysis.OPENING_PLIES):
    """Premiers coups (SAN) d'un PGN, sans python-chess : rapide même sur des milliers de parties."""
    text = re.sub(r"\[[^\]]*\]|\{[^}]*\}|\([^)]*\)|\$\d+", " ", pgn)
    moves = []
    for token in text.split():
        token = re.sub(r"^\d+\.+", "", token)
        if token and token not in ("1-0", "0-1", "1/2-1/2", "*"):
            moves.append(token)
    return " ".join(moves[:n])

def game_row(game):
    side, mine, opp = player_side(game)
    date = parse_date(game)
    accuracies = game.get("accuracies") or {}
    my_acc = accuracies.get("white" if side == "Blancs" else "black")
    opp_acc = accuracies.get("black" if side == "Blancs" else "white")
    pgn = game.get("pgn", "")
    eco_match = re.search(r'\[ECO "([^"]+)"\]', pgn)
    opening = opening_name(game)
    return {
        "date": date, "mois": date[:7] if date else "Inconnu",
        "cadence": str(game.get("time_class") or "inconnu").lower(),
        "couleur": side, "resultat": result_for_me(game, side),
        "elo_joueur": mine.get("rating", ""), "elo_adversaire": opp.get("rating", ""),
        "adversaire": opp.get("username", "Inconnu"),
        "precision_joueur_%": my_acc if my_acc is not None else "",
        "precision_adversaire_%": opp_acc if opp_acc is not None else "",
        "ouverture": opening, "famille": opening_family(opening), "variante": opening_variant(opening),
        "ECO": eco_match.group(1) if eco_match else "",
        "lien": game.get("url", ""), "time_control": game.get("time_control", ""),
        "rated": game.get("rated", ""), "fin": termination(mine, opp),
        "rules": game.get("rules", "chess"), "coups": first_moves(pgn),
        "ts": int(game["end_time"]) if game.get("end_time") else "",   # fin de la partie (secondes UTC) : sessions, heure de jeu
    }

# ---------------------------------------------------------------- Lichess

LICHESS_STATUS = {   # statut Lichess -> code de fin Chess.com (déjà traduit par le tableau de bord)
    "mate": "checkmated", "resign": "resigned", "outoftime": "timeout", "timeout": "abandoned",
    "stalemate": "stalemate", "draw": "agreed", "insufficientMaterialClaim": "insufficient", "cheat": "cheat",
}

def fetch_lichess(since_ms, refresh):
    """Télécharge les parties Lichess terminées depuis since_ms (ms). Les parties déjà en cache ne sont pas
    re-téléchargées : seules celles créées après la plus récente du cache (moins un jour de marge) le sont."""
    path = CACHE_DIR / "parties" / f"lichess_{USERNAME}.json"
    cached = {}
    try:
        cached = json.loads(path.read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        pass
    games = {g["id"]: g for g in cached.get("games", [])}
    if refresh or not games or since_ms < cached.get("since", 0):
        games, start = {}, since_ms
    else:
        start = max(since_ms, max(g["createdAt"] for g in games.values()) - 86_400_000)
    params = {"since": start, "pgnInJson": "true", "clocks": "true", "opening": "true", "accuracy": "true"}
    url = f"https://lichess.org/api/games/user/{USERNAME}"
    for attempt in range(4):
        response = SESSION.get(url, params=params, headers={"Accept": "application/x-ndjson"}, stream=True, timeout=60)
        if response.status_code == 429:   # consigne Lichess : attendre une minute
            print("Limite API Lichess atteinte ; pause de 60s...")
            time.sleep(60)
            continue
        if response.status_code == 404:
            sys.exit(f"Joueur « {USERNAME} » introuvable sur Lichess : vérifie l'identifiant.")
        response.raise_for_status()
        new = 0
        for line in response.iter_lines():
            if line:
                g = json.loads(line)
                new += g["id"] not in games
                games[g["id"]] = g
                if new and new % 200 == 0:
                    print(f"  {new} nouvelles parties téléchargées...")
        break
    else:
        raise RuntimeError("Impossible de récupérer les parties Lichess après plusieurs tentatives")
    print(f"{new} nouvelles parties téléchargées ({len(games)} en cache).")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps({"since": min(since_ms, cached.get("since", since_ms)) if games else since_ms,
                                "games": list(games.values())}), encoding="utf-8")
    return [g for g in games.values() if g["createdAt"] >= since_ms]

def lichess_player_name(p):
    if p.get("user"):
        return p["user"].get("name", "Inconnu")
    return f"Stockfish niveau {p['aiLevel']}" if p.get("aiLevel") else "Anonyme"

def lichess_row(game):
    players = game.get("players", {})
    white, black = players.get("white", {}), players.get("black", {})
    if (white.get("user") or {}).get("id") == USERNAME:
        side, mine, opp = "Blancs", white, black
    elif (black.get("user") or {}).get("id") == USERNAME:
        side, mine, opp = "Noirs", black, white
    else:
        side, mine, opp = "Inconnu", {}, {}
    winner = game.get("winner")
    if side == "Inconnu":
        result = "Inconnue"
    elif not winner:
        result = "Nulle"
    else:
        result = "Victoire" if (winner == "white") == (side == "Blancs") else "Défaite"
    status = game.get("status", "")
    fin = "timevsinsufficient" if status == "outoftime" and not winner else LICHESS_STATUS.get(status, status)
    ts = game.get("lastMoveAt") or game.get("createdAt")
    date = datetime.fromtimestamp(ts / 1000, tz=timezone.utc).strftime("%Y-%m-%d") if ts else ""
    clock = game.get("clock")
    if clock:
        time_control = f"{clock['initial']}+{clock['increment']}"
    elif game.get("daysPerTurn"):
        time_control = f"1/{86400 * game['daysPerTurn']}"
    else:
        time_control = ""
    opening = game.get("opening") or {}
    name = opening.get("name") or "Inconnue"          # « Sicilian Defense: Najdorf Variation, English Attack »
    variant = game.get("variant", "standard")
    my_acc = (mine.get("analysis") or {}).get("accuracy")
    opp_acc = (opp.get("analysis") or {}).get("accuracy")
    return {
        "date": date, "mois": date[:7] if date else "Inconnu",
        "cadence": game.get("speed", "inconnu"),
        "couleur": side, "resultat": result,
        "elo_joueur": mine.get("rating", ""), "elo_adversaire": opp.get("rating", ""),
        "adversaire": lichess_player_name(opp) if opp else "Inconnu",
        "precision_joueur_%": my_acc if my_acc is not None else "",
        "precision_adversaire_%": opp_acc if opp_acc is not None else "",
        "ouverture": name, "famille": name.split(":")[0], "variante": name.split(",")[0],
        "ECO": opening.get("eco", ""),
        "lien": f"https://lichess.org/{game['id']}", "time_control": time_control,
        "rated": game.get("rated", ""), "fin": fin,
        "rules": "chess" if variant == "standard" else variant,
        "coups": " ".join(game.get("moves", "").split()[:chess_analysis.OPENING_PLIES]),
        "ts": ts // 1000 if ts else "",
    }

# ---------------------------------------------------------------- Export PGN Lichess (--pgn)

def opening_names():
    """{position (EPD) : (ECO, nom)} d'après la base d'ouvertures de Lichess, mise en cache. Comme sur Lichess,
    c'est la position qui compte : une transposition reçoit le nom de l'ouverture atteinte."""
    try:
        return {k: tuple(v) for k, v in json.loads(OPENINGS_CACHE.read_text(encoding="utf-8")).items()}
    except (FileNotFoundError, json.JSONDecodeError):
        pass
    names = {}
    for part in "abcde":
        response = SESSION.get(OPENINGS_URL.format(part), timeout=60)
        response.raise_for_status()
        for line in response.text.splitlines()[1:]:
            eco, name, moves = line.split("	")
            board = chess.Board()
            for san in first_moves(moves, 10_000).split():
                board.push_san(san)
            names[board.epd()] = (eco, name)
    OPENINGS_CACHE.parent.mkdir(exist_ok=True)
    OPENINGS_CACHE.write_text(json.dumps(names), encoding="utf-8")
    return names

def lichess_speed(initial, increment):
    """Cadence Lichess : durée estimée d'une partie = temps initial + 40 incréments."""
    total = initial + 40 * increment
    for limit, speed in ((30, "ultraBullet"), (180, "bullet"), (480, "blitz"), (1500, "rapid")):
        if total < limit:
            return speed
    return "classical"

def pgn_game(game, names):
    """Partie python-chess d'un export PGN Lichess -> dict au format de l'API Lichess (lu par lichess_row()).
    L'export n'a ni nom d'ouverture (celui de la dernière position connue des 40 premiers demi-coups) ni heure
    de fin (on prend l'heure de début)."""
    h = game.headers
    board, sans, opening = game.board(), [], {}
    for move in game.mainline_moves():
        sans.append(board.san(move))
        board.push(move)
        if len(sans) <= 40 and board.epd() in names:
            opening = dict(zip(("eco", "name"), names[board.epd()]))
    result, termination = h.get("Result"), h.get("Termination", "")
    if termination == "Time forfeit":
        status = "outoftime"
    elif termination == "Abandoned":
        status = "timeout"
    elif board.is_checkmate():
        status = "mate"
    elif board.is_stalemate():
        status = "stalemate"
    else:
        status = "draw" if result == "1/2-1/2" else "resign"
    start = datetime.strptime(f"{h.get('UTCDate')} {h.get('UTCTime')}", "%Y.%m.%d %H:%M:%S").replace(tzinfo=timezone.utc)
    game_id = h.get("GameId") or h.get("Site", "").rsplit("/", 1)[-1]
    players = {}
    for color in ("White", "Black"):
        rating = h.get(f"{color}Elo", "")
        players[color.lower()] = {"user": {"id": h.get(color, "").lower(), "name": h.get(color, "")},
                                  "rating": int(rating) if rating.isdigit() else ""}
    clock = re.fullmatch(r"(\d+)\+(\d+)", h.get("TimeControl", ""))
    variant = h.get("Variant", "Standard").lower()
    return {
        "id": game_id, "rated": "casual" not in h.get("Event", "").lower(),
        "variant": "standard" if variant == "standard" else variant,
        "speed": lichess_speed(int(clock.group(1)), int(clock.group(2))) if clock else "correspondence",
        "status": status, "winner": {"1-0": "white", "0-1": "black"}.get(result),
        "createdAt": int(start.timestamp() * 1000),
        "clock": {"initial": int(clock.group(1)), "increment": int(clock.group(2))} if clock else None,
        "opening": opening, "players": players, "moves": " ".join(sans),
        "pgn": str(game),
    }

def pgn_file_games(path):
    names = opening_names()
    games, text = [], io.StringIO(Path(path).read_text(encoding="utf-8-sig"))
    while (game := chess.pgn.read_game(text)) is not None:
        games.append(pgn_game(game, names))
    return games

def default_since():
    now = datetime.now()
    total = now.year * 12 + now.month - 1 - (DEFAULT_MONTHS - 1)
    return f"{total // 12:04d}-{total % 12 + 1:02d}"

def parse_since(value):
    m = re.fullmatch(r"(\d{4})-(\d{1,2})", value.strip())
    if not m or not 1 <= int(m.group(2)) <= 12:
        raise argparse.ArgumentTypeError("format attendu : AAAA-MM, par exemple 2026-04")
    return int(m.group(1)), int(m.group(2))

def fetch_chesscom(args):
    print(f"Récupération des archives publiques de {USERNAME}...")
    try:
        archive_data = get_json(f"https://api.chess.com/pub/player/{USERNAME}/games/archives")
    except requests.HTTPError as exc:
        if exc.response is not None and exc.response.status_code in (404, 410):
            sys.exit(f"Joueur « {USERNAME} » introuvable sur Chess.com : vérifie l'identifiant.")
        raise
    urls = [u for u in archive_data.get("archives", []) if month_key_from_url(u) >= args.since]
    if not urls:
        sys.exit(f"Aucune partie depuis {args.since[0]}-{args.since[1]:02d} pour {USERNAME}. Essaie une date --since plus ancienne.")
    print(f"{len(urls)} archives mensuelles à traiter.")
    all_games, seen = [], set()
    for i, url in enumerate(urls, 1):
        data, cached = fetch_month(url, args.refresh)
        print(f"[{i}/{len(urls)}] {url}{' (cache)' if cached else ''}")
        for game in data.get("games", []):
            key = game.get("uuid") or game.get("url")
            if key and key not in seen:
                seen.add(key)
                all_games.append(game)
        if not cached:
            time.sleep(0.25)
    return [(game_row(g), g.get("pgn", "")) for g in all_games]

def fetch_lichess_rows(args):
    print(f"Récupération des parties Lichess de {USERNAME}...")
    since_ms = int(datetime(args.since[0], args.since[1], 1, tzinfo=timezone.utc).timestamp() * 1000)
    if args.pgn:   # compte fermé : l'API ne donne plus ses parties, mais un export PGN les contient
        games = [g for g in pgn_file_games(BASE_DIR / args.pgn) if g["createdAt"] >= since_ms]
    else:
        games = fetch_lichess(since_ms, args.refresh)
    games = [g for g in games if g.get("moves")]   # parties annulées avant le premier coup
    if not games:
        sys.exit(f"Aucune partie depuis {args.since[0]}-{args.since[1]:02d} pour {USERNAME}. Essaie une date --since plus ancienne.")
    return [(lichess_row(g), g.get("pgn", "")) for g in games]

def build_parser():
    parser = argparse.ArgumentParser(description="Dashboard Chess.com / Lichess + analyse Stockfish")
    parser.add_argument("--site", choices=("chesscom", "lichess"), default="chesscom",
                        help="site d'où viennent les parties (défaut : chesscom)")
    parser.add_argument("--user", default=DEFAULT_USERNAME, help=f"identifiant Chess.com ou Lichess du joueur (défaut : {DEFAULT_USERNAME})")
    parser.add_argument("--since", type=parse_since, default=parse_since(default_since()),
                        help=f"premier mois analysé, au format AAAA-MM (défaut : {default_since()}, soit les {DEFAULT_MONTHS} derniers mois)")
    parser.add_argument("--cadences", default="rapid",
                        help="cadences à analyser avec Stockfish, séparées par des virgules (défaut : rapid ; 'all' pour tout)")
    parser.add_argument("--depth", type=int, default=14, help="profondeur d'analyse Stockfish (défaut : 14)")
    parser.add_argument("--workers", type=int, default=None, help="nombre de moteurs en parallèle (défaut : nb de cœurs - 2)")
    parser.add_argument("--no-analysis", action="store_true", help="ne pas lancer Stockfish (le cache existant reste utilisé)")
    parser.add_argument("--pgn", metavar="FICHIER",
                        help="avec --site lichess : lit les parties dans cet export PGN Lichess au lieu de l'API (compte fermé)")
    parser.add_argument("--refresh", action="store_true", help="re-télécharger aussi les parties déjà en cache")
    parser.add_argument("--amis", metavar="FICHIER",
                        help="génère le rapport de chaque joueur listé dans FICHIER (une ligne d'options par joueur), puis la page d'accueil rapports/index.html")
    parser.add_argument("--mot-de-passe", dest="password", help="mot de passe du rapport, utilisé avec --publier (à mettre dans amis.txt)")
    parser.add_argument("--publier", action="store_true",
                        help="avec --amis : écrit dans site/ les rapports chiffrés avec le mot de passe de chaque joueur, prêts à mettre en ligne")
    parser.add_argument("--langue", choices=LANGUES, default=None,
                        help="impose la langue affichée à la première visite du rapport et celle des pages d'accueil : fr ou en "
                             "(défaut : la langue du navigateur de chaque visiteur ; chacun peut changer dans le rapport)")
    parser.add_argument("--nouveau-mot-de-passe", dest="new_password", action="store_true", help="affiche un mot de passe aléatoire solide et s'arrête")
    return parser

def main():
    sys.stdout.reconfigure(encoding="utf-8", errors="replace", line_buffering=True)
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")
    parser = build_parser()
    args = parser.parse_args()
    if args.new_password:
        print(new_password())
        return
    if args.publier and not args.amis:
        parser.error("--publier s'utilise avec --amis")
    if not args.amis:
        run(args)
        return
    if args.publier:
        shutil.rmtree(SITE_DIR, ignore_errors=True)
        SITE_DIR.mkdir()
    summaries = []
    for n, line in enumerate(Path(args.amis).read_text(encoding="utf-8").splitlines(), 1):
        line = line.split("#", 1)[0].strip()
        if not line:
            continue
        try:
            sub = parser.parse_args(shlex.split(line))
            print(f"\n=== {sub.site} · {sub.user}")   # jamais la ligne entière : elle contient le mot de passe
            # les options passées en ligne de commande s'appliquent à tous les joueurs
            sub.no_analysis |= args.no_analysis
            sub.refresh |= args.refresh
            sub.workers = sub.workers or args.workers
            sub.langue = sub.langue or args.langue
            sub.publier = args.publier
            if sub.publier and not sub.password:
                print("Pas de --mot-de-passe sur cette ligne : rapport non publié.")
                continue
            summaries.append(run(sub))
        except (SystemExit, Exception) as exc:   # un joueur introuvable ne doit pas bloquer les autres
            print(f"Rapport impossible (ligne {n} de {args.amis}) : {exc}")
    if args.publier:
        write_public_index(args.langue or "fr")
    else:
        write_index(summaries, args.langue or "fr")

def opening_repertoire(rows, pgns, cache):
    """Évaluation Stockfish des positions d'ouverture où le joueur a le trait, agrégée sur ses parties analysées :
    {coups qui y mènent: {"b": meilleur coup, "w": chances de gain, "m": {coup joué: chances de gain après}}}."""
    acc = {}
    for r in rows:
        if not r["sf"]:
            continue
        try:
            positions = chess_analysis.opening_positions(r, pgns[r["lien"]], cache[r["lien"]])
        except Exception:
            continue
        for key, best, before, san, after in positions:
            rec = acc.setdefault(key, {"b": best, "w": [], "m": {}})
            rec["w"].append(before)
            rec["m"].setdefault(san, []).append(after)
    avg = lambda xs: round(sum(xs) / len(xs))
    return {k: {"b": v["b"], "w": avg(v["w"]), "m": {san: avg(w) for san, w in v["m"].items()}} for k, v in acc.items()}

def build_objective(args, rows, lichess, cache):
    """Parties récentes de joueurs ~OBJECTIVE_GAP Elo au-dessus du joueur, dans sa cadence la plus analysée,
    pour comparer leurs indicateurs Stockfish aux siens. Les joueurs sont choisis parmi ses propres adversaires."""
    analysed = Counter(r["cadence"] for r in rows if r["sf"])
    cadence = analysed.most_common(1)[0][0]
    elos = [int(r["elo_joueur"]) for r in rows if r["cadence"] == cadence and r["elo_joueur"]]
    if not elos:
        return None
    target = round((elos[-1] + OBJECTIVE_GAP) / 50) * 50
    key = f"{'lichess' if lichess else 'chesscom'}:{cadence}:{target}"
    store = chess_analysis.load_cache(OBJECTIVES_CACHE)
    entry = store.get(key)
    age = (datetime.now() - datetime.fromisoformat(entry["date"])).days if entry else None
    if (entry is None or age > OBJECTIVE_MAX_AGE) and not args.no_analysis:
        entry = sample_objective(rows, lichess, cadence, target) or entry
        if entry:
            store[key] = entry
            chess_analysis.save_cache(OBJECTIVES_CACHE, store)
    if not entry:
        return None
    games = entry["games"]
    if not args.no_analysis:
        cache = chess_analysis.analyse_games([{"lien": g["lien"], "pgn": g["pgn"]} for g in games], ANALYSIS_CACHE,
                                             depth=args.depth, workers=args.workers, alternatives=False)
    metrics = []
    for g in games:
        if g["lien"] in cache:
            try:
                sf, _ = chess_analysis.game_metrics(g, g["pgn"], cache[g["lien"]])
                metrics.append({"resultat": g["resultat"], "fin": g["fin"], "sf": sf})
            except Exception:
                pass
    print(f"Objectif {target} en {cadence} : {entry['players']} joueurs, {len(metrics)} parties analysées")
    return {"cadence": cadence, "target": target, "elo": entry["elo"], "players": entry["players"],
            "date": entry["date"][:10], "games": metrics} if metrics else None

def stronger_studies(rows, lichess, cache):
    """Positions d'étude tirées des parties de joueurs plus forts : tous les échantillons en cache (objectifs.json,
    partagés entre joueurs) du même site au-dessus du niveau du joueur, toutes cadences, les plus proches de son
    objectif d'abord. Ni lien ni pseudo : seulement le niveau, la cadence et l'ouverture."""
    analysed = Counter(r["cadence"] for r in rows if r["sf"])
    if not analysed:
        return []
    cadence = analysed.most_common(1)[0][0]
    elos = [int(r["elo_joueur"]) for r in rows if r["cadence"] == cadence and r["elo_joueur"]]
    if not elos:
        return []
    level, site = elos[-1], "lichess" if lichess else "chesscom"
    samples = []
    for key, entry in chess_analysis.load_cache(OBJECTIVES_CACHE).items():
        s, cad, target = key.split(":")
        if s == site and int(target) > level:
            samples.append((abs(int(target) - level - OBJECTIVE_GAP), cad != cadence, entry))
    studies, seen = [], set()
    for _, _, entry in sorted(samples, key=lambda x: x[:2]):
        for g in entry["games"]:
            if g["lien"] in seen or g["lien"] not in cache or len(studies) >= STUDY_OTHERS_MAX:
                continue
            seen.add(g["lien"])
            try:
                studies += [{**p, "elo": int(g["elo_joueur"]) if g.get("elo_joueur") else None, "fam": g.get("famille"), "cad": g["cadence"]}
                            for p in chess_analysis.study_positions(g, g["pgn"], cache[g["lien"]])]
            except Exception:
                pass
    return studies[:STUDY_OTHERS_MAX]

def classical_game(g, analysis):
    """Partie longue entière pour « Deviner le coup » et le calcul à l'aveugle : coups (UCI), évaluations et meilleurs
    coups du cache, camp du joueur fort. Ni lien ni pseudo : un identifiant tiré du lien suffit à suivre la progression."""
    moves = [m.uci() for m in chess.pgn.read_game(io.StringIO(g["pgn"])).mainline_moves()]
    if len(moves) < 40 or len(analysis["e"]) != len(moves) + 1:
        return None
    return {"id": hashlib.sha1(g["lien"].encode()).hexdigest()[:10], "m": " ".join(moves), "e": analysis["e"], "b": analysis["b"],
            "c": "w" if g["couleur"] == "Blancs" else "b", "elo": int(g["elo_joueur"]) if g.get("elo_joueur") else None,
            "eloa": int(g["elo_adversaire"]) if g.get("elo_adversaire") else None, "fam": g.get("famille"), "res": g["resultat"]}

def classical_studies(args):
    """Positions d'étude tirées de parties longues (cadence classique Lichess) de joueurs du haut du classement :
    on y a le temps de jouer des positions, quel que soit le site du joueur. L'échantillon est commun à tous les
    rapports, renouvelé tous les OBJECTIVE_MAX_AGE jours (jamais avec --no-analysis). Ni lien ni pseudo.
    Renvoie (positions d'étude, parties entières pour « Deviner le coup »)."""
    entry = chess_analysis.load_cache(CLASSICAL_CACHE) or None
    age = (datetime.now() - datetime.fromisoformat(entry["date"])).days if entry else None
    if (entry is None or age > OBJECTIVE_MAX_AGE) and not args.no_analysis:
        try:
            entry = sample_classical() or entry
        except Exception as exc:
            print(f"Parties longues de joueurs forts indisponibles : {exc}")
        if entry:
            chess_analysis.save_cache(CLASSICAL_CACHE, entry)
    if not entry:
        return [], []
    games = entry["games"]
    if args.no_analysis:
        cache = chess_analysis.load_cache(ANALYSIS_CACHE)
    else:
        cache = chess_analysis.analyse_games([{"lien": g["lien"], "pgn": g["pgn"]} for g in games], ANALYSIS_CACHE,
                                             depth=args.depth, workers=args.workers, alternatives=False)
    studies, full = [], []
    for g in games:
        if g["lien"] in cache:
            try:
                studies += [{**p, "elo": int(g["elo_joueur"]) if g.get("elo_joueur") else None, "fam": g.get("famille"),
                             "cad": g["cadence"], "src": "cl"} for p in chess_analysis.study_positions(g, g["pgn"], cache[g["lien"]])]
                whole = classical_game(g, cache[g["lien"]])
                if whole:
                    full.append(whole)
            except Exception:
                pass
    return studies, full

def sample_classical():
    global USERNAME
    me = USERNAME
    top = get_json("https://lichess.org/api/player/top/50/classical").get("users", [])
    games, players = [], 0
    try:
        for user in top:
            if players >= CLASSICAL_PLAYERS:
                break
            USERNAME = user["username"].lower()   # les parties vues du côté de ce joueur
            try:
                found = recent_games_lichess(user["username"], "classical")
            except Exception:
                continue
            found = [(r, pgn) for r, pgn in found if r["couleur"] != "Inconnu" and r["rules"] == "chess" and pgn][-CLASSICAL_GAMES:]
            if found:
                players += 1
                games += [{**r, "pgn": pgn} for r, pgn in found]
            time.sleep(0.5)
    finally:
        USERNAME = me
    return {"date": datetime.now().isoformat(timespec="seconds"), "players": players, "games": games} if games else None

ENGINE_EVENTS = re.compile(r"\b(TCEC|CCC|computer|engines?|bots?)\b", re.I)   # retransmissions de parties entre moteurs

def master_games_from_pgn(text, limit=MASTER_TOUR_MAX):
    """Parties d'un export PGN de retransmission entre joueurs d'au moins MASTER_MIN_ELO, sous forme compacte
    (noms, Elo, résultat, tournoi, année, ouverture, lien, coups UCI)."""
    out, stream = [], io.StringIO(text)
    logging.getLogger("chess.pgn").setLevel(logging.CRITICAL)   # ses avertissements citent les joueurs : journaux de la CI publics
    while len(out) < limit:
        game = chess.pgn.read_game(stream)
        if game is None:
            break
        h = game.headers
        if game.errors:
            continue
        try:
            elos = int(h.get("WhiteElo", 0)), int(h.get("BlackElo", 0))
        except ValueError:
            continue
        if (h.get("Variant", "Standard") != "Standard" or h.get("Result") not in ("1-0", "0-1", "1/2-1/2")
                or min(elos) < MASTER_MIN_ELO or "FEN" in h or "BOT" in (h.get("WhiteTitle"), h.get("BlackTitle"))
                or ENGINE_EVENTS.search(" ".join((h.get("BroadcastName", ""), h.get("Event", ""))))):
            continue
        moves = [m.uci() for m in game.mainline_moves()]
        if len(moves) < 40:
            continue
        out.append({"w": h.get("White", "?"), "b": h.get("Black", "?"), "we": elos[0], "be": elos[1], "r": h["Result"],
                    "ev": h.get("BroadcastName") or h.get("Event", ""), "y": h.get("Date", "")[:4], "o": h.get("Opening", ""),
                    "u": h.get("GameURL") or h.get("Site", ""), "m": " ".join(moves)})
    return out

def bounded_download(url, max_bytes=MASTER_TOUR_BYTES, max_seconds=MASTER_TOUR_SECONDS):
    """Début d'un export PGN : Lichess envoie lentement ceux des gros tournois, on s'arrête à max_bytes ou après
    max_seconds, en coupant la dernière partie incomplète. Chaîne vide si le téléchargement échoue."""
    chunks, size, start = [], 0, time.monotonic()
    try:
        with SESSION.get(url, timeout=30, stream=True) as response:
            response.raise_for_status()
            for chunk in response.iter_content(65536):
                chunks.append(chunk)
                size += len(chunk)
                if size >= max_bytes or time.monotonic() - start > max_seconds:
                    text = b"".join(chunks).decode("utf-8", errors="replace")
                    cut = text.rfind("\n\n[Event ")
                    return text[:cut] if cut > 0 else ""
    except Exception:
        return ""
    return b"".join(chunks).decode("utf-8", errors="replace")

def sample_masters():
    """Parties lentes (cadence FIDE « standard ») des tournois retransmis sur Lichess : retransmissions officielles et
    tournois récents (la liste publique s'arrête après quelques pages), les plus prestigieux (tier) d'abord."""
    tours = {}
    try:   # retransmissions officielles (ndjson, 100 au plus)
        response = SESSION.get("https://lichess.org/api/broadcast", params={"nb": 100}, timeout=60)
        response.raise_for_status()
        for line in response.text.splitlines():
            if line.strip():
                tour = json.loads(line).get("tour", {})
                tours.setdefault(tour.get("id"), tour)
    except Exception as exc:
        print(f"Retransmissions officielles indisponibles : {exc}")
    for page in range(1, MASTER_PAGES + 1):
        try:
            past = get_json(f"https://lichess.org/api/broadcast/top?page={page}").get("past", {})
        except Exception:
            break
        for t in past.get("currentPageResults", []):
            tours.setdefault(t.get("tour", {}).get("id"), t.get("tour", {}))
        if not past.get("nextPage"):
            break
    slow = sorted((t for k, t in tours.items() if k and t.get("info", {}).get("fideTC") == "standard"), key=lambda t: -(t.get("tier") or 0))
    games, used = [], 0
    for n, tour in enumerate(slow, 1):
        text = bounded_download(f"https://lichess.org/api/broadcast/{tour['id']}.pgn")
        if text:
            used += 1
            games += [g for g in master_games_from_pgn(text) if g["u"]]
        if n % 10 == 0:
            print(f"Parties de maîtres : {len(games)} après {n} tournois")
        time.sleep(1)
        if len(games) >= MASTER_GAMES:
            break
    print(f"Parties de maîtres : {len(games)} de {used} tournois")
    return {"date": datetime.now().isoformat(timespec="seconds"), "games": games[:MASTER_GAMES]} if games else None

def master_pgn(g):
    board = chess.Board()
    for u in g["m"].split():
        board.push_uci(u)
    return str(chess.pgn.Game.from_board(board))

def master_game(key, pick, g, analysis):
    """Partie de maître à rejouer dans « Deviner le coup », depuis l'entrée dans la structure, du côté du gagnant
    (du propriétaire de la structure en cas de nulle)."""
    moves = g["m"].split()
    if len(analysis["e"]) != len(moves) + 1:
        return None
    owner = pick["owner"]
    c = "w" if g["r"] == "1-0" else "b" if g["r"] == "0-1" else "b" if owner == chess.BLACK else "w"
    score = 0.5 if g["r"] == "1/2-1/2" else 1 if (g["r"] == "1-0") == (c == "w") else 0
    me, opp = (g["we"], g["be"]) if c == "w" else (g["be"], g["we"])
    return {"id": hashlib.sha1(g["u"].encode()).hexdigest()[:10], "m": g["m"], "e": analysis["e"], "b": analysis["b"], "c": c,
            "elo": me, "eloa": opp, "fam": opening_family(g["o"]) if g["o"] else None,
            "res": "Victoire" if score == 1 else "Défaite" if score == 0 else "Nulle",
            "st": key, "start": pick["first"], "nom": master_title(g)}

def master_title(g):
    """« Blancs – Noirs, tournoi année » (sans le nom de ronde que certaines retransmissions mettent dans Event)."""
    event = "" if re.match(r"(Round|Ronde|Rd)\b", g["ev"]) else g["ev"]
    year = "" if g["y"] and g["y"] in event else g["y"]
    return ", ".join(x for x in (f"{g['w']} – {g['b']}", " ".join(x for x in (event, year) if x)) if x)

def structure_course(args):
    """Cours par structure de pions : ce que font les grands maîtres dans chaque structure (parties lentes des tournois
    retransmis sur Lichess, échantillon commun à tous les rapports, renouvelé tous les MASTER_MAX_AGE jours, jamais avec
    --no-analysis), des parties à rejouer dans « Deviner le coup » (analysées par Stockfish ; avec --no-analysis,
    seulement celles déjà en cache) et les vidéos de cours/videos.json. Renvoie (cours ou None, parties à rejouer)."""
    videos = json.loads(VIDEOS_FILE.read_text(encoding="utf-8")) if VIDEOS_FILE.exists() else {}
    entry = chess_analysis.load_cache(MASTERS_CACHE) or None
    age = (datetime.now() - datetime.fromisoformat(entry["date"])).days if entry else None
    if (entry is None or age > MASTER_MAX_AGE) and not args.no_analysis:
        try:
            entry = sample_masters() or entry
        except Exception as exc:
            print(f"Parties de maîtres indisponibles : {exc}")
        if entry:
            chess_analysis.save_cache(MASTERS_CACHE, entry)
    if not entry:
        return ({"stats": {}, "videos": videos} if videos else None), []
    # parties entre moteurs d'un échantillon téléchargé avant leur exclusion
    entry = {**entry, "games": [g for g in entry["games"] if not ENGINE_EVENTS.search(g["ev"])]}
    stats = chess_analysis.load_cache(STRUCTURES_CACHE)
    if stats.get("date") != entry["date"] or stats.get("v") != STRUCTURES_VERSION:
        computed, picks = chess_structures.master_stats(entry["games"])
        stats = {"date": entry["date"], "v": STRUCTURES_VERSION, "stats": computed,
                 "picks": {k: v[:chess_structures.EXAMPLE_GAMES] for k, v in picks.items()}}
        chess_analysis.save_cache(STRUCTURES_CACHE, stats)
    chosen = [(key, p, entry["games"][p["i"]]) for key, picks in stats["picks"].items() for p in picks]
    if args.no_analysis:
        cache = chess_analysis.load_cache(ANALYSIS_CACHE)
    else:
        cache = chess_analysis.analyse_games([{"lien": g["u"], "pgn": master_pgn(g)} for _, _, g in chosen], ANALYSIS_CACHE,
                                             depth=args.depth, workers=args.workers, alternatives=False)
    games = []
    for key, p, g in chosen:
        if g["u"] in cache:
            try:
                whole = master_game(key, p, g, cache[g["u"]])
            except Exception:
                whole = None
            if whole:
                games.append(whole)
    # exemples du plan : la partie (titre, lien de la retransmission) au lieu de son index dans l'échantillon
    shown = {key: {**st, "roles": {role: {**r, "ex": [{**{k: v for k, v in ex.items() if k != "i"}, "nom": master_title(entry["games"][ex["i"]]),
                                                       "u": entry["games"][ex["i"]]["u"]} for ex in r["ex"]]}
                                   for role, r in st["roles"].items()}}
             for key, st in stats["stats"].items()}
    return {"stats": shown, "videos": videos, "n": len(entry["games"]), "date": entry["date"][:10]}, games

def sample_objective(rows, lichess, cadence, target):
    """Joueurs autour de target : d'abord les adversaires du joueur à ce niveau, puis, s'il en manque,
    les adversaires de ces joueurs eux aussi à ce niveau (échantillon « boule de neige »)."""
    global USERNAME
    me = USERNAME
    near = lambda elo, width=OBJECTIVE_WIDTH: bool(elo) and abs(int(elo) - target) <= width
    usable = lambda name: name not in ("Inconnu", "Anonyme") and not name.startswith("Stockfish")
    queue = []
    for width in (OBJECTIVE_WIDTH, 2 * OBJECTIVE_WIDTH):
        queue += [r["adversaire"] for r in reversed(rows)
                  if r["cadence"] == cadence and near(r["elo_adversaire"], width) and usable(r["adversaire"])]
    seen, games, elos = {me}, [], []
    try:
        while queue and len(elos) < OBJECTIVE_PLAYERS:
            name = queue.pop(0)
            if name.lower() in seen:
                continue
            seen.add(name.lower())
            USERNAME = name.lower()
            try:
                found = recent_games_lichess(name, cadence) if lichess else recent_games_chesscom(name, cadence)
            except Exception:
                continue
            found = [(r, pgn) for r, pgn in found if r["couleur"] != "Inconnu" and r["rules"] == "chess" and pgn]
            # ses parties jouées à ce niveau, et ses adversaires de ce niveau pour compléter l'échantillon
            at_level = [(r, pgn) for r, pgn in found if near(r["elo_joueur"], 2 * OBJECTIVE_WIDTH)][-OBJECTIVE_GAMES:]
            queue += [r["adversaire"] for r, _ in reversed(found) if near(r["elo_adversaire"]) and usable(r["adversaire"])]
            if at_level:
                elos.append(int(at_level[-1][0]["elo_joueur"]))
                games += [{**r, "pgn": pgn} for r, pgn in at_level]
            time.sleep(0.5)
    finally:
        USERNAME = me
    if not games:
        return None
    return {"date": datetime.now().isoformat(timespec="seconds"), "players": len(elos),
            "elo": round(sum(elos) / len(elos)), "games": games}

def recent_games_chesscom(name, cadence):
    archives = get_json(f"https://api.chess.com/pub/player/{name.lower()}/games/archives").get("archives", [])
    found = []
    for url in reversed(archives[-2:]):
        found = [(game_row(g), g.get("pgn", "")) for g in get_json(url).get("games", []) if g.get("time_class") == cadence] + found
        if len(found) >= OBJECTIVE_GAMES:
            break
    return found

def recent_games_lichess(name, cadence):
    response = SESSION.get(f"https://lichess.org/api/games/user/{name}", timeout=60,
                           params={"max": 2 * OBJECTIVE_GAMES, "perfType": cadence, "rated": "true", "clocks": "true",
                                   "pgnInJson": "true", "opening": "true"},
                           headers={"Accept": "application/x-ndjson"})
    response.raise_for_status()
    games = [json.loads(line) for line in response.text.splitlines() if line.strip()]
    return [(lichess_row(g), g.get("pgn", "")) for g in reversed(games) if g.get("moves")]

def new_password():
    alphabet = "abcdefghjkmnpqrstuvwxyz23456789"   # sans caractères ambigus (l, 1, o, 0, i)
    return "-".join("".join(secrets.choice(alphabet) for _ in range(5)) for _ in range(4))   # ≈ 99 bits

def run(args):
    """Génère le rapport d'un joueur et renvoie son résumé pour la page d'accueil."""
    global USERNAME
    USERNAME = args.user.strip().lower()
    lang = getattr(args, "langue", None)   # None : la langue du navigateur de chaque visiteur
    lichess = args.site == "lichess"
    site_label = "Lichess" if lichess else "Chess.com"
    out_dir = (SITE_DIR if args.publier else REPORTS_DIR) / (f"lichess_{USERNAME}" if lichess else USERNAME)
    out_dir.mkdir(parents=True, exist_ok=True)
    CACHE_DIR.mkdir(exist_ok=True)

    pairs = fetch_lichess_rows(args) if lichess else fetch_chesscom(args)
    pairs.sort(key=lambda p: (p[0]["date"], p[0]["ts"] or 0, p[0]["lien"]))
    rows = [r for r, _ in pairs]
    pgns = {r["lien"]: pgn for r, pgn in pairs}

    # --- Analyse Stockfish
    wanted = None if args.cadences.strip().lower() == "all" else {c.strip().lower() for c in args.cadences.split(",") if c.strip()}
    analysable = [r for r in rows if r["rules"] == "chess" and pgns[r["lien"]] and r["couleur"] != "Inconnu"]
    if args.no_analysis:
        cache = chess_analysis.load_cache(ANALYSIS_CACHE)
    else:
        targets = [{"lien": r["lien"], "pgn": pgns[r["lien"]]} for r in analysable if wanted is None or r["cadence"] in wanted]
        cache = chess_analysis.analyse_games(targets, ANALYSIS_CACHE, depth=args.depth, workers=args.workers)

    analysable_links = {r["lien"] for r in analysable}
    moments, studies, masters, course = [], [], [], None
    for idx, r in enumerate(rows):
        r["sf"] = None
        a = cache.get(r["lien"])
        if a and r["lien"] in analysable_links:
            try:
                r["sf"], game_moments = chess_analysis.game_metrics(r, pgns[r["lien"]], a)
            except Exception as exc:
                print(f"Métriques impossibles pour {r['lien']} : {exc}")
                continue
            for m in game_moments:
                m["g"] = idx
                moments.append(m)
            try:
                studies += [{**s, "g": idx} for s in chess_analysis.study_positions(r, pgns[r["lien"]], a)]
            except Exception as exc:
                print(f"Positions d'étude impossibles pour {r['lien']} : {exc}")
    analysed = sum(r["sf"] is not None for r in rows)
    repertoire = opening_repertoire(rows, pgns, cache)
    objective = None if not analysed else build_objective(args, rows, lichess, cache)
    if analysed:
        # l'objectif a pu analyser de nouvelles parties : on relit le cache pour les y trouver
        others = stronger_studies(rows, lichess, cache if args.no_analysis else chess_analysis.load_cache(ANALYSIS_CACHE))
        classical, masters = classical_studies(args)
        print(f"Positions d'étude : {len(studies)} de tes parties, {len(others)} de joueurs plus forts, {len(classical)} de parties longues"
              f" ({len(masters)} parties entières pour « Deviner le coup »)")
        studies += others + classical
        course, structure_games = structure_course(args)
        masters += structure_games
        if course:
            print(f"Cours par structure : {len(course['stats'])} structures, {len(structure_games)} parties de maîtres à rejouer")

    # --- CSV
    csv_path = None if args.publier else out_dir / "chess_games.csv"   # rien en clair dans la version publiée
    fields = ["date","mois","cadence","couleur","resultat","elo_joueur","elo_adversaire",
              "adversaire","precision_joueur_%","precision_adversaire_%","ouverture","ECO","lien","time_control","rated",
              "famille","variante","fin","precision_stockfish_%","acpl","gaffes","erreurs","imprecisions"]
    if csv_path:
        with csv_path.open("w", newline="", encoding="utf-8-sig") as f:
            writer = csv.DictWriter(f, fieldnames=fields, extrasaction="ignore")
            writer.writeheader()
            for r in rows:
                sf = r["sf"] or {}
                ph = sf.get("phases", {}).values()
                writer.writerow({**r,
                    "precision_stockfish_%": sf.get("prec", ""), "acpl": sf.get("acpl", ""),
                    "gaffes": sum(p["gaf"] for p in ph) if sf else "",
                    "erreurs": sum(p["err"] for p in ph) if sf else "",
                    "imprecisions": sum(p["imp"] for p in ph) if sf else ""})

    # --- Dashboard
    payload = {
        "username": USERNAME, "generated": datetime.now().strftime("%Y-%m-%d %H:%M"),
        "since": f"{args.since[0]}-{args.since[1]:02d}", "langue": lang,
        "thresholds": {"imp": chess_analysis.INACCURACY, "err": chess_analysis.MISTAKE,
                       "gaf": chess_analysis.BLUNDER, "win": chess_analysis.WINNING,
                       "tps": chess_analysis.TIME_BUCKETS, "t15": chess_analysis.TIME_CHECK_MOVE},
        "site": "lichess" if lichess else "chesscom",
        "games": [{k: v for k, v in r.items() if k != "rules"} for r in rows],
        "moments": moments, "repertoire": repertoire, "objectif": objective, "etudes": studies,
        "parties": masters, "cours": course,
    }
    home = "" if args.publier else '<a href="../index.html" class="muted" style="font-size:13px">← Tous les joueurs</a>'
    page = (dashboard_page(lang).replace("__SITE__", site_label).replace("__HOME__", home)
            .replace("__DATA__", json.dumps(payload, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")))
    if args.publier:
        html_path = out_dir / "index.html"   # lien court : https://<compte>.github.io/<dépôt>/<joueur>/
        page = encrypt_page(page, args.password, out_dir.name, lang)
    else:
        html_path = out_dir / "chess_dashboard.html"
    html_path.write_text(page, encoding="utf-8")
    write_manifest(out_dir, USERNAME, html_path.name, lang)

    total = len(rows)
    wins = sum(r["resultat"] == "Victoire" for r in rows)
    draws = sum(r["resultat"] == "Nulle" for r in rows)
    losses = sum(r["resultat"] == "Défaite" for r in rows)
    print("\nTerminé !")
    if args.publier:   # les journaux de GitHub Actions sont publics : pas de résultats en clair
        print(f"Rapport chiffré : {html_path}")
    else:
        print(f"Parties : {total} | Victoires/nulles/défaites : {wins}/{draws}/{losses} | Analysées par Stockfish : {analysed}")
        print(f"Tableau de bord : {html_path}")
        print(f"Export CSV : {csv_path}")

    last_elo = {r["cadence"]: r["elo_joueur"] for r in rows if r["elo_joueur"]}
    return {"dir": out_dir.name, "user": USERNAME, "site": site_label, "games": total, "analysed": analysed,
            "positions": sum(1 for m in moments if m["best"]), "generated": payload["generated"],
            "elo": [(c, last_elo[c]) for c, _ in Counter(r["cadence"] for r in rows).most_common() if c in last_elo][:3]}

def encrypt_page(page, password, name, lang=None):
    """Compresse puis chiffre la page (AES-256-GCM, clé dérivée du mot de passe par PBKDF2) dans une page de déverrouillage."""
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM   # requis seulement pour --publier
    # sel fixe par joueur : la clé mémorisée sur un appareil reste valable après chaque régénération du rapport
    salt = hashlib.sha256(f"chess-up:{name}".encode()).digest()[:16]
    key = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, PBKDF2_ITERATIONS)
    iv = os.urandom(12)
    data = AESGCM(key).encrypt(iv, gzip.compress(page.encode("utf-8")), None)
    b64 = lambda b: base64.b64encode(b).decode()
    return (template("verrou.html").replace("__SALT__", b64(salt)).replace("__IV__", b64(iv))
            .replace("__ITER__", str(PBKDF2_ITERATIONS)).replace("__BUILD__", BUILD).replace("__LANGUE__", lang or "")
            .replace("__CIPHER__", b64(data)))

def write_manifest(out_dir, user, page, lang=None):
    """Manifeste propre à chaque rapport : installé sur l'écran d'accueil, il ouvre directement ce rapport."""
    manifest = {"name": f"Chess Analytics · {user}", "short_name": "Chess", "lang": lang or "fr",
                "start_url": f"./{page}", "scope": "./", "display": "standalone",
                "background_color": "#10151d", "theme_color": "#10151d",
                "icons": [{"src": "../icon-192.png", "sizes": "192x192", "type": "image/png"},
                          {"src": "../icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any maskable"}]}
    (out_dir / "manifest.webmanifest").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")

def write_public_index(lang="fr"):
    """Page d'accueil du site publié : aucun nom ni lien, chacun reçoit le lien de son propre rapport."""
    for f in (BASE_DIR / "web").iterdir():
        shutil.copy(f, SITE_DIR / f.name)
    page = template("accueil.html").replace("__CARDS__", "").replace("Choisis un joueur pour voir son rapport et lancer une séance d'entraînement.",
                                                         "Les rapports sont privés : ouvre le lien personnel qu'on t'a envoyé.")
    page = localize(page, lang)
    (SITE_DIR / "index.html").write_text(page.replace("__GENERATED__", datetime.now().strftime("%Y-%m-%d %H:%M")), encoding="utf-8")
    (SITE_DIR / "robots.txt").write_text("User-agent: *\nDisallow: /\n", encoding="utf-8")
    (SITE_DIR / "version.txt").write_text(BUILD, encoding="utf-8")
    print(f"\nSite prêt à publier : {SITE_DIR}")


def write_index(summaries, lang="fr"):
    """Page d'accueil listant les rapports, et fichiers qui rendent le site installable sur téléphone."""
    for f in (BASE_DIR / "web").iterdir():
        shutil.copy(f, REPORTS_DIR / f.name)
    cards = "".join(
        f'''<a class="card" href="{html.escape(s["dir"])}/chess_dashboard.html"><div class="site">{html.escape(s["site"])}</div>
<h2>{html.escape(s["user"])}</h2><div class="elo">{" · ".join(f"{html.escape(c)} <b>{html.escape(str(e))}</b>" for c, e in s["elo"]) or "—"}</div>
<div class="meta">{tr("{n} parties · {a} analysées · {p} positions d'entraînement", lang, n=s["games"], a=s["analysed"], p=s["positions"])}</div></a>'''
        for s in sorted(summaries, key=lambda s: s["user"]))
    generated = datetime.now().strftime("%Y-%m-%d %H:%M")
    page = localize(template("accueil.html"), lang)
    (REPORTS_DIR / "index.html").write_text(page.replace("__CARDS__", cards).replace("__GENERATED__", generated), encoding="utf-8")
    print(f"\nPage d'accueil : {REPORTS_DIR / 'index.html'} ({len(summaries)} joueurs)")



def template(name):
    return (TEMPLATES_DIR / name).read_text(encoding="utf-8")

# Code du tableau de bord, un fichier par fonctionnalité, réunis dans un seul <script> (l'ordre compte : demarrage.js en dernier)
DASHBOARD_SCRIPTS = ["i18n.js", "base.js", "comportement.js", "entrainement.js", "etude.js", "moteur.js", "jeu.js", "explication.js", "partie.js", "devine.js",
                     "finales.js", "serie.js", "aveugle.js", "variante.js", "visu.js", "juger.js", "sans_voir.js", "cours.js", "semaine.js", "repertoire.js", "objectif.js", "contre.js", "adversaire.js", "synchro.js", "demarrage.js"]

def dashboard_page(lang=None):
    """Page du tableau de bord, avec les traductions de toutes les langues : le visiteur peut changer de langue dans la page.
    lang = langue affichée à la première visite ; None : celle du navigateur du visiteur."""
    i18n = json.dumps({l: translations(l) for l in LANGUES if l != "fr"}, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
    script = "\n".join(template(f"js/{name}") for name in DASHBOARD_SCRIPTS)
    return (template("dashboard.html").replace("__SCRIPT__", script.replace("__I18N__", i18n).replace("__LANGUE__", json.dumps(lang)))
            .replace('<html lang="fr">', f'<html lang="{lang or "fr"}">'))

# --- Langues. Le texte source est le français ; templates/i18n/<langue>/*.json traduit chaque phrase française,
# avec les mêmes variables {nom}. Pour ajouter une langue : un dossier de traductions et son code dans LANGUES (et i18n.js).
LANGUES = ("fr", "en")
I18N_DIR = TEMPLATES_DIR / "i18n"

def translations(lang):
    """Dictionnaire {phrase française: traduction} de la langue, réuni depuis tous ses fichiers."""
    out = {}
    for f in sorted((I18N_DIR / lang).glob("*.json")) if lang != "fr" else ():
        out.update(json.loads(f.read_text(encoding="utf-8")))
    return out

def tr(text, lang, **values):
    """Traduit une phrase française (côté Python : pages d'accueil) et remplace ses variables {nom}."""
    text = translations(lang).get(text, text) if lang != "fr" else text
    return re.sub(r"\{(\w+)\}", lambda m: str(values.get(m.group(1), m.group(0))), text) if values else text

def localize(page, lang):
    """Traduit le texte entre balises d'une page HTML statique (une phrase absente du dictionnaire reste en français)."""
    if lang == "fr":
        return page
    words = translations(lang)
    def one(m):
        key = " ".join(m.group(2).split())
        return m.group(1) + words[key] + m.group(3) if key in words else m.group(0)
    return re.sub(r"(>\s*)([^<>]*?\S[^<>]*?)(\s*<)", one, page).replace('<html lang="fr">', f'<html lang="{lang}">')

if __name__ == "__main__":
    main()

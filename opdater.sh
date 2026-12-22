#!/bin/bash
# Auto-opdatering af nGrave fra GitHub — tag-baseret rollout
# Pull'er kun nye release-tags (vX.Y[.Z]), ikke arbitrære main-commits.
#
# Køres af ngrave-update.timer på servere installeret med v6.2 eller nyere.
# ngrave-update.sh er v6.1.1's script og må ALDRIG ændres: på de gamle servere
# er den markeret som lokalt ændret (chmod +x), og en ny udgave i repoet ville
# få deres opdatering til at gå i stå.
#
# Brug:  opdater.sh         natlig opdatering (timer): kun nye release-tags, genstarter tjenesten
#        opdater.sh tjek    skriver hvad der kan opdateres til — ændrer intet
#        opdater.sh web     fra knappen i GUI'en: som natlig, men følger også en
#                           branch-installation, og nGrave genstarter sig selv
set -euo pipefail

MODE="${1:-nat}"
case "$MODE" in nat|tjek|web) ;; *) echo "Ukendt valg: $MODE (brug: tjek, web eller intet)" >&2; exit 64 ;; esac

INSTALL_DIR="${NGRAVE_INSTALL_DIR:-/opt/ngrave}"
LOG="${NGRAVE_UPDATE_LOG:-/var/log/ngrave-update.log}"
HEARTBEAT="$INSTALL_DIR/.last-update-check"
ENV_FILE=/etc/ngrave/ngrave.env
# Tjenesten selv må ikke skrive i /var/log (ProtectSystem=strict).
{ : >> "$LOG"; } 2>/dev/null || LOG="$INSTALL_DIR/opdatering.log"

log() {
    echo "$(date '+%Y-%m-%d %H:%M:%S')  $*" >> "$LOG"
}

# Slut med en fejl: i loggen, og til GUI'en når det er den der spørger.
# Den natlige kørsel melder kun i loggen (exit 0), som den altid har gjort.
stop() {
    log "$1"
    [ "$MODE" = nat ] && exit 0
    echo "fejl=${1#*: }"
    exit 1
}

cd "$INSTALL_DIR"

# Køres scriptet som root, skal filerne stadig ejes af tjenestens bruger.
ejerskab() {
    if [ "$(id -u)" -eq 0 ] && id -u ngrave >/dev/null 2>&1; then
        chown -R ngrave:ngrave "$INSTALL_DIR" 2>/dev/null || true
    fi
}

# Aldrig to opdateringer på én gang (timer + knap).
exec 9<"$INSTALL_DIR"
flock -n 9 || stop "WARN: en anden opdatering er i gang"

# Repoet ejes af 'ngrave', men scriptet køres ofte som root: uden safe.directory
# nægter git ("dubious ownership") og opdateringen/installationen fejler.
# core.fileMode=false: install.sh gør ngrave-update.sh kørbar, og det regner git
# ellers for en lokal ændring, der blokerer for skift til en ny version.
git() { command git -c safe.directory="$INSTALL_DIR" -c core.fileMode=false "$@"; }

# En testserver kører en udviklings-branch; skift den aldrig til et release-tag.
TESTSERVER=0
if grep -qiE '^NGRAVE_TESTSERVER=(1|ja|true|yes|on)\s*$' "$ENV_FILE" 2>/dev/null; then TESTSERVER=1; fi
if [ "$TESTSERVER" = 1 ] && [ "$MODE" = nat ]; then
    log "INFO: testserver (NGRAVE_TESTSERVER=1) — auto-opdatering springes over"
    exit 0
fi

# systemctl med de rettigheder vi har: direkte som root (mange servere har slet
# ikke sudo installeret), ellers via sudoers-reglen fra install.sh.
sc() {
    if [ "$(id -u)" -eq 0 ]; then
        /bin/systemctl "$@"
    else
        sudo -n /bin/systemctl "$@"
    fi
}

# git må ALDRIG hænge på et interaktivt login-prompt (systemd har ingen tty).
export GIT_TERMINAL_PROMPT=0

# Hent — og skeln mellem auth-fejl (udløbet token) og rigtige netværksfejl,
# så et frosset repo ikke skjules bag "netværk?" i månedsvis.
if ! fetch_err=$(git fetch --tags --force --prune origin 2>&1 >/dev/null); then
    if echo "$fetch_err" | grep -qiE 'authentication|could not read username|invalid username or password|terminal prompts disabled|403|401|permission denied'; then
        stop "FEJL: git-login afvist — token udløbet/manglende? Opdatér ~/.git-credentials. [$(echo "$fetch_err" | head -1)]"
    else
        stop "WARN: fetch fejlede (netværk?): $(echo "$fetch_err" | head -1)"
    fi
fi

# Heartbeat: registrér seneste vellykkede tjek (bruges af /api/systeminfo til
# at advare hvis en maskine holder op med at opdatere).
date '+%Y-%m-%dT%H:%M:%S%z' > "$HEARTBEAT" 2>/dev/null || true

# ── Kanal: stable (standard) eller beta ──────────────────────────────────────
# Skriv 'beta' i /etc/ngrave/channel (eller /opt/ngrave/channel) for at lade
# DENNE maskine hente pre-release-versioner (fx v6.3-beta1). Alt andet = stable.
CHANNEL=stable
for cf in /etc/ngrave/channel "$INSTALL_DIR/channel"; do
    if [ -r "$cf" ]; then
        CHANNEL=$(head -n1 "$cf" | tr -d '[:space:]' | tr 'A-Z' 'a-z')
        break
    fi
done
[ "$CHANNEL" = "beta" ] || CHANNEL=stable

# Lær git at -alpha/-beta/-rc er pre-release-suffikser (sorterer UNDER final),
# så en beta-maskine automatisk rykker op til den endelige version når den kommer.
git config --unset-all versionsort.suffix 2>/dev/null || true
git config --add versionsort.suffix -alpha
git config --add versionsort.suffix -beta
git config --add versionsort.suffix -rc

if [ "$CHANNEL" = "beta" ]; then
    # beta: nyeste tag overhovedet (inkl. pre-releases)
    LATEST_TAG=$(git tag -l 'v[0-9]*' --sort=-version:refname | head -n 1 || true)
else
    # stable: nyeste tag UDEN pre-release-suffiks (ingen bindestreg)
    LATEST_TAG=$(git tag -l 'v[0-9]*' --sort=-version:refname | grep -v -- '-' | head -n 1 || true)
fi

CURRENT_TAG=$(git describe --tags --exact-match 2>/dev/null || echo "")
BRANCH=$(git symbolic-ref -q --short HEAD || echo "")
GAMMEL=$(git rev-parse HEAD)

# ── Hvad skal der skiftes til? ───────────────────────────────────────────────
# MAAL tomt = intet nyt. En version der allerede indeholder det nyeste tag (fx
# installeret fra en branch) skiftes ikke til tagget: det ville være en NEDgradering.
MAAL=""; ART=ingen
if [ "$TESTSERVER" = 0 ] && [ -n "$LATEST_TAG" ] && [ "$CURRENT_TAG" != "$LATEST_TAG" ] \
   && { [ -n "$CURRENT_TAG" ] || ! git merge-base --is-ancestor "$LATEST_TAG" HEAD 2>/dev/null; }; then
    MAAL="$LATEST_TAG"; ART=tag
elif [ "$MODE" != nat ] && [ -n "$BRANCH" ] && [ "$BRANCH" != main ] && git rev-parse -q --verify "origin/$BRANCH" >/dev/null \
   && [ "$(git rev-parse "origin/$BRANCH")" != "$GAMMEL" ] && git merge-base --is-ancestor HEAD "origin/$BRANCH"; then
    # Installeret fra en udviklings-branch: knappen kan hente det nyeste derfra.
    # (Ikke main: de servere er i drift og skal kun have færdige versioner.)
    MAAL="origin/$BRANCH"; ART=branch
fi

if [ "$MODE" = tjek ]; then
    echo "version=$(git describe --tags --always)"
    echo "kanal=$CHANNEL"
    echo "branch=$BRANCH"
    echo "art=$ART"
    if [ -n "$MAAL" ]; then
        echo "maal=$(git describe --tags --always "$MAAL")"
        git log --no-merges -n 12 --format='nyt=%s' "HEAD..$MAAL"
    fi
    exit 0
fi

if [ -z "$MAAL" ]; then
    if [ "$MODE" = web ]; then echo "resultat=ingen"; fi
    exit 0
fi

NAVN=$(git describe --tags --always "$MAAL")
log "INFO: [kanal:$CHANNEL] opgraderer fra '$(git describe --tags --always)' til '$NAVN'"
trap ejerskab EXIT
PY="$INSTALL_DIR/venv/bin/python"

# ── Kopi af databasen (de 5 nyeste gemmes i backup/) ─────────────────────────
DB_FIL="${NGRAVE_DB:-$(sed -n 's/^NGRAVE_DB=//p' "$ENV_FILE" 2>/dev/null | tail -n 1)}"
DB_FIL="${DB_FIL:-$INSTALL_DIR/ngrave.db}"
PROEVE="$INSTALL_DIR/backup/.proeve.db"
kopi() {   # SQLite's egen backup: sikker mens nGrave kører
    "$PY" - "$1" "$2" <<'PYKODE'
import sqlite3, sys
fra, til = sqlite3.connect(f"file:{sys.argv[1]}?mode=ro", uri=True, timeout=20), sqlite3.connect(sys.argv[2])
fra.backup(til)
if til.execute("PRAGMA quick_check").fetchone()[0] != "ok":
    sys.exit("kopien af databasen er ikke hel")
til.close()
PYKODE
}
mkdir -p "$INSTALL_DIR/backup"
rm -f "$PROEVE" "$PROEVE-wal" "$PROEVE-shm"
if [ -f "$DB_FIL" ]; then
    BACKUP="$INSTALL_DIR/backup/ngrave-$(date '+%Y%m%d-%H%M%S').db"
    if ! kopi "$DB_FIL" "$BACKUP" 2>>"$LOG" || ! cp "$BACKUP" "$PROEVE"; then
        rm -f "$BACKUP" "$PROEVE"
        stop "FEJL: databasen kunne ikke kopieres (disken fuld?) — intet er opdateret"
    fi
    log "INFO: databasen er kopieret til $BACKUP"
    ls -1t "$INSTALL_DIR"/backup/ngrave-*.db | tail -n +6 | while read -r f; do rm -f "$f"; done
fi

# ── Skift version ────────────────────────────────────────────────────────────
if [ "$ART" = branch ]; then
    git merge --quiet --ff-only "$MAAL" >>"$LOG" 2>&1 || stop "FEJL: kunne ikke skifte til $NAVN — intet er opdateret"
else
    git checkout --quiet "$MAAL" >>"$LOG" 2>&1 || stop "FEJL: kunne ikke skifte til $NAVN — intet er opdateret"
fi

pip_ok=1
if [ -f requirements.txt ]; then
    "$INSTALL_DIR/venv/bin/pip" install -q --upgrade -r requirements.txt >>"$LOG" 2>&1 || pip_ok=0
fi

tilbage() {
    if [ -n "$BRANCH" ]; then
        if [ "$ART" = branch ]; then git reset --quiet --keep "$GAMMEL"; else git checkout --quiet "$BRANCH"; fi
    else
        git checkout --quiet "${CURRENT_TAG:-$GAMMEL}"
    fi >>"$LOG" 2>&1 || stop "FEJL: $1 — og den gamle version kunne IKKE sættes tilbage. Se loggen."
    if ! git diff --quiet "$GAMMEL" "$MAAL" -- requirements.txt; then
        "$INSTALL_DIR/venv/bin/pip" install -q -r requirements.txt >>"$LOG" 2>&1 || true
    fi
    rm -f "$PROEVE" "$PROEVE-wal" "$PROEVE-shm"
    stop "FEJL: $1 — den gamle version er sat tilbage og kører videre"
}

# ── Kan den nye version starte? Prøv den på en KOPI af databasen ─────────────
if [ "$pip_ok" = 0 ]; then
    if git diff --quiet "$GAMMEL" HEAD -- requirements.txt; then
        log "WARN: pip install fejlede, men pakkerne er uændrede — fortsætter"
    else
        tilbage "de nye Python-pakker til $NAVN kunne ikke hentes"
    fi
fi
if ! NGRAVE_DB="$PROEVE" "$PY" -c 'import app; app.init_db()' >>"$LOG" 2>&1; then
    tilbage "$NAVN kunne ikke starte"
fi
rm -f "$PROEVE" "$PROEVE-wal" "$PROEVE-shm"
ejerskab

if [ "$MODE" = web ]; then
    log "INFO: opgraderet til $NAVN fra GUI'en — nGrave genstarter sig selv"
    echo "resultat=opdateret"
    echo "maal=$NAVN"
    exit 0
fi

# Ryd evt. 'failed'-tilstand FØR genstart. Hvis systemd's start-rate-limit
# er blevet ramt (flere hurtige genstarts-fejl), sidder servicen ellers fast
# i 'failed' og starter først igen ved reboot — det er den typiske årsag til
# "servicen kom ikke op efter opdatering".
sc reset-failed ngrave 2>/dev/null || true

if sc restart ngrave 2>/dev/null; then
    sleep 3
    if systemctl is-active --quiet ngrave 2>/dev/null; then
        log "INFO: opgraderet til $NAVN — service kører"
    else
        # Kom ikke op → ryd failed-tilstand, prøv én gang til, gem diagnostik.
        log "WARN: service kom ikke op efter restart til $NAVN — forsøger igen"
        sc reset-failed ngrave 2>/dev/null || true
        sc start ngrave 2>/dev/null || true
        sleep 3
        {
            echo "----- DIAGNOSTIK $(date '+%F %T') efter fejlet start til $NAVN -----"
            systemctl status ngrave --no-pager -l 2>&1 | tail -25
            journalctl -u ngrave -n 30 --no-pager 2>&1 | tail -30
            echo "----- diagnostik slut -----"
        } >> "$LOG" 2>&1 || true
        if systemctl is-active --quiet ngrave 2>/dev/null; then
            log "INFO: service kom op efter andet forsøg (til $NAVN)"
        else
            log "FEJL: service er STADIG nede efter opdatering til $NAVN — se diagnostik ovenfor i denne log"
        fi
    fi
else
    log "FEJL: kunne ikke genstarte tjenesten (hverken root eller sudoers-regel?) — ny version ligger på disken, men den gamle kører stadig. Kør: systemctl restart ngrave"
fi

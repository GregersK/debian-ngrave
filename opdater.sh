#!/bin/bash
# Auto-opdatering af nGrave fra GitHub — tag-baseret rollout
# Pull'er kun nye release-tags (vX.Y[.Z]), ikke arbitrære main-commits.
#
# Køres af ngrave-update.timer på servere installeret med v6.2 eller nyere.
# ngrave-update.sh er v6.1.1's script og må ALDRIG ændres: på de gamle servere
# er den markeret som lokalt ændret (chmod +x), og en ny udgave i repoet ville
# få deres opdatering til at gå i stå.
set -euo pipefail

INSTALL_DIR=/opt/ngrave
LOG=/var/log/ngrave-update.log
HEARTBEAT="$INSTALL_DIR/.last-update-check"

log() {
    echo "$(date '+%Y-%m-%d %H:%M:%S')  $*" >> "$LOG"
}

cd "$INSTALL_DIR"

# Repoet ejes af 'ngrave', men scriptet køres ofte som root: uden safe.directory
# nægter git ("dubious ownership") og opdateringen/installationen fejler.
# core.fileMode=false: install.sh gør ngrave-update.sh kørbar, og det regner git
# ellers for en lokal ændring, der blokerer for skift til en ny version.
git() { command git -c safe.directory="$INSTALL_DIR" -c core.fileMode=false "$@"; }

# En testserver kører en udviklings-branch; skift den aldrig til et release-tag.
if grep -qiE '^NGRAVE_TESTSERVER=(1|ja|true|yes|on)\s*$' /etc/ngrave/ngrave.env 2>/dev/null; then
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
if ! fetch_err=$(git fetch --tags --prune origin 2>&1 >/dev/null); then
    if echo "$fetch_err" | grep -qiE 'authentication|could not read username|invalid username or password|terminal prompts disabled|403|401|permission denied'; then
        log "FEJL: git-login afvist — token udløbet/manglende? Opdatér ~/.git-credentials. [$(echo "$fetch_err" | head -1)]"
    else
        log "WARN: fetch fejlede (netværk?): $(echo "$fetch_err" | head -1)"
    fi
    exit 0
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

if [ -z "$LATEST_TAG" ]; then
    log "INFO: ingen tags for kanal '$CHANNEL' — ingen handling"
    exit 0
fi

CURRENT_TAG=$(git describe --tags --exact-match 2>/dev/null || echo "")

if [ "$CURRENT_TAG" = "$LATEST_TAG" ]; then
    exit 0
fi

# Kører serveren en nyere version uden tag (fx installeret fra en branch), som
# allerede indeholder det nyeste tag, ville et skift være en NEDgradering.
if [ -z "$CURRENT_TAG" ] && git merge-base --is-ancestor "$LATEST_TAG" HEAD 2>/dev/null; then
    log "INFO: den installerede version er nyere end $LATEST_TAG — ingen handling"
    exit 0
fi

log "INFO: [kanal:$CHANNEL] opgraderer fra '${CURRENT_TAG:-<ingen tag>}' til '$LATEST_TAG'"

git checkout --quiet "$LATEST_TAG"
# Køres scriptet som root, skal filerne stadig ejes af tjenestens bruger.
if [ "$(id -u)" -eq 0 ] && id -u ngrave >/dev/null 2>&1; then
    chown -R ngrave:ngrave "$INSTALL_DIR" 2>/dev/null || true
fi

if [ -f requirements.txt ]; then
    "$INSTALL_DIR/venv/bin/pip" install -q --upgrade -r requirements.txt || {
        log "WARN: pip install fejlede — fortsætter alligevel"
    }
fi

# Ryd evt. 'failed'-tilstand FØR genstart. Hvis systemd's start-rate-limit
# er blevet ramt (flere hurtige genstarts-fejl), sidder servicen ellers fast
# i 'failed' og starter først igen ved reboot — det er den typiske årsag til
# "servicen kom ikke op efter opdatering".
sc reset-failed ngrave 2>/dev/null || true

if sc restart ngrave 2>/dev/null; then
    sleep 3
    if systemctl is-active --quiet ngrave 2>/dev/null; then
        log "INFO: opgraderet til $LATEST_TAG — service kører"
    else
        # Kom ikke op → ryd failed-tilstand, prøv én gang til, gem diagnostik.
        log "WARN: service kom ikke op efter restart til $LATEST_TAG — forsøger igen"
        sc reset-failed ngrave 2>/dev/null || true
        sc start ngrave 2>/dev/null || true
        sleep 3
        {
            echo "----- DIAGNOSTIK $(date '+%F %T') efter fejlet start til $LATEST_TAG -----"
            systemctl status ngrave --no-pager -l 2>&1 | tail -25
            journalctl -u ngrave -n 30 --no-pager 2>&1 | tail -30
            echo "----- diagnostik slut -----"
        } >> "$LOG" 2>&1 || true
        if systemctl is-active --quiet ngrave 2>/dev/null; then
            log "INFO: service kom op efter andet forsøg (til $LATEST_TAG)"
        else
            log "FEJL: service er STADIG nede efter opdatering til $LATEST_TAG — se diagnostik ovenfor i denne log"
        fi
    fi
else
    log "FEJL: kunne ikke genstarte tjenesten (hverken root eller sudoers-regel?) — ny version ligger på disken, men den gamle kører stadig. Kør: systemctl restart ngrave"
fi

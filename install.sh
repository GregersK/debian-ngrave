#!/bin/bash
# nGrave - Installation script for Debian 12 og 13
#
# Almindelig installation:   bash install.sh
# Testserver (sender intet til maskinerne, ingen auto-opdatering):
#   NGRAVE_REF=claude/code-review-q6onT NGRAVE_TESTSERVER=1 NGRAVE_SERVERNAVN=LAASENGRAVE01-TEST bash install.sh
#
#   NGRAVE_REF          branch eller tag der installeres (standard: main)
#   NGRAVE_TESTSERVER   1 = testserver (se TESTSERVER.md)
#   NGRAVE_SERVERNAVN   navn der vises i browserens fane og øverst på siden
set -euo pipefail

REF="${NGRAVE_REF:-main}"
TESTSERVER="${NGRAVE_TESTSERVER:-}"
SERVERNAVN="${NGRAVE_SERVERNAVN:-}"

REPO_URL="https://github.com/GregersK/debian-ngrave.git"
INSTALL_DIR=/opt/ngrave
ENV_DIR=/etc/ngrave
ENV_FILE="$ENV_DIR/ngrave.env"
SERVICE_USER=ngrave

# Repoet ejes af '$SERVICE_USER', men scriptet køres ofte som root: uden safe.directory
# nægter git ("dubious ownership") og opdateringen/installationen fejler.
# core.fileMode=false: install.sh gør ngrave-update.sh kørbar, og det regner git
# ellers for en lokal ændring, der blokerer for skift til en ny version.
git() { command git -c safe.directory="$INSTALL_DIR" -c core.fileMode=false "$@"; }

echo "=== nGrave Installation ==="

if [ "$EUID" -ne 0 ]; then
  echo "Kør som root: sudo bash install.sh"
  exit 1
fi

echo "=== Opdaterer pakkelister ==="
apt update -q

echo "=== Installerer pakker ==="
# sudo: auto-opdateringen kører som brugeren '$SERVICE_USER' og genstarter
# tjenesten via sudoers-reglen herunder — uden sudo-pakken bliver den nye
# version aldrig taget i brug.
apt install -y python3 python3-pip python3-venv git sudo

echo "=== Opretter system-bruger '$SERVICE_USER' ==="
if ! id -u "$SERVICE_USER" >/dev/null 2>&1; then
    useradd --system --home "$INSTALL_DIR" --shell /usr/sbin/nologin "$SERVICE_USER"
fi

echo "=== Kloner repository ==="
if [ -d "$INSTALL_DIR/.git" ]; then
    echo "Eksisterende git-repo fundet — henter '$REF'"
    git -C "$INSTALL_DIR" fetch --tags --quiet origin
    git -C "$INSTALL_DIR" checkout --quiet "$REF"
    if git -C "$INSTALL_DIR" symbolic-ref -q HEAD >/dev/null; then
        git -C "$INSTALL_DIR" pull --quiet origin "$REF"
    fi
else
    rm -rf "$INSTALL_DIR"
    git clone "$REPO_URL" "$INSTALL_DIR" --quiet
    git -C "$INSTALL_DIR" checkout --quiet "$REF"
fi
echo "  Installeret: $(git -C "$INSTALL_DIR" describe --tags --always) ($REF)"

echo "=== Opretter venv ==="
python3 -m venv "$INSTALL_DIR/venv"

echo "=== Installerer Python pakker ==="
"$INSTALL_DIR/venv/bin/pip" install -q --upgrade pip
"$INSTALL_DIR/venv/bin/pip" install -q -r "$INSTALL_DIR/requirements.txt"

echo "=== Opretter env-fil med auto-genereret password ==="
mkdir -p "$ENV_DIR"
chmod 750 "$ENV_DIR"
chown root:"$SERVICE_USER" "$ENV_DIR"

if [ ! -f "$ENV_FILE" ]; then
    GEN_PASS=$(python3 -c "import secrets; print(secrets.token_urlsafe(24))")
    cat > "$ENV_FILE" <<ENV
# nGrave runtime config
NGRAVE_DB=/opt/ngrave/ngrave.db
NGRAVE_HOST=0.0.0.0
NGRAVE_PORT=80
NGRAVE_AUTH_USER=ngrave
NGRAVE_AUTH_PASS=$GEN_PASS
ENV
    chmod 640 "$ENV_FILE"
    chown root:"$SERVICE_USER" "$ENV_FILE"
    echo ""
    echo "  >> Auto-genereret login: ngrave / $GEN_PASS"
    echo "  >> Gemt i $ENV_FILE — opbevar sikkert."
    echo ""
else
    echo "  Eksisterende $ENV_FILE bevaret"
fi

# Testserver / servernavn (tilføjes også til en eksisterende env-fil)
saet_env() {
    if grep -qE "^$1=" "$ENV_FILE"; then
        sed -i "s|^$1=.*|$1=$2|" "$ENV_FILE"
    else
        echo "$1=$2" >> "$ENV_FILE"
    fi
}
[ -n "$SERVERNAVN" ] && saet_env NGRAVE_SERVERNAVN "$SERVERNAVN"
if [ -n "$TESTSERVER" ]; then
    saet_env NGRAVE_TESTSERVER 1
    grep -qE '^NGRAVE_TEST_SEND_TIL=' "$ENV_FILE" || echo "NGRAVE_TEST_SEND_TIL=" >> "$ENV_FILE"
    echo "  TESTSERVER: der sendes ikke til maskinerne (se TESTSERVER.md)"
fi

# Opdaterings-kanal (stable som standard). Skift til 'beta' på en testmaskine
# for at hente pre-release-versioner: echo beta | sudo tee /etc/ngrave/channel
if [ ! -f "$ENV_DIR/channel" ]; then
    echo stable > "$ENV_DIR/channel"
    echo "  Opdaterings-kanal: stable ($ENV_DIR/channel)"
else
    echo "  Eksisterende kanal bevaret: $(cat "$ENV_DIR/channel")"
fi

echo "=== Sætter ejerskab ==="
chown -R "$SERVICE_USER":"$SERVICE_USER" "$INSTALL_DIR"

echo "=== Opretter systemd service ==="
cat > /etc/systemd/system/ngrave.service <<SERVICE
[Unit]
Description=nGrave Gravesystem
After=network.target

[Service]
Type=simple
User=$SERVICE_USER
Group=$SERVICE_USER
WorkingDirectory=$INSTALL_DIR
EnvironmentFile=$ENV_FILE
ExecStart=$INSTALL_DIR/venv/bin/python app.py
Restart=always
RestartSec=5

# Tillad binding til port < 1024 uden at køre som root
AmbientCapabilities=CAP_NET_BIND_SERVICE
CapabilityBoundingSet=CAP_NET_BIND_SERVICE
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
ReadWritePaths=$INSTALL_DIR

[Install]
WantedBy=multi-user.target
SERVICE

echo "=== Opretter sudoers-regel for restart ==="
cat > /etc/sudoers.d/ngrave-restart <<SUDO
$SERVICE_USER ALL=(root) NOPASSWD: /bin/systemctl restart ngrave, /bin/systemctl start ngrave, /bin/systemctl reset-failed ngrave
SUDO
chmod 440 /etc/sudoers.d/ngrave-restart

echo "=== Opretter auto-opdatering (tag-baseret, dagligt) ==="
# Kaldes via bash i enheden herunder, så en mistet kørbar-bit aldrig kan stoppe opdateringer.
chmod +x "$INSTALL_DIR/opdater.sh" "$INSTALL_DIR/ngrave-update.sh"

cat > /etc/systemd/system/ngrave-update.service <<SERVICE
[Unit]
Description=nGrave auto-opdatering fra GitHub (tag-baseret)

[Service]
Type=oneshot
User=$SERVICE_USER
Group=$SERVICE_USER
WorkingDirectory=$INSTALL_DIR
ExecStart=/bin/bash $INSTALL_DIR/opdater.sh
SERVICE

cat > /etc/systemd/system/ngrave-update.timer <<TIMER
[Unit]
Description=nGrave auto-opdatering dagligt

[Timer]
OnBootSec=15min
OnUnitActiveSec=24h
RandomizedDelaySec=2h
Persistent=true

[Install]
WantedBy=timers.target
TIMER

echo "=== Opretter log-mappe ==="
mkdir -p /var/log
touch /var/log/ngrave-update.log
chown "$SERVICE_USER":"$SERVICE_USER" /var/log/ngrave-update.log

systemctl daemon-reload
systemctl enable ngrave
systemctl restart ngrave
if grep -qiE '^NGRAVE_TESTSERVER=(1|ja|true|yes|on)\s*$' "$ENV_FILE"; then
    # En testserver kører en branch, ikke et tag: auto-opdateringen ville skifte
    # den tilbage til nyeste release-tag. Slået fra — opdatér med install.sh.
    systemctl disable --now ngrave-update.timer 2>/dev/null || true
    echo "  Auto-opdatering er SLÅET FRA på testserveren"
else
    systemctl enable ngrave-update.timer
    systemctl restart ngrave-update.timer
fi

echo ""
echo "=== nGrave installeret! ==="
echo "Web UI: http://$(hostname -I | awk '{print $1}')"
echo ""
echo "Auto-opdatering: dagligt fra GitHub (kun ved nye tags vXX.YY)"
echo "Log: tail -f /var/log/ngrave-update.log"
echo ""
echo "Næste skridt:"
echo "  1. Åbn http://$(hostname -I | awk '{print $1}') i browser"
echo "  2. Log ind med credentials fra $ENV_FILE"
echo "  3. Tilføj din(e) maskine(r) under fanen 'Maskiner'"
echo "  4. Test forbindelsen med 'Test position' knappen"

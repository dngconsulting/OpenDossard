# Socle : paquets, Docker, compte de déploiement, journal systemd persistant.

# Docker déjà installé : ses données doivent être là où DOCKER_DATA_ROOT le
# demande. Sinon on s'arrête sans rien toucher : changer l'emplacement sous un
# Docker en service lui ferait perdre de vue ses volumes, donc la base.
docker_check_data_root() {
  [ -n "${DOCKER_DATA_ROOT:-}" ] || return 0
  local current
  current="$(docker info --format '{{.DockerRootDir}}' 2>/dev/null)" \
    || die "Docker ne répond pas : impossible de vérifier où sont ses données."
  [ "$current" = "$DOCKER_DATA_ROOT" ] \
    || die "Docker est déjà installé avec ses données dans $current, et non $DOCKER_DATA_ROOT : le déplacement se fait à la main (ou retirer DOCKER_DATA_ROOT de infra/env/$ENVNAME.env)."
  log "  = données Docker dans $DOCKER_DATA_ROOT"
}

# Images Docker : depuis Docker 29, c'est containerd qui les range, dans son
# propre dossier (/var/lib/containerd), sans tenir compte du data-root de
# Docker. Réglé après l'installation : le paquet fournit lui-même le fichier.
CONTAINERD_CONF="/etc/containerd/config.toml"

containerd_current_root() {
  containerd config dump 2>/dev/null | sed -n "s/^root = ['\"]\(.*\)['\"]\$/\1/p" | head -n 1
}

# Écrit « root » en tête du fichier : en TOML, une clé placée après une
# section [..] appartiendrait à cette section.
containerd_write_root() {
  local tmp
  tmp="$(mktemp)"
  TMP_FILES+=("$tmp")
  {
    printf 'root = "%s"\n' "$CONTAINERD_DATA_ROOT"
    [ ! -f "$CONTAINERD_CONF" ] || awk '/^\[/ { in_table = 1 } !in_table && /^root[ \t]*=/ { next } { print }' "$CONTAINERD_CONF"
  } > "$tmp"
  backup_file "$CONTAINERD_CONF"
  install -D -m 644 -o root -g root "$tmp" "$CONTAINERD_CONF"
  rm -f "$tmp"
}

containerd_set_root() {
  [ -n "${CONTAINERD_DATA_ROOT:-}" ] || return 0
  if [ "$(containerd_current_root)" = "$CONTAINERD_DATA_ROOT" ]; then
    log "  = images Docker dans $CONTAINERD_DATA_ROOT"
    return 0
  fi
  # Changer de dossier fait perdre de vue les images, donc casse les conteneurs
  # qui en dépendent. Sans conteneur, rien à perdre : les images se retéléchargent.
  if command -v docker >/dev/null 2>&1 && [ -n "$(docker ps -aq 2>/dev/null)" ]; then
    die "des conteneurs existent et leurs images ne sont pas dans $CONTAINERD_DATA_ROOT : les retirer d'abord (docker compose down, sans -v), relancer, puis redéployer."
  fi
  run containerd_write_root
  run systemctl restart containerd
  run systemctl restart docker
}

step_base() {
  step "Socle"
  command -v apt-get >/dev/null 2>&1 || die "apt-get introuvable : Debian ou Ubuntu requis."

  ensure_packages ca-certificates curl git gzip openssl cron

  if command -v docker >/dev/null 2>&1; then
    log "  = Docker présent ($(docker --version 2>/dev/null | cut -d, -f1))"
    docker_check_data_root
  else
    # Avant l'installation : le démon lit daemon.json à son premier démarrage.
    if [ -n "${DOCKER_DATA_ROOT:-}" ]; then
      install_content /etc/docker/daemon.json 644 \
        < <(printf '{\n  "data-root": "%s"\n}\n' "$DOCKER_DATA_ROOT")
    fi
    # env -u DRY_RUN : le script de Docker a son propre mode simulation, qu'il
    # active dès que DRY_RUN est non vide — donc aussi avec notre DRY_RUN=0.
    run env -u DRY_RUN sh -c 'curl -fsSL https://get.docker.com | sh'
    is_dry || command -v docker >/dev/null 2>&1 \
      || die "Docker n'est pas installé alors que son script d'installation s'est terminé sans erreur."
  fi
  if command -v docker >/dev/null 2>&1 && ! docker compose version >/dev/null 2>&1; then
    die "le plugin « docker compose » est absent."
  fi
  containerd_set_root

  id "$APP_USER" >/dev/null 2>&1 \
    || die "le compte $APP_USER n'existe pas : il se crée à l'étape zéro, avec sa clé SSH."
  if id -nG "$APP_USER" | tr ' ' '\n' | grep -qx docker; then
    log "  = $APP_USER est dans le groupe docker"
  else
    run usermod -aG docker "$APP_USER"
  fi

  # Sans /var/log/journal, les logs d'api-v2 (driver journald) restent en
  # mémoire : perdus au redémarrage et invisibles dans Netdata.
  if [ -d /var/log/journal ]; then
    log "  = journal systemd persistant"
  else
    run mkdir -p /var/log/journal
    run systemctl restart systemd-journald
  fi

  if [ ! -d /etc/opendossard ]; then
    run install -d -m 700 /etc/opendossard
  fi
}

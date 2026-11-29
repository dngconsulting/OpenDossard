# Socle : paquets, Docker, compte de déploiement, journal systemd persistant.

step_base() {
  step "Socle"
  command -v apt-get >/dev/null 2>&1 || die "apt-get introuvable : Debian ou Ubuntu requis."

  ensure_packages ca-certificates curl git gzip openssl cron

  if command -v docker >/dev/null 2>&1; then
    log "  = Docker présent ($(docker --version 2>/dev/null | cut -d, -f1))"
  else
    run sh -c 'curl -fsSL https://get.docker.com | sh'
  fi
  if command -v docker >/dev/null 2>&1 && ! docker compose version >/dev/null 2>&1; then
    die "le plugin « docker compose » est absent."
  fi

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

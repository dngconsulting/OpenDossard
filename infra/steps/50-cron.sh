# Tâches planifiées : un fichier par tâche dans /etc/cron.d, copié depuis
# infra/files/cron.d. Plus aucune ligne posée à la main dans /etc/crontab.
# Une tâche absente de CRONS est désinstallée, avec ses fichiers. Les anciennes
# versions posées à la main sont retirées pour les tâches actives ici, et
# seulement signalées pour les autres : on ne supprime pas ce qu'on ne remplace pas.

step_cron() {
  step "Tâches planifiées"

  local name
  for name in certs backup ffvelo console-logs; do
    if cron_enabled "$name"; then
      "cron_setup_${name//-/_}"
      install_file "$INFRA_DIR/files/cron.d/opendossard-$name" "/etc/cron.d/opendossard-$name" 644
    else
      remove_file "/etc/cron.d/opendossard-$name"
      "cron_teardown_${name//-/_}"
      cron_report_legacy "$name"
    fi
  done
}

# Anciennes formes manuelles de chaque tâche : lignes de crontab et fichiers.
cron_legacy_regex() {
  case "$1" in
    certs) printf '%s' 'acme\.sh|docker container restart website' ;;
    ffvelo) printf '%s' 'importer|import-ffvelo' ;;
    console-logs) printf '%s' 'export-logs\.sh|cron-export\.sh|^FTP_[A-Z_]*=' ;;
  esac
}

cron_legacy_file() {
  case "$1" in
    backup) printf '%s' /etc/cron.d/backup-manager-twice ;;
  esac
}

cron_report_legacy() {
  local name="$1" file output
  file="$(cron_legacy_file "$name")"
  output="$(report_cron_lines "$(cron_legacy_regex "$name")")" || true
  if [ -z "$output" ] && { [ -z "$file" ] || [ ! -e "$file" ]; }; then
    return 0
  fi
  warn "tâche « $name » non gérée sur $ENVNAME, mais une ancienne version manuelle tourne encore (laissée en place) :"
  [ -z "$file" ] || [ ! -e "$file" ] || log "    fichier $file"
  [ -z "$output" ] || printf '%s\n' "$output"
}

# Tâche désactivée : on retire aussi ce qu'elle avait installé, en particulier
# les fichiers qui portent un mot de passe.
cron_teardown_certs() { :; }

# /etc/backup-manager.conf est laissé en place : il sert encore à restaurer.
cron_teardown_backup() {
  remove_file /usr/local/sbin/od-upload-backups
}

cron_teardown_ffvelo() {
  remove_file /usr/local/sbin/od-import-ffvelo
}

cron_teardown_console_logs() {
  remove_file /etc/opendossard/console-export.env
  remove_file /usr/local/sbin/od-export-console-logs
}

cron_setup_certs() {
  # Ancienne forme : émission et redémarrage de nginx à la même minute, le
  # redémarrage passait avant la fin de l'émission.
  crontab_remove_lines "$(cron_legacy_regex certs)"
  if crontab -l 2>/dev/null | grep -q 'acme\.sh'; then
    run "$ACME" --home "$ACME_HOME" --uninstall-cronjob
  fi
}

cron_setup_backup() {
  remove_file "$(cron_legacy_file backup)"
  # Correctif posé à la main en PROD le 23/12/2026, remplacé par le cron ci-dessous.
  remove_file /etc/cron.d/opendossard-backup-upload
  install_file "$INFRA_DIR/scripts/od-upload-backups" /usr/local/sbin/od-upload-backups 755
}

cron_setup_ffvelo() {
  # Ancienne forme (docker compose run importer), posée à la main dans
  # /etc/crontab ou dans une crontab personnelle : deux imports simultanés
  # écriraient dans la même base.
  local legacy
  legacy="$(cron_legacy_regex ffvelo)"
  crontab_remove_lines "$legacy"
  user_crontab_remove_lines root "$legacy"
  user_crontab_remove_lines "$APP_USER" "$legacy"
  install_file "$INFRA_DIR/scripts/od-import-ffvelo" /usr/local/sbin/od-import-ffvelo 755
}

cron_setup_console_logs() {
  require_vars BACKUP_FTP_HOST BACKUP_FTP_USER CONSOLE_FTP_DIR BACKUP_FTP_PASSWORD

  install_file "$INFRA_DIR/scripts/od-export-console-logs" /usr/local/sbin/od-export-console-logs 755
  install_content /etc/opendossard/console-export.env 600 root:root secret < <(
    printf '# Géré par infra/provision.sh — lu par od-export-console-logs.\n'
    printf 'FTP_HOST=%q\n' "$BACKUP_FTP_HOST"
    printf 'FTP_PORT=21\n'
    printf 'FTP_LOGIN=%q\n' "$BACKUP_FTP_USER"
    printf 'FTP_PASSWORD=%q\n' "$BACKUP_FTP_PASSWORD"
    printf 'FTP_DIR=%q\n' "$CONSOLE_FTP_DIR"
  )

  # Ancienne forme : script copié à la main et variables FTP_* en tête de /etc/crontab.
  crontab_remove_lines "$(cron_legacy_regex console-logs)"
}

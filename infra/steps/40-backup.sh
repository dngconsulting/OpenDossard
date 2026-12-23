# Sauvegarde de la base : dump PostgreSQL par backup-manager, envoi FTP par
# od-upload-backups (installé avec sa tâche planifiée, 50-cron.sh).
# Actif seulement si « backup » figure dans CRONS ; sinon rien n'est touché.

step_backup() {
  step "Sauvegardes"
  if ! cron_enabled backup; then
    log "  (pas de sauvegarde sur $ENVNAME)"
    return 0
  fi

  require_vars POSTGRES_DB POSTGRES_USER POSTGRES_PASSWORD \
    BACKUP_FTP_HOST BACKUP_FTP_USER BACKUP_FTP_DESTINATION BACKUP_FTP_PASSWORD

  ensure_packages backup-manager curl bzip2

  if [ ! -d "$BACKUP_REPOSITORY" ]; then
    run install -d -m 770 "$BACKUP_REPOSITORY"
  fi

  # Avant la configuration qui les désigne : pg_dump du conteneur PostgreSQL.
  install_file "$INFRA_DIR/scripts/od-pg_dump" /usr/local/sbin/od-pg_dump 755
  install_file "$INFRA_DIR/scripts/od-pg_dump" /usr/local/sbin/od-pg_dumpall 755

  # %q : chaque valeur est écrite sous une forme que bash relit à l'identique,
  # quels que soient les caractères du mot de passe.
  install_content /etc/backup-manager.conf 600 root:root secret < <(
    cat "$INFRA_DIR/files/backup-manager.conf"
    printf '\n# Valeurs propres à %s (infra/env/%s.env et secrets GitHub).\n' "$ENVNAME" "$ENVNAME"
    printf 'export BM_REPOSITORY_ROOT=%q\n' "$BACKUP_REPOSITORY"
    printf 'export BM_TARBALL_BLACKLIST=%q\n' "$BACKUP_REPOSITORY"
    printf 'export BM_PGSQL_DATABASES=%q\n' "$POSTGRES_DB"
    printf 'export BM_PGSQL_ADMINLOGIN=%q\n' "$POSTGRES_USER"
    printf 'export BM_PGSQL_ADMINPASS=%q\n' "$POSTGRES_PASSWORD"
    printf 'export BM_UPLOAD_HOSTS=%q\n' "$BACKUP_FTP_HOST"
    printf 'export BM_UPLOAD_FTP_HOSTS=%q\n' "$BACKUP_FTP_HOST"
    printf 'export BM_UPLOAD_DESTINATION=%q\n' "$BACKUP_FTP_DESTINATION"
    printf 'export BM_UPLOAD_FTP_USER=%q\n' "$BACKUP_FTP_USER"
    printf 'export BM_UPLOAD_FTP_PASSWORD=%q\n' "$BACKUP_FTP_PASSWORD"
  )
}

# Dépôt applicatif : cloné une seule fois. Les mises à jour suivantes sont
# faites par deploy-v2.yml, jamais ici.

step_app() {
  step "Dépôt applicatif"

  if [ -d "$APP_DIR/.git" ]; then
    log "  = dépôt présent dans $APP_DIR"
  else
    run runuser -u "$APP_USER" -- git clone "$REPO_URL" "$APP_DIR"
  fi

  # docker-compose.prod.yml monte ces deux fichiers dans Netdata, et ils ne sont
  # pas dans git. Absents, Docker créerait un DOSSIER à leur place. Le contenu
  # par défaut désactive la détection automatique ; un fichier déjà présent
  # n'est jamais écrasé.
  local name file
  for name in nginx postgres; do
    file="$APP_DIR/config/netdata/go.d/$name.conf"
    if [ -d "$file" ]; then
      die "$file est un dossier (créé par Docker faute de fichier) : le supprimer puis relancer."
    elif [ -f "$file" ]; then
      log "  = $file"
    elif is_dry && [ ! -d "$APP_DIR" ]; then
      CHANGES=$((CHANGES + 1))
      log "  [simulation] $file serait créé"
    else
      install_content "$file" 644 "$APP_USER:$APP_USER" \
        < <(printf 'autodetection_retry: 0\njobs: []\n')
      is_dry || chown -R "$APP_USER:$APP_USER" "$APP_DIR/config/netdata"
    fi
  done
}

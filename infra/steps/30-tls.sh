# Certificat wildcard : acme.sh, CA ZeroSSL, validation DNS-01 chez Gandi.
# Le renouvellement est fait par le cron opendossard-certs ; le redémarrage de
# nginx est déclenché par acme.sh lui-même (reloadcmd), donc toujours APRÈS
# l'émission et seulement quand un certificat a réellement été renouvelé.

ACME_HOME="/root/.acme.sh"
ACME="$ACME_HOME/acme.sh"
RELOAD_CMD="/usr/local/sbin/od-reload-website"

step_tls() {
  step "Certificat TLS"

  install_file "$INFRA_DIR/scripts/od-reload-website" "$RELOAD_CMD" 755

  if [ -x "$ACME" ]; then
    log "  = acme.sh présent"
  else
    # --nocron : la planification est dans /etc/cron.d, pas dans la crontab root.
    run sh -c "curl -fsSL https://raw.githubusercontent.com/acmesh-official/acme.sh/master/acme.sh | sh -s -- --install-online --nocron -m '$ACME_EMAIL'"
  fi

  local ecc_flag=() suffix=""
  case "$TLS_KEYLENGTH" in ec-*) ecc_flag=(--ecc); suffix="_ecc" ;; esac
  local cert_dir="$ACME_HOME/${TLS_DOMAIN}${suffix}"
  local conf="$cert_dir/${TLS_DOMAIN}.conf"

  # On teste le certificat lui-même : acme.sh écrit le .conf dès le début de
  # --issue, donc une émission ratée laisserait croire que tout est fait.
  if [ -s "$cert_dir/fullchain.cer" ]; then
    log "  = certificat $TLS_DOMAIN déjà émis ($TLS_KEYLENGTH)"
  else
    local other="$ACME_HOME/${TLS_DOMAIN}_ecc/fullchain.cer"
    [ -n "$suffix" ] && other="$ACME_HOME/${TLS_DOMAIN}/fullchain.cer"
    [ ! -s "$other" ] || die "un certificat $TLS_DOMAIN existe déjà avec un autre type de clé que $TLS_KEYLENGTH : vérifier TLS_KEYLENGTH dans infra/env/$ENVNAME.env."

    # acme.sh lit le jeton Gandi dans l'environnement à la première émission,
    # puis le garde dans son account.conf pour les renouvellements.
    if [ -z "${GANDI_LIVEDNS_TOKEN:-}" ] && [ -z "${GANDI_LIVEDNS_KEY:-}" ] \
      && ! grep -q 'SAVED_GANDI_LIVEDNS' "$ACME_HOME/account.conf" 2>/dev/null; then
      is_dry || die "secret GANDI_LIVEDNS_TOKEN (ou GANDI_LIVEDNS_KEY) requis pour émettre le certificat."
      warn "secret GANDI_LIVEDNS_TOKEN absent : l'émission échouerait hors simulation."
    fi
    [ -z "${GANDI_LIVEDNS_TOKEN:-}" ] || export GANDI_LIVEDNS_TOKEN
    [ -z "${GANDI_LIVEDNS_KEY:-}" ] || export GANDI_LIVEDNS_KEY
    run "$ACME" --home "$ACME_HOME" --issue --server zerossl --dns dns_gandi_livedns \
      -d "$TLS_DOMAIN" -d "*.$TLS_DOMAIN" --keylength "$TLS_KEYLENGTH"
  fi

  if [ ! -d "$TLS_DIR" ]; then
    run mkdir -p "$TLS_DIR"
  fi

  # Avant --install-cert : celui-ci redémarre nginx, qui a besoin du dhparam.
  [ ! -d "$TLS_DIR/dhparam.pem" ] \
    || die "$TLS_DIR/dhparam.pem est un dossier (créé par Docker faute de fichier) : le supprimer puis relancer."
  if [ -s "$TLS_DIR/dhparam.pem" ]; then
    log "  = dhparam présent"
  else
    run openssl dhparam -out "$TLS_DIR/dhparam.pem" 2048
  fi

  # --install-cert exécute le reloadcmd tout de suite (donc redémarre nginx) :
  # on ne le relance que si la destination ou le reloadcmd ne sont pas déjà
  # ceux attendus. acme.sh stocke le reloadcmd en base64.
  local reload_b64
  reload_b64="$(printf '%s' "$RELOAD_CMD" | base64 | tr -d '\n')"
  if [ -f "$conf" ] \
    && grep -q "^Le_RealFullChainPath='$TLS_DIR/fullchain.pem'" "$conf" \
    && grep -q "^Le_RealKeyPath='$TLS_DIR/privkey.pem'" "$conf" \
    && grep -qF "$reload_b64" "$conf"; then
    log "  = installation du certificat et redémarrage nginx déjà configurés"
  else
    run "$ACME" --home "$ACME_HOME" --install-cert -d "$TLS_DOMAIN" "${ecc_flag[@]}" \
      --fullchain-file "$TLS_DIR/fullchain.pem" \
      --key-file "$TLS_DIR/privkey.pem" \
      --reloadcmd "$RELOAD_CMD"
  fi

  # certbot n'émet plus rien ici mais son timer tourne encore s'il est installé.
  # Le paquet reste : /etc/letsencrypt est aussi le dossier de nos certificats.
  if systemctl is-enabled certbot.timer >/dev/null 2>&1; then
    run systemctl disable --now certbot.timer
  fi
}

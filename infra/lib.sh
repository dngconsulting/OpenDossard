# Fonctions communes de provision.sh (sourcé, jamais exécuté directement).
# Toute modification du serveur passe par `run`, `install_file` ou
# `install_content` : ce sont elles qui respectent le mode simulation.

CHANGES=0

# Fichiers temporaires (certains portent des mots de passe) : supprimés à la
# sortie du script, même s'il s'arrête sur une erreur.
TMP_FILES=()
cleanup_tmp() { rm -f "${TMP_FILES[@]}"; }
trap cleanup_tmp EXIT
BACKUP_DIR="/var/backups/opendossard/$(date +%Y%m%d-%H%M%S)"

log()  { printf '%s\n' "$*"; }
step() { printf '\n── %s\n' "$*"; }
warn() { printf 'ATTENTION : %s\n' "$*" >&2; }
die()  { printf 'ERREUR : %s\n' "$*" >&2; exit 1; }

is_dry() { [ "${DRY_RUN:-0}" = "1" ]; }

# Exécute une commande qui modifie le serveur (ou l'affiche en simulation).
run() {
  CHANGES=$((CHANGES + 1))
  if is_dry; then
    log "  [simulation] $*"
  else
    log "  + $*"
    "$@"
  fi
}

# Vrai si la tâche planifiée $1 est activée pour cet environnement (cf. CRONS).
cron_enabled() {
  case " ${CRONS:-} " in *" $1 "*) return 0 ;; *) return 1 ;; esac
}

# Échoue si l'une des variables nommées est vide.
require_vars() {
  local v missing=()
  for v in "$@"; do
    [ -n "${!v:-}" ] || missing+=("$v")
  done
  [ "${#missing[@]}" -eq 0 ] || die "variable(s) manquante(s) : ${missing[*]}"
}

# Disque de données séparé (cf. env/common.env). À appeler avant toute étape :
# sans ce contrôle, un disque non monté ou une faute de frappe ferait écrire
# la base sur la partition système, sans que rien ne le signale.
check_data_mount() {
  local var path
  if [ -z "${DATA_MOUNT:-}" ]; then
    for var in DOCKER_DATA_ROOT CONTAINERD_DATA_ROOT; do
      [ -z "${!var:-}" ] || die "$var est défini sans DATA_MOUNT (infra/env/$ENVNAME.env)."
    done
    return 0
  fi

  mountpoint -q "$DATA_MOUNT" \
    || die "DATA_MOUNT=$DATA_MOUNT n'est pas un disque monté sur $(hostname) (infra/env/$ENVNAME.env)."

  for var in DOCKER_DATA_ROOT CONTAINERD_DATA_ROOT; do
    path="${!var:-}"
    [ -n "$path" ] || continue
    # Le chemin part tel quel dans un fichier JSON ou TOML : caractères simples seulement.
    case "$path" in
      *[!A-Za-z0-9._/-]*) die "$var=$path contient des caractères non gérés." ;;
    esac
    case "$path" in
      "${DATA_MOUNT%/}"/?*) ;;
      *) die "$var=$path n'est pas sous DATA_MOUNT=$DATA_MOUNT (infra/env/$ENVNAME.env)." ;;
    esac
  done

  case "$BACKUP_REPOSITORY" in
    "${DATA_MOUNT%/}"/?*) ;;
    *) warn "les dumps restent dans $BACKUP_REPOSITORY, hors du disque de données $DATA_MOUNT." ;;
  esac
}

# Installe les paquets apt absents.
ensure_packages() {
  local p missing=()
  for p in "$@"; do
    dpkg -s "$p" >/dev/null 2>&1 || missing+=("$p")
  done
  [ "${#missing[@]}" -gt 0 ] || return 0
  run env DEBIAN_FRONTEND=noninteractive apt-get update -qq
  run env DEBIAN_FRONTEND=noninteractive apt-get install -y -qq "${missing[@]}"
}

# Copie de sauvegarde d'un fichier existant, hors de /etc/cron.d (cron
# exécuterait une copie laissée à côté de l'original).
backup_file() {
  local file="$1"
  [ -e "$file" ] || return 0
  mkdir -p "$BACKUP_DIR"
  chmod 700 "$BACKUP_DIR"
  cp -a "$file" "$BACKUP_DIR/$(printf '%s' "$file" | tr '/' '_')"
}

# install_file SRC DEST MODE [OWNER] [secret]
# Ne touche à rien si le contenu est déjà identique. Avec « secret », le diff
# affiché en simulation masque les lignes sensibles.
install_file() {
  local src="$1" dest="$2" mode="$3" owner="${4:-root:root}" secret="${5:-}"

  if [ -f "$dest" ] && cmp -s "$src" "$dest"; then
    # Même contenu : reste à vérifier les droits (fichiers de mots de passe
    # devenus lisibles par tous, cron.d ignoré car inscriptible par le groupe…).
    if [ "$(stat -c '%a %U:%G' "$dest")" = "$mode $owner" ]; then
      log "  = $dest (inchangé)"
      return 0
    fi
    CHANGES=$((CHANGES + 1))
    if is_dry; then
      log "  [simulation] droits de $dest seraient remis à $mode $owner"
    else
      chown "$owner" "$dest"
      chmod "$mode" "$dest"
      log "  + droits de $dest remis à $mode $owner"
    fi
    return 0
  fi

  CHANGES=$((CHANGES + 1))
  if is_dry; then
    if [ -f "$dest" ]; then
      log "  [simulation] $dest serait modifié :"
      show_diff "$dest" "$src" "$secret"
    else
      log "  [simulation] $dest serait créé"
    fi
    return 0
  fi

  backup_file "$dest"
  mkdir -p "$(dirname "$dest")"
  install -m "$mode" -o "${owner%%:*}" -g "${owner##*:}" "$src" "$dest"
  log "  + $dest installé"
}

# install_content DEST MODE [OWNER] [secret] — contenu lu sur l'entrée standard.
# À appeler avec « < <(…) », jamais derrière un « | » : dans un pipe, la
# fonction tourne dans un sous-shell et le compteur CHANGES serait perdu.
install_content() {
  local tmp
  tmp="$(mktemp)"
  TMP_FILES+=("$tmp")
  cat > "$tmp"
  install_file "$tmp" "$@"
  rm -f "$tmp"
}

# Diff lisible entre l'existant et le futur fichier. Les lignes qui portent un
# mot de passe, une clé ou un jeton ne sont jamais affichées.
show_diff() {
  local old="$1" new="$2" secret="$3"
  if [ "$secret" = "secret" ]; then
    diff <(mask_secrets < "$old") <(mask_secrets < "$new") | sed 's/^/      /' || true
    if ! diff -q <(grep -iE 'pass|key|token' "$old") <(grep -iE 'pass|key|token' "$new") >/dev/null 2>&1; then
      log "      (au moins une ligne sensible diffère, non affichée)"
    fi
  else
    diff "$old" "$new" | sed 's/^/      /' || true
  fi
}

mask_secrets() { grep -viE 'pass|key|token' || true; }

# Supprime un fichier géré devenu inutile (sauvegardé avant).
remove_file() {
  local file="$1"
  [ -e "$file" ] || return 0
  CHANGES=$((CHANGES + 1))
  if is_dry; then
    log "  [simulation] $file serait supprimé"
    return 0
  fi
  backup_file "$file"
  rm -f "$file"
  log "  - $file supprimé"
}

# Affiche des lignes de cron sans leurs valeurs : tout « NOM=valeur » devient
# « NOM=**** », qu'il soit seul sur la ligne ou devant une commande. Ces lignes
# partent dans le log du workflow.
show_cron_lines() {
  sed -E 's/([A-Za-z_][A-Za-z0-9_]*)=[^[:space:]]+/\1=****/g; s/^/      /'
}

# Signale, sans rien modifier, les lignes de /etc/crontab et des crontabs
# personnelles (root, $APP_USER) qui correspondent à $1. Renvoie 0 s'il y en a.
report_cron_lines() {
  local regex="$1" user lines found=1
  [ -n "$regex" ] || return 1
  if lines="$(grep -E "$regex" /etc/crontab 2>/dev/null)"; then
    log "    dans /etc/crontab :"
    printf '%s\n' "$lines" | show_cron_lines
    found=0
  fi
  for user in root "$APP_USER"; do
    if lines="$(crontab -u "$user" -l 2>/dev/null | grep -E "$regex")"; then
      log "    dans la crontab de $user :"
      printf '%s\n' "$lines" | show_cron_lines
      found=0
    fi
  done
  return "$found"
}

# Retire de la crontab personnelle de l'utilisateur $1 les lignes qui
# correspondent à l'expression régulière étendue $2.
user_crontab_remove_lines() {
  local user="$1" regex="$2" current
  current="$(crontab -u "$user" -l 2>/dev/null)" || return 0
  printf '%s\n' "$current" | grep -Eq "$regex" || return 0

  CHANGES=$((CHANGES + 1))
  log "  lignes retirées de la crontab de $user :"
  printf '%s\n' "$current" | grep -E "$regex" | show_cron_lines
  if is_dry; then
    log "  [simulation] crontab de $user non modifiée"
    return 0
  fi

  mkdir -p "$BACKUP_DIR"
  chmod 700 "$BACKUP_DIR"
  printf '%s\n' "$current" > "$BACKUP_DIR/crontab_$user"
  printf '%s\n' "$current" | { grep -Ev "$regex" || true; } | crontab -u "$user" -
}

# Retire de /etc/crontab les lignes qui correspondent à l'expression régulière
# étendue $1 (anciennes tâches posées à la main, remplacées par /etc/cron.d).
crontab_remove_lines() {
  local regex="$1" file="/etc/crontab" tmp
  [ -f "$file" ] || return 0
  grep -Eq "$regex" "$file" || return 0

  CHANGES=$((CHANGES + 1))
  log "  lignes retirées de $file :"
  grep -E "$regex" "$file" | show_cron_lines
  if is_dry; then
    log "  [simulation] $file non modifié"
    return 0
  fi

  backup_file "$file"
  tmp="$(mktemp)"
  TMP_FILES+=("$tmp")
  grep -Ev "$regex" "$file" > "$tmp" || true
  # cron ignore une dernière ligne sans saut de ligne final.
  [ -z "$(tail -c1 "$tmp")" ] || printf '\n' >> "$tmp"
  install -m 644 -o root -g root "$tmp" "$file"
  rm -f "$tmp"
}

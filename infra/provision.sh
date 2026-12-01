#!/usr/bin/env bash
#
# Installe ou remet d'équerre un serveur OpenDossard (Debian/Ubuntu).
# Rejouable : relancé sur un serveur déjà conforme, il ne change rien.
#
#   provision.sh <TEST|PREPROD|PROD> [--dry-run] [--secrets FICHIER]
#
# Lancé normalement par le workflow GitHub `provision.yml`, qui copie ce
# dossier sur le serveur puis l'exécute en SSH. `--dry-run` affiche ce qui
# serait fait sans rien modifier.
#
# Étape zéro, à faire à la main avant le premier lancement :
#   - OS installé, compte de déploiement créé (APP_USER) avec sa clé SSH ;
#   - ce compte est root ou dispose de sudo sans mot de passe ;
#   - DNS pointés vers la machine ;
#   - secrets de l'environnement GitHub renseignés (cf. provision.yml).
#
# Ne fait PAS : la restauration de la base (scripts/restore_db.sh), la config
# réseau (IP failover), le premier déploiement applicatif (deploy-v2.yml).

set -euo pipefail

INFRA_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

usage() { sed -n '3,9p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; exit 2; }

ENVNAME=""
DRY_RUN=0
SECRETS_FILE=""
ORIGINAL_ARGS=("$@")
while [ $# -gt 0 ]; do
  case "$1" in
    TEST | PREPROD | PROD) ENVNAME="$1" ;;
    --dry-run) DRY_RUN=1 ;;
    --secrets) [ $# -ge 2 ] || usage; SECRETS_FILE="$2"; shift ;;
    *) usage ;;
  esac
  shift
done
[ -n "$ENVNAME" ] || usage

if [ "$(id -u)" -ne 0 ]; then
  command -v sudo >/dev/null 2>&1 || { echo "ERREUR : à lancer en root (sudo absent)." >&2; exit 1; }
  sudo -n true 2>/dev/null || { echo "ERREUR : le compte $(id -un) doit être root ou avoir sudo sans mot de passe." >&2; exit 1; }
  exec sudo -n -- bash "${BASH_SOURCE[0]}" "${ORIGINAL_ARGS[@]}"
fi

# Sous sudo, HOME peut rester celui du compte appelant : acme.sh s'installe
# et se retrouve dans $HOME/.acme.sh.
export HOME=/root
export DRY_RUN

# shellcheck source=lib.sh
. "$INFRA_DIR/lib.sh"
# shellcheck source=env/common.env
. "$INFRA_DIR/env/common.env"
# shellcheck disable=SC1090
. "$INFRA_DIR/env/$ENVNAME.env"

if [ -n "$SECRETS_FILE" ]; then
  [ -f "$SECRETS_FILE" ] || die "fichier de secrets introuvable : $SECRETS_FILE"
  # shellcheck disable=SC1090
  . "$SECRETS_FILE"
  rm -f "$SECRETS_FILE"
fi

# Garde-fou : ne jamais appliquer la config d'un environnement sur la machine
# d'un autre (cron de sauvegarde PROD sur TEST, mauvais type de clé TLS…).
if [ -n "${EXPECTED_HOSTNAME:-}" ] && [ "$(hostname)" != "$EXPECTED_HOSTNAME" ]; then
  die "ce serveur s'appelle « $(hostname) », $ENVNAME attend « $EXPECTED_HOSTNAME » (infra/env/$ENVNAME.env)."
fi

check_data_mount

log "Provision OpenDossard — environnement $ENVNAME sur $(hostname)"
is_dry && log "MODE SIMULATION : rien n'est modifié."

for step_file in "$INFRA_DIR"/steps/*.sh; do
  # shellcheck disable=SC1090
  . "$step_file"
done

step_base
step_app
step_tls
step_backup
step_cron

step "Bilan"
if [ "$CHANGES" -eq 0 ]; then
  log "Serveur déjà conforme : aucun changement."
elif is_dry; then
  log "$CHANGES changement(s) seraient appliqués."
else
  log "$CHANGES changement(s) appliqués."
  [ ! -d "$BACKUP_DIR" ] || log "Fichiers remplacés sauvegardés dans $BACKUP_DIR"
fi
if [ ! -d "$APP_DIR/.git" ] || ! docker container inspect website >/dev/null 2>&1; then
  log "Suite : restaurer la base si besoin (scripts/restore_db.sh), puis lancer deploy-v2.yml."
fi

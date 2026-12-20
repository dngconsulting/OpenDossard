#!/usr/bin/env bash
#
# Déploie l'application directement sur le serveur, sans passer par GitHub.
# Même enchaînement que le job « deploy » de deploy-v2.yml, pour une machine
# qui n'a pas d'environnement GitHub (serveur en test avant bascule).
#
#   deploy-direct.sh <TEST|PREPROD|PROD> [--check] [--branch NOM]
#                    [--restore latest|FICHIER] [--secrets FICHIER]
#
#   --check    vérifie seulement les variables, sans rien lancer ;
#   --branch   branche à déployer (défaut : master) ;
#   --restore  restaure d'abord la base depuis le FTP de sauvegarde
#              (scripts/restore_db.sh) ; demande FTP_LOGIN et FTP_PASSWORD ;
#   --secrets  fichier de lignes NOM='valeur' (infra/.env, jamais dans git),
#              lu puis effacé. Sans lui, les variables doivent déjà être
#              dans l'environnement.
#
# À lancer en root. Les images sont celles publiées sur GHCR par
# deploy-v2.yml : rien n'est construit ici.

set -euo pipefail

INFRA_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=env/common.env
. "$INFRA_DIR/env/common.env"

log() { printf '%s\n' "$*"; }
die() { printf 'ERREUR : %s\n' "$*" >&2; exit 1; }

ENVNAME=""
CHECK=0
BRANCH="master"
RESTORE=""
SECRETS_FILE=""
while [ $# -gt 0 ]; do
  case "$1" in
    TEST | PREPROD | PROD) ENVNAME="$1" ;;
    --check) CHECK=1 ;;
    --branch) [ $# -ge 2 ] || die "--branch attend un nom"; BRANCH="$2"; shift ;;
    --restore) [ $# -ge 2 ] || die "--restore attend « latest » ou un nom de fichier"; RESTORE="$2"; shift ;;
    --secrets) [ $# -ge 2 ] || die "--secrets attend un fichier"; SECRETS_FILE="$2"; shift ;;
    *) die "option inconnue : $1" ;;
  esac
  shift
done

[ -n "$ENVNAME" ] || die "environnement attendu : TEST, PREPROD ou PROD."
[ "$(id -u)" -eq 0 ] || die "à lancer en root."

# shellcheck disable=SC1090
. "$INFRA_DIR/env/$ENVNAME.env"
# Même garde-fou que provision.sh : jamais la config d'un serveur sur un autre.
if [ -n "${EXPECTED_HOSTNAME:-}" ] && [ "$(hostname)" != "$EXPECTED_HOSTNAME" ]; then
  die "ce serveur s'appelle « $(hostname) », $ENVNAME attend « $EXPECTED_HOSTNAME » (infra/env/$ENVNAME.env)."
fi
case "$POSTGRES_PORT_PUBLIC" in
  yes | no) ;;
  *) die "POSTGRES_PORT_PUBLIC=$POSTGRES_PORT_PUBLIC : valeurs admises « yes » ou « no » (infra/env/$ENVNAME.env)." ;;
esac
# Nombre de copies d'api-v2 (mode cluster de Node), réglage par serveur dans
# infra/env/<ENV>.env. Vide ou absent : valeur par défaut de
# docker-compose.prod.yml (4 copies).
export API_WORKERS="${API_WORKERS:-}"

if [ -n "$SECRETS_FILE" ]; then
  [ -f "$SECRETS_FILE" ] || die "fichier de secrets introuvable : $SECRETS_FILE"
  # set -a : docker compose ne voit que les variables exportées.
  set -a
  # shellcheck disable=SC1090
  . "$SECRETS_FILE"
  set +a
  rm -f "$SECRETS_FILE"
fi

# Sans ces variables, l'API ne démarre pas ou nginx n'a pas ses fichiers d'accès.
# HelloAsso en fait partie : l'API contrôle sa configuration au démarrage, même
# quand HelloAsso ne sert pas (mettre alors des valeurs factices, cf. infra/.env).
REQUIRED="POSTGRES_DB POSTGRES_USER POSTGRES_PASSWORD JWT_SECRET JWT_REFRESH_SECRET
FIREBASE_SERVICE_ACCOUNT_JSON NETDATA_USER NETDATA_PASSWORD CONSOLE_USER CONSOLE_PASSWORD
HELLOASSO_CLIENT_ID HELLOASSO_CLIENT_SECRET HELLOASSO_OAUTH_BASE_URL HELLOASSO_API_BASE_URL
HELLOASSO_REDIRECT_URI HELLOASSO_FRONT_RESULT_URL HELLOASSO_TOKEN_ENCRYPTION_KEY
HELLOASSO_PAYMENT_RETURN_URL_SUCCESS HELLOASSO_PAYMENT_RETURN_URL_ERROR
HELLOASSO_PAYMENT_RETURN_URL_CANCELLED"
[ -z "$RESTORE" ] || REQUIRED="$REQUIRED FTP_LOGIN FTP_PASSWORD"
# Facultatives : absentes, la fonction correspondante est simplement inactive.
OPTIONAL="JWT_ACCESS_EXPIRE JWT_REFRESH_EXPIRE WEBAPP_PUBLIC_URL MAIL_MODE BREVO_API_KEY"

missing=""
for v in $REQUIRED; do
  if [ -n "${!v:-}" ]; then log "  = $v"; else log "  ! $v MANQUANTE"; missing="$missing $v"; fi
done
for v in $OPTIONAL; do
  if [ -n "${!v:-}" ]; then log "  = $v (facultative)"; else log "  . $v absente (facultative)"; fi
done

# Garde-fous : ce script sert à une machine qui n'est PAS la PROD en titre.
# Deux serveurs qui renouvellent les mêmes tokens HelloAsso se détruisent
# mutuellement leurs liaisons ; une copie de la base ne doit écrire à personne.
[ "${HELLOASSO_TOKEN_REFRESH_ENABLED:-}" != "true" ] \
  || die "HELLOASSO_TOKEN_REFRESH_ENABLED=true : le renouvellement des tokens ne s'arme que sur la PROD en titre."
[ "${MAIL_MODE:-}" != "send" ] \
  || die "MAIL_MODE=send : ce serveur écrirait aux vrais utilisateurs. Utiliser redirect, log, ou ne rien définir."

[ -z "$missing" ] || die "variable(s) manquante(s) :$missing"
log "  Port PostgreSQL ouvert sur Internet : $POSTGRES_PORT_PUBLIC"
if [ "$CHECK" = "1" ]; then
  log "Variables complètes."
  exit 0
fi

command -v docker >/dev/null 2>&1 || die "Docker absent : lancer d'abord provision.sh."
[ -d "$APP_DIR/.git" ] || die "dépôt absent dans $APP_DIR : lancer d'abord provision.sh."
cd "$APP_DIR"
COMPOSE=(docker compose -f docker-compose.prod.yml)

# Port PostgreSQL : docker-compose.prod.yml le publie sur toutes les adresses.
# Pour le fermer, une surcharge hors du dépôt le limite à 127.0.0.1.
COMPOSE_OVERRIDE="/etc/opendossard/compose.override.yml"
if [ "$POSTGRES_PORT_PUBLIC" = "no" ]; then
  install -d -m 700 /etc/opendossard
  cat > "$COMPOSE_OVERRIDE" <<'YAML'
# Géré par infra/deploy-direct.sh (POSTGRES_PORT_PUBLIC="no") — ne pas modifier.
services:
  dossarddb:
    ports: !override
      - "127.0.0.1:5432:5432"
YAML
  chmod 600 "$COMPOSE_OVERRIDE"
  COMPOSE+=(-f "$COMPOSE_OVERRIDE")
else
  rm -f "$COMPOSE_OVERRIDE"
fi

log "── Code : branche $BRANCH"
runuser -u "$APP_USER" -- git fetch origin "$BRANCH"
runuser -u "$APP_USER" -- git checkout "$BRANCH"
runuser -u "$APP_USER" -- git pull --ff-only origin "$BRANCH"

# Avant le « up » : sans ces fichiers, Docker créerait des dossiers à leur place.
log "── Fichiers d'accès nginx"
# Lisibles par root et par le seul groupe de nginx dans son conteneur (gid 101
# de l'image officielle), pas par les autres comptes de l'hôte. Empreinte
# SHA-512 plutôt que apr1 (MD5).
NGINX_GID=101
umask 077
for name in netdata console; do
  user_var="$(printf '%s_USER' "$name" | tr '[:lower:]' '[:upper:]')"
  pass_var="$(printf '%s_PASSWORD' "$name" | tr '[:lower:]' '[:upper:]')"
  printf '%s:%s\n' "${!user_var}" "$(openssl passwd -6 -stdin <<<"${!pass_var}")" > "config/$name.htpasswd"
  chown "root:$NGINX_GID" "config/$name.htpasswd"
  chmod 640 "config/$name.htpasswd"
done
umask 022

log "── Images"
"${COMPOSE[@]}" pull dossarddb api-v2 webapp-v2 netdata website

log "── Base"
"${COMPOSE[@]}" up -d dossarddb
for _ in $(seq 1 30); do
  docker exec dossarddb pg_isready -U "$POSTGRES_USER" -d postgres >/dev/null 2>&1 && break
  sleep 2
done
docker exec dossarddb pg_isready -U "$POSTGRES_USER" -d postgres >/dev/null 2>&1 \
  || die "PostgreSQL ne répond pas dans le conteneur dossarddb."

# Contrôle sur le conteneur réel, avant d'y charger des données.
published="$(docker port dossarddb 5432/tcp 2>/dev/null | tr '\n' ' ')"
log "  port 5432 publié sur : ${published:-aucune adresse}"
if [ "$POSTGRES_PORT_PUBLIC" = "no" ]; then
  case "$published" in
    "127.0.0.1:5432 ") ;;
    *) die "le port PostgreSQL devrait être limité à 127.0.0.1, il est publié sur : $published" ;;
  esac
fi

if [ -n "$RESTORE" ]; then
  log "── Restauration : $RESTORE"
  missing_pkg=""
  command -v wget >/dev/null 2>&1 || missing_pkg="$missing_pkg wget"
  command -v bunzip2 >/dev/null 2>&1 || missing_pkg="$missing_pkg bzip2"
  if [ -n "$missing_pkg" ]; then
    # shellcheck disable=SC2086
    DEBIAN_FRONTEND=noninteractive apt-get install -y -qq $missing_pkg
  fi
  # L'API est arrêtée pendant la restauration : elle ne doit pas appliquer ses
  # migrations sur une base en cours de remplacement.
  "${COMPOSE[@]}" stop api-v2 2>/dev/null || true
  (cd /tmp && bash "$APP_DIR/scripts/restore_db.sh" "$RESTORE")
fi

log "── Application"
"${COMPOSE[@]}" up -d api-v2 webapp-v2 netdata
"${COMPOSE[@]}" up -d --force-recreate website
# Un fichier illisible par nginx ne se voit qu'à la première page protégée (500).
for name in netdata console; do
  docker exec -u nginx website test -r "/etc/nginx/$name.htpasswd" \
    || die "nginx ne peut pas lire $name.htpasswd dans son conteneur (gid attendu : $NGINX_GID)."
done

log "── Démarrage de l'API"
state=""
for _ in $(seq 1 40); do
  state="$(docker inspect -f '{{.State.Status}}/{{if .State.Health}}{{.State.Health.Status}}{{else}}sans-sonde{{end}}' api-v2 2>/dev/null || true)"
  case "$state" in running/healthy | running/sans-sonde) break ;; esac
  sleep 3
done
case "$state" in
  running/healthy | running/sans-sonde) log "  = api-v2 démarrée" ;;
  *)
    journalctl CONTAINER_NAME=api-v2 --no-pager -o cat -n 400 2>/dev/null | grep -E 'ERROR|Error:' | tail -n 5 >&2 || true
    die "api-v2 ne démarre pas (état : ${state:-inconnu}) ; lignes d'erreur ci-dessus." ;;
esac

log "── État"
"${COMPOSE[@]}" ps --format 'table {{.Name}}\t{{.Status}}'
log "Déploiement terminé sur $(hostname)."

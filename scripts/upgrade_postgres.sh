#!/usr/bin/env bash
#
# Passe la base de PostgreSQL 12 à la version de docker-compose.prod.yml.
#
# Une nouvelle version majeure ne sait pas lire les fichiers de l'ancienne : les
# données sont recopiées dans un nouveau volume, puis comparées. L'ancien volume
# n'est jamais modifié ni effacé : il sert de retour arrière.
#
# Lancé par deploy-v2.yml et infra/deploy-direct.sh avant chaque « up ». Ne fait
# rien si la base est déjà dans le nouveau volume. À la fin d'une migration, l'API
# reste arrêtée : c'est le « up » suivant qui démarre la nouvelle base et l'API.
# En cas d'échec, l'API est relancée sur l'ancienne base.
#
# Retour arrière : redéployer un commit d'avant ce changement. La base repart de
# l'ancien volume, donc SANS ce qui a été écrit depuis la migration.

set -euo pipefail
# « docker exec -i » lirait sinon l'entrée de l'appelant, donc la suite d'un script de
# déploiement transmis par ssh.
exec </dev/null

REPO="$(cd "$(dirname "$0")/.." && pwd)"
DB="${PG_CONTAINER:-dossarddb}"
API="${API_CONTAINER:-api-v2}"
VOLUME="${PG_VOLUME:-opendossard_postgres16}"   # le même que dans docker-compose.prod.yml
UNFINISHED="${VOLUME}_migration_en_cours"       # volume vide : simple marqueur
NEW="${DB}-migration"
IMAGE="$(awk '$1 == "image:" && $2 ~ /^postgres:/ { print $2; exit }' "$REPO/docker-compose.prod.yml")"

log() { printf '[postgres] %s\n' "$*"; }
die() { printf '[postgres] ERREUR : %s\n' "$*" >&2; exit 1; }
volume_exists() { docker volume inspect "$1" >/dev/null 2>&1; }

[ -n "$IMAGE" ] || die "image postgres introuvable dans docker-compose.prod.yml."

if ! docker container inspect "$DB" >/dev/null 2>&1; then
  # Aucun conteneur : serveur neuf, ou base retirée à la main.
  if volume_exists "$VOLUME" && ! volume_exists "$UNFINISHED"; then exit 0; fi
  ! volume_exists "${VOLUME%16}" \
    || die "le volume ${VOLUME%16} existe mais le conteneur $DB est absent : le recréer avec l'ancien docker-compose.prod.yml avant de migrer."
  docker volume create "$VOLUME" >/dev/null
  log "serveur neuf : volume $VOLUME créé, base vide."
  exit 0
fi

CURRENT="$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql/data"}}{{.Name}}{{end}}{{end}}' "$DB")"
[ "$CURRENT" != "$VOLUME" ] || exit 0
[ -n "$CURRENT" ] || die "volume de données de $DB introuvable."
[ "$(docker inspect -f '{{.State.Running}}' "$DB")" = "true" ] || die "$DB est arrêté : le démarrer avant de migrer."

if volume_exists "$VOLUME" && ! volume_exists "$UNFINISHED"; then
  # Ce volume a pu servir, puis être abandonné par un retour arrière : il contient
  # peut-être des données plus récentes. On ne choisit pas à la place de l'humain.
  die "$DB utilise $CURRENT, mais $VOLUME contient déjà une migration terminée. Si elle ne contient rien à garder : docker volume rm $VOLUME, puis relancer."
fi

log "migration vers $IMAGE : $CURRENT -> $VOLUME"
docker pull -q "$IMAGE" >/dev/null || docker image inspect "$IMAGE" >/dev/null 2>&1 || die "image $IMAGE introuvable."

# Identifiants du déploiement, ceux que l'API utilisera ; à défaut, ceux du conteneur
# en place, vides s'il a été recréé à la main. Passés par l'environnement : jamais en
# argument, visible dans « ps ».
for var in POSTGRES_DB POSTGRES_USER POSTGRES_PASSWORD; do
  value="${!var:-}"
  [ -n "$value" ] || value="$(docker exec "$DB" printenv "$var" || true)"
  [ -n "$value" ] || die "$var absent du déploiement et du conteneur $DB."
  export "$var=$value"
done
unset value

old_psql() { docker exec -i "$DB" psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" "$@"; }
new_psql() { docker exec -i "$NEW" psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" "$@"; }

old_psql -tAc 'SELECT 1' >/dev/null || die "connexion à l'ancienne base impossible avec ces identifiants."

API_STOPPED=0
DONE=0
finish() {
  docker rm -f "$NEW" >/dev/null 2>&1 || true
  if [ "$DONE" -ne 1 ]; then
    docker volume rm "$VOLUME" "$UNFINISHED" >/dev/null 2>&1 || true
    if [ "$API_STOPPED" -eq 1 ]; then
      docker start "$API" >/dev/null && log "API relancée sur l'ancienne base, inchangée."
    fi
  fi
}
trap finish EXIT

# Un mot de passe au format md5, celui de PostgreSQL 12 par défaut, est refusé par la
# nouvelle version. Le compte de l'application n'est pas concerné : il est recréé.
md5_roles="$(old_psql -tAc "SELECT string_agg(rolname, ', ') FROM pg_authid WHERE rolcanlogin AND rolname <> current_user AND rolpassword LIKE 'md5%'")"
[ -z "$md5_roles" ] || die "rien n'a été modifié. Compte(s) au mot de passe md5, à renouveler avant (SET password_encryption = 'scram-sha-256'; puis \\password <compte>) ou à supprimer : $md5_roles"

# Ce que la copie ne reprend pas : à signaler, pas à deviner.
others="$(old_psql -tAc "SELECT string_agg(datname, ', ') FROM pg_database WHERE NOT datistemplate AND datname NOT IN ('postgres', current_database())")"
[ -z "$others" ] || log "ATTENTION : autres bases non reprises : $others"
settings="$(old_psql -tAc "SELECT string_agg(DISTINCT name, ', ') FROM pg_file_settings WHERE sourcefile LIKE '%postgresql.auto.conf'")"
[ -z "$settings" ] || log "ATTENTION : réglages ALTER SYSTEM non repris : $settings"

docker rm -f "$NEW" >/dev/null 2>&1 || true
docker volume create "$UNFINISHED" >/dev/null
if volume_exists "$VOLUME"; then docker volume rm "$VOLUME" >/dev/null; fi
docker volume create "$VOLUME" >/dev/null
docker run -d --name "$NEW" -v "$VOLUME:/var/lib/postgresql/data" \
  -e POSTGRES_DB -e POSTGRES_USER -e POSTGRES_PASSWORD "$IMAGE" >/dev/null
ready=0
for _ in $(seq 1 60); do
  # En TCP : le serveur provisoire de l'initialisation n'écoute que sur le socket.
  if docker exec "$NEW" pg_isready -q -h 127.0.0.1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"; then ready=1; break; fi
  sleep 1
done
[ "$ready" -eq 1 ] || die "la nouvelle base ne démarre pas : $(docker logs --tail 3 "$NEW" 2>&1 | tr '\n' ' ')"

# Coupure : plus aucune écriture à partir d'ici.
if [ "$(docker inspect -f '{{.State.Running}}' "$API" 2>/dev/null || true)" = "true" ]; then
  API_STOPPED=1
  docker stop "$API" >/dev/null
  log "API arrêtée."
fi

# Autres comptes PostgreSQL (supervision, lecture seule…), avec leur mot de passe.
docker exec "$DB" pg_dumpall -U "$POSTGRES_USER" --roles-only \
  | awk -v u="$POSTGRES_USER" '!(($1 == "CREATE" || $1 == "ALTER") && $2 == "ROLE" && ($3 == u || $3 == u ";" || $3 == "\"" u "\"" || $3 == "\"" u "\";"))' \
  | new_psql -q >/dev/null || die "copie des comptes en échec."
docker exec "$DB" pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB" \
  | new_psql -q --single-transaction >/dev/null || die "copie des données en échec."

# Nombre de lignes de chaque table et position de chaque séquence, des deux côtés.
summary() {
  local query
  query="$("$1" -tAc "SELECT string_agg(format('SELECT %L AS t, count(*) AS n FROM %I.%I', schemaname || '.' || tablename, schemaname, tablename), ' UNION ALL ') FROM pg_tables WHERE schemaname NOT IN ('pg_catalog', 'information_schema')")"
  [ -n "$query" ] || return 1
  "$1" -tAc "SELECT * FROM ($query) x ORDER BY t COLLATE \"C\""
  "$1" -tAc "SELECT schemaname, sequencename, last_value FROM pg_sequences ORDER BY schemaname COLLATE \"C\", sequencename COLLATE \"C\""
}
before="$(summary old_psql)" || die "contrôle de l'ancienne base impossible, ou aucune table."
after="$(summary new_psql)" || die "contrôle de la nouvelle base impossible, ou aucune table."
if [ "$before" != "$after" ]; then
  diff <(printf '%s\n' "$before") <(printf '%s\n' "$after") >&2 || true
  die "les deux bases diffèrent (écriture pendant la copie ?)."
fi

# Sans statistiques, les premières requêtes seraient très lentes.
new_psql -qc 'ANALYZE' >/dev/null
docker stop -t 60 "$NEW" >/dev/null
docker rm "$NEW" >/dev/null
docker volume rm "$UNFINISHED" >/dev/null
DONE=1
log "données copiées et vérifiées ($(printf '%s\n' "$before" | wc -l | tr -d ' ') tables et séquences). Ancien volume gardé : $CURRENT"

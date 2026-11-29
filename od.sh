#!/bin/sh

goprod() {
    env > fic
    echo "Pulling des images"
    docker compose -f docker-compose.prod.yml pull
    echo "Lancement des conteneurs"
    docker compose -f docker-compose.prod.yml up -d --force-recreate --remove-orphans
    docker image prune --all --force &
}

start() {
    docker compose up --remove-orphans --force-recreate -d
}

stop() {
    docker compose down --remove-orphans
}

restart() {
    stop
    start
}

log() {
    docker logs -f $1
}

dropdb() {
    read -r -d '' GENQUERY << EOM
    select 'drop table if exists "' || tablename || '" cascade;'
    from pg_tables
    where schemaname = 'public';
EOM

    DROPQUERY=$(docker exec dossarddb psql -U dossarduser dossarddb -t -c "$GENQUERY")
    docker exec dossarddb psql -U dossarduser dossarddb -c "$DROPQUERY"

    read -r -d '' GENQUERY << EOM
select distinct 'DROP TYPE "' || t.typname || '";'as enum_name
from pg_type t
   join pg_enum e on t.oid = e.enumtypid
   join pg_catalog.pg_namespace n ON n.oid = t.typnamespace
EOM

    DROPQUERY=$(docker exec dossarddb psql -U dossarduser dossarddb -t -c "$GENQUERY")
    docker exec dossarddb psql -U dossarduser dossarddb -c "$DROPQUERY"
}

installdb() {
    dropdb
    cat services/api-v2/sql/init/* > services/api-v2/sql/init/all.sql
    docker cp services/api-v2/sql/init/all.sql dossarddb:/all.sql
    docker exec dossarddb psql -U dossarduser dossarddb -f '/all.sql'
    rm services/api-v2/sql/init/all.sql
}

$@


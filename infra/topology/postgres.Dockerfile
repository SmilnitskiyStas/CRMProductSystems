# One image on DATA and BACKUP ensures matching pgBackRest protocol versions.
FROM postgres:16-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends pgbackrest ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && mkdir -p /var/log/pgbackrest /var/lib/pgbackrest /var/spool/pgbackrest \
    && chown postgres:postgres /var/log/pgbackrest /var/lib/pgbackrest /var/spool/pgbackrest

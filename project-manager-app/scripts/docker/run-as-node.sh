#!/bin/sh
# Auditoría 2026-11-25 (B3): arranca el proceso como el usuario sin privilegios
# `node` en vez de root.
#
# Railway monta los volúmenes como root, así que si el contenedor arranca como
# root este script primero entrega a `node` los directorios de datos conocidos
# (volumen de Railway y raíces de almacenamiento de SEMSE) y luego baja de
# privilegios con su-exec. Si ya arrancó como un usuario normal, solo ejecuta
# el comando.
set -eu

if [ "$(id -u)" = "0" ]; then
  node_uid="$(id -u node)"
  for dir in "${RAILWAY_VOLUME_MOUNT_PATH:-}" "${SEMSE_STORAGE_ROOT:-}" "${SEMSE_MULTIPART_STORAGE_ROOT:-}"; do
    [ -n "$dir" ] || continue
    case "$dir" in /|/app|/app/*|/usr*|/etc*|/bin*|/sbin*|/lib*) continue ;; esac
    mkdir -p "$dir"
    if [ "$(stat -c %u "$dir")" != "$node_uid" ]; then
      echo "[run-as-node] entregando $dir al usuario node"
      chown -R node:node "$dir"
    fi
  done
  exec su-exec node "$@"
fi

exec "$@"

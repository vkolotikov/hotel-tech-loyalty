#!/bin/bash
# Builds PHP 8.5 on an Ubuntu cloud container whose network allows neither the ondrej PPA nor php.net (2026-12-02).
#
# The source is the official tarball that ships inside the php:8.5-cli image:
#
#   dockerd > /tmp/dockerd.log 2>&1 &            (the daemon is installed but not running)
#   docker pull mirror.gcr.io/library/php:8.5-cli
#   id=$(docker create mirror.gcr.io/library/php:8.5-cli); docker cp "$id":/usr/src/php.tar.xz . ; docker rm "$id"
#   bash scripts/build-php85.sh                  (in the directory that holds php.tar.xz; about ten minutes on 4 cores)
#
# It installs to /opt/php8.5 with the extensions CI names (gd with webp, intl, zip, pdo_pgsql, sodium, bcmath, pcntl,
# exif) and links /usr/local/bin/php8.5. Composer afterwards: scripts/prefill-composer-cache.py, then
# `php8.5 $(which composer) install`.
set -euo pipefail
S="$(pwd)"
[ -f "$S/php.tar.xz" ] || { echo "php.tar.xz is not in $(pwd): see the head of this script" >&2; exit 2; }

export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq --no-install-recommends \
  build-essential autoconf bison re2c pkg-config \
  libxml2-dev libsqlite3-dev libssl-dev libcurl4-openssl-dev libonig-dev libzip-dev \
  libpng-dev libjpeg-dev libwebp-dev libfreetype-dev libicu-dev libpq-dev libsodium-dev \
  libreadline-dev zlib1g-dev libargon2-dev libxslt1-dev >/dev/null

rm -rf src && mkdir src && tar -xf php.tar.xz -C src --strip-components=1
cd src
./configure --prefix=/opt/php8.5 \
  --with-config-file-path=/opt/php8.5/etc --with-config-file-scan-dir=/opt/php8.5/etc/conf.d \
  --disable-cgi --disable-phpdbg \
  --enable-mbstring --enable-mysqlnd --with-password-argon2 --with-sodium \
  --with-pdo-sqlite --with-sqlite3 --with-curl --with-iconv --with-openssl --with-readline --with-zlib \
  --enable-intl --enable-bcmath --enable-gd --with-jpeg --with-webp --with-freetype --with-zip \
  --with-pdo-pgsql --with-pgsql --with-pdo-mysql --enable-exif --enable-pcntl --enable-sockets \
  --enable-calendar --with-xsl --enable-opcache >"$S/configure.log" 2>&1
make -j"$(nproc)" >"$S/make.log" 2>&1
make install >"$S/install.log" 2>&1
mkdir -p /opt/php8.5/etc/conf.d
printf 'memory_limit=2G\ndate.timezone=UTC\n' > /opt/php8.5/etc/php.ini
ln -sf /opt/php8.5/bin/php /usr/local/bin/php8.5
/usr/local/bin/php8.5 -v | head -1
/usr/local/bin/php8.5 -m | tr '\n' ' '
echo
echo BUILD_DONE

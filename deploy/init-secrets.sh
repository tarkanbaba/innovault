#!/usr/bin/env bash
set -euo pipefail
if [[ ${EUID} -ne 0 ]]; then echo 'Bu ilk kurulum komutunu root ile calistir.' >&2; exit 1; fi
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
if [[ ! -f .env ]]; then echo 'Once .env.example dosyasini .env olarak kopyalayip duzenle.' >&2; exit 1; fi
# Only non-secret, trusted administrator-controlled configuration is sourced.
set -a
source ./.env
set +a
: "${SECRETS_DIR:?}" "${POSTGRES_DATA_DIR:?}" "${SECURITY_LOG_DIR:?}"
if [[ -s "$POSTGRES_DATA_DIR/PG_VERSION" ]]; then echo 'Mevcut DB bulundu; yeni sir uretimi reddedildi.' >&2; exit 1; fi
if [[ -f ./postgres-init.sh ]]; then chmod 644 ./postgres-init.sh; fi
if command -v python3 >/dev/null 2>&1 && [[ -f ./prepare-secrets.py ]]; then
  python3 ./prepare-secrets.py
  echo "Ilk yonetici parolasi: $SECRETS_DIR/recovery-password dosyasinda."
  exit 0
fi
install -d -m 0700 "$SECRETS_DIR" "$POSTGRES_DATA_DIR" "$SECURITY_LOG_DIR"
chown 10001:10001 "$SECURITY_LOG_DIR"
docker run --rm -i --pull never --network none --user 0:0 \
  -v "$SECRETS_DIR:/secrets:z" \
  --entrypoint node "${APP_IMAGE:-harbortedas.innova.com.tr/vault/innovault-app:latest}" --input-type=module <<'JS'
import { randomBytes } from 'node:crypto';
import { existsSync, writeFileSync, chmodSync, chownSync } from 'node:fs';
const names = ['master-key', 'db-admin-password', 'db-app-password', 'database-url', 'recovery-password'];
if (names.some(name => existsSync('/secrets/' + name))) throw new Error('Sir dosyasi zaten var. Uzerine yazilmadi; mevcut anahtar korunuyor.');
const appPassword = randomBytes(32).toString('hex');
const values = {
  'master-key': randomBytes(32).toString('base64url'),
  'db-admin-password': randomBytes(32).toString('hex'),
  'db-app-password': appPassword,
  'database-url': `postgresql://innovault:${appPassword}@db:5432/innovault?schema=public`,
  'recovery-password': randomBytes(24).toString('base64url'),
};
for (const name of names) {
  const path = '/secrets/' + name;
  writeFileSync(path, values[name] + '\n', { flag: 'wx', mode: 0o600 });
  chmodSync(path, 0o600);
  const uid = name.startsWith('db-') ? 999 : 10001;
  chownSync(path, uid, uid);
}
console.log('Bos kurulum icin sir dosyalari olusturuldu. Degerler ekrana yazilmadi.');
JS
echo "Ilk yonetici parolasi: $SECRETS_DIR/recovery-password dosyasinda."

#!/usr/bin/env python3
"""Create first-install secrets using only Python's standard library; never replace keys."""
import os
from pathlib import Path
import secrets


def main():
    if os.geteuid() != 0:
        raise SystemExit("Ilk kurulum root ile calistirilmali.")
    root = Path(os.environ["SECRETS_DIR"])
    database = Path(os.environ["POSTGRES_DATA_DIR"])
    logs = Path(os.environ["SECURITY_LOG_DIR"])
    for directory in (root, database, logs):
        if not directory.is_absolute() or directory == Path("/") or directory.is_symlink():
            raise SystemExit("Kurulum dizinleri normal, mutlak dizinler olmali.")
    names = ("master-key", "db-admin-password", "db-app-password", "database-url", "recovery-password")
    if (database / "PG_VERSION").exists() or any((root / name).exists() or (root / name).is_symlink() for name in names):
        raise SystemExit("Mevcut veri/sir bulundu; yeni anahtar uretilmedi ve dosyalar degistirilmedi.")
    for directory in (root, database, logs):
        directory.mkdir(mode=0o700, parents=True, exist_ok=True)
        directory.chmod(0o700)
    os.chown(logs, 10001, 10001)
    app_password = secrets.token_hex(32)
    values = {
        "master-key": secrets.token_urlsafe(32),
        "db-admin-password": secrets.token_hex(32),
        "db-app-password": app_password,
        "database-url": "postgresql://innovault:" + app_password + "@db:5432/innovault?schema=public",
        "recovery-password": secrets.token_urlsafe(24),
    }
    for name in names:
        path = root / name
        descriptor = os.open(str(path), os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(descriptor, "w", encoding="utf-8") as output:
            output.write(values[name] + "\n")
            os.fchmod(output.fileno(), 0o600)
            uid = 999 if name.startswith("db-") else 10001
            os.fchown(output.fileno(), uid, uid)
    print("Bos kurulum sir dosyalari olusturuldu. Degerler ekrana yazilmadi.")


if __name__ == "__main__":
    main()

#!/usr/bin/env bash
set -euo pipefail
# Optional: use ONLY on Docker's iptables backend, not its native nftables backend.
# Targets only this published IPv4 address/port; no global flush or ACCEPT policy.
if [[ ${EUID} -ne 0 || $# -ne 3 ]]; then
    echo 'Kullanim (root): bash restrict-web-iptables.sh SUNUCU_IP NGINX_IP 8085' >&2
    exit 1
fi
host_ip=$1
nginx_ip=$2
port=$3
[[ "$host_ip" =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ && "$nginx_ip" =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ && "$port" =~ ^[0-9]{1,5}$ ]] || exit 1
(( port >= 1 && port <= 65535 )) || exit 1
iptables -w -S DOCKER-USER >/dev/null
rule=(-p tcp -m conntrack --ctorigdst "$host_ip" --ctorigdstport "$port" ! -s "$nginx_ip" -m comment --comment innovault-web-source -j DROP)
if ! iptables -w -C DOCKER-USER "${rule[@]}" 2>/dev/null; then
    iptables -w -I DOCKER-USER 1 "${rule[@]}"
fi
echo 'Yalniz belirtilen IP/port icin Nginx disindaki kaynaklara DROP kurali eklendi.'
echo 'Bu kural gecicidir. Kalicilik ve Docker/firewall yeniden baslatma sonrasi kontrol kurum politikasina gore yapilmalidir.'

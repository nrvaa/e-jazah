#!/usr/bin/env bash
# Membuktikan NetworkPolicy ditegakkan: pod berlabel frontend boleh ke backend, tapi tidak boleh ke chain.
set -euo pipefail
NS=vault-ijazah
run_as() { # $1=label app, $2=url
  kubectl -n $NS run "np-$RANDOM" --rm -i --restart=Never --quiet --labels="app.kubernetes.io/name=$1" \
    --image=curlimages/curl:8.13.0 --overrides='{"spec":{"securityContext":{"runAsNonRoot":true,"runAsUser":100,"seccompProfile":{"type":"RuntimeDefault"}},"containers":[{"name":"c","image":"curlimages/curl:8.13.0","args":["-s","-o","/dev/null","-w","%{http_code}","--max-time","5","'"$2"'"],"securityContext":{"allowPrivilegeEscalation":false,"capabilities":{"drop":["ALL"]}}}]}}' 2>/dev/null || true
}
a=$(run_as frontend http://backend:4000/healthz)
b=$(run_as frontend http://chain:8545)
c=$(run_as attacker http://backend:4000/healthz)
echo "frontend -> backend : $a (harus 200)"
echo "frontend -> chain   : ${b:-timeout} (harus diblokir)"
echo "pod lain -> backend : ${c:-timeout} (harus diblokir)"
[[ "$a" == 200* ]] && [[ "$b" != 200* && "$b" != 4* ]] && [[ "$c" != 200* ]] && echo "NetworkPolicy OK" || { echo "NetworkPolicy GAGAL"; exit 1; }

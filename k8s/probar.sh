#!/usr/bin/env bash
# Pruebas de AgroMarket desplegado en Kubernetes (usa port-forward al Service del gateway)
set -uo pipefail
N=agromarket; GW=https://localhost:8443; C="curl -sk --max-time 20"
pass=0; failn=0
ok()   { echo "  ✔ $1"; pass=$((pass+1)); }
fail() { echo "  ✖ $1"; failn=$((failn+1)); }
json() { python3 -c "import sys,json; d=json.load(sys.stdin); print($1)"; }

kubectl -n $N port-forward svc/gateway 8443:8443 >/tmp/pf.log 2>&1 &
PF=$!; trap 'kill $PF 2>/dev/null' EXIT
for i in $(seq 1 30); do $C -o /dev/null "$GW/api/health" && break; sleep 2; done

echo "▶ Kubernetes"
READY=$(kubectl -n $N get deploy -o jsonpath='{range .items[*]}{.status.readyReplicas}/{.spec.replicas}{"\n"}{end}' | awk -F/ '$1==$2' | wc -l)
TOTAL=$(kubectl -n $N get deploy --no-headers | wc -l)
[ "$READY" = "$TOTAL" ] && ok "$READY de $TOTAL Deployments listos" || fail "Deployments listos: $READY de $TOTAL"
[ "$(kubectl -n $N get job certs -o jsonpath='{.status.succeeded}')" = "1" ] && ok "Job de certificados completado" || fail "Job de certificados"
[ "$(kubectl -n $N get deploy catalog-service -o jsonpath='{.status.readyReplicas}')" = "2" ] && ok "catalog-service con 2 réplicas balanceadas" || fail "réplicas de catalog-service"

echo "▶ Gateway, TLS y WAF"
$C "$GW/api/health" | grep -q TLSv1.3 && ok "gateway responde por HTTPS con TLS 1.3" || fail "gateway HTTPS"
[ "$($C -o /dev/null -w '%{http_code}' "$GW/api/catalog/products?q=1'%20OR%20'1'='1")" = "403" ] && ok "WAF bloquea inyección SQL → 403" || fail "WAF 403"
[ "$($C -o /dev/null -w '%{http_code}' "$GW/api/orders")" = "401" ] && ok "sin token → 401" || fail "401 sin token"

echo "▶ Keycloak, pedido y eventos"
for i in $(seq 1 30); do
  TOKEN=$($C -X POST "$GW/auth/realms/agromarket/protocol/openid-connect/token" -d grant_type=password \
    -d client_id=agromarket-mobile -d username=demo -d password=demo1234 | json 'd.get("access_token","")' 2>/dev/null)
  [ -n "$TOKEN" ] && break; sleep 3
done
[ -n "$TOKEN" ] && ok "Keycloak emite token JWT" || fail "token de Keycloak"
ID=$($C -X POST "$GW/api/orders" -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"items":[{"product_id":1,"quantity":2}]}' | json 'd["id"]' 2>/dev/null)
[ -n "$ID" ] && ok "pedido #$ID creado" || fail "crear pedido"
ST=""
for i in $(seq 1 20); do
  ST=$($C -H "Authorization: Bearer $TOKEN" "$GW/api/orders" | json "[o['status'] for o in d if o['id']==$ID][0]" 2>/dev/null)
  [ "$ST" = "CONFIRMADO" ] && break; sleep 1
done
[ "$ST" = "CONFIRMADO" ] && ok "pedido CONFIRMADO por los consumidores (NATS)" || fail "pedido en estado $ST"
$C -f "$GW/grafana/api/health" | grep -q database && ok "Grafana disponible" || fail "Grafana"

echo; kubectl -n $N get pods
echo; echo "Resultado: $pass pruebas OK, $failn fallidas"
[ "$failn" = "0" ]

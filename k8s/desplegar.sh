#!/usr/bin/env bash
# Despliega AgroMarket en Kubernetes (Docker Desktop, minikube o kind).
# Uso:  ./k8s/desplegar.sh          ·   con kind:  KIND=1 ./k8s/desplegar.sh
set -euo pipefail
cd "$(dirname "$0")/.."
N=agromarket
cm() { kubectl -n $N create configmap "$1" "${@:2}" --dry-run=client -o yaml | kubectl apply -f -; }

echo "[1/4] Construyendo las imágenes..."
docker compose build
if [ "${KIND:-}" = "1" ]; then
  for i in $(docker compose config --images | grep '^agromarket/'); do kind load docker-image "$i" --name "${KIND_CLUSTER:-agromarket}"; done
fi

echo "[2/4] Namespace y ConfigMaps..."
kubectl apply -f k8s/00-namespace.yaml
cm gateway-config --from-file=nginx.conf.template=gateway/nginx.conf.template
cm keycloak-realm --from-file=keycloak/realm-agromarket.json
cm db-init --from-file=db/00-ssl.sh --from-file=db/init.sql
cm certs-script --from-file=scripts/gen-certs.sh
cm prometheus-config --from-file=monitoring/prometheus.yml
cm grafana-datasources --from-file=monitoring/grafana/provisioning/datasources/prometheus.yml
cm grafana-dashboards --from-file=monitoring/grafana/provisioning/dashboards/provider.yml \
                      --from-file=monitoring/grafana/provisioning/dashboards/agromarket.json

echo "[3/4] Deployments, Services, volúmenes y Job de certificados..."
kubectl apply -f k8s/agromarket.yaml

echo "[4/4] Esperando a que todo esté listo..."
kubectl -n $N wait --for=condition=complete job/certs --timeout=300s
kubectl -n $N rollout status deploy/postgres --timeout=300s
kubectl -n $N rollout status deploy/keycloak --timeout=600s
for d in $(kubectl -n $N get deploy -o name); do kubectl -n $N rollout status "$d" --timeout=300s; done
kubectl -n $N get pods -o wide
echo "Listo: https://localhost:8443"

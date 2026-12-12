# Despliega AgroMarket en Kubernetes (Docker Desktop → Settings → Kubernetes → Enable Kubernetes)
# Uso, desde la carpeta agromarket-main:   .\k8s\desplegar.ps1
Set-Location (Split-Path -Parent $PSScriptRoot)

Write-Host "`n[1/4] Construyendo las imágenes de AgroMarket (la primera vez tarda unos minutos)..." -ForegroundColor Green
docker compose build

Write-Host "`n[2/4] Creando el namespace y la configuración (ConfigMaps)..." -ForegroundColor Green
kubectl apply -f k8s/00-namespace.yaml
kubectl -n agromarket create configmap gateway-config --from-file=nginx.conf.template=gateway/nginx.conf.template --dry-run=client -o yaml | kubectl apply -f -
kubectl -n agromarket create configmap keycloak-realm --from-file=keycloak/realm-agromarket.json --dry-run=client -o yaml | kubectl apply -f -
kubectl -n agromarket create configmap db-init --from-file=db/00-ssl.sh --from-file=db/init.sql --dry-run=client -o yaml | kubectl apply -f -
kubectl -n agromarket create configmap certs-script --from-file=scripts/gen-certs.sh --dry-run=client -o yaml | kubectl apply -f -
kubectl -n agromarket create configmap prometheus-config --from-file=monitoring/prometheus.yml --dry-run=client -o yaml | kubectl apply -f -
kubectl -n agromarket create configmap grafana-datasources --from-file=monitoring/grafana/provisioning/datasources/prometheus.yml --dry-run=client -o yaml | kubectl apply -f -
kubectl -n agromarket create configmap grafana-dashboards --from-file=monitoring/grafana/provisioning/dashboards/provider.yml --from-file=monitoring/grafana/provisioning/dashboards/agromarket.json --dry-run=client -o yaml | kubectl apply -f -

Write-Host "`n[3/4] Creando Deployments, Services, volúmenes y el Job de certificados..." -ForegroundColor Green
kubectl apply -f k8s/agromarket.yaml

Write-Host "`n[4/4] Esperando a que todo esté listo (Keycloak tarda 1-2 minutos)..." -ForegroundColor Green
kubectl -n agromarket wait --for=condition=complete job/certs --timeout=300s
kubectl -n agromarket rollout status deploy/postgres --timeout=300s
kubectl -n agromarket rollout status deploy/keycloak --timeout=600s
kubectl -n agromarket rollout status deploy/gateway --timeout=300s
kubectl -n agromarket get pods

Write-Host "`nListo: https://localhost:8443   ·   Grafana: https://localhost:8443/grafana/" -ForegroundColor Green
Write-Host "Túnel para el celular:  kubectl -n agromarket logs deploy/tunnel | Select-String trycloudflare`n"

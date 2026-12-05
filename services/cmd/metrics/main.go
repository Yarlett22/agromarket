// Metrics Exporter: expone métricas de AgroMarket en formato Prometheus (/metrics).
//
//   - Recibe por syslog (UDP) el log JSON de cada petición del API Gateway (NGINX + WAF)
//     y cuenta peticiones por ruta y código: 401 (sin token), 403 (bloqueado por el WAF),
//     429 (rate limiting) y logins exitosos en Keycloak.
//   - Consulta al Analytics Service las métricas de negocio que este calcula a partir
//     de los eventos de NATS (pedidos, pagos, ventas, productos más vendidos).
//
// Prometheus lo consulta cada 5 s y Grafana lo grafica.
package main

import (
	"encoding/json"
	"fmt"
	"log"
	"net"
	"net/http"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"

	"agromarket/internal/common"
)

type key struct{ route, method, status string }

var (
	mu        sync.Mutex
	requests  = map[key]float64{}
	latency   = map[string]float64{} // suma de segundos por ruta
	logins    float64
	business  = map[string]float64{}
	products  = map[string]float64{}
	analytics = common.Env("ANALYTICS_URL", "http://analytics-service:8005/analytics")
	idRe      = regexp.MustCompile(`/\d+`)
)

// route agrupa la URI en una ruta legible: /api/orders/12 → /api/orders/:id
func route(uri string) string {
	p := strings.SplitN(uri, "?", 2)[0]
	switch {
	case strings.HasPrefix(p, "/auth/"):
		return "/auth (Keycloak)"
	case strings.HasPrefix(p, "/api/"):
		parts := strings.Split(idRe.ReplaceAllString(p, "/:id"), "/")
		if len(parts) > 3 {
			parts = parts[:4]
		}
		return strings.Join(parts, "/")
	case strings.HasPrefix(p, "/grafana"):
		return "/grafana"
	default:
		return "/ (web)"
	}
}

func listenSyslog(addr string) {
	pc, err := net.ListenPacket("udp", addr)
	if err != nil {
		log.Fatalf("syslog: %v", err)
	}
	log.Printf("✔ escuchando logs del gateway (syslog UDP %s)", addr)
	buf := make([]byte, 65535)
	for {
		n, _, err := pc.ReadFrom(buf)
		if err != nil {
			continue
		}
		msg := string(buf[:n])
		i := strings.Index(msg, "{")
		if i < 0 {
			continue
		}
		var e struct {
			Method  string  `json:"method"`
			URI     string  `json:"uri"`
			Status  int     `json:"status"`
			ReqTime float64 `json:"req_time"`
		}
		if json.Unmarshal([]byte(msg[i:]), &e) != nil {
			continue
		}
		r := route(e.URI)
		mu.Lock()
		requests[key{r, e.Method, fmt.Sprint(e.Status)}]++
		latency[r] += e.ReqTime
		if e.Method == "POST" && e.Status == 200 && strings.Contains(e.URI, "/protocol/openid-connect/token") {
			logins++
		}
		mu.Unlock()
	}
}

func pollAnalytics() {
	for {
		if res, err := http.Get(analytics); err == nil {
			var a struct {
				OrdersCreated     float64 `json:"orders_created"`
				PaymentsCompleted float64 `json:"payments_completed"`
				PaymentsFailed    float64 `json:"payments_failed"`
				StockUpdates      float64 `json:"stock_updates"`
				EventsTotal       float64 `json:"events_total"`
				Revenue           float64 `json:"revenue"`
				Top               []struct {
					Name  string  `json:"name"`
					Units float64 `json:"units"`
				} `json:"top_products"`
			}
			if json.NewDecoder(res.Body).Decode(&a) == nil {
				mu.Lock()
				business["orders_created_total"] = a.OrdersCreated
				business["payments_completed_total"] = a.PaymentsCompleted
				business["payments_failed_total"] = a.PaymentsFailed
				business["stock_updates_total"] = a.StockUpdates
				business["events_total"] = a.EventsTotal
				business["revenue_soles"] = a.Revenue
				for _, p := range a.Top {
					products[p.Name] = p.Units
				}
				mu.Unlock()
			}
			res.Body.Close()
		}
		time.Sleep(5 * time.Second)
	}
}

func metrics(w http.ResponseWriter, _ *http.Request) {
	mu.Lock()
	defer mu.Unlock()
	w.Header().Set("Content-Type", "text/plain; version=0.0.4")
	var b strings.Builder
	b.WriteString("# HELP agromarket_gateway_requests_total Peticiones atendidas por el API Gateway.\n# TYPE agromarket_gateway_requests_total counter\n")
	keys := make([]key, 0, len(requests))
	for k := range requests {
		keys = append(keys, k)
	}
	sort.Slice(keys, func(i, j int) bool { return fmt.Sprint(keys[i]) < fmt.Sprint(keys[j]) })
	var waf, unauth, limited float64
	for _, k := range keys {
		v := requests[k]
		fmt.Fprintf(&b, "agromarket_gateway_requests_total{route=%q,method=%q,status=%q} %g\n", k.route, k.method, k.status, v)
		switch k.status {
		case "403":
			waf += v
		case "401":
			unauth += v
		case "429":
			limited += v
		}
	}
	b.WriteString("# HELP agromarket_gateway_latency_seconds_sum Tiempo total de respuesta por ruta.\n# TYPE agromarket_gateway_latency_seconds_sum counter\n")
	for r, v := range latency {
		fmt.Fprintf(&b, "agromarket_gateway_latency_seconds_sum{route=%q} %g\n", r, v)
	}
	fmt.Fprintf(&b, "# HELP agromarket_waf_blocked_total Peticiones bloqueadas por el WAF (ModSecurity + OWASP CRS).\n# TYPE agromarket_waf_blocked_total counter\nagromarket_waf_blocked_total %g\n", waf)
	fmt.Fprintf(&b, "# HELP agromarket_unauthorized_total Peticiones rechazadas por token ausente o inválido.\n# TYPE agromarket_unauthorized_total counter\nagromarket_unauthorized_total %g\n", unauth)
	fmt.Fprintf(&b, "# HELP agromarket_rate_limited_total Peticiones frenadas por rate limiting.\n# TYPE agromarket_rate_limited_total counter\nagromarket_rate_limited_total %g\n", limited)
	fmt.Fprintf(&b, "# HELP agromarket_logins_total Inicios de sesión exitosos en Keycloak.\n# TYPE agromarket_logins_total counter\nagromarket_logins_total %g\n", logins)
	names := make([]string, 0, len(business))
	for k := range business {
		names = append(names, k)
	}
	sort.Strings(names)
	for _, k := range names {
		t := "counter"
		if k == "revenue_soles" {
			t = "gauge"
		}
		fmt.Fprintf(&b, "# TYPE agromarket_%s %s\nagromarket_%s %g\n", k, t, k, business[k])
	}
	b.WriteString("# HELP agromarket_product_units Unidades vendidas por producto.\n# TYPE agromarket_product_units gauge\n")
	for p, v := range products {
		fmt.Fprintf(&b, "agromarket_product_units{product=%q} %g\n", p, v)
	}
	w.Write([]byte(b.String()))
}

func main() {
	go listenSyslog(":" + common.Env("SYSLOG_PORT", "5514"))
	go pollAnalytics()
	mux := http.NewServeMux()
	mux.HandleFunc("GET /metrics", metrics)
	common.Serve("metrics-exporter", common.Env("PORT", "9100"), mux)
}

# AgroMarket Móvil (React Native + Expo)

Frontend nativo para **Android y iPhone** con un solo código. Usa el mismo API Gateway que la web:

```
App móvil ──HTTPS (túnel Cloudflare)──► WAF (ModSecurity + OWASP CRS) ──► Gateway (JWT RS256 de Keycloak) ──► microservicios ──► NATS ──► consumidores
```

- **Login:** Keycloak (OpenID Connect), cliente `agromarket-mobile`, token JWT RS256 con renovación automática.
- **Pantallas:** conexión al servidor · ingreso · catálogo con carrito · pedidos en tiempo real (eventos) y notificaciones · cuenta (detalles de seguridad del token).

## 1. Levantar el backend (laptop)

```
docker compose up -d --build
docker compose logs tunnel
```

En el log aparece una dirección `https://xxxx.trycloudflare.com`: es el túnel HTTPS con certificado válido que usa el celular (funciona con WiFi o datos móviles).

## 2. Opción A — APK (Android, queda instalada)

Descarga `AgroMarket.apk` de la sección **Releases** del repositorio, instálala (permite "instalar apps desconocidas") y escribe la dirección del túnel en la primera pantalla. Usuario `demo` / `demo1234`.

## 3. Opción B — Expo Go (Android o iPhone, modo desarrollo)

Requiere Node.js en la laptop y el celular en el mismo WiFi:

```
cd mobile
npm install
npx expo start
```

Escanea el QR con **Expo Go** (Play Store / App Store).

## Cómo se compila el APK

El workflow `.github/workflows/mobile.yml` ejecuta `expo prebuild` + Gradle en GitHub Actions y publica `AgroMarket.apk`.

"""Capturas REALES de la app móvil (React Native) en el CI.

La app se exporta para web con `expo export --platform web` (React Native Web, mismo código
que el APK) y se abre con un viewport de Google Pixel. Habla con el API Gateway real
(https://localhost:8443): TLS + WAF + Keycloak + microservicios.
"""
import os
import time
from playwright.sync_api import sync_playwright

APP = "http://localhost:19006"
PIXEL = {"width": 412, "height": 915}

with sync_playwright() as p:
    # --disable-web-security: el navegador de escritorio aplica CORS; una app nativa no.
    b = p.chromium.launch(args=["--disable-web-security"], executable_path=os.environ.get("CHROME") or None)
    ctx = b.new_context(viewport=PIXEL, device_scale_factor=2, is_mobile=True, has_touch=True, ignore_https_errors=True)
    m = ctx.new_page()
    m.on("console", lambda msg: print("console:", msg.text) if msg.type == "error" else None)

    m.goto(APP)
    m.wait_for_selector("text=Conectar", timeout=60000)
    m.locator("input").first.fill("localhost:8443")
    m.screenshot(path="shots/m1-servidor.png")
    m.get_by_text("Conectar", exact=True).click()
    m.wait_for_selector("text=Conectado", timeout=30000)
    m.screenshot(path="shots/m1-servidor-ok.png")

    m.wait_for_selector("text=Contraseña", timeout=30000)
    m.locator("input").nth(1).fill("demo1234")
    m.screenshot(path="shots/m2-login.png")
    m.get_by_text("Ingresar", exact=True).last.click()

    m.wait_for_selector("text=Catálogo de exportación", timeout=30000)
    m.wait_for_selector("text=Palta Hass", timeout=30000)
    time.sleep(1)
    m.screenshot(path="shots/m3-catalogo.png")
    plus = m.get_by_text("+", exact=True)
    plus.nth(0).click(); plus.nth(0).click(); plus.nth(1).click()
    m.wait_for_selector("text=Confirmar pedido")
    m.screenshot(path="shots/m4-carrito.png")
    m.get_by_text("Confirmar pedido", exact=True).click()

    m.wait_for_selector("text=Mis pedidos", timeout=30000)
    m.wait_for_selector("text=Confirmado", timeout=40000)
    time.sleep(1)
    m.screenshot(path="shots/m5-pedidos.png")

    m.get_by_text("Cuenta", exact=True).click()
    m.wait_for_selector("text=RS256", timeout=30000)
    time.sleep(1.5)
    m.screenshot(path="shots/m6-cuenta.png")
    b.close()
print("capturas móviles ok")

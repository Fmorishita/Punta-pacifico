# Punta Pacífico · Landing de ventas (Fran Morishita)

Landing page de una sola página para **Punta Pacífico · Oceanview Living Ensenada**, con Fran Morishita como asesor de ventas.

- Producción: https://puntapacifico.vercel.app
  - **/es** → español (MXN) y **/en** → inglés (USD a 18 MXN). Estos dos enlaces siempre abren ese idioma; mándalos directo a cada cliente.
  - **/** (sin nada) detecta el idioma del visitante y lo manda a /es o /en.
- Sitio estático (HTML + CSS + JS sin dependencias) más una función serverless en `api/` para Zoom.

## Conversión
- **WhatsApp**: `+52 646 256 3006` con el mensaje *"Hola Fran, vi la web de Punta Pacífico y me interesa comprar una casa"* (botón flotante, barra móvil y CTAs por sección).
- **Formularios** → `POST /api/lead` (`api/lead.js`): manda el lead por correo con [Resend](https://resend.com), con el CTA de origen, la campaña y los parámetros UTM/fbclid/gclid.
  - Variables en Vercel: `RESEND_API_KEY`, `LEAD_TO_EMAIL` (y opcional `LEAD_FROM`). Sin dominio verificado en Resend solo puede enviar al correo de la cuenta de Resend.
  - **Si no está configurado o falla**, el cliente pasa a WhatsApp con todos sus datos ya escritos (nunca ve un error).
  - **"Agenda tu cita" en 2 pasos** (visita, cotizar, apartar, contacto):
    1. Nombre, WhatsApp (+52/+1) y correo. Al continuar, Fran recibe un aviso *"Nuevo contacto (paso 1 de 2)"* para no perder a quien no termine.
    2. 2 o 3 recámaras, propósito (hasta 2), cómo adquiere, plazo y canal. Si elige **visita en físico** o **videollamada**, escoge día (próximos 7 días) y hora (10–13 h y 16–18 h, hora de Ensenada).
    - Videollamada: se crea la reunión de Zoom automáticamente (ver abajo), el cliente ve el enlace y puede agregarla a Google Calendar / Apple / Outlook. Fran recibe el correo *"Videollamada por Zoom · día hora · nombre"* con el enlace.
    - Si Zoom no está configurado o falla, el cliente ve "te envío el enlace por WhatsApp" y el correo a Fran dice *"(crear Zoom)"*.
  - **Material bloqueado** (brochure y análisis de rentabilidad): nombre, WhatsApp, correo y **cómo lo quiere recibir: email o WhatsApp** (en /en sale marcado email; en /es, WhatsApp).
    - **WhatsApp**: llega el correo a Fran y se abre WhatsApp con "Hola, llené el formulario de la web de Punta Pacífico, me interesa obtener el …".
    - **Email**: el correo a Fran llega con el asunto **"ENVIAR POR EMAIL: …"** y el campo `Entrega` con el correo del cliente; Fran le responde con el PDF. El cliente ve la confirmación con su correo y un botón opcional a WhatsApp.
  - **Pop-up de salida**: promoción de equipamiento incluido con fotos de la cocina, el clima desde el celular y la cocina lista para estrenar.
- Eventos `whatsapp_click`, `form_open`, `form_step`, `lead_paso1` y `lead_submit` van a `dataLayer` y a `fbq` si existen (listo para GTM / Meta Pixel).

## Zoom automático (videollamadas)
1. En https://marketplace.zoom.us → *Develop* → *Build App* → **Server-to-Server OAuth**.
2. Permiso (scope) para crear reuniones: `meeting:write:meeting:admin` (o `meeting:write:admin`). Activa la app.
3. En Vercel → proyecto `puntapacifico` → *Settings* → *Environment Variables* (Production) agrega:
   - `ZOOM_ACCOUNT_ID`, `ZOOM_CLIENT_ID`, `ZOOM_CLIENT_SECRET` (de la app de Zoom)
   - `ZOOM_USER_ID`: el correo de la cuenta de Zoom de Fran (anfitrión de las reuniones)
4. Vuelve a publicar (*Redeploy*). Las llaves nunca se escriben en el código ni se mandan al navegador.

La función `api/zoom-meeting.js` valida los datos (día dentro de los próximos 14, horario permitido), limita solicitudes por IP, solo acepta llamadas desde el sitio y nunca devuelve el enlace de anfitrión.

## Cotizador (/cotizador/pp)
Réplica del "Cotizador Punta Pacífico · Clúster 1" en `https://puntapacifico.vercel.app/cotizador/pp` (no se indexa en Google).
3 pasos: **01 Lote** (plano Color/B/N/Render con pines, filtros 2/3 rec) → **02 Esquema** (5 esquemas + ajustes) → **03 Cotización** (estructura de pago, calendario, plusvalía y PDF de 2 hojas generado en el navegador).

- **Esquemas de pago, textos, tasas de plusvalía, superficies y requisitos**: `cotizador/data/config.json`. Se edita el JSON y se publica; no hay que tocar código.
  - Cada esquema: `descuento` (%), `apartado` ($ o `null`), `apartadoTodo` (el 1er enganche completo se paga al apartar), `m1`/`m2` (meses de cada complemento), `pct` (primero/segundo/escritura, deben sumar 100), `engLibre` (permite enganche personalizado).
  - **Esquema personalizado** (`"tipo": "flexible"`): el asesor define apartado, % del 1er enganche, meses para completarlo, mensualidad fija, número de mensualidades (vacío = hasta el mes anterior a la entrega del lote) y saldo contra entrega o a escritura. El PDF lleva la leyenda "Esquema personalizado sujeto a autorización comercial".
- **Lista de precios**: `api/_data/inventario.json` (no se publica como archivo; solo la entrega la API con sesión). Las casas vendidas van con `"vendida": true` y `"precio": null`.
- **Fórmulas**: `cotizador/calc.js`. Pruebas con los casos del original: `node tests/cotizador.test.js`.
- **Acceso**: todo el cotizador pide correo y contraseña. Lo valida `api/cotizador-acceso.js`; la sesión dura 12 h y es por pestaña (al cerrar la pestaña se vuelve a pedir). En Vercel → *Settings* → *Environment Variables*:
  - `GERENTE_EMAIL` (uno o varios separados por coma) y `GERENTE_PASSWORD`
  - `COTIZADOR_SECRET`: texto largo al azar (firma la sesión de 12 h)
  - `COTIZADOR_VENDIDAS`: precios de las vendidas, p. ej. `{"9":1234567,"10":2345678.5}`. Al vender una casa: márcala `vendida` en el inventario y agrega su precio aquí.
- Planos, fuentes y librerías del PDF (html2canvas 1.4.1, jsPDF 2.5.1, licencia MIT) están en `assets/cotizador/`. Si cambias una imagen, cámbiale el nombre: `/assets` se guarda en caché 30 días.

## Base de datos (Supabase)
`/api/lead` guarda cada lead en la tabla `public.pp_leads` (proyecto Supabase de Legacy Capital) además de mandar el correo. RLS: el público solo puede insertar; los leads se ven en el panel de Supabase → Table Editor. Variables en Vercel: `SUPABASE_URL` y `SUPABASE_ANON_KEY` (llave pública). Si el correo o la base fallan, el otro canal sigue funcionando.

## Estructura
```
index.html        contenido en español (raíz "/", detecta idioma)
es.html           copia exacta de index.html que se sirve en /es (si cambias uno, cambia el otro)
en.html           versión en inglés (USD)
styles.css        diseño (desktop + móvil)
main.js           animaciones, gráficas, modal, formularios en 2 pasos y citas
api/zoom-meeting.js  función serverless que crea la videollamada de Zoom
api/cotizador-acceso.js  valida el acceso al cotizador y entrega el inventario
cotizador/        cotizador: index.html, app.js, calc.js, cotizador.css y data/*.json
tests/            pruebas del cotizador (node tests/cotizador.test.js)
privacidad.html / privacy.html  aviso de privacidad
assets/           imágenes, videos y marca
vercel.json       cache y encabezados de seguridad (CSP, HSTS, etc.)
```

## Videos (v4)
Los clips nuevos están en `assets/video/v4/` (720×1280, H.264 sin audio, con portada `.jpg`): `hero-reel` (vistas al mar), la historia **Así compras con Fran** (`p1-contacto`, `p2-puerta`, `p3-firma`, `p4-llaves`), **Un día en Punta Pacífico** (`d1-despertar` … `d5-atardecer`), `acceso`, `celular`, `cerradura` y `fran-sala`. Las historias usan el mismo componente `[data-day]` de `main.js`: para agregar otra, copia una sección `.day` con sus videos y pasos.

## Editar
- Precios y tablas de pago: `index.html` / `en.html`, secciones `#residencias` y `#pagos`.
- Datos de plusvalía (del video Doctor V13): objeto `S` en la sección "Plusvalía" de `main.js` y KPIs en `#plusvalia`.
- Teléfono, mensaje, correo de destino y ubicación: objeto `CONFIG` al inicio de `main.js`.
- Días y horarios de citas: constantes `SLOTS` y `SLOT_DAYS` en `main.js` (y `SLOTS` en `api/zoom-meeting.js`).

Imágenes ilustrativas. Precios, disponibilidad y proyecciones sujetos a cambio sin previo aviso.

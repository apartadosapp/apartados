---
title: Entorno beta
description: Aislamiento, piezas, variables y puesta en marcha del entorno beta.
---

# Entorno beta

> Beta es el entorno de pruebas previo a producción. Debe permanecer
> aislado de prod en base de datos, secretos y pagos.

## 1. Qué es y para qué sirve

Beta es una copia completa de Apartados para probar sin tocar producción:
misma app, otra base de datos, otro dominio. Todo lo que se haga en beta
(reservas, negocios, usuarios, campañas de lealtad) vive en su propio
Supabase y no afecta a prod.

**Beta no es producción.** Sirve para probar cambios antes de promoverlos
a `main`; los datos y pagos de beta no deben mezclarse con los reales.

## 2. Las tres piezas

| Pieza | Servicio | URL | Código |
|---|---|---|---|
| Web beta | Vercel, proyecto `apartados` (el mismo de prod) | https://beta.apartados.app | rama `beta` (branch domain) |
| API beta | Render, servicio `apartados-api-beta` (plan free, región oregon) | https://apartados-api-beta.onrender.com | rama `beta` |
| Base de datos beta | Supabase, proyecto NUEVO (separado de prod) | session pooler, puerto 5432 | migraciones del repo |

La web beta vive en el mismo proyecto Vercel que prod, no en uno
aparte: el dominio `beta.apartados.app` está asignado a la rama `beta`
(branch domain) y el deploy de esa rama corre como Preview. La variable
`NEXT_PUBLIC_API_URL` va en scope Preview con el valor del API beta y
en scope Production con el del API de prod (ver §3). Los previews de los
PRs también apuntan al API beta, lo cual es aceptable: la base de beta
está aislada de prod.

Cómo sabe la web beta a qué API hablar: las páginas leen
`NEXT_PUBLIC_API_URL` (`apps/web/app/**/page.tsx`, por defecto
`http://localhost:3001`). En el proyecto `apartados`, esa variable es
`https://apartados-api-beta.onrender.com` en scope Preview. La API beta
responde con CORS solo a `https://beta.apartados.app`.

Dos detalles de Vercel que ya mordieron:

- La autenticación de Vercel (Deployment Protection) viene activa para
  Preview: con ella, `beta.apartados.app` pide login. Hay que
  desactivarla para Preview (Settings > Deployment Protection); prod no
  se toca.
- Las variables `NEXT_PUBLIC_*` se fijan en el build: un deploy
  construido antes de poner la variable queda con el fallback
  `http://localhost:3001` y hay que hacer Redeploy de la rama `beta`
  para que tome la variable de Preview.

## 3. Qué variable vive dónde

**Vercel (proyecto `apartados`, scope Preview):**

| Variable | Valor en beta |
|---|---|
| `NEXT_PUBLIC_API_URL` | `https://apartados-api-beta.onrender.com` |

**Render (servicio `apartados-api-beta`, definidas en `render.yaml` o en el dashboard):**

| Variable | Valor en beta |
|---|---|
| `NODE_ENV` | `production` |
| `WEB_URL` | `https://beta.apartados.app` |
| `CORS_ORIGINS` | `https://beta.apartados.app` |
| `DATABASE_URL` | string del Supabase NUEVO (`sync: false`, en dashboard) |
| `PEY_API_KEY`, `PEY_WEBHOOK_SECRET` | credenciales de PRUEBAS de Pey (`sync: false`) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | cliente OAuth "Apartados Web" (`sync: false`) |
| `GOOGLE_REDIRECT_URI` | `https://apartados-api-beta.onrender.com/google/callback` (`sync: false`) |
| `AUTH_GOOGLE_REDIRECT_URI` | `https://apartados-api-beta.onrender.com/auth/google/callback` (`sync: false`) |
| `OAUTH_STATE_SECRET` | secreto NUEVO, distinto del de prod (`sync: false`) |
| `GOOGLE_TOKEN_ENCRYPTION_KEY` | clave NUEVA, distinta de la de prod (`sync: false`) |
| `DEMO_OWNER_GOOGLE_SUB` | googleSub dueño de la demo en beta, si se quiere sembrar (`sync: false`) |

**Reglas que no se rompen entre entornos:**

- `GOOGLE_TOKEN_ENCRYPTION_KEY` es distinta por entorno y nunca cambia
  una vez puesta: los refresh tokens se cifran con ella, y con otra clave
  no se descifran. Beta lleva una nueva (generar con
  `openssl rand -base64 32`).
- `OAUTH_STATE_SECRET` también es nuevo por entorno
  (`openssl rand -hex 32`).
- Nada de prod en beta: ni la `DATABASE_URL` de prod, ni la `PEY_API_KEY`
  de prod, ni la clave de cifrado de prod. Y al revés tampoco.

## 4. Ramas y despliegue

- `main` → producción, protegida: solo vía PR.
- `beta` → entorno beta, protegida: solo vía PR.
- Flujo de un cambio (beta primero): PR a `beta` → merge → Render
  auto-despliega la API beta y Vercel la web beta → probar en
  https://beta.apartados.app → si pasa, promoción `beta` → `main` vía PR.
  Nada llega a prod sin pasar antes por beta. El procedimiento completo
  está en [flujo de trabajo](12-flujo-de-trabajo.md).
- La infra es compartida: el mismo `render.yaml` vive en `main` y en
  `beta`, con la rama fijada por servicio (`branch: main` en
  `apartados-api`, `branch: beta` en `apartados-api-beta`). Aunque el
  Blueprint se sincronice desde main, cada servicio sigue desplegando
  de su rama. En Vercel, el dominio `beta.apartados.app` está asignado
  a la rama `beta` en el proyecto `apartados` (Domains); el deploy de
  esa rama corre como Preview. Si no, beta desplegaría código de
  `main` y no se sabría qué se está probando.
- La API beta en Render free también se duerme a los 15 min sin uso y
  tarda ~1 min en despertar, igual que prod: abrir `/health` antes de
  probar.

## 5. Puesta en marcha de un entorno beta nuevo

1. **Supabase:** proyecto separado del de prod, session pooler puerto
   5432. Aplica migraciones con
   `prisma migrate deploy --schema prisma/schema.prisma` desde
   `packages/db` y verifica `migrate status`. Si la contraseña contiene
   caracteres especiales de URL, codifícalos en porcentaje en
   `DATABASE_URL`.
2. **Render:** servicio `apartados-api-beta` desde `render.yaml`, rama
   `beta`, variables de la tabla anterior y health check `/health`.
3. **Vercel:** dominio `beta.apartados.app` asignado a la rama `beta` en
   el proyecto `apartados`, `NEXT_PUBLIC_API_URL` de Preview apuntando a
   la API beta y Deployment Protection desactivada para Preview si se
   quiere acceso público a beta.
4. **DNS:** CNAME `beta` hacia el destino que indique Vercel.
5. **Google Cloud:** redirect URIs de login y calendario de la API beta,
   origen JS y dominio autorizado `beta.apartados.app`.
6. **Pey:** credenciales de prueba y webhook hacia
   `https://apartados-api-beta.onrender.com/webhooks/pey`.
7. **GitHub:** proteger `beta` igual que `main`, solo cambios vía PR.
8. **Prueba de punta a punta:** crear un negocio en beta, apartar una cita
   y comprobar que nada aparece en prod.

## 6. Qué NO hacer en beta

- No registrar la CLABE real de un negocio ni cobrar de verdad: beta usa
  las credenciales de pruebas de Pey.
- No usar beta como si fuera producción ni compartir su enlace como el oficial.
- No copiar variables de prod a beta (ver §3).

## 7. Enlaces

- [Despliegue](10-despliegue.md)
- [Base de datos y migraciones](06-base-de-datos-y-migraciones.md)
- [Desarrollo local](09-desarrollo-local.md)
- [Arquitectura](01-arquitectura.md)
- [Flujo de reserva](02-flujo-de-reserva.md)
- [Flujo de trabajo](12-flujo-de-trabajo.md)

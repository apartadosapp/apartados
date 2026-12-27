---
title: Despliegue
description: Web en Vercel, API en Render, base en Supabase, variables y verificación post-deploy.
---

# Despliegue

> **Estado actual.** Vista general del despliegue según el código y la
> configuración actuales: las tres piezas, los dominios, qué variable vive
> dónde y cómo recrear la API en Render.

## 1. Mapa: tres piezas

| Pieza | Dónde | Detalle |
| --- | --- | --- |
| Web | Vercel, proyecto `apartados` (raíz `apps/web`) | Dominio `https://apartados.app` |
| API | Render, plan gratis, región Oregón, servicio `apartados-api` | `https://apartados-api.onrender.com`, salud en `/health` |
| Base de datos | Supabase, Postgres gratis, región us-east-1 | Conexión por session pooler (puerto 5432) |

Dominio: `https://apartados.app` redirige con 308 a
`https://www.apartados.app`, así que el origen real del sitio es
`www.apartados.app`. Por eso `CORS_ORIGINS` lleva los dos orígenes
(ver §4): con solo el apex, el navegador bloqueaba todos los fetch desde
la web.

## 2. Web en Vercel

- Proyecto `apartados`, raíz `apps/web` (Next.js, App Router).
- `NEXT_PUBLIC_API_URL` apunta a la URL pública de la API
  (`https://apartados-api.onrender.com`, sin `/` al final). Las variables
  `NEXT_PUBLIC_*` se fijan en el build: cambiarlas exige redeploy, no
  basta con guardarlas.
- El dominio personalizado `apartados.app` se añadió en Vercel (el apex
  redirige a `www`).

## 3. API en Render (plan gratis)

Blueprint en `render.yaml`: servicio web `apartados-api`, runtime Node,
región Oregón (la más cercana a México), plan `free`, build `pnpm
install --frozen-lockfile`, start `pnpm --filter @apartados/api start`
(`tsx src/index.ts`, sin build), health check en `/health`. Sin `corepack
enable` en el build: en Render falla con `EROFS` porque intenta crear el
symlink de pnpm en `/usr/bin` (solo lectura); el runtime Node de Render
ya trae pnpm. `.node-version`: `24.22.1`.

Limitaciones del plan gratis:

- **Se duerme tras 15 min sin uso y tarda ~1 min en despertar.** La
  primera petición tras dormir puede tardar; `/health` sirve para
  despertarla antes de probar.
- **750 horas gratis al mes** en el plan free: hay que vigilar el consumo
  si prod y beta están despiertos mucho tiempo.
- **Sin pre-deploy commands**: las migraciones de Prisma se corren a mano
  antes de desplegar código que depende de ellas (ver
  [Base de datos y migraciones](06-base-de-datos-y-migraciones.md) §3).
- **Persistencia**: con `DATABASE_URL` en Render, citas, negocios y
  sesiones viven en Supabase y sobreviven a reinicios y redeploys. Sin
  esa variable, el store es en memoria y cada reinicio borra citas y
  sesiones.

## 4. Qué variable vive dónde

`render.yaml` es el Blueprint; el **dashboard de Render pisa** lo que diga
el archivo para las variables que ahí se cambian. `WEB_URL` ni siquiera
está en `render.yaml`: solo existe como variable del dashboard.

| Variable | En `render.yaml` | En el dashboard de Render | En `.env` local |
| --- | --- | --- | --- |
| `NODE_ENV=production` | Sí | — | — |
| `CORS_ORIGINS` | `https://apartados.app,https://www.apartados.app` | Sí (el valor del dashboard manda) | `http://localhost:3000` |
| `WEB_URL` | No | Sí: `https://apartados.app` | `http://localhost:3000` |
| `PEY_API_KEY`, `PEY_WEBHOOK_SECRET` | `sync: false` (el secreto lo pide Render) | Sí | Sí |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` | `sync: false` | Sí | Sí |
| `DATABASE_URL` | `sync: false` | Sí | Sí |
| `AUTH_GOOGLE_REDIRECT_URI`, `OAUTH_STATE_SECRET`, `GOOGLE_TOKEN_ENCRYPTION_KEY`, `DEMO_OWNER_GOOGLE_SUB` | No (no están en el Blueprint) | Sí | Sí |
| `NEXT_PUBLIC_API_URL` | — | — | — (es variable de Vercel, no de Render) |

Los secretos nunca van en el repo: en `render.yaml` van como `sync:
false` y Render los pide en el dashboard. Nunca se pegan en documentos ni en el repo.

Al cambiar variables en Render, el servicio redeploya solo. En Google
Cloud, las redirect URIs de producción (`/google/callback` y
`/auth/google/callback` en `https://apartados-api.onrender.com`) deben
estar registradas en el cliente OAuth "Apartados Web", además de las de
`localhost` para el desarrollo local.

## 5. Base de datos en Supabase

Proyecto gratis, región us-east-1, conexión por session pooler (ver
[Base de datos y migraciones](06-base-de-datos-y-migraciones.md) §6). Las migraciones se aplican a mano con `prisma migrate deploy --schema
prisma/schema.prisma` desde `packages/db`, antes de desplegar el código
que depende de ellas. Ver el orden completo en
[flujo de trabajo](12-flujo-de-trabajo.md). El seed crea barberia-demo al arrancar la
API con `DATABASE_URL` (si `DEMO_OWNER_GOOGLE_SUB` está puesto).

## 6. Verificación post-deploy

1. `https://apartados-api.onrender.com/health` responde `{"ok": true}`
   (tras ~1 min si estaba dormida).
2. `https://apartados.app/b/barberia-demo` carga la página pública sin el
   error "No se pudo contactar a la API".
3. El preflight desde `https://www.apartados.app` permite `PATCH`
   (métodos explícitos en el CORS de la API).
4. Entrar con Google aterriza en `https://apartados.app/dashboard`
   (eso verifica `WEB_URL` en el dashboard, que no se puede comprobar
   desde fuera).

## 7. Recrear la API en Render

El Blueprint vive en `render.yaml` y declara los servicios de prod y beta
con su rama fijada. Para recrear un servicio:

1. En Render, crea un Blueprint o Web Service desde el repo.
2. Runtime Node, plan según el entorno, build
   `pnpm install --frozen-lockfile`, start
   `pnpm --filter @apartados/api start`, health check `/health`.
3. Fija la rama correcta: `main` para `apartados-api`, `beta` para
   `apartados-api-beta`.
4. Carga las variables del entorno en el dashboard de Render. Los secretos
   van como `sync: false` en el Blueprint y nunca en el repo.
5. Registra en Google Cloud las redirect URIs de login y calendario de esa
   API, y configura en Pey el webhook
   `https://<api>.onrender.com/webhooks/pey` con su secreto.
6. Aplica las migraciones pendientes a la base de ese entorno antes de
   desplegar código que las necesite.
7. Verifica `/health`, la web conectada a esa API y un login completo.

No uses `corepack enable` en el build de Render: intenta crear el symlink
de pnpm en `/usr/bin`, que es de solo lectura, y falla con `EROFS`. El
runtime Node de Render ya trae pnpm.

## 8. Entorno beta

Beta es una copia completa para probar sin tocar producción: web en
`https://beta.apartados.app`, API `apartados-api-beta` y una base Supabase
separada. El detalle y las reglas de aislamiento están en
[entorno beta](11-entorno-beta.md).

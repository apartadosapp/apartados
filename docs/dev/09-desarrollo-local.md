---
title: Desarrollo local
description: Requisitos, scripts, variables de entorno y problemas conocidos al correr el monorepo.
---

# Desarrollo local

> **Estado actual.** Este documento describe el desarrollo local como está
> en el código actual (verificado contra el código), no una propuesta. La
> arquitectura general está en [Arquitectura](01-arquitectura.md) y la
> base de datos en [Base de datos y migraciones](06-base-de-datos-y-migraciones.md).

## 1. Requisitos

- **Node 24.22.1** (`.node-version` en la raíz; es también la versión
  default de Render).
- **pnpm 9.0.0** (`packageManager` en el `package.json` raíz).
- Una cuenta de Google (para probar login y calendario) y, para el QR
  real, CoDi activo (ver [Pagos con Pey y CoDi](03-pagos-pey-codi.md) §6).

```bash
pnpm install
```

Instala todo el monorepo (Turborepo + workspaces). El postinstall de
`@apartados/db` corre `prisma generate` solo (ver §5 si falla).

## 2. Estructura y scripts

| Paquete | Scripts (`package.json`) |
| --- | --- |
| Raíz | `build`: `turbo run build` · `dev`: `turbo run dev` · `lint`: `turbo run lint` |
| `apps/api` | `dev`: `tsx watch --env-file=../../.env src/index.ts` · `start`: `tsx src/index.ts` · `build`: `tsc` |
| `apps/web` | `dev`: `next dev` · `build`: `next build` |
| `packages/db` | `generate`: `prisma generate` · `postinstall`: `prisma generate` |

Para levantar solo una pieza: `pnpm --filter @apartados/api dev` o
`pnpm --filter @apartados/web dev`. `pnpm dev` en la raíz levanta todo
con Turbo.

**La API corre como CommonJS bajo `tsx`, sin top-level await**: el
`main()` es `async` (`apps/api/src/index.ts`). `tsx` va en `dependencies`
de la API (no en `devDependencies`), porque con `NODE_ENV=production`
pnpm no instala devDependencies y el start en Render fallaría. No hay
build real en la API: `tsc` no hace nada (no hay tsconfig en la API) y
`tsx` corre el TypeScript directo.

## 3. Variables de entorno

El `.env` local (en la raíz del repo, **gitignored**) se copia como
archivo: **los secretos nunca se pegan en chat ni van al repo**. La lista
completa, con valores de ejemplo y comentarios, está en `.env.example`.

| Variable | Para qué |
| --- | --- |
| `PEY_API_KEY` | Llave de Pey para crear QR y cuentas |
| `PEY_WEBHOOK_SECRET` | Secreto del webhook (`whsec_...`) del entorno |
| `PEY_API_BASE_URL` | `https://api.pey.mx` por defecto |
| `PEY_TIMEOUT_MS` | 240000 (QR de Pey tarda ~3 min) |
| `PEY_BANK_ACCOUNT_TIMEOUT_MS` | 30000 |
| `GOOGLE_TIMEOUT_MS` | 30000 |
| `API_PORT` | 3001 (la API lee `PORT ?? API_PORT ?? 3001`) |
| `CORS_ORIGINS` | En local: `http://localhost:3000` |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Cliente OAuth "Apartados Web" de Google Cloud |
| `GOOGLE_REDIRECT_URI` | `http://localhost:3001/google/callback` en local |
| `AUTH_GOOGLE_REDIRECT_URI` | `http://localhost:3001/auth/google/callback` en local |
| `WEB_URL` | `http://localhost:3000` en local |
| `OAUTH_STATE_SECRET` | Firmar el state anti-CSRF (32+ bytes; `openssl rand -hex 32`) |
| `GOOGLE_TOKEN_ENCRYPTION_KEY` | Cifrar refresh tokens (32 bytes base64; `openssl rand -base64 32`). **No cambiarla una vez fijada**: los tokens ya cifrados dejarían de descifrarse |
| `DEMO_OWNER_GOOGLE_SUB` | El `googleSub` dueño de barberia-demo (se obtiene en `GET /auth/me` tras entrar con Google) |
| `GOOGLE_TEST_CALENDAR_ID` | Calendario de pruebas (id); vacío = `"primary"` |
| `DATABASE_URL` | Supabase (pooler) o Postgres local; sin ella, la API arranca en memoria |
| `DEMO_NICHE` / `DEMO_DEPOSIT_MXN` | Demo por defecto (`barberia`, `$50`) |
| `HOLD_MINUTES` | 10 (hold del cliente) |

Las redirect URIs de `localhost` deben seguir registradas en Google Cloud
para el desarrollo local, además de las de producción (ver
[Despliegue](10-despliegue.md) §4).

## 4. Levantar web + API en local

1. `pnpm install` en la raíz.
2. Copiar `.env.example` a `.env` y completar los secretos (como archivo,
   nunca pegados en chat).
3. API: `pnpm --filter @apartados/api dev` → escucha en
   `http://localhost:3001` (`/health` responde `{"ok": true}`).
4. Web: `pnpm --filter @apartados/web dev` → `http://localhost:3000`.
   La web llama a la API con `NEXT_PUBLIC_API_URL` (por defecto
   `http://localhost:3001`).

Sin `DATABASE_URL`, la API arranca con el store en memoria: citas,
sesiones y calendario se pierden al reiniciar (sirve para probar el flujo
sin base). Con `DATABASE_URL` local, usa Prisma + Postgres y los datos
sobreviven. Para aplicar migraciones en local, ver
[Base de datos y migraciones](06-base-de-datos-y-migraciones.md) §3 (el `--schema` es obligatorio).

## 5. Problemas conocidos

- **La API no arranca en memoria sin avisar en prod**: si `DATABASE_URL`
  está puesta y la base no responde, el proceso falla rápido en vez de
  arrancar en memoria (ver `apps/api/src/index.ts`, `createStore`).
- **`pnpm install` falla con `EPERM chown` en algunos filesystems**: copia
  el repo sin `node_modules` a un directorio de trabajo que sí permita
  `chown`, instala ahí y copia de vuelta solo lo necesario. Evita instalar
  en filesystems temporales pequeños.
- **`prisma generate` falla con `ECONNRESET` a `binaries.prisma.sh`**: el
  motor puede estar en caché pero faltarle el archivo `.sha256` o tener un
  salto de línea final que rompe la comparación. Regenera el `.sha256` sin
  salto de línea (`sha256sum <engine> | awk '{printf "%s", $1}' >
  <engine>.sha256`) o reusa un cliente Prisma ya generado.
- **`next build` crea archivos por su cuenta**: puede auto-instalar
  `@types/*` y crear `apps/web/tsconfig.json`, `next-env.d.ts` y
  `apps/web/package-lock.json`. No deben colarse en un PR si no forman
  parte del cambio.
- **pnpm bloqueado por NVM en Windows**: si NVM marca `pnpm.cmd` como no
  confiable para la versión de Node del repo, ejecuta `nvm reshim` o
  reinstala esa versión de Node con NVM.

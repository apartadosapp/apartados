---
title: Flujo de trabajo
description: Beta primero, pull requests, migraciones manuales y promoción a producción.
---

# Flujo de trabajo

## Ramas

- `beta`: entorno de pruebas en `https://beta.apartados.app`, con API y
  base de datos separadas.
- `main`: producción en `https://apartados.app`.
- Ambas ramas están protegidas: los cambios entran por pull request.

## Flujo normal de un cambio

1. Crea una rama de trabajo desde `beta`.
2. Implementa el cambio con textos de producto en español y nombres
   actuales de la interfaz: **Resumen**, **Apartar**, **Servicios**,
   **Fidelidad**, **Negocio** y **Ajustes**.
3. Si el cambio toca una superficie compartida, barre las demás que usen
   el mismo componente, ruta o lista. Ejemplos: el gate de rutas del
   dashboard, la sidebar, selectores de servicio y enlaces entre
   secciones.
4. Corre las pruebas y builds que apliquen.
5. Abre el PR contra `beta`, no contra `main`.
6. Tras el merge, espera el despliegue de web y API beta.
7. Prueba en `https://beta.apartados.app`, incluyendo móvil si el cambio
   es visual. La API beta puede tardar cerca de un minuto en despertar.
8. Solo después se promueve a producción.

## Migraciones

Render no corre migraciones al desplegar. Si un PR trae una migración:

1. Aplícala primero en la base de **beta** antes de mergear el PR a
   `beta`, para que la API beta desplegada no truene.
2. Verifica con `prisma migrate status --schema prisma/schema.prisma`
   desde `packages/db`.
3. Al promover, aplícala en **prod** antes de mergear la promoción a
   `main`.
4. Confirma que la única migración pendiente sea la esperada. Si aparece
   otra, detente y revísala antes de aplicar nada.
5. Tras aplicar en prod y antes del merge, verifica que la API actual
   sigue sana (`/health` y una disponibilidad pública). Las migraciones
   deben ser compatibles con el código viejo durante esa ventana.

Los dos `schema.prisma` deben mantenerse byte-idénticos. Detalle en
[base de datos y migraciones](06-base-de-datos-y-migraciones.md).

## Promoción beta → main

1. Confirma qué PRs entraron a `beta` desde la última promoción. Ese es el
   contenido nuevo real, aunque GitHub re-liste commits viejos por
   promociones anteriores en squash.
2. Revisa si alguno trae migración y aplícala en prod como se indica
   arriba.
3. Abre un PR `beta` → `main` titulado como release y describiendo lo
   nuevo real y el estado de migraciones.
4. Distingue el estado del PR: `blocked` puede ser solo protección de
   rama; `dirty` significa conflictos reales.
5. Los conflictos de promoción los resuelve la persona responsable del
   merge; no se resuelven automáticamente ni se fuerzan.
6. Tras el merge, verifica producción: `/health`, página pública de
   barberia-demo, login y las superficies nuevas. Lo que requiere sesión
   se confirma con una cuenta real.

## Documentación

- Ayuda para negocios y clientes: `docs/users/`, por categorías y
  archivos enumerados, con frontmatter `title` y `description`. Es la
  referencia para implementarla después en la web.
- Documentación técnica: `docs/dev/`, también enumerada.
- Si un cambio altera comportamiento visible, actualiza el artículo de
  usuarios correspondiente y el documento técnico afectado en el mismo PR.
- No documentes como disponibles funciones que aún no existen. Hoy no hay
  Stripe, recordatorios automáticos, cancelación/reprogramación por el
  cliente, reembolsos automáticos ni precios publicados.
- Nunca escribas secretos, connection strings ni valores reales de
  entorno en la documentación.

# ADR-0003: Versiones semánticas a partir de los commits

**Estado:** Aceptado · **Fecha:** 2026-12-08

Igual que el ADR-0027 de DepAdmin, con el mismo código (`tools/release`).

- Cada despliegue es una versión `MAYOR.MENOR.PARCHE`, calculada a partir de los Conventional Commits que llegaron a `main` desde la anterior:
  - `feat!:` o `BREAKING CHANGE:` sube la mayor;
  - `feat:` sube la menor;
  - lo demás sube el parche.
- La primera es la `1.0.0`.
- La etiqueta `vX.Y.Z` de Git es la fuente de verdad; no se escribe en ningún `package.json`.
- La imagen recibe `APP_VERSION` y la API la publica en `/api/health`.
- commitlint (husky) exige Conventional Commits en cada commit.

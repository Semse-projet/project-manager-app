# Política de seguridad / Security policy

## Versiones con soporte

SEMSE se despliega de forma continua desde la rama `main` (Railway). Solo lo
que está en `main` y en producción recibe correcciones de seguridad; no hay
ramas de versiones antiguas con soporte.

| Versión            | Soporte |
| ------------------ | ------- |
| `main` / producción | ✅      |
| Ramas de PR, previews y entornos QA | ❌ (se corrigen al rehacerse desde `main`) |

## Cómo reportar una vulnerabilidad

**No abras un issue público.** Usa el reporte privado de GitHub:

1. Ve a la pestaña **Security** de este repositorio.
2. Pulsa **Report a vulnerability** (Privately report a security vulnerability).
3. Describe el problema, cómo reproducirlo, el impacto y, si puedes, una
   propuesta de corrección.

Qué esperar:

- Acuse de recibo en un máximo de **3 días hábiles**.
- Evaluación inicial (severidad y alcance) en un máximo de **7 días hábiles**.
- Actualizaciones al menos cada **14 días** hasta cerrar el caso.
- Si se acepta, se corrige en `main`, se despliega y se te da crédito si lo
  deseas. Si se rechaza, te explicamos por qué.

Por favor, no accedas a datos de otros usuarios ni degrades el servicio
mientras investigas, y danos un plazo razonable antes de publicar detalles.

## Credenciales en el repositorio

Las contraseñas que aparecen en `.github/workflows/*.yml`,
`infra/docker/compose.semse-mvp.yml` y los `Dockerfile*` (por ejemplo
`semse:semse` o `dummy`) son **solo para bases de datos desechables** de CI o
de desarrollo local, que escuchan únicamente en `127.0.0.1`. No sirven para
ningún entorno real. Los secretos reales viven solo en Railway y en GitHub
Secrets; nunca los copies al repositorio.

---

**English summary:** only `main`/production is supported. Report
vulnerabilities privately via the repository's **Security → Report a
vulnerability** button, not via public issues. We acknowledge within 3
business days and triage within 7. Credentials found in CI workflows, the local
compose file and Dockerfiles are throwaway values for disposable local/CI
databases only.

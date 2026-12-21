---
type: plan
feature: "Adjuntar PDF, planos y Office en el chat móvil de Prometeo"
domain: "prometeo"
spec: "docs/specs/prometeo/mobile-document-attach.spec.md"
version: "2.0"
status: "APPROVED"
branch: "cursor/prometeo-mobile-document-attach-4f20"
date: "2026-12-21"
---

# Plan técnico: adjuntar documentos en el móvil

## 1. Snapshot de verdad

- Base: `cursor/prometeo-stop-edit-regenerate-ee62` @ `b026a00f1b4b969d3f5035d5d283b1575461e5ed`
- SHA desplegado API: no consultado (fuera de alcance)
- SHA desplegado Web: no consultado (fuera de alcance)
- Estado de servicios: no consultado
- Estado de migraciones: no aplica
- Flags/allowlists: no aplica
- Drift o deuda previa: el chat móvil solo abre cámara y galería de imágenes. El botón de galería se llama Archivo y no elige PDF ni Office. `uploadPrometeoAttachment` clasifica todo lo que no es imagen o video como `file` y envía el MIME original, que el almacenamiento rechaza para Office.

## 2. Constitution check

- [x] Spec aprobado antes de código (elección explícita del propietario)
- [x] Tenant/org/ownership y RBAC definidos (sesión autenticada, sin cambio de backend)
- [x] Evidence/Payment Governance revisados si aplica (adjuntar no aprueba evidencia ni pagos)
- [x] Audit/events definidos para cambios críticos (sin cambio)
- [x] Tests preceden implementación
- [x] No se expone secreto ni se agrega backend paralelo
- [x] Código, CI, merge, deploy y activación se medirán por separado

## 3. Arquitectura y autoridad

- Validación: `packages/shared/src/prometeo-attachments.ts`, reexportada por la web
- Selector: `expo-document-picker` ~57.0.3
- Subida: `presignEvidenceUpload` + `uploadToPresignedUrl`
- Chat: `POST /v1/ai-models/prometeo/chat` con el envelope de adjuntos existente
- Lectura de planos: `isTechnicalDrawingAttachment` + `readTechnicalDrawing` (no inventa medidas)
- UI móvil: `PrometeoScreen`, chips con nombre y tipo
- Textos: catálogo móvil ES/EN

## 4. Riesgos

- El módulo nativo exige un build nuevo de la app; Expo Go o un binario viejo no abrirán el selector.
- Algunos dispositivos reportan MIME vacío u `application/octet-stream`; el nombre del archivo completa el tipo.
- El parser de documentos no extrae xlsx; el archivo llega al chat como en la web, y la lectura de planos sigue limitada a JPG, PNG y PDF.

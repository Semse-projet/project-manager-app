import { Injectable } from "@nestjs/common";
import type { DeveloperRuntimeToolName } from "@semse/schemas";

/**
 * Catálogo de herramientas del Developer Runtime.
 *
 * Auditoría 2026-11-25 (B1): aquí existía un `runCommand` que ejecutaba
 * `exec(input.command)` con `/bin/bash`, el `process.env` completo y sin
 * allowlist. No tenía llamadores, pero era RCE por diseño si alguien lo
 * conectaba. Se eliminó: toda ejecución de comandos debe pasar por
 * `TechnicalRuntimeService.runCommand` (agents/technical-runtime.service.ts),
 * que usa `parseAllowedCommand` + `execFile` sin shell y un entorno mínimo.
 */

@Injectable()
export class DeveloperRuntimeShellService {
  getSupportedTools(): readonly DeveloperRuntimeToolName[] {
    return [
      "runCommand",
      "readFile",
      "writeFile",
      "patchFile",
      "listFiles",
      "searchCode",
      "runBuild",
      "runLint",
      "runTests",
      "gitStatus",
      "gitDiff",
      "installDependencies",
      "inspectEnv",
      "requestApproval",
    ];
  }
}

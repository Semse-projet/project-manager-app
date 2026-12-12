import { SetMetadata } from "@nestjs/common";
import type { TenantCapabilityName } from "./tenant-capability.js";

export const TENANT_CAPABILITY_KEY = "tenant_capability";

/**
 * Declara la capacidad de la ruta para la política de tenants restringidos (T-02).
 * Sin este decorador, la ruta queda denegada para un tenant restringido.
 */
export function TenantCapability(capability: TenantCapabilityName): ReturnType<typeof SetMetadata> {
  return SetMetadata(TENANT_CAPABILITY_KEY, capability);
}

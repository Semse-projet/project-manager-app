"use client";

/**
 * Superficie histórica del Copilot. El layout autenticado monta un solo
 * Prometeo (`AgentChatPanel`), que ya incluye la mascota, el contexto, las
 * acciones rápidas y la sugerencia de misión. Este archivo se conserva para
 * no romper importaciones y pruebas que todavía lo nombran; no se monta.
 */
export { AgentChatPanel as PrometeoCopilot } from "../../../components/ai/agent-chat-panel";

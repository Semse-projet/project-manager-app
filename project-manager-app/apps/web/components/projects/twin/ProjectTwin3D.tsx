"use client";

import { useEffect, useRef } from "react";
import type { ProjectTwinModel } from "@/lib/project-twin/model";
import { ProjectTwinScene } from "./ProjectTwinScene";

type Props = {
  model: ProjectTwinModel;
  selectedId: string | null;
  reducedMotion: boolean;
  resetToken: number;
  onSelect: (id: string | null) => void;
  onUnavailable: () => void;
};

function webglAvailable(): boolean {
  try {
    const canvas = document.createElement("canvas");
    return Boolean(canvas.getContext("webgl2") ?? canvas.getContext("webgl"));
  } catch {
    return false;
  }
}

/** Montaje de la escena 3D; se carga con import dinámico (AC-PT-07). */
export default function ProjectTwin3D({ model, selectedId, reducedMotion, resetToken, onSelect, onUnavailable }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<ProjectTwinScene | null>(null);
  const callbacks = useRef({ onSelect, onUnavailable });
  callbacks.current = { onSelect, onUnavailable };
  const selectedRef = useRef(selectedId);
  selectedRef.current = selectedId;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    if (!webglAvailable()) {
      callbacks.current.onUnavailable();
      return;
    }
    let scene: ProjectTwinScene | null = null;
    try {
      scene = new ProjectTwinScene(container, model, { selectedId: selectedRef.current, reducedMotion }, {
        onSelect: (id) => callbacks.current.onSelect(id),
        onContextLost: () => callbacks.current.onUnavailable(),
      });
      sceneRef.current = scene;
    } catch {
      callbacks.current.onUnavailable();
    }
    return () => {
      scene?.dispose();
      sceneRef.current = null;
    };
  }, [model, reducedMotion]);

  useEffect(() => {
    sceneRef.current?.setSelected(selectedId);
  }, [selectedId]);

  useEffect(() => {
    if (resetToken > 0) sceneRef.current?.resetCamera();
  }, [resetToken]);

  return <div ref={containerRef} data-testid="project-twin-3d" style={{ position: "absolute", inset: 0 }} />;
}

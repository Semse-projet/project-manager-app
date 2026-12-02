import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { ProjectTwinModel, TwinLevelState } from "@/lib/project-twin/model";

/**
 * Escena del gemelo de obra (ui.project-twin-3d). Un nivel por hito; los
 * pendientes se ven como armazón translúcido ("aún no construido"). Renderiza
 * solo cuando algo cambia (sin bucle continuo) y libera todo en dispose().
 */

type Callbacks = { onSelect: (id: string | null) => void; onContextLost: () => void };
type Options = { selectedId: string | null; reducedMotion: boolean };

const LEVEL_W = 4.2;
const LEVEL_D = 3;
const LEVEL_H = 0.62;
const LEVEL_GAP = 0.1;

const TOKEN_BY_STATE: Record<TwinLevelState, [string, string]> = {
  paid: ["--ok", "#10b981"],
  approved: ["--ok", "#10b981"],
  review: ["--warn", "#f59e0b"],
  changes: ["--error", "#ef4444"],
  pending: ["--muted", "#94a3b8"],
  unknown: ["--muted", "#94a3b8"],
};

function token(name: string, fallback: string): THREE.Color {
  const value = typeof document === "undefined" ? "" : getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  try {
    return new THREE.Color(value || fallback);
  } catch {
    return new THREE.Color(fallback);
  }
}

export class ProjectTwinScene {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(40, 1, 0.1, 200);
  private readonly renderer: THREE.WebGLRenderer;
  private readonly controls: OrbitControls;
  private readonly resizeObserver: ResizeObserver;
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();
  private readonly levelMeshes: THREE.Mesh[] = [];
  private readonly outlines = new Map<string, THREE.LineSegments>();
  private readonly disposables: Array<{ dispose: () => void }> = [];
  private readonly label: HTMLDivElement;
  private readonly home: { position: THREE.Vector3; target: THREE.Vector3 };
  private selectedId: string | null;
  private downAt: { x: number; y: number } | null = null;
  private frame = 0;

  constructor(
    private readonly container: HTMLDivElement,
    private readonly model: ProjectTwinModel,
    options: Options,
    private readonly callbacks: Callbacks,
  ) {
    this.selectedId = options.selectedId;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.domElement.setAttribute("aria-hidden", "true");
    this.renderer.domElement.style.display = "block";
    this.renderer.domElement.style.touchAction = "none";
    container.appendChild(this.renderer.domElement);

    this.label = document.createElement("div");
    this.label.setAttribute("aria-hidden", "true");
    Object.assign(this.label.style, {
      position: "absolute", pointerEvents: "none", padding: "4px 8px", borderRadius: "8px",
      background: "var(--bg)", color: "var(--ink)", border: "1px solid var(--border)",
      fontSize: "12px", fontWeight: "700", whiteSpace: "nowrap", transform: "translate(-50%, -120%)", display: "none",
    });
    container.appendChild(this.label);

    this.buildScene();

    const height = this.model.levels.length * (LEVEL_H + LEVEL_GAP);
    const target = new THREE.Vector3(0, Math.max(height / 2, 0.6), 0);
    const distance = Math.max(9, height * 2.2);
    this.home = { position: new THREE.Vector3(distance * 0.75, target.y + distance * 0.45, distance * 0.85), target };
    this.camera.position.copy(this.home.position);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.copy(target);
    this.controls.enablePan = false;
    this.controls.enableDamping = false;
    this.controls.minDistance = 4;
    this.controls.maxDistance = distance * 2.5;
    this.controls.maxPolarAngle = Math.PI * 0.49;
    this.controls.addEventListener("change", this.requestRender);
    this.controls.update();

    this.renderer.domElement.addEventListener("pointerdown", this.onPointerDown);
    this.renderer.domElement.addEventListener("pointerup", this.onPointerUp);
    this.renderer.domElement.addEventListener("webglcontextlost", this.onContextLost);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();
    this.applySelection();
  }

  private track<T extends { dispose: () => void }>(item: T): T {
    this.disposables.push(item);
    return item;
  }

  private buildScene() {
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.1));
    const sun = new THREE.DirectionalLight(0xffffff, 1.4);
    sun.position.set(6, 12, 8);
    this.scene.add(sun);

    const ground = new THREE.Mesh(
      this.track(new THREE.CircleGeometry(6.5, 48)),
      this.track(new THREE.MeshStandardMaterial({ color: token("--border", "#1f2d3d"), roughness: 1 })),
    );
    ground.rotation.x = -Math.PI / 2;
    this.scene.add(ground);

    const box = this.track(new THREE.BoxGeometry(LEVEL_W, LEVEL_H, LEVEL_D));
    const edges = this.track(new THREE.EdgesGeometry(box));
    const materials = new Map<TwinLevelState, THREE.MeshStandardMaterial>();
    const materialFor = (state: TwinLevelState) => {
      let material = materials.get(state);
      if (!material) {
        const [name, fallback] = TOKEN_BY_STATE[state];
        const ghost = state === "pending" || state === "unknown";
        material = this.track(new THREE.MeshStandardMaterial({
          color: token(name, fallback),
          roughness: 0.55,
          metalness: 0.05,
          transparent: ghost,
          opacity: ghost ? 0.22 : 1,
          depthWrite: !ghost,
        }));
        materials.set(state, material);
      }
      return material;
    };

    this.model.levels.forEach((level, index) => {
      const mesh = new THREE.Mesh(box, materialFor(level.state));
      mesh.position.y = LEVEL_H / 2 + index * (LEVEL_H + LEVEL_GAP);
      mesh.userData.levelId = level.id;
      this.scene.add(mesh);
      this.levelMeshes.push(mesh);

      const lineMaterial = this.track(new THREE.LineBasicMaterial({ color: token("--ink", "#e2e8f0"), transparent: true, opacity: 0.35 }));
      const outline = new THREE.LineSegments(edges, lineMaterial);
      outline.position.copy(mesh.position);
      this.scene.add(outline);
      this.outlines.set(level.id, outline);
    });

    const weather = this.model.weather;
    if (weather !== "unavailable" && weather.length > 0) {
      const urgent = weather.some((w) => w.status === "ACTIVE" || w.status === "IMMINENT");
      const ring = new THREE.Mesh(
        this.track(new THREE.TorusGeometry(5.4, 0.07, 12, 96)),
        this.track(new THREE.MeshBasicMaterial({ color: urgent ? token("--warn", "#f59e0b") : token("--info", "#06b6d4") })),
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.05;
      this.scene.add(ring);
    }
  }

  setSelected(id: string | null) {
    this.selectedId = id;
    this.applySelection();
  }

  resetCamera() {
    this.camera.position.copy(this.home.position);
    this.controls.target.copy(this.home.target);
    this.controls.update();
    this.requestRender();
  }

  private applySelection() {
    const highlight = token("--brand", "#3b82f6");
    for (const [id, outline] of this.outlines) {
      const material = outline.material as THREE.LineBasicMaterial;
      const selected = id === this.selectedId;
      material.color.copy(selected ? highlight : token("--ink", "#e2e8f0"));
      material.opacity = selected ? 1 : 0.35;
      outline.scale.setScalar(selected ? 1.04 : 1);
    }
    this.requestRender();
  }

  private requestRender = () => {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.renderer.render(this.scene, this.camera);
      this.updateLabel();
    });
  };

  private updateLabel() {
    const level = this.model.levels.find((l) => l.id === this.selectedId);
    const mesh = this.levelMeshes.find((m) => m.userData.levelId === this.selectedId);
    if (!level || !mesh) {
      this.label.style.display = "none";
      return;
    }
    const point = mesh.position.clone();
    point.y += LEVEL_H / 2;
    point.project(this.camera);
    const { clientWidth: w, clientHeight: h } = this.container;
    this.label.textContent = `${level.id === this.model.nextLevelId ? "→ Siguiente · " : ""}${level.title} · ${level.label}`;
    this.label.style.left = `${((point.x + 1) / 2) * w}px`;
    this.label.style.top = `${((1 - point.y) / 2) * h}px`;
    this.label.style.display = point.z < 1 ? "block" : "none";
  }

  private resize() {
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(width, height, false);
    this.renderer.domElement.style.width = "100%";
    this.renderer.domElement.style.height = "100%";
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.requestRender();
  }

  private onPointerDown = (event: PointerEvent) => {
    this.downAt = { x: event.clientX, y: event.clientY };
  };

  private onPointerUp = (event: PointerEvent) => {
    const start = this.downAt;
    this.downAt = null;
    // Un arrastre de órbita no selecciona.
    if (!start || Math.hypot(event.clientX - start.x, event.clientY - start.y) > 6) return;
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hit = this.raycaster.intersectObjects(this.levelMeshes, false)[0];
    this.callbacks.onSelect(hit ? String(hit.object.userData.levelId) : null);
  };

  private onContextLost = (event: Event) => {
    event.preventDefault();
    this.callbacks.onContextLost();
  };

  dispose() {
    if (this.frame) cancelAnimationFrame(this.frame);
    this.resizeObserver.disconnect();
    this.controls.removeEventListener("change", this.requestRender);
    this.controls.dispose();
    const canvas = this.renderer.domElement;
    canvas.removeEventListener("pointerdown", this.onPointerDown);
    canvas.removeEventListener("pointerup", this.onPointerUp);
    canvas.removeEventListener("webglcontextlost", this.onContextLost);
    for (const item of this.disposables) item.dispose();
    this.scene.clear();
    this.renderer.dispose();
    canvas.remove();
    this.label.remove();
  }
}

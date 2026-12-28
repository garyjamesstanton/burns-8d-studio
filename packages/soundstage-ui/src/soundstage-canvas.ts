import {
  cartesianToSpherical,
  clamp,
  sphericalToCartesian,
  type StemSpatialConfig,
  type Vec3,
} from '@burns-8d/core';
import { sampleTrajectoryPreview, simplifyPolyline3D } from '@burns-8d/trajectories';

export type SoundstageViewMode = 'polar' | 'dome3d';
export type SoundstageToolMode = 'select' | 'draw-path';

export interface SoundstageCallbacks {
  onStemSelect?: (stemId: string) => void;
  onStemMove?: (stemId: string, position: Vec3, isFinal: boolean) => void;
  onStemElevation?: (stemId: string, elevationDeg: number) => void;
  onCustomPathDrawn?: (stemId: string, points: Vec3[]) => void;
}

const MAX_STAGE_RADIUS_METERS = 5.2;
const RINGS_METERS = [1.0, 2.2, 3.6, 5.0];

/**
 * Interactive HiDPI HTML5 Canvas soundstage supporting:
 * - 2D Polar top-down view (listener facing up / -Z)
 * - 3D Perspective dome view (drag background to orbit camera)
 * - Dragging stems with stereo spread wedges, live RMS halos, elevation drop-lines
 * - Freehand custom path drawing for the selected stem
 */
export class SoundstageCanvas {
  private container: HTMLElement;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private resizeObserver: ResizeObserver;
  private callbacks: SoundstageCallbacks;

  private width = 600;
  private height = 500;
  private dpr = 1;

  private viewMode: SoundstageViewMode = 'polar';
  private toolMode: SoundstageToolMode = 'select';
  private bpm = 120;
  private currentTimeSec = 0;

  private stems: StemSpatialConfig[] = [];
  private livePositions: Record<string, Vec3> = {};
  private liveLevels: Record<string, number> = {};
  private selectedStemId: string | null = null;
  private hoveredStemId: string | null = null;

  // 3D dome camera angles (radians)
  private camYaw = -0.35;
  private camPitch = 0.56;

  // Interaction state
  private draggingStemId: string | null = null;
  private draggingElevation = false;
  private dragStartY = 0;
  private dragStartElDeg = 0;
  private orbitingCamera = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private drawingPath: Vec3[] = [];
  private isDrawing = false;

  // Ghost trails per stem (ring buffer of recent positions)
  private trails = new Map<string, Vec3[]>();
  private lastTrailTime = -1;

  constructor(container: HTMLElement, callbacks: SoundstageCallbacks = {}) {
    this.container = container;
    this.callbacks = callbacks;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'soundstage-canvas';
    this.canvas.style.width = '100%';
    this.canvas.style.height = '100%';
    this.canvas.style.display = 'block';
    this.canvas.style.touchAction = 'none';
    this.container.appendChild(this.canvas);

    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas context unavailable.');
    this.ctx = ctx;

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.container);
    this.resize();

    this.bindEvents();
    this.render();
  }

  public setViewMode(mode: SoundstageViewMode): void {
    this.viewMode = mode;
    this.render();
  }

  public getViewMode(): SoundstageViewMode {
    return this.viewMode;
  }

  public setToolMode(mode: SoundstageToolMode): void {
    this.toolMode = mode;
    this.canvas.style.cursor = mode === 'draw-path' ? 'crosshair' : 'grab';
    this.render();
  }

  public getToolMode(): SoundstageToolMode {
    return this.toolMode;
  }

  public setState(params: {
    stems: StemSpatialConfig[];
    selectedStemId: string | null;
    livePositions?: Record<string, Vec3>;
    liveLevels?: Record<string, number>;
    currentTimeSec?: number;
    bpm?: number;
  }): void {
    this.stems = params.stems;
    this.selectedStemId = params.selectedStemId;
    if (params.livePositions) this.livePositions = params.livePositions;
    if (params.liveLevels) this.liveLevels = params.liveLevels;
    if (params.currentTimeSec !== undefined) {
      this.currentTimeSec = params.currentTimeSec;
      this.pushTrailSamples(params.currentTimeSec);
    }
    if (params.bpm !== undefined) this.bpm = params.bpm;
    this.render();
  }

  public clearTrails(): void {
    this.trails.clear();
    this.lastTrailTime = -1;
    this.render();
  }

  private pushTrailSamples(timeSec: number): void {
    if (this.lastTrailTime >= 0 && Math.abs(timeSec - this.lastTrailTime) < 0.04) return;
    if (timeSec < this.lastTrailTime - 0.5) {
      this.trails.clear();
    }
    this.lastTrailTime = timeSec;
    for (const s of this.stems) {
      const pos = this.livePositions[s.id] ?? s.position;
      let arr = this.trails.get(s.id);
      if (!arr) {
        arr = [];
        this.trails.set(s.id, arr);
      }
      arr.push({ ...pos });
      if (arr.length > 26) arr.shift();
    }
  }

  private resize(): void {
    const rect = this.container.getBoundingClientRect();
    this.width = Math.max(240, rect.width || 600);
    this.height = Math.max(240, rect.height || 500);
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    this.render();
  }

  private getPolarMetrics() {
    const cx = this.width / 2;
    const topPad = 24;
    const bottomPad = 38;
    const availH = Math.max(140, this.height - topPad - bottomPad);
    const cy = topPad + availH / 2;
    const radiusPx = Math.max(70, Math.min(this.width * 0.39, availH * 0.44));
    const scale = radiusPx / MAX_STAGE_RADIUS_METERS;
    return { cx, cy, radiusPx, scale };
  }

  private project(v: Vec3): { sx: number; sy: number; depth: number; scale: number } {
    if (this.viewMode === 'polar') {
      const { cx, cy, scale } = this.getPolarMetrics();
      // +X right, -Z up (front)
      return {
        sx: cx + v.x * scale,
        sy: cy + v.z * scale,
        depth: -v.y,
        scale: 1,
      };
    }

    // 3D perspective dome projection
    const { cx, cy, radiusPx } = this.getPolarMetrics();
    const cosY = Math.cos(this.camYaw);
    const sinY = Math.sin(this.camYaw);
    const cosP = Math.cos(this.camPitch);
    const sinP = Math.sin(this.camPitch);

    // Rotate around Y axis (yaw)
    const rx = v.x * cosY - v.z * sinY;
    const rz = v.x * sinY + v.z * cosY;
    const ry = v.y;

    // Rotate around X axis (pitch)
    const py = ry * cosP - rz * sinP;
    const pz = ry * sinP + rz * cosP;

    const camDist = 11.5;
    const persp = camDist / Math.max(2.0, camDist + pz);
    const baseScale = (radiusPx * 1.18) / MAX_STAGE_RADIUS_METERS;

    return {
      sx: cx + rx * baseScale * persp,
      sy: cy - py * baseScale * persp + radiusPx * 0.08,
      depth: pz,
      scale: persp,
    };
  }

  private screenToWorldFloor(sx: number, sy: number, keepY = 0): Vec3 {
    const { cx, cy, scale } = this.getPolarMetrics();
    if (this.viewMode === 'polar') {
      const x = (sx - cx) / scale;
      const z = (sy - cy) / scale;
      const dist = Math.hypot(x, z);
      const maxR = MAX_STAGE_RADIUS_METERS;
      if (dist > maxR) {
        return { x: (x / dist) * maxR, y: keepY, z: (z / dist) * maxR };
      }
      return { x, y: keepY, z };
    }

    // Approximate inverse plane projection on y = keepY for 3D dragging
    const radiusPx = Math.min(this.width, this.height) * 0.43;
    const baseScale = (radiusPx * 1.18) / MAX_STAGE_RADIUS_METERS;
    const nx = (sx - cx) / baseScale;
    const ny = (cy + radiusPx * 0.08 - sy) / baseScale;
    const sinP = Math.max(0.25, Math.sin(this.camPitch));
    const rz = -ny / sinP;
    const rx = nx;

    const cosY = Math.cos(-this.camYaw);
    const sinY = Math.sin(-this.camYaw);
    let x = rx * cosY - rz * sinY;
    let z = rx * sinY + rz * cosY;
    const dist = Math.hypot(x, z);
    if (dist > MAX_STAGE_RADIUS_METERS) {
      x = (x / dist) * MAX_STAGE_RADIUS_METERS;
      z = (z / dist) * MAX_STAGE_RADIUS_METERS;
    }
    return { x, y: keepY, z };
  }

  private hitTestStem(sx: number, sy: number): string | null {
    let bestId: string | null = null;
    let bestDist = 26;
    for (const stem of this.stems) {
      const pos = this.livePositions[stem.id] ?? stem.position;
      const p = this.project(pos);
      const d = Math.hypot(sx - p.sx, sy - p.sy);
      if (d < bestDist) {
        bestDist = d;
        bestId = stem.id;
      }
    }
    return bestId;
  }

  private bindEvents(): void {
    const getPos = (e: PointerEvent) => {
      const rect = this.canvas.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    };

    this.canvas.addEventListener('pointerdown', (e) => {
      const { x, y } = getPos(e);
      this.lastPointerX = x;
      this.lastPointerY = y;
      this.canvas.setPointerCapture(e.pointerId);

      if (this.toolMode === 'draw-path' && this.selectedStemId) {
        this.isDrawing = true;
        const selected = this.stems.find((s) => s.id === this.selectedStemId);
        const keepY = selected?.position.y ?? 0;
        this.drawingPath = [this.screenToWorldFloor(x, y, keepY)];
        this.render();
        return;
      }

      const hit = this.hitTestStem(x, y);
      if (hit) {
        this.selectedStemId = hit;
        this.draggingStemId = hit;
        this.draggingElevation = e.shiftKey;
        this.dragStartY = y;
        const stem = this.stems.find((s) => s.id === hit);
        const curPos = this.livePositions[hit] ?? stem?.position ?? { x: 0, y: 0, z: -2 };
        this.dragStartElDeg = cartesianToSpherical(curPos).elevationDeg;
        this.canvas.style.cursor = 'grabbing';
        this.callbacks.onStemSelect?.(hit);
        this.render();
        return;
      }

      if (this.viewMode === 'dome3d') {
        this.orbitingCamera = true;
        this.canvas.style.cursor = 'grabbing';
      }
    });

    this.canvas.addEventListener('pointermove', (e) => {
      const { x, y } = getPos(e);

      if (this.isDrawing && this.selectedStemId) {
        const selected = this.stems.find((s) => s.id === this.selectedStemId);
        const world = this.screenToWorldFloor(x, y, selected?.position.y ?? 0);
        const last = this.drawingPath[this.drawingPath.length - 1];
        if (!last || Math.hypot(world.x - last.x, world.z - last.z) > 0.14) {
          this.drawingPath.push(world);
          this.render();
        }
        return;
      }

      if (this.draggingStemId) {
        const stem = this.stems.find((s) => s.id === this.draggingStemId);
        if (!stem) return;
        const curPos = this.livePositions[stem.id] ?? stem.position;

        if (this.draggingElevation || e.shiftKey) {
          const dy = this.dragStartY - y;
          const nextEl = clamp(this.dragStartElDeg + dy * 0.45, -50, 50);
          this.callbacks.onStemElevation?.(stem.id, nextEl);
          const sph = cartesianToSpherical(curPos);
          const nextVec = sphericalToCartesian({
            azimuthDeg: sph.azimuthDeg,
            elevationDeg: nextEl,
            radius: Math.max(0.4, sph.radius),
          });
          this.callbacks.onStemMove?.(stem.id, nextVec, false);
        } else {
          const world = this.screenToWorldFloor(x, y, curPos.y);
          this.callbacks.onStemMove?.(stem.id, world, false);
        }
        return;
      }

      if (this.orbitingCamera) {
        const dx = x - this.lastPointerX;
        const dy = y - this.lastPointerY;
        this.camYaw += dx * 0.009;
        this.camPitch = clamp(this.camPitch + dy * 0.008, 0.18, 1.35);
        this.lastPointerX = x;
        this.lastPointerY = y;
        this.render();
        return;
      }

      const hover = this.hitTestStem(x, y);
      if (hover !== this.hoveredStemId) {
        this.hoveredStemId = hover;
        this.canvas.style.cursor =
          this.toolMode === 'draw-path'
            ? 'crosshair'
            : hover
              ? 'grab'
              : this.viewMode === 'dome3d'
                ? 'move'
                : 'default';
        this.render();
      }
    });

    const endInteraction = (e: PointerEvent) => {
      if (this.canvas.hasPointerCapture(e.pointerId)) {
        this.canvas.releasePointerCapture(e.pointerId);
      }

      if (this.isDrawing && this.selectedStemId) {
        this.isDrawing = false;
        if (this.drawingPath.length >= 3) {
          const simplified = simplifyPolyline3D(this.drawingPath, 0.16);
          this.callbacks.onCustomPathDrawn?.(this.selectedStemId, simplified);
        }
        this.drawingPath = [];
        this.render();
        return;
      }

      if (this.draggingStemId) {
        const stem = this.stems.find((s) => s.id === this.draggingStemId);
        if (stem && !this.draggingElevation) {
          const { x, y } = getPos(e);
          const curPos = this.livePositions[stem.id] ?? stem.position;
          const world = this.screenToWorldFloor(x, y, curPos.y);
          this.callbacks.onStemMove?.(stem.id, world, true);
        }
        this.draggingStemId = null;
        this.draggingElevation = false;
        this.canvas.style.cursor = this.toolMode === 'draw-path' ? 'crosshair' : 'grab';
      }

      if (this.orbitingCamera) {
        this.orbitingCamera = false;
        this.canvas.style.cursor = 'move';
      }
    };

    this.canvas.addEventListener('pointerup', endInteraction);
    this.canvas.addEventListener('pointercancel', endInteraction);

    this.canvas.addEventListener(
      'wheel',
      (e) => {
        const targetId = this.hoveredStemId ?? this.selectedStemId;
        if (!targetId) return;
        e.preventDefault();
        const stem = this.stems.find((s) => s.id === targetId);
        if (!stem) return;
        const curPos = this.livePositions[targetId] ?? stem.position;
        const sph = cartesianToSpherical(curPos);
        const nextEl = clamp(sph.elevationDeg + (e.deltaY < 0 ? 3 : -3), -50, 50);
        this.callbacks.onStemElevation?.(targetId, nextEl);
      },
      { passive: false }
    );
  }

  public render(): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // Rich dark studio backdrop with subtle radial depth glow
    const bgGrad = ctx.createRadialGradient(
      this.width / 2,
      this.height / 2,
      20,
      this.width / 2,
      this.height / 2,
      Math.max(this.width, this.height) * 0.65
    );
    bgGrad.addColorStop(0, '#162033');
    bgGrad.addColorStop(0.55, '#0b1120');
    bgGrad.addColorStop(1, '#060a14');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, this.width, this.height);

    if (this.viewMode === 'polar') {
      this.drawPolarGrid(ctx);
    } else {
      this.drawDomeGrid(ctx);
    }

    this.drawTrajectoryPreviews(ctx);
    this.drawListenerHead(ctx);

    if (this.isDrawing && this.drawingPath.length > 1) {
      this.drawActiveFreehandPath(ctx);
    }

    // Depth-sort stems in 3D mode (farther behind first)
    const sortedStems = [...this.stems].sort((a, b) => {
      const pa = this.project(this.livePositions[a.id] ?? a.position);
      const pb = this.project(this.livePositions[b.id] ?? b.position);
      return pb.depth - pa.depth;
    });

    for (const stem of sortedStems) {
      this.drawStemOrb(ctx, stem);
    }

    // Helper overlay badge
    ctx.fillStyle = 'rgba(148, 163, 184, 0.72)';
    ctx.font = '500 10.5px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    const hint =
      this.toolMode === 'draw-path'
        ? this.width < 480
          ? 'Draw a loop around the listener'
          : 'Draw a loop around the listener for the selected stem'
        : this.viewMode === 'dome3d'
          ? this.width < 480
            ? 'Drag orb to move • Drag space to orbit'
            : 'Drag orb to move • Shift+drag / wheel for height • Drag background to orbit'
          : this.width < 480
            ? 'Drag orb to move • Use Inspector for height'
            : 'Drag orb to move • Shift+drag or wheel for elevation';
    ctx.fillText(hint, this.width / 2, this.height - 8);

    ctx.restore();
  }

  private drawPolarGrid(ctx: CanvasRenderingContext2D): void {
    const { cx, cy, radiusPx, scale } = this.getPolarMetrics();

    // Crosshairs
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx - radiusPx, cy);
    ctx.lineTo(cx + radiusPx, cy);
    ctx.moveTo(cx, cy - radiusPx);
    ctx.lineTo(cx, cy + radiusPx);
    ctx.stroke();

    // Diagonals
    const d = radiusPx * Math.SQRT1_2;
    ctx.setLineDash([4, 6]);
    ctx.beginPath();
    ctx.moveTo(cx - d, cy - d);
    ctx.lineTo(cx + d, cy + d);
    ctx.moveTo(cx + d, cy - d);
    ctx.lineTo(cx - d, cy + d);
    ctx.stroke();
    ctx.setLineDash([]);

    // Distance rings
    for (const r of RINGS_METERS) {
      const rp = r * scale;
      ctx.strokeStyle = r === 5.0 ? 'rgba(56, 189, 248, 0.25)' : 'rgba(148, 163, 184, 0.16)';
      ctx.lineWidth = r === 5.0 ? 1.5 : 1;
      ctx.beginPath();
      ctx.arc(cx, cy, rp, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = 'rgba(148, 163, 184, 0.5)';
      ctx.font = '500 10px Inter, system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(`${r.toFixed(1)}m`, cx + 4, cy - rp + 11);
    }

    // Cardinal labels
    ctx.fillStyle = 'rgba(226, 232, 240, 0.65)';
    ctx.font = '600 10px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('FRONT', cx, cy - radiusPx - 8);
    ctx.fillText('BEHIND', cx, cy + radiusPx + 15);
    ctx.textAlign = 'right';
    ctx.fillText('LEFT', cx - radiusPx - 8, cy + 4);
    ctx.textAlign = 'left';
    ctx.fillText('RIGHT', cx + radiusPx + 8, cy + 4);
  }

  private drawDomeGrid(ctx: CanvasRenderingContext2D): void {
    const segs = 64;
    for (const r of [1.5, 3.0, 5.0]) {
      ctx.strokeStyle = r === 5.0 ? 'rgba(56, 189, 248, 0.28)' : 'rgba(148, 163, 184, 0.15)';
      ctx.lineWidth = r === 5.0 ? 1.5 : 1;
      ctx.beginPath();
      for (let i = 0; i <= segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        const p = this.project({ x: Math.sin(a) * r, y: 0, z: -Math.cos(a) * r });
        if (i === 0) ctx.moveTo(p.sx, p.sy);
        else ctx.lineTo(p.sx, p.sy);
      }
      ctx.stroke();
    }

    // Upper hemisphere meridian arcs
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.11)';
    ctx.lineWidth = 1;
    for (const azDeg of [0, 90]) {
      const az = (azDeg * Math.PI) / 180;
      ctx.beginPath();
      for (let i = 0; i <= 32; i++) {
        const el = (i / 32) * Math.PI;
        const p = this.project({
          x: Math.cos(el) * Math.sin(az) * 5.0,
          y: Math.sin(el) * 3.0,
          z: -Math.cos(el) * Math.cos(az) * 5.0,
        });
        if (i === 0) ctx.moveTo(p.sx, p.sy);
        else ctx.lineTo(p.sx, p.sy);
      }
      ctx.stroke();
    }

    // Cardinal floor labels
    ctx.fillStyle = 'rgba(226, 232, 240, 0.72)';
    ctx.font = '600 10px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    const labels: Array<[string, Vec3]> = [
      ['FRONT', { x: 0, y: 0, z: -5.5 }],
      ['BEHIND', { x: 0, y: 0, z: 5.5 }],
      ['LEFT', { x: -5.5, y: 0, z: 0 }],
      ['RIGHT', { x: 5.5, y: 0, z: 0 }],
    ];
    for (const [text, pos] of labels) {
      const p = this.project(pos);
      ctx.fillText(text, p.sx, p.sy + 3);
    }
  }

  private drawListenerHead(ctx: CanvasRenderingContext2D): void {
    const p = this.project({ x: 0, y: 0, z: 0 });
    const s = p.scale;

    ctx.save();
    ctx.translate(p.sx, p.sy);

    // Subtle listener glow
    const glow = ctx.createRadialGradient(0, 0, 4, 0, 0, 32 * s);
    glow.addColorStop(0, 'rgba(56, 189, 248, 0.28)');
    glow.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, 32 * s, 0, Math.PI * 2);
    ctx.fill();

    // Nose pointer facing up (-Z)
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.moveTo(0, -21 * s);
    ctx.lineTo(-5 * s, -12 * s);
    ctx.lineTo(5 * s, -12 * s);
    ctx.closePath();
    ctx.fill();

    // Ears (headphones silhouette)
    ctx.fillStyle = '#334155';
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(-18 * s, -6 * s, 6 * s, 12 * s, 3 * s);
    ctx.roundRect(12 * s, -6 * s, 6 * s, 12 * s, 3 * s);
    ctx.fill();
    ctx.stroke();

    // Head circle
    ctx.fillStyle = '#1e293b';
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(0, 0, 13 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.restore();
  }

  private drawTrajectoryPreviews(ctx: CanvasRenderingContext2D): void {
    for (const stem of this.stems) {
      if (stem.muted || stem.motion.type === 'static') continue;
      const isSelected = stem.id === this.selectedStemId;

      const preview = sampleTrajectoryPreview(stem, this.currentTimeSec, 14, 72, this.bpm);
      if (preview.length > 1) {
        ctx.save();
        ctx.strokeStyle = stem.color;
        ctx.globalAlpha = isSelected ? 0.42 : 0.16;
        ctx.lineWidth = isSelected ? 2 : 1.25;
        ctx.setLineDash(isSelected ? [] : [4, 5]);
        ctx.beginPath();
        preview.forEach((pt, idx) => {
          const p = this.project(pt);
          if (idx === 0) ctx.moveTo(p.sx, p.sy);
          else ctx.lineTo(p.sx, p.sy);
        });
        ctx.stroke();
        ctx.restore();
      }

      // Live motion ghost trail
      const trail = this.trails.get(stem.id);
      if (trail && trail.length > 2) {
        for (let i = 1; i < trail.length; i++) {
          const p0 = this.project(trail[i - 1]);
          const p1 = this.project(trail[i]);
          ctx.save();
          ctx.strokeStyle = stem.color;
          ctx.globalAlpha = (i / trail.length) * (isSelected ? 0.72 : 0.35);
          ctx.lineWidth = (i / trail.length) * 3.5;
          ctx.beginPath();
          ctx.moveTo(p0.sx, p0.sy);
          ctx.lineTo(p1.sx, p1.sy);
          ctx.stroke();
          ctx.restore();
        }
      }
    }
  }

  private drawActiveFreehandPath(ctx: CanvasRenderingContext2D): void {
    const selected = this.stems.find((s) => s.id === this.selectedStemId);
    ctx.save();
    ctx.strokeStyle = selected?.color ?? '#38bdf8';
    ctx.lineWidth = 3;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    this.drawingPath.forEach((pt, i) => {
      const p = this.project(pt);
      if (i === 0) ctx.moveTo(p.sx, p.sy);
      else ctx.lineTo(p.sx, p.sy);
    });
    ctx.stroke();
    ctx.restore();
  }

  private drawStemOrb(ctx: CanvasRenderingContext2D, stem: StemSpatialConfig): void {
    const pos = this.livePositions[stem.id] ?? stem.position;
    const p = this.project(pos);
    const level = this.liveLevels[stem.id] ?? 0;
    const isSelected = stem.id === this.selectedStemId;
    const isHovered = stem.id === this.hoveredStemId;
    const sph = cartesianToSpherical(pos);

    const anySolo = this.stems.some((s) => s.solo);
    const audible = !stem.muted && (!anySolo || stem.solo);

    ctx.save();
    ctx.globalAlpha = audible ? 1.0 : 0.35;

    // 3D drop-line to floor plane (always visible in dome3d when elevated)
    if (this.viewMode === 'dome3d' && Math.abs(pos.y) > 0.08) {
      const floorPt = this.project({ x: pos.x, y: 0, z: pos.z });
      ctx.strokeStyle = stem.color;
      ctx.globalAlpha = audible ? 0.38 : 0.14;
      ctx.lineWidth = 1.25;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(p.sx, p.sy);
      ctx.lineTo(floorPt.sx, floorPt.sy);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = stem.color;
      ctx.beginPath();
      ctx.arc(floorPt.sx, floorPt.sy, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = audible ? 1.0 : 0.35;
    }

    // Stereo spread wedge in polar view for selected/hovered stem
    if (this.viewMode === 'polar' && stem.spreadDeg > 2 && (isSelected || isHovered)) {
      const halfSpread = (stem.spreadDeg * 0.5 * Math.PI) / 180;
      const baseAngle = Math.atan2(pos.z, pos.x);
      const { cx, cy, scale } = this.getPolarMetrics();
      const rPx = Math.max(12, Math.hypot(pos.x, pos.z) * scale);
      ctx.fillStyle = stem.color;
      ctx.globalAlpha = 0.1;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, rPx, baseAngle - halfSpread, baseAngle + halfSpread);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = audible ? 1.0 : 0.35;
    }

    // Pulsing RMS halo
    const baseR = (isSelected ? 15 : 12.5) * p.scale;
    const haloR = baseR + level * 22 * p.scale;
    if (audible && level > 0.02) {
      const grad = ctx.createRadialGradient(p.sx, p.sy, baseR * 0.4, p.sx, p.sy, haloR);
      grad.addColorStop(0, stem.color + '88');
      grad.addColorStop(1, stem.color + '00');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(p.sx, p.sy, haloR, 0, Math.PI * 2);
      ctx.fill();
    }

    // Selection ring
    if (isSelected || isHovered) {
      ctx.strokeStyle = isSelected ? '#ffffff' : stem.color;
      ctx.lineWidth = isSelected ? 2.2 : 1.5;
      ctx.beginPath();
      ctx.arc(p.sx, p.sy, baseR + 4.5, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Core stem orb
    ctx.fillStyle = stem.color;
    ctx.beginPath();
    ctx.arc(p.sx, p.sy, baseR, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(15, 23, 42, 0.75)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Inner specular dot
    ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.beginPath();
    ctx.arc(p.sx - baseR * 0.28, p.sy - baseR * 0.28, baseR * 0.26, 0, Math.PI * 2);
    ctx.fill();

    // Label pill + elevation badge (remains legible even when stems cross paths)
    ctx.font = `${isSelected ? '700' : '600'} 11px Inter, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    const labelText = stem.name;
    const labelY = p.sy - baseR - 9;
    const metrics = ctx.measureText(labelText);
    const pillPadX = 6;
    const pillW = metrics.width + pillPadX * 2;
    const pillH = 16;
    ctx.fillStyle = isSelected ? 'rgba(15, 23, 42, 0.94)' : 'rgba(6, 10, 20, 0.78)';
    ctx.beginPath();
    ctx.roundRect(p.sx - pillW / 2, labelY - 12, pillW, pillH, 5);
    ctx.fill();
    if (isSelected) {
      ctx.strokeStyle = stem.color;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(labelText, p.sx, labelY);
    if (Math.abs(sph.elevationDeg) >= 2) {
      ctx.font = '500 9.5px Inter, system-ui, sans-serif';
      ctx.fillStyle = '#cbd5e1';
      ctx.fillText(`${sph.elevationDeg > 0 ? '+' : ''}${Math.round(sph.elevationDeg)}°`, p.sx, p.sy + baseR + 13);
    }

    ctx.restore();
  }

  public dispose(): void {
    this.resizeObserver.disconnect();
    this.canvas.remove();
  }
}

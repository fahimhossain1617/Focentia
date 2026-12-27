'use client';

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  GitBranch,
  Lightbulb,
  Maximize2,
  RotateCcw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  DiagramSpec,
  GloryDiagramEdge,
  GloryDiagramLayout,
  GloryDiagramNode,
} from '@/types/glory';
import { useSubViewBack } from '@/hooks/useSubViewBack';
import { splitWordsPreserveWhitespace, usePrefersReducedMotion } from './GloryWordReveal';
import styles from './glory-rendering.module.css';

const VALID_LAYOUTS = new Set<GloryDiagramLayout>(['tree', 'converging', 'roadmap']);
const MAX_NODES = 40;
const MAX_EDGES = 80;
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 2.4;
const ZOOM_STEP = 0.2;

/**
 * Strictly validates model-produced JSON into a safe DiagramSpec.
 * NEVER trusts model-written SVG.
 */
export function parseAndValidateDiagramSpec(rawJson: string): DiagramSpec | null {
  if (typeof rawJson !== 'string') return null;
  const trimmed = rawJson.trim();
  if (!trimmed || trimmed.length > 50_000) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return null;
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const obj = parsed as Record<string, unknown>;

  if (typeof obj.layout !== 'string' || !VALID_LAYOUTS.has(obj.layout as GloryDiagramLayout)) {
    return null;
  }
  const layout = obj.layout as GloryDiagramLayout;

  if (typeof obj.title !== 'string' || !obj.title.trim()) {
    return null;
  }
  const title = obj.title.trim().normalize('NFC');

  if (obj.subtitle !== undefined && typeof obj.subtitle !== 'string') return null;
  if (obj.memoryTrick !== undefined && typeof obj.memoryTrick !== 'string') return null;
  if (obj.followUp !== undefined && typeof obj.followUp !== 'string') return null;

  if (!Array.isArray(obj.nodes) || obj.nodes.length === 0 || obj.nodes.length > MAX_NODES) {
    return null;
  }

  const seenIds = new Set<string>();
  const nodes: GloryDiagramNode[] = [];

  for (const item of obj.nodes) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
    const rawNode = item as Record<string, unknown>;
    if (typeof rawNode.id !== 'string' || !rawNode.id.trim()) return null;
    if (typeof rawNode.label !== 'string' || !rawNode.label.trim()) return null;

    const id = rawNode.id.trim();
    if (seenIds.has(id)) return null;
    seenIds.add(id);

    const node: GloryDiagramNode = {
      id,
      label: rawNode.label.trim().normalize('NFC'),
    };
    if (typeof rawNode.subtitle === 'string' && rawNode.subtitle.trim()) {
      node.subtitle = rawNode.subtitle.trim().normalize('NFC');
    }
    if (typeof rawNode.group === 'string' && rawNode.group.trim()) {
      node.group = rawNode.group.trim().normalize('NFC');
    }
    if (typeof rawNode.order === 'number' && Number.isFinite(rawNode.order)) {
      node.order = rawNode.order;
    }
    if (typeof rawNode.accent === 'boolean') {
      node.accent = rawNode.accent;
    }
    nodes.push(node);
  }

  const edges: GloryDiagramEdge[] = [];
  if (obj.edges !== undefined) {
    if (!Array.isArray(obj.edges) || obj.edges.length > MAX_EDGES) return null;
    for (const item of obj.edges) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
      const rawEdge = item as Record<string, unknown>;
      if (typeof rawEdge.from !== 'string' || typeof rawEdge.to !== 'string') return null;
      const from = rawEdge.from.trim();
      const to = rawEdge.to.trim();
      if (!seenIds.has(from) || !seenIds.has(to)) return null;

      const edge: GloryDiagramEdge = { from, to };
      if (typeof rawEdge.label === 'string' && rawEdge.label.trim()) {
        edge.label = rawEdge.label.trim().normalize('NFC');
      }
      edges.push(edge);
    }
  }

  const spec: DiagramSpec = {
    layout,
    title,
    nodes,
    edges,
  };
  if (typeof obj.subtitle === 'string' && obj.subtitle.trim()) {
    spec.subtitle = obj.subtitle.trim().normalize('NFC');
  }
  if (typeof obj.memoryTrick === 'string' && obj.memoryTrick.trim()) {
    spec.memoryTrick = obj.memoryTrick.trim().normalize('NFC');
  }
  if (typeof obj.followUp === 'string' && obj.followUp.trim()) {
    spec.followUp = obj.followUp.trim().normalize('NFC');
  }

  return spec;
}

/**
 * Wraps SVG label text strictly on whitespace so Bangla conjuncts never break.
 */
function wrapSvgLines(text: string, maxChars: number, maxLines = 3): string[] {
  const words = splitWordsPreserveWhitespace(text.trim())
    .filter((w) => w && !/^\s+$/.test(w));
  if (words.length === 0) return [''];

  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= maxChars) {
      current = `${current} ${word}`;
    } else {
      lines.push(current);
      if (lines.length >= maxLines) {
        const last = lines[lines.length - 1];
        lines[lines.length - 1] = last.length > maxChars - 1 ? `${last.slice(0, maxChars - 1)}…` : `${last}…`;
        return lines;
      }
      current = word;
    }
  }

  if (current) lines.push(current);
  return lines;
}

interface PositionedNode {
  node: GloryDiagramNode;
  x: number;
  y: number;
  w: number;
  h: number;
  labelLines: string[];
  subtitleLines: string[];
  stepNumber?: number;
}

interface ComputedEdge {
  key: string;
  d: string;
  label?: string;
  labelX?: number;
  labelY?: number;
  hasArrow?: boolean;
}

interface DiagramLayoutResult {
  width: number;
  height: number;
  nodes: PositionedNode[];
  edges: ComputedEdge[];
}

function measureNode(
  node: GloryDiagramNode,
  boxWidth: number,
  maxLabelChars: number,
  maxSubChars: number,
  extraTop = 0
): { w: number; h: number; labelLines: string[]; subtitleLines: string[] } {
  const labelLines = wrapSvgLines(node.label, maxLabelChars, 3);
  const subtitleLines = node.subtitle ? wrapSvgLines(node.subtitle, maxSubChars, 2) : [];
  const h =
    20 +
    extraTop +
    labelLines.length * 16 +
    (subtitleLines.length > 0 ? 5 + subtitleLines.length * 13 : 0);
  return { w: boxWidth, h: Math.max(46, h), labelLines, subtitleLines };
}

function computeTreeLayout(spec: DiagramSpec, isCompact: boolean): DiagramLayoutResult {
  const incoming = new Map<string, number>();
  const children = new Map<string, string[]>();
  for (const n of spec.nodes) {
    incoming.set(n.id, 0);
    children.set(n.id, []);
  }
  for (const e of spec.edges) {
    incoming.set(e.to, (incoming.get(e.to) || 0) + 1);
    children.get(e.from)?.push(e.to);
  }

  const roots = spec.nodes.filter((n) => (incoming.get(n.id) || 0) === 0).map((n) => n.id);
  if (roots.length === 0) roots.push(spec.nodes[0].id);

  // BFS depth assignment (cycle-safe)
  const depthMap = new Map<string, number>();
  const queue: Array<{ id: string; depth: number }> = roots.map((id) => ({ id, depth: 0 }));
  for (const r of roots) depthMap.set(r, 0);

  let maxDepth = 0;
  while (queue.length > 0) {
    const item = queue.shift()!;
    maxDepth = Math.max(maxDepth, item.depth);
    for (const next of children.get(item.id) || []) {
      if (!depthMap.has(next)) {
        depthMap.set(next, item.depth + 1);
        queue.push({ id: next, depth: item.depth + 1 });
      }
    }
  }

  // Place any unreachable nodes cleanly at depth maxDepth + 1
  for (const n of spec.nodes) {
    if (!depthMap.has(n.id)) {
      depthMap.set(n.id, Math.min(maxDepth + 1, 5));
    }
  }

  const levels = new Map<number, GloryDiagramNode[]>();
  for (const n of spec.nodes) {
    const d = depthMap.get(n.id) || 0;
    const arr = levels.get(d) || [];
    arr.push(n);
    levels.set(d, arr);
  }

  const sortedDepths = Array.from(levels.keys()).sort((a, b) => a - b);
  const pad = 20;
  const nodeMap = new Map<string, PositionedNode>();
  const positioned: PositionedNode[] = [];

  if (isCompact) {
    // Portrait top-to-bottom layout for < 640px phone screens
    const gapX = 12;
    const gapY = 38;
    const maxCanvasW = 320;
    let cursorY = pad;
    let maxRowW = 0;

    for (const d of sortedDepths) {
      const rowNodes = levels.get(d) || [];
      const cols = Math.min(rowNodes.length, 2);
      const boxW = cols === 1 ? Math.min(256, maxCanvasW - pad * 2) : Math.floor((maxCanvasW - gapX) / 2);
      const maxChars = cols === 1 ? 28 : 16;

      for (let i = 0; i < rowNodes.length; i += cols) {
        const chunk = rowNodes.slice(i, i + cols);
        const measured = chunk.map((n) => measureNode(n, boxW, maxChars, maxChars + 2));
        const rowH = Math.max(...measured.map((m) => m.h));
        const totalRowW = chunk.length * boxW + (chunk.length - 1) * gapX;
        maxRowW = Math.max(maxRowW, totalRowW);
        const startX = (maxCanvasW - totalRowW) / 2;

        chunk.forEach((n, idx) => {
          const m = measured[idx];
          const p: PositionedNode = {
            node: n,
            x: startX + idx * (boxW + gapX),
            y: cursorY + (rowH - m.h) / 2,
            w: m.w,
            h: m.h,
            labelLines: m.labelLines,
            subtitleLines: m.subtitleLines,
          };
          positioned.push(p);
          nodeMap.set(n.id, p);
        });

        cursorY += rowH + (i + cols < rowNodes.length ? 16 : gapY);
      }
    }

    const totalW = Math.max(maxCanvasW, maxRowW + pad * 2);
    const totalH = cursorY - gapY + pad;

    const edges: ComputedEdge[] = spec.edges.map((e, idx) => {
      const a = nodeMap.get(e.from)!;
      const b = nodeMap.get(e.to)!;
      const x1 = a.x + a.w / 2;
      const y1 = a.y + a.h;
      const x2 = b.x + b.w / 2;
      const y2 = b.y;
      const midY = (y1 + y2) / 2;
      const d = `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`;
      return {
        key: `${e.from}-${e.to}-${idx}`,
        d,
        label: e.label,
        labelX: (x1 + x2) / 2,
        labelY: midY - 4,
        hasArrow: true,
      };
    });

    return { width: totalW, height: Math.max(120, totalH), nodes: positioned, edges };
  }

  // Wide horizontal left-to-right tree for desktop/tablet >= 640px
  const colW = 168;
  const gapX = 56;
  const gapY = 18;
  const colHeights = sortedDepths.map((d) => {
    const list = levels.get(d) || [];
    const sum = list.reduce((acc, n) => acc + measureNode(n, colW, 20, 22).h, 0);
    return sum + Math.max(0, list.length - 1) * gapY;
  });
  const maxColH = Math.max(...colHeights, 80);

  sortedDepths.forEach((d, depthIdx) => {
    const list = levels.get(d) || [];
    const colH = colHeights[depthIdx];
    let y = pad + (maxColH - colH) / 2;
    const x = pad + depthIdx * (colW + gapX);

    for (const n of list) {
      const m = measureNode(n, colW, 20, 22);
      const p: PositionedNode = {
        node: n,
        x,
        y,
        w: m.w,
        h: m.h,
        labelLines: m.labelLines,
        subtitleLines: m.subtitleLines,
      };
      positioned.push(p);
      nodeMap.set(n.id, p);
      y += m.h + gapY;
    }
  });

  const totalW = pad * 2 + sortedDepths.length * colW + Math.max(0, sortedDepths.length - 1) * gapX;
  const totalH = pad * 2 + maxColH;

  const edges: ComputedEdge[] = spec.edges.map((e, idx) => {
    const a = nodeMap.get(e.from)!;
    const b = nodeMap.get(e.to)!;
    const goingRight = b.x >= a.x;
    const x1 = goingRight ? a.x + a.w : a.x;
    const y1 = a.y + a.h / 2;
    const x2 = goingRight ? b.x : b.x + b.w;
    const y2 = b.y + b.h / 2;
    const midX = (x1 + x2) / 2;
    const d = `M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`;
    return {
      key: `${e.from}-${e.to}-${idx}`,
      d,
      label: e.label,
      labelX: midX,
      labelY: (y1 + y2) / 2 - 5,
      hasArrow: true,
    };
  });

  return { width: totalW, height: totalH, nodes: positioned, edges };
}

function computeConvergingLayout(spec: DiagramSpec, isCompact: boolean): DiagramLayoutResult {
  // Choose central accent hub node: explicit accent -> highest in-degree -> first node
  const inDegree = new Map<string, number>();
  for (const n of spec.nodes) inDegree.set(n.id, 0);
  for (const e of spec.edges) inDegree.set(e.to, (inDegree.get(e.to) || 0) + 1);

  let hub = spec.nodes.find((n) => n.accent);
  if (!hub) {
    hub = [...spec.nodes].sort((a, b) => (inDegree.get(b.id) || 0) - (inDegree.get(a.id) || 0))[0];
  }
  const spokes = spec.nodes.filter((n) => n.id !== hub!.id);
  const pad = 20;
  const nodeMap = new Map<string, PositionedNode>();
  const positioned: PositionedNode[] = [];

  if (isCompact) {
    const canvasW = 320;
    const boxW = Math.min(142, Math.floor((canvasW - 12) / 2));
    const hubW = Math.min(230, canvasW - 24);
    const gapX = 12;
    const gapY = 14;
    const topSpokes = spokes.slice(0, Math.ceil(spokes.length / 2));
    const bottomSpokes = spokes.slice(Math.ceil(spokes.length / 2));

    let cursorY = pad;

    const placePairRows = (items: GloryDiagramNode[]) => {
      for (let i = 0; i < items.length; i += 2) {
        const chunk = items.slice(i, i + 2);
        const w = chunk.length === 1 ? Math.min(220, canvasW - 24) : boxW;
        const measured = chunk.map((n) => measureNode(n, w, chunk.length === 1 ? 24 : 15, chunk.length === 1 ? 26 : 16));
        const rowH = Math.max(...measured.map((m) => m.h));
        const rowW = chunk.length * w + (chunk.length - 1) * gapX;
        const startX = (canvasW - rowW) / 2;

        chunk.forEach((n, idx) => {
          const m = measured[idx];
          const p: PositionedNode = {
            node: n,
            x: startX + idx * (w + gapX),
            y: cursorY + (rowH - m.h) / 2,
            w: m.w,
            h: m.h,
            labelLines: m.labelLines,
            subtitleLines: m.subtitleLines,
          };
          positioned.push(p);
          nodeMap.set(n.id, p);
        });
        cursorY += rowH + gapY;
      }
    };

    if (topSpokes.length > 0) {
      placePairRows(topSpokes);
      cursorY += 20;
    }

    const hubM = measureNode(hub, hubW, 24, 28);
    const hubPos: PositionedNode = {
      node: { ...hub, accent: true },
      x: (canvasW - hubM.w) / 2,
      y: cursorY,
      w: hubM.w,
      h: hubM.h,
      labelLines: hubM.labelLines,
      subtitleLines: hubM.subtitleLines,
    };
    positioned.push(hubPos);
    nodeMap.set(hub.id, hubPos);
    cursorY += hubM.h;

    if (bottomSpokes.length > 0) {
      cursorY += 34;
      placePairRows(bottomSpokes);
      cursorY -= gapY;
    }

    const totalH = cursorY + pad;
    const rawEdges: GloryDiagramEdge[] =
      spec.edges.length > 0
        ? spec.edges
        : spokes.map((s) => ({ from: s.id, to: hub!.id }));

    const edges: ComputedEdge[] = rawEdges.map((e, idx) => {
      const a = nodeMap.get(e.from)!;
      const b = nodeMap.get(e.to)!;
      const downward = b.y >= a.y;
      const x1 = a.x + a.w / 2;
      const y1 = downward ? a.y + a.h : a.y;
      const x2 = b.x + b.w / 2;
      const y2 = downward ? b.y : b.y + b.h;
      const midY = (y1 + y2) / 2;
      return {
        key: `${e.from}-${e.to}-${idx}`,
        d: `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`,
        label: e.label,
        labelX: (x1 + x2) / 2,
        labelY: midY - 4,
        hasArrow: false,
      };
    });

    return { width: canvasW, height: Math.max(140, totalH), nodes: positioned, edges };
  }

  // Wide horizontal converging mind-map (spokes left & right curving into central accent hub)
  const spokeW = 160;
  const hubW = 186;
  const gapX = 68;
  const gapY = 16;
  const half = Math.ceil(spokes.length / 2);
  const leftSpokes = spokes.slice(0, half);
  const rightSpokes = spokes.slice(half);

  const measureColHeight = (items: GloryDiagramNode[]) =>
    items.reduce((acc, n) => acc + measureNode(n, spokeW, 18, 20).h, 0) +
    Math.max(0, items.length - 1) * gapY;

  const hubM = measureNode(hub, hubW, 20, 22);
  const leftH = measureColHeight(leftSpokes);
  const rightH = measureColHeight(rightSpokes);
  const maxH = Math.max(leftH, rightH, hubM.h, 96);

  const hasLeft = leftSpokes.length > 0;
  const hasRight = rightSpokes.length > 0;
  const hubX = pad + (hasLeft ? spokeW + gapX : 0);
  const hubPos: PositionedNode = {
    node: { ...hub, accent: true },
    x: hubX,
    y: pad + (maxH - hubM.h) / 2,
    w: hubM.w,
    h: hubM.h,
    labelLines: hubM.labelLines,
    subtitleLines: hubM.subtitleLines,
  };
  positioned.push(hubPos);
  nodeMap.set(hub.id, hubPos);

  let ly = pad + (maxH - leftH) / 2;
  for (const s of leftSpokes) {
    const m = measureNode(s, spokeW, 18, 20);
    const p: PositionedNode = {
      node: s,
      x: pad,
      y: ly,
      w: m.w,
      h: m.h,
      labelLines: m.labelLines,
      subtitleLines: m.subtitleLines,
    };
    positioned.push(p);
    nodeMap.set(s.id, p);
    ly += m.h + gapY;
  }

  let ry = pad + (maxH - rightH) / 2;
  const rightX = hubX + hubW + gapX;
  for (const s of rightSpokes) {
    const m = measureNode(s, spokeW, 18, 20);
    const p: PositionedNode = {
      node: s,
      x: rightX,
      y: ry,
      w: m.w,
      h: m.h,
      labelLines: m.labelLines,
      subtitleLines: m.subtitleLines,
    };
    positioned.push(p);
    nodeMap.set(s.id, p);
    ry += m.h + gapY;
  }

  const totalW = pad * 2 + hubW + (hasLeft ? spokeW + gapX : 0) + (hasRight ? spokeW + gapX : 0);
  const totalH = pad * 2 + maxH;

  const rawEdges: GloryDiagramEdge[] =
    spec.edges.length > 0
      ? spec.edges
      : spokes.map((s) => ({ from: s.id, to: hub!.id }));

  const edges: ComputedEdge[] = rawEdges.map((e, idx) => {
    const a = nodeMap.get(e.from)!;
    const b = nodeMap.get(e.to)!;
    const aCenterX = a.x + a.w / 2;
    const bCenterX = b.x + b.w / 2;
    const goingRight = bCenterX >= aCenterX;
    const x1 = goingRight ? a.x + a.w : a.x;
    const y1 = a.y + a.h / 2;
    const x2 = goingRight ? b.x : b.x + b.w;
    const y2 = b.y + b.h / 2;
    const ctrlOffset = Math.max(28, Math.abs(x2 - x1) * 0.45);
    const cx1 = goingRight ? x1 + ctrlOffset : x1 - ctrlOffset;
    const cx2 = goingRight ? x2 - ctrlOffset : x2 + ctrlOffset;
    return {
      key: `${e.from}-${e.to}-${idx}`,
      d: `M ${x1} ${y1} C ${cx1} ${y1}, ${cx2} ${y2}, ${x2} ${y2}`,
      label: e.label,
      labelX: (x1 + x2) / 2,
      labelY: (y1 + y2) / 2 - 5,
      hasArrow: false,
    };
  });

  return { width: totalW, height: totalH, nodes: positioned, edges };
}

function computeRoadmapLayout(spec: DiagramSpec, isCompact: boolean): DiagramLayoutResult {
  const ordered = [...spec.nodes]
    .map((node, index) => ({ node, index }))
    .sort((a, b) => {
      const ao = a.node.order ?? a.index + 1;
      const bo = b.node.order ?? b.index + 1;
      if (ao !== bo) return ao - bo;
      return a.index - b.index;
    })
    .map((item) => item.node);

  const pad = 20;
  const nodeMap = new Map<string, PositionedNode>();
  const positioned: PositionedNode[] = [];

  if (isCompact) {
    // Vertical stacked roadmap with sequence badges for 360px phones
    const canvasW = 320;
    const boxW = canvasW - pad * 2;
    const gapY = 30;
    let cursorY = pad;

    ordered.forEach((n, idx) => {
      const m = measureNode(n, boxW, 28, 30, 6);
      const p: PositionedNode = {
        node: n,
        x: pad,
        y: cursorY,
        w: m.w,
        h: m.h,
        labelLines: m.labelLines,
        subtitleLines: m.subtitleLines,
        stepNumber: n.order ?? idx + 1,
      };
      positioned.push(p);
      nodeMap.set(n.id, p);
      cursorY += m.h + gapY;
    });

    const totalH = cursorY - gapY + pad;
    const edges: ComputedEdge[] = [];
    for (let i = 0; i < positioned.length - 1; i++) {
      const a = positioned[i];
      const b = positioned[i + 1];
      const x = a.x + a.w / 2;
      const explicit = spec.edges.find((e) => e.from === a.node.id && e.to === b.node.id);
      edges.push({
        key: `rm-${a.node.id}-${b.node.id}-${i}`,
        d: `M ${x} ${a.y + a.h} L ${x} ${b.y - 2}`,
        label: explicit?.label,
        labelX: x + 8,
        labelY: (a.y + a.h + b.y) / 2 + 3,
        hasArrow: true,
      });
    }

    return { width: canvasW, height: Math.max(120, totalH), nodes: positioned, edges };
  }

  // Horizontal roadmap (wraps cleanly into rows of max 4 steps)
  const perRow = Math.min(ordered.length, 4);
  const boxW = 152;
  const gapX = 36;
  const gapY = 44;
  let cursorY = pad;
  let maxRowW = 0;

  for (let i = 0; i < ordered.length; i += perRow) {
    const chunk = ordered.slice(i, i + perRow);
    const measured = chunk.map((n) => measureNode(n, boxW, 18, 20, 6));
    const rowH = Math.max(...measured.map((m) => m.h));
    const rowW = chunk.length * boxW + Math.max(0, chunk.length - 1) * gapX;
    maxRowW = Math.max(maxRowW, rowW);

    chunk.forEach((n, colIdx) => {
      const m = measured[colIdx];
      const p: PositionedNode = {
        node: n,
        x: pad + colIdx * (boxW + gapX),
        y: cursorY + (rowH - m.h) / 2,
        w: m.w,
        h: m.h,
        labelLines: m.labelLines,
        subtitleLines: m.subtitleLines,
        stepNumber: n.order ?? i + colIdx + 1,
      };
      positioned.push(p);
      nodeMap.set(n.id, p);
    });

    cursorY += rowH + gapY;
  }

  const totalW = pad * 2 + maxRowW;
  const totalH = cursorY - gapY + pad;

  const edges: ComputedEdge[] = [];
  for (let i = 0; i < positioned.length - 1; i++) {
    const a = positioned[i];
    const b = positioned[i + 1];
    const sameRow = Math.abs(a.y - b.y) < 30;
    const explicit = spec.edges.find((e) => e.from === a.node.id && e.to === b.node.id);

    if (sameRow) {
      const x1 = a.x + a.w;
      const y1 = a.y + a.h / 2;
      const x2 = b.x - 2;
      const y2 = b.y + b.h / 2;
      edges.push({
        key: `rm-${a.node.id}-${b.node.id}-${i}`,
        d: `M ${x1} ${y1} L ${x2} ${y2}`,
        label: explicit?.label,
        labelX: (x1 + x2) / 2,
        labelY: y1 - 6,
        hasArrow: true,
      });
    } else {
      const x1 = a.x + a.w / 2;
      const y1 = a.y + a.h;
      const x2 = b.x + b.w / 2;
      const y2 = b.y - 2;
      const midY = (y1 + y2) / 2;
      edges.push({
        key: `rm-${a.node.id}-${b.node.id}-${i}`,
        d: `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`,
        label: explicit?.label,
        labelX: (x1 + x2) / 2,
        labelY: midY - 4,
        hasArrow: true,
      });
    }
  }

  return { width: totalW, height: totalH, nodes: positioned, edges };
}

function DiagramSvgCanvas({
  spec,
  isCompact,
  zoom,
  reducedMotion,
  markerId,
}: {
  spec: DiagramSpec;
  isCompact: boolean;
  zoom: number;
  reducedMotion: boolean;
  markerId: string;
}) {
  const layout = useMemo(() => {
    if (spec.layout === 'converging') return computeConvergingLayout(spec, isCompact);
    if (spec.layout === 'roadmap') return computeRoadmapLayout(spec, isCompact);
    return computeTreeLayout(spec, isCompact);
  }, [spec, isCompact]);

  const scaledW = Math.round(layout.width * zoom);
  const scaledH = Math.round(layout.height * zoom);

  return (
    <svg
      role="img"
      aria-label={spec.title}
      viewBox={`0 0 ${layout.width} ${layout.height}`}
      width={scaledW}
      height={scaledH}
      className={styles.diagramSvg}
      style={{
        width: zoom === 1 ? '100%' : `${scaledW}px`,
        maxWidth: zoom <= 1 ? `${layout.width}px` : 'none',
        height: 'auto',
      }}
    >
      <defs>
        <marker
          id={markerId}
          viewBox="0 0 10 10"
          refX="8.5"
          refY="5"
          markerWidth="6.5"
          markerHeight="6.5"
          orient="auto-start-reverse"
        >
          <path d="M 0 1.2 L 9 5 L 0 8.8 z" fill="var(--secondary)" />
        </marker>
      </defs>

      {/* Connector edges drawn below nodes */}
      <g>
        {layout.edges.map((edge, idx) => (
          <g key={edge.key}>
            <path
              d={edge.d}
              fill="none"
              stroke="var(--secondary)"
              strokeWidth={1.85}
              strokeLinecap="round"
              pathLength={reducedMotion ? undefined : 1}
              markerEnd={edge.hasArrow ? `url(#${markerId})` : undefined}
              className={reducedMotion ? undefined : styles.diagramEdgeDraw}
              style={reducedMotion ? undefined : { animationDelay: `${Math.min(idx * 55, 320)}ms` }}
            />
            {edge.label && edge.labelX !== undefined && edge.labelY !== undefined && (
              <text
                x={edge.labelX}
                y={edge.labelY}
                textAnchor="middle"
                fontSize={10}
                fontWeight={500}
                fill="var(--text-muted)"
              >
                {edge.label}
              </text>
            )}
          </g>
        ))}
      </g>

      {/* Nodes */}
      <g>
        {layout.nodes.map((p) => {
          const isAccent = Boolean(p.node.accent);
          const fill = isAccent ? 'var(--primary)' : 'var(--surface)';
          const stroke = isAccent ? 'var(--primary)' : 'var(--border)';
          const textFill = isAccent ? 'var(--on-primary)' : 'var(--text)';
          const subFill = isAccent ? 'var(--primary-soft)' : 'var(--text-muted)';

          const totalTextH =
            p.labelLines.length * 16 +
            (p.subtitleLines.length > 0 ? 5 + p.subtitleLines.length * 13 : 0);
          const textStartY = p.y + (p.h - totalTextH) / 2 + 12 + (p.stepNumber !== undefined ? 4 : 0);

          return (
            <g key={p.node.id}>
              <rect
                x={p.x}
                y={p.y}
                width={p.w}
                height={p.h}
                rx={11}
                ry={11}
                fill={fill}
                stroke={stroke}
                strokeWidth={isAccent ? 2 : 1.25}
              />

              {p.stepNumber !== undefined && (
                <g>
                  <circle
                    cx={p.x + 16}
                    cy={p.y}
                    r={10.5}
                    fill="var(--primary)"
                    stroke="var(--surface)"
                    strokeWidth={2}
                  />
                  <text
                    x={p.x + 16}
                    y={p.y + 3.5}
                    textAnchor="middle"
                    fontSize={10}
                    fontWeight={700}
                    fill="var(--on-primary)"
                  >
                    {p.stepNumber}
                  </text>
                </g>
              )}

              <text
                x={p.x + p.w / 2}
                y={textStartY}
                textAnchor="middle"
                fontSize={12.5}
                fontWeight={isAccent ? 700 : 600}
                fill={textFill}
              >
                {p.labelLines.map((line, i) => (
                  <tspan key={`l-${i}`} x={p.x + p.w / 2} dy={i === 0 ? 0 : 16}>
                    {line}
                  </tspan>
                ))}
              </text>

              {p.subtitleLines.length > 0 && (
                <text
                  x={p.x + p.w / 2}
                  y={textStartY + p.labelLines.length * 16 + 2}
                  textAnchor="middle"
                  fontSize={10.5}
                  fontWeight={400}
                  fill={subFill}
                >
                  {p.subtitleLines.map((line, i) => (
                    <tspan key={`s-${i}`} x={p.x + p.w / 2} dy={i === 0 ? 0 : 13}>
                      {line}
                    </tspan>
                  ))}
                </text>
              )}
            </g>
          );
        })}
      </g>
    </svg>
  );
}

export interface GloryDiagramCardProps {
  spec: DiagramSpec;
  lang?: 'bn' | 'en';
  onFollowUpClick?: (text: string) => void;
}

export function GloryDiagramCard({
  spec,
  lang = 'en',
  onFollowUpClick,
}: GloryDiagramCardProps) {
  const reactId = useId().replace(/:/g, '');
  const markerId = `ff-diag-arrow-${reactId}`;
  const modalMarkerId = `ff-diag-arrow-modal-${reactId}`;

  const reducedMotion = usePrefersReducedMotion();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const pinchDistRef = useRef<number | null>(null);
  const pinchBaseZoomRef = useRef<number>(1);

  const [containerWidth, setContainerWidth] = useState<number>(360);
  const [zoom, setZoom] = useState<number>(1);
  const [modalOpen, setModalOpen] = useState<boolean>(false);
  const [modalZoom, setModalZoom] = useState<number>(1);
  const [isModalCompact, setIsModalCompact] = useState<boolean>(false);

  const closeModal = useCallback(() => setModalOpen(false), []);

  // Register fullscreen diagram modal on Focentia's centralized LIFO backNavigationStack
  useSubViewBack({
    active: modalOpen,
    subViewName: 'glory-diagram-fullscreen',
    onBack: closeModal,
  });

  // Track responsive container width for portrait (<640px) vs wide (>=640px) layouts
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => setContainerWidth(el.clientWidth || 360);
    update();

    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(update);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  // Track viewport width when fullscreen modal is open
  useEffect(() => {
    if (!modalOpen || typeof window === 'undefined') return;
    const syncViewport = () => setIsModalCompact(window.innerWidth < 640);
    syncViewport();
    window.addEventListener('resize', syncViewport);
    return () => window.removeEventListener('resize', syncViewport);
  }, [modalOpen]);

  // Close fullscreen modal on Escape key
  useEffect(() => {
    if (!modalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeModal();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modalOpen, closeModal]);

  const clampZoom = (val: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(val * 100) / 100));

  const createWheelHandler = (setter: React.Dispatch<React.SetStateAction<number>>, alwaysHandle: boolean) =>
    (e: React.WheelEvent<HTMLDivElement>) => {
      if (!alwaysHandle && !e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.12 : -0.12;
      setter((prev) => clampZoom(prev + delta));
    };

  const createTouchStart = (currentZoom: number) => (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchDistRef.current = Math.hypot(dx, dy);
      pinchBaseZoomRef.current = currentZoom;
    }
  };

  const createTouchMove = (setter: React.Dispatch<React.SetStateAction<number>>) =>
    (e: React.TouchEvent<HTMLDivElement>) => {
      if (e.touches.length === 2 && pinchDistRef.current && pinchDistRef.current > 0) {
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        const dist = Math.hypot(dx, dy);
        const nextZoom = clampZoom(pinchBaseZoomRef.current * (dist / pinchDistRef.current));
        setter(nextZoom);
      }
    };

  const handleTouchEnd = () => {
    pinchDistRef.current = null;
  };

  const isInlineCompact = containerWidth < 640;

  const zoomPercent = Math.round(zoom * 100);
  const modalZoomPercent = Math.round(modalZoom * 100);

  return (
    <>
      <div className={styles.diagramCard} data-glory-diagram-card="true">
        <div className={styles.diagramHeader}>
          <div className={styles.diagramTitleWrap}>
            <div className={styles.diagramTitleRow}>
              <GitBranch size={14} className={styles.codeFileIcon} aria-hidden="true" />
              <span className={styles.diagramTitle}>{spec.title}</span>
            </div>
            {spec.subtitle && <span className={styles.diagramSubtitle}>{spec.subtitle}</span>}
          </div>

          <div className={styles.diagramToolbar}>
            <button
              type="button"
              onClick={() => setZoom((z) => clampZoom(z - ZOOM_STEP))}
              disabled={zoom <= MIN_ZOOM}
              className={styles.zoomBtn}
              aria-label={lang === 'bn' ? 'জুম আউট' : 'Zoom out'}
              title={lang === 'bn' ? 'জুম আউট' : 'Zoom out'}
            >
              <ZoomOut size={13} aria-hidden="true" />
            </button>
            <span className={styles.zoomValue} aria-live="polite">
              {zoomPercent}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => clampZoom(z + ZOOM_STEP))}
              disabled={zoom >= MAX_ZOOM}
              className={styles.zoomBtn}
              aria-label={lang === 'bn' ? 'জুম ইন' : 'Zoom in'}
              title={lang === 'bn' ? 'জুম ইন' : 'Zoom in'}
            >
              <ZoomIn size={13} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => setZoom(1)}
              disabled={zoom === 1}
              className={styles.zoomBtn}
              aria-label={lang === 'bn' ? 'রিসেট জুম' : 'Reset zoom'}
              title={lang === 'bn' ? 'রিসেট জুম' : 'Reset zoom'}
            >
              <RotateCcw size={12} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => {
                setModalZoom(1);
                setModalOpen(true);
              }}
              className={styles.zoomBtn}
              aria-label={lang === 'bn' ? 'পূর্ণ স্ক্রিন' : 'Full screen'}
              title={lang === 'bn' ? 'পূর্ণ স্ক্রিন' : 'Full screen'}
            >
              <Maximize2 size={12.5} aria-hidden="true" />
            </button>
          </div>
        </div>

        <div
          ref={containerRef}
          className={styles.diagramCanvasWrap}
          onWheel={createWheelHandler(setZoom, false)}
          onTouchStart={createTouchStart(zoom)}
          onTouchMove={createTouchMove(setZoom)}
          onTouchEnd={handleTouchEnd}
        >
          <div className={styles.diagramCanvasInner}>
            <DiagramSvgCanvas
              spec={spec}
              isCompact={isInlineCompact}
              zoom={zoom}
              reducedMotion={reducedMotion}
              markerId={markerId}
            />
          </div>
        </div>

        {(spec.memoryTrick || spec.followUp) && (
          <div className={styles.diagramFooter}>
            {spec.memoryTrick && (
              <div className={styles.diagramMemoryTrick}>
                <Lightbulb size={14} className={styles.diagramMemoryIcon} aria-hidden="true" />
                <span>{spec.memoryTrick}</span>
              </div>
            )}
            {spec.followUp && (
              <button
                type="button"
                className={styles.diagramFollowUpBtn}
                onClick={() => onFollowUpClick?.(spec.followUp!)}
              >
                <span>{spec.followUp}</span>
                <ArrowRight size={13} aria-hidden="true" />
              </button>
            )}
          </div>
        )}
      </div>

      {modalOpen && (
        <div
          className={styles.diagramModalOverlay}
          role="dialog"
          aria-modal="true"
          aria-label={spec.title}
        >
          <div className={styles.diagramModalHeader}>
            <div className={styles.diagramTitleWrap}>
              <div className={styles.diagramTitleRow}>
                <GitBranch size={15} className={styles.codeFileIcon} aria-hidden="true" />
                <span className={styles.diagramTitle}>{spec.title}</span>
              </div>
              {spec.subtitle && <span className={styles.diagramSubtitle}>{spec.subtitle}</span>}
            </div>

            <div className={styles.diagramToolbar}>
              <button
                type="button"
                onClick={() => setModalZoom((z) => clampZoom(z - ZOOM_STEP))}
                disabled={modalZoom <= MIN_ZOOM}
                className={styles.zoomBtn}
                aria-label={lang === 'bn' ? 'জুম আউট' : 'Zoom out'}
              >
                <ZoomOut size={14} aria-hidden="true" />
              </button>
              <span className={styles.zoomValue}>{modalZoomPercent}%</span>
              <button
                type="button"
                onClick={() => setModalZoom((z) => clampZoom(z + ZOOM_STEP))}
                disabled={modalZoom >= MAX_ZOOM}
                className={styles.zoomBtn}
                aria-label={lang === 'bn' ? 'জুম ইন' : 'Zoom in'}
              >
                <ZoomIn size={14} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setModalZoom(1)}
                disabled={modalZoom === 1}
                className={styles.zoomBtn}
                aria-label={lang === 'bn' ? 'রিসেট জুম' : 'Reset zoom'}
              >
                <RotateCcw size={13} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={closeModal}
                className={styles.diagramModalCloseBtn}
                aria-label={lang === 'bn' ? 'বন্ধ করুন' : 'Close'}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
          </div>

          <div
            className={styles.diagramModalCanvas}
            onWheel={createWheelHandler(setModalZoom, true)}
            onTouchStart={createTouchStart(modalZoom)}
            onTouchMove={createTouchMove(setModalZoom)}
            onTouchEnd={handleTouchEnd}
          >
            <DiagramSvgCanvas
              spec={spec}
              isCompact={isModalCompact}
              zoom={modalZoom}
              reducedMotion={reducedMotion}
              markerId={modalMarkerId}
            />
          </div>

          {spec.memoryTrick && (
            <div className={styles.diagramFooter}>
              <div className={styles.diagramMemoryTrick}>
                <Lightbulb size={14} className={styles.diagramMemoryIcon} aria-hidden="true" />
                <span>{spec.memoryTrick}</span>
              </div>
            </div>
          )}
        </div>
      )}
    </>
  );
}

export default GloryDiagramCard;

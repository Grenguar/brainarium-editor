import { useEffect, useMemo, useRef, useState } from "react";
import forceAtlas2 from "graphology-layout-forceatlas2";
import Graph from "graphology";
import Sigma from "sigma";
import {
  drawDiscNodeLabel,
  type NodeHoverDrawingFunction,
  type NodeLabelDrawingFunction,
} from "sigma/rendering";

import type { VaultLinkGraph } from "../shared/contracts/vault";
import { type LabelBox, noteAtLabel } from "./graph-hit";
import type { ResolvedTheme } from "./theme";

/** Notes whose label is always drawn: the most-linked ones. */
const FORCED_LABELS = 12;

/** How far from a node a finger may land and still pick it, in CSS pixels. */
const TOUCH_HIT_RADIUS = 24;
/**
 * How far from a node a mouse click may land and still pick it. Sigma picks
 * only the drawn disc, which is a few pixels wide in a large vault.
 */
const POINTER_HIT_RADIUS = 8;
/** The keyboard list stays short; the filter narrows it. */
const NODE_LIST_LIMIT = 60;

const cssColor = (element: Element, token: string, fallback: string): string =>
  getComputedStyle(element).getPropertyValue(token).trim() || fallback;

/**
 * Sigma's default hover label sits on a hard-coded white box, which leaves
 * light night-theme text unreadable. Draw the same shape on the theme surface.
 */
const themedNodeHover =
  (surface: string): NodeHoverDrawingFunction =>
  (context, data, settings) => {
    const size = settings.labelSize;
    const padding = 2;
    context.font = `${settings.labelWeight} ${size}px ${settings.labelFont}`;
    context.fillStyle = surface;
    context.shadowColor = "rgb(0 0 0 / 35%)";
    context.shadowBlur = 8;
    const radius = Math.max(data.size, size / 2) + padding;
    context.beginPath();
    context.arc(data.x, data.y, radius, 0, Math.PI * 2);
    if (typeof data.label === "string") {
      const boxWidth = Math.round(context.measureText(data.label).width + 5);
      const boxHeight = Math.round(size + 2 * padding);
      context.rect(
        data.x,
        data.y - boxHeight / 2,
        radius + boxWidth,
        boxHeight,
      );
    }
    context.fill();
    context.shadowBlur = 0;
    drawDiscNodeLabel(context, data, settings);
  };

/** Draws a label like Sigma does and remembers where it went. */
const recordingLabel =
  (boxes: LabelBox[]): NodeLabelDrawingFunction =>
  (context, data, settings) => {
    drawDiscNodeLabel(context, data, settings);
    // Sigma passes the node key with the display data; the type omits it.
    const key = (data as { key?: unknown }).key;
    if (typeof data.label !== "string" || !data.label) return;
    if (typeof key !== "string") return;
    context.font = `${settings.labelWeight} ${settings.labelSize}px ${settings.labelFont}`;
    const half = settings.labelSize / 2 + 2;
    boxes.push({
      bottom: data.y + half,
      key,
      left: data.x - data.size,
      right: data.x + data.size + 3 + context.measureText(data.label).width,
      top: data.y - half,
    });
  };

export const graphScope = (
  graph: VaultLinkGraph,
  center: string | undefined,
  depth: number,
): VaultLinkGraph => {
  if (!center) return graph;
  const neighbours = new Map<string, Set<string>>();
  for (const edge of graph.edges) {
    const source = neighbours.get(edge.source) ?? new Set<string>();
    source.add(edge.target);
    neighbours.set(edge.source, source);
    const target = neighbours.get(edge.target) ?? new Set<string>();
    target.add(edge.source);
    neighbours.set(edge.target, target);
  }
  const included = new Set([center]);
  let frontier = new Set([center]);
  for (let currentDepth = 0; currentDepth < depth; currentDepth += 1) {
    const next = new Set<string>();
    for (const node of frontier) {
      for (const neighbour of neighbours.get(node) ?? []) {
        if (!included.has(neighbour)) {
          included.add(neighbour);
          next.add(neighbour);
        }
      }
    }
    frontier = next;
  }
  return {
    edges: graph.edges.filter(
      (edge) => included.has(edge.source) && included.has(edge.target),
    ),
    nodes: graph.nodes.filter((node) => included.has(node.relativePath)),
  };
};

/** Notes matching the filter, best connected first, for the keyboard list. */
export const graphNodeList = (
  graph: VaultLinkGraph,
  query: string,
): { degree: number; relativePath: string; title: string }[] => {
  const search = query.trim().toLocaleLowerCase();
  const degrees = new Map<string, number>();
  for (const edge of graph.edges) {
    degrees.set(edge.source, (degrees.get(edge.source) ?? 0) + 1);
    degrees.set(edge.target, (degrees.get(edge.target) ?? 0) + 1);
  }
  return graph.nodes
    .filter(
      (node) =>
        !search ||
        node.title.toLocaleLowerCase().includes(search) ||
        node.relativePath.toLocaleLowerCase().includes(search),
    )
    .map((node) => ({
      degree: degrees.get(node.relativePath) ?? 0,
      relativePath: node.relativePath,
      title: node.title,
    }))
    .sort(
      (left, right) =>
        right.degree - left.degree || left.title.localeCompare(right.title),
    );
};

type Palette = {
  dim: string;
  edge: string;
  label: string;
  linked: string;
  node: string;
  surface: string;
};

/**
 * The link graph: a canvas for pointing devices, and beside it a list of
 * the same notes as buttons, driven by the same filter, for the keyboard
 * and screen readers. On touch screens the first tap on a note highlights
 * its neighbours and the second (or the Open button) opens it; a finger
 * picks the nearest note within a generous radius.
 */
export const GraphView = ({
  coarsePointer,
  graph,
  onOpenDocument,
  query,
  theme,
}: {
  coarsePointer: boolean;
  graph: VaultLinkGraph;
  onOpenDocument: (relativePath: string) => void;
  query: string;
  theme: ResolvedTheme;
}): React.JSX.Element => {
  const containerRef = useRef<HTMLDivElement>(null);
  const openDocumentRef = useRef(onOpenDocument);
  openDocumentRef.current = onOpenDocument;
  const coarseRef = useRef(coarsePointer);
  coarseRef.current = coarsePointer;
  const highlightRef = useRef<(node: string | undefined) => void>(
    () => undefined,
  );
  const [selected, setSelected] = useState<string>();
  const selectedRef = useRef(selected);
  selectedRef.current = selected;

  const nodes = useMemo(() => graphNodeList(graph, query), [graph, query]);
  const titles = useMemo(
    () => new Map(graph.nodes.map((node) => [node.relativePath, node.title])),
    [graph],
  );
  const selectedNode = selected
    ? nodes.find((node) => node.relativePath === selected)
    : undefined;

  useEffect(() => {
    if (selected && !nodes.some((node) => node.relativePath === selected)) {
      setSelected(undefined);
    }
  }, [nodes, selected]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    // Canvas colours cannot use CSS variables directly; read the current
    // theme's tokens and rebuild when the appearance changes.
    const colors: Palette = {
      dim: cssColor(container, "--br-graph-dim", "#c3c7c1"),
      edge: cssColor(container, "--br-graph-edge", "#b57a65"),
      label: cssColor(container, "--br-text", "#273330"),
      linked: cssColor(container, "--br-graph-linked", "#d86d45"),
      node: cssColor(container, "--br-graph-node", "#9aa39d"),
      surface: cssColor(container, "--br-surface", "#f6f3e9"),
    };
    const search = query.trim().toLocaleLowerCase();
    const visible = new Set(
      graph.nodes
        .filter(
          (node) =>
            !search ||
            node.title.toLocaleLowerCase().includes(search) ||
            node.relativePath.toLocaleLowerCase().includes(search),
        )
        .map((node) => node.relativePath),
    );
    const displayGraph = new Graph({ type: "directed" });
    const degrees = new Map<string, number>();
    for (const edge of graph.edges) {
      degrees.set(edge.source, (degrees.get(edge.source) ?? 0) + 1);
      degrees.set(edge.target, (degrees.get(edge.target) ?? 0) + 1);
    }
    // Always label only the best-connected notes. Forcing a label on every
    // note with a few links buries a large vault under overlapping text;
    // Sigma shows the rest as the person zooms in.
    const hubs = new Set(
      [...degrees.entries()]
        .filter(([, degree]) => degree > 3)
        .sort((left, right) => right[1] - left[1])
        .slice(0, FORCED_LABELS)
        .map(([relativePath]) => relativePath),
    );
    graph.nodes.forEach((node, index) => {
      const angle = index * 2.399963229728653;
      const radius = Math.sqrt(index + 1);
      const degree = degrees.get(node.relativePath) ?? 0;
      displayGraph.addNode(node.relativePath, {
        color: degree > 0 ? colors.linked : colors.node,
        forceLabel: hubs.has(node.relativePath),
        hidden: !visible.has(node.relativePath),
        label: node.title,
        size: Math.min(9, 2.7 + Math.sqrt(degree) * 1.2),
        x: Math.cos(angle) * radius,
        y: Math.sin(angle) * radius,
      });
    });
    graph.edges.forEach((edge, index) => {
      // A note can link to the same note more than once (a link and a
      // wiki-link, two headings); the picture needs one line per pair, and
      // a simple graph throws on the second.
      if (
        displayGraph.hasNode(edge.source) &&
        displayGraph.hasNode(edge.target) &&
        !displayGraph.hasDirectedEdge(edge.source, edge.target)
      ) {
        displayGraph.addDirectedEdgeWithKey(
          `${edge.source}\u0000${edge.target}\u0000${index}`,
          edge.source,
          edge.target,
          { color: colors.edge, size: 1 },
        );
      }
    });
    if (displayGraph.order > 1 && displayGraph.size > 0) {
      forceAtlas2.assign(displayGraph, {
        iterations: Math.min(180, Math.max(45, displayGraph.order * 4)),
        settings: {
          barnesHutOptimize: displayGraph.order > 120,
          gravity: 1,
          scalingRatio: 2.2,
          slowDown: 2,
          strongGravityMode: true,
        },
      });
    }
    const labelBoxes: LabelBox[] = [];
    const renderer = new Sigma(displayGraph, container, {
      defaultDrawNodeHover: themedNodeHover(colors.surface),
      defaultDrawNodeLabel: recordingLabel(labelBoxes),
      defaultEdgeColor: colors.edge,
      defaultNodeColor: colors.node,
      labelColor: { color: colors.label },
      labelDensity: 0.7,
      labelFont: "Avenir Next, Avenir, sans-serif",
      labelRenderedSizeThreshold: 8,
      labelSize: 13,
      stagePadding: 44,
      zIndex: true,
    });

    const highlight = (node: string | undefined): void => {
      const related =
        node && displayGraph.hasNode(node)
          ? new Set([...displayGraph.neighbors(node), node])
          : undefined;
      displayGraph.forEachNode((key) => {
        const linked = (degrees.get(key) ?? 0) > 0;
        displayGraph.setNodeAttribute(
          key,
          "color",
          related
            ? related.has(key)
              ? colors.linked
              : colors.dim
            : linked
              ? colors.linked
              : colors.node,
        );
        displayGraph.setNodeAttribute(key, "highlighted", key === node);
      });
      renderer.refresh();
    };
    highlightRef.current = highlight;
    highlight(selectedRef.current);

    // Labels are redrawn every frame; keep only the current frame's boxes.
    renderer.on("beforeRender", () => {
      labelBoxes.length = 0;
    });

    /** The nearest visible note within a finger's or pointer's reach. */
    const nearestNode = (x: number, y: number): string | undefined => {
      let best: string | undefined;
      let bestDistance = coarseRef.current
        ? TOUCH_HIT_RADIUS
        : POINTER_HIT_RADIUS;
      displayGraph.forEachNode((key, attributes) => {
        if (attributes.hidden) return;
        const data = renderer.getNodeDisplayData(key);
        if (!data) return;
        const point = renderer.framedGraphToViewport(data);
        const distance = Math.hypot(point.x - x, point.y - y);
        if (distance <= bestDistance) {
          best = key;
          bestDistance = distance;
        }
      });
      return best;
    };

    const choose = (node: string): void => {
      if (!coarseRef.current || selectedRef.current === node) {
        openDocumentRef.current(node);
        return;
      }
      setSelected(node);
    };

    /** A note under a point: its label, else a node within reach. */
    const noteAt = (x: number, y: number): string | undefined =>
      noteAtLabel(labelBoxes, x, y) ?? nearestNode(x, y);

    renderer.on("clickNode", ({ node }) => choose(node));
    renderer.on("clickStage", ({ event }) => {
      const node = noteAt(event.x, event.y);
      if (node) choose(node);
      else setSelected(undefined);
    });
    renderer.on("enterNode", ({ node }) => {
      container.style.cursor = "pointer";
      if (!coarseRef.current) highlight(node);
    });
    renderer.on("leaveNode", () => {
      if (!coarseRef.current) highlight(selectedRef.current);
    });
    // Show that a label or a nearby node can be clicked.
    renderer.on("moveBody", ({ event }) => {
      if (coarseRef.current) return;
      container.style.cursor = noteAt(event.x, event.y) ? "pointer" : "";
    });
    return () => {
      highlightRef.current = () => undefined;
      renderer.kill();
    };
  }, [graph, query, theme]);

  useEffect(() => {
    highlightRef.current(selected);
  }, [selected]);

  const listed = nodes.slice(0, NODE_LIST_LIMIT);
  const linkCount = graph.edges.length;
  const summary = `Link graph of ${nodes.length} ${
    nodes.length === 1 ? "note" : "notes"
  } and ${linkCount} resolved ${linkCount === 1 ? "link" : "links"}. The list of notes below opens the same notes.`;

  return (
    <div className="vault-graph-layout">
      <figure className="vault-graph">
        <div
          aria-label={summary}
          className="vault-graph-canvas"
          ref={containerRef}
          role="img"
        />
        <figcaption>
          {graph.edges.length === 0
            ? "No resolved wiki-links yet. Add [[a-note]] links to connect notes."
            : coarsePointer
              ? "Drag to pan, pinch to zoom. Tap a note to see its links; tap it again to open it."
              : "Drag to explore, scroll to zoom, and select a note to open it."}
        </figcaption>
        {selectedNode && (
          <div className="graph-selection" role="status">
            <span>
              <strong>{selectedNode.title}</strong>
              {` · ${selectedNode.degree} ${selectedNode.degree === 1 ? "link" : "links"}`}
            </span>
            <button
              type="button"
              onClick={() => onOpenDocument(selectedNode.relativePath)}
            >
              Open
            </button>
          </div>
        )}
      </figure>
      <nav className="graph-node-list" aria-label="Notes in the graph">
        <p className="section-label" aria-hidden="true">
          Notes
        </p>
        <p className="graph-node-count" role="status">
          {nodes.length === 0
            ? "No notes match the filter."
            : nodes.length > listed.length
              ? `Showing ${listed.length} of ${nodes.length} notes. Filter to narrow the list.`
              : `${nodes.length} ${nodes.length === 1 ? "note" : "notes"}`}
        </p>
        <ul>
          {listed.map((node) => (
            <li key={node.relativePath}>
              <button
                aria-current={
                  selected === node.relativePath ? "true" : undefined
                }
                type="button"
                onBlur={() =>
                  setSelected((current) =>
                    current === node.relativePath && !coarsePointer
                      ? undefined
                      : current,
                  )
                }
                onClick={() => onOpenDocument(node.relativePath)}
                onFocus={() => setSelected(node.relativePath)}
              >
                <span>{titles.get(node.relativePath) ?? node.title}</span>
                <em>
                  {node.degree} {node.degree === 1 ? "link" : "links"}
                </em>
              </button>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
};

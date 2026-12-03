export const SIDEBAR_FLOW_NODE_MIN_WIDTH = 78;
export const SIDEBAR_FLOW_NODE_HEIGHT = 76;
export const SIDEBAR_FLOW_ROW_GAP = 22;
export const SIDEBAR_FLOW_PLATE_TOP = 4;
export const SIDEBAR_FLOW_PLATE_SIZE = 46;
const SIDEBAR_FLOW_MIN_COLUMNS = 2;
const SIDEBAR_FLOW_MAX_COLUMNS = 6;

export interface SidebarFlowNode {
  x: number;
  y: number;
  parent: number | null;
}

export interface SidebarFlowLayout {
  cellWidth: number;
  height: number;
  nodes: SidebarFlowNode[];
}

export function sidebarFlowColumns(width: number): number {
  return Math.min(
    SIDEBAR_FLOW_MAX_COLUMNS,
    Math.max(SIDEBAR_FLOW_MIN_COLUMNS, Math.floor(width / SIDEBAR_FLOW_NODE_MIN_WIDTH)),
  );
}

function rowTop(row: number): number {
  return row * (SIDEBAR_FLOW_NODE_HEIGHT + SIDEBAR_FLOW_ROW_GAP);
}

export function sidebarFlowLayout(count: number, width: number, led: boolean): SidebarFlowLayout {
  const columns = sidebarFlowColumns(width);
  const cellWidth = width / columns;
  const nodes: SidebarFlowNode[] = [];
  const hasLead = led && count > 1;
  if (hasLead) nodes.push({ x: width / 2, y: 0, parent: null });
  const members = hasLead ? count - 1 : count;
  const firstRow = hasLead ? 1 : 0;
  let previousRow: number[] = hasLead ? [0] : [];
  for (let start = 0, row = firstRow; start < members; start += columns, row++) {
    const inRow = Math.min(columns, members - start);
    const offset = (columns - inRow) / 2;
    const currentRow: number[] = [];
    for (let column = 0; column < inRow; column++) {
      const x = (offset + column + 0.5) * cellWidth;
      const parent = hasLead ? nearestNode(nodes, previousRow, x) : null;
      currentRow.push(nodes.length);
      nodes.push({ x, y: rowTop(row), parent });
    }
    previousRow = currentRow;
  }
  const rows = nodes.length === 0 ? 0 : Math.round((nodes.at(-1)?.y ?? 0) / rowTop(1)) + 1;
  return { cellWidth, height: rows === 0 ? 0 : rowTop(rows) - SIDEBAR_FLOW_ROW_GAP, nodes };
}

function nearestNode(nodes: readonly SidebarFlowNode[], candidates: readonly number[], x: number): number | null {
  let best: number | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const index of candidates) {
    const node = nodes[index];
    if (!node) continue;
    const distance = Math.abs(node.x - x);
    if (distance < bestDistance) {
      best = index;
      bestDistance = distance;
    }
  }
  return best;
}

export function sidebarFlowEdgePath(from: SidebarFlowNode, to: SidebarFlowNode): string {
  const startY = from.y + SIDEBAR_FLOW_NODE_HEIGHT - 2;
  const endY = to.y + SIDEBAR_FLOW_PLATE_TOP - 1;
  const bend = (endY - startY) / 2;
  return `M ${from.x} ${startY} C ${from.x} ${startY + bend}, ${to.x} ${endY - bend}, ${to.x} ${endY}`;
}

export function sidebarFlowNeighbor(
  nodes: readonly SidebarFlowNode[],
  index: number,
  direction: "left" | "right" | "up" | "down",
): number | undefined {
  const current = nodes[index];
  if (!current) return undefined;
  if (direction === "left") return index > 0 ? index - 1 : undefined;
  if (direction === "right") return index < nodes.length - 1 ? index + 1 : undefined;
  const wantedY =
    direction === "up"
      ? Math.max(...nodes.filter((node) => node.y < current.y).map((node) => node.y))
      : Math.min(...nodes.filter((node) => node.y > current.y).map((node) => node.y));
  if (!Number.isFinite(wantedY)) return undefined;
  let best: number | undefined;
  let bestDistance = Number.POSITIVE_INFINITY;
  nodes.forEach((node, candidate) => {
    if (node.y !== wantedY) return;
    const distance = Math.abs(node.x - current.x);
    if (distance < bestDistance) {
      best = candidate;
      bestDistance = distance;
    }
  });
  return best;
}

/**
 * Minimal valid Mermaid sources, keyed by the ids `detectType` returns.
 *
 * Each sample is a self-check fixture: parsing it proves the diagram type can
 * be validated in this Node environment. Every id registered by Mermaid must
 * have one, which `test/mermaid-samples.test.ts` enforces.
 */

/** Registered ids that are internal renderers rather than author-facing syntax. */
export const INTERNAL_DIAGRAM_IDS: ReadonlySet<string> = new Set(['error', '---'])

/** Registered ids whose detector returns a different, canonical id. */
const DIAGRAM_TYPE_ALIASES: Readonly<Record<string, string>> = {
  classDiagram: 'class',
  stateDiagram: 'state',
  'flowchart-v2': 'flowchart',
  'flowchart-elk': 'flowchart',
}

/**
 * Normalize a registered or detected diagram id to the sample key.
 * @param id - a `detectType` result or a registered diagram id.
 * @returns the canonical id.
 */
export function canonicalDiagramType(id: string): string {
  return DIAGRAM_TYPE_ALIASES[id] ?? id
}

export const SAMPLES: Readonly<Record<string, string>> = {
  architecture: 'architecture-beta\n  service api(server)[API]',
  block: 'block-beta\n  columns 1\n  A',
  c4: 'C4Context\n  Person(a, "A")',
  class: 'classDiagram\n  class Animal',
  er: 'erDiagram\n  CUSTOMER ||--o{ ORDER : places',
  eventmodeling: 'eventmodeling\n  tf 01 event first',
  flowchart: 'graph TD\n  A --> B',
  gantt: 'gantt\n  title A\n  dateFormat YYYY-MM-DD\n  section S\n  Task :a1, 2024-01-01, 1d',
  gitGraph: 'gitGraph\n  commit\n  branch develop\n  checkout develop\n  commit',
  info: 'info',
  ishikawa: 'ishikawa-beta\n  problem: X\n  cause: Y',
  journey: 'journey\n  title My day\n  section Work\n    Make tea: 5: Me',
  kanban: 'kanban\n  todo[Todo]\n    task[Task]',
  mindmap: 'mindmap\n  root((mindmap))\n    A',
  packet: 'packet-beta\n  0-15: "Source"',
  pie: 'pie title Pets\n  "Dogs": 3',
  quadrantChart: 'quadrantChart\n  title Q\n  x-axis Low --> High\n  y-axis Low --> High\n  A: [0.3, 0.6]',
  radar: 'radar-beta\n  axis a,b\n  curve c1{1,2}',
  requirement: 'requirementDiagram\n  requirement test_req {\n  id: 1\n  text: t\n  risk: high\n  verifymethod: test\n  }',
  sankey: 'sankey-beta\n\nA,B,1',
  sequence: 'sequenceDiagram\n  Alice->>Bob: Hi',
  state: 'stateDiagram-v2\n  [*] --> Still',
  timeline: 'timeline\n  title History\n  2024 : Event',
  treeView: 'treeView-beta\n  root\n    child',
  treemap: 'treemap-beta\n"Root"\n  "Child": 1',
  venn: 'venn-beta\n  set A: 10\n  set B: 20',
  'wardley-beta': 'wardley-beta\n  title W\n  component A [0.5, 0.5]',
  xychart: 'xychart-beta\n  title "Sales"\n  x-axis [a,b]\n  y-axis "Rev" 0 --> 100\n  bar [10,20]',
}

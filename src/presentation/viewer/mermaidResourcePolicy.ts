import type { MermaidConfig } from 'mermaid';
import { isSafeDocumentStyleValue } from '../../core/renderedDocument';

// Mermaid creates images while measuring nodes, before its final SVG is sanitized.
// Keep resource loading in the reader's image pipeline rather than the diagram renderer.
export const mermaidResourceConfig: Pick<MermaidConfig, 'secure' | 'dompurifyConfig'> = {
  secure: ['securityLevel', 'startOnLoad', 'maxTextSize', 'suppressErrorRendering', 'maxEdges', 'dompurifyConfig'],
  dompurifyConfig: {
    FORBID_TAGS: [
      'img',
      'image',
      'feimage',
      'audio',
      'video',
      'iframe',
      'object',
      'embed',
      'source',
      'link',
      'animate',
      'animatemotion',
      'animatetransform',
      'set',
    ],
    FORBID_ATTR: ['src', 'srcset', 'background', 'ping'],
  },
};

class DiagramResourceError extends Error {
  constructor() {
    super('Embedded diagram resources are unsupported.');
    this.name = 'DiagramResourceError';
  }
}

// Reviewed read-only, zero-argument data readers from Mermaid's diagram DBs.
// Some DBs keep nodes/styles in closures, so enumerating their properties is insufficient.
const DIAGRAM_DATA_READERS = [
  'getData',
  'getVertices',
  'getEdges',
  'getClasses',
  'getSubGraphs',
  'getBlocksFlat',
  'getBlocks',
  'getRootDoc',
  'getStates',
  'getRelations',
  'getMindmap',
  'getRoot',
  'getNodes',
  'getServices',
  'getGroups',
  'getJunctions',
  'getEntities',
  'getRelationships',
  'getRequirements',
  'getElements',
  'getNotes',
  'getNamespaces',
  'getMessages',
  'getBoxes',
  'getActors',
  'getSections',
  'getTasks',
  'getLinks',
  'getRels',
  'getC4ShapeArray',
  'getBoundaries',
  'getQuadrantData',
  'getPacket',
  'getGraph',
  'getSubsetData',
  'getStyleData',
  'getTextData',
  'getWardleyData',
  'getXYChartData',
  'getBranchesAsObjArray',
  'getCommitsArray',
  'getRules',
  'getState',
  'getDiagramProps',
  'getDomains',
  'getTransitions',
  'getAxes',
  'getCurves',
  'getConfig',
  'getOptions',
  'getStyles',
  'getTodayMarker',
  'getChartThemeConfig',
  'getAccTitle',
  'getAccDescription',
  'getDiagramTitle',
  'getTitle',
] as const;

// These reviewed C4 readers return all elements when their optional filter is omitted.
const OPTIONAL_FILTER_READERS = new Set<string>(['getC4ShapeArray', 'getBoundaries']);

function checkHtmlResources(value: string): void {
  if (!value.includes('<')) return;
  const template = document.createElement('template');
  template.innerHTML = value;
  if (template.content.querySelector('img, image, feImage, [src], [srcset], [background]')) {
    throw new DiagramResourceError();
  }
  for (const style of template.content.querySelectorAll('style')) {
    if (!isSafeDocumentStyleValue(style.textContent ?? '')) throw new DiagramResourceError();
  }
  for (const element of template.content.querySelectorAll('[style], svg, svg *')) {
    for (const attribute of [...element.attributes]) {
      if (!isSafeDocumentStyleValue(attribute.value)) throw new DiagramResourceError();
      if (attribute.localName === 'href' && element.localName !== 'a' && !attribute.value.startsWith('#')) {
        throw new DiagramResourceError();
      }
    }
  }
}

function checkDiagramData(value: unknown, style = false, visited = new WeakSet<object>()): void {
  if (typeof value === 'string') {
    if (style && !isSafeDocumentStyleValue(value)) throw new DiagramResourceError();
    checkHtmlResources(value);
    return;
  }
  if (!value || typeof value !== 'object' || visited.has(value)) return;
  visited.add(value);
  if (value instanceof Map || value instanceof Set) {
    for (const item of value.values()) checkDiagramData(item, style, visited);
    return;
  }
  for (const [key, item] of Object.entries(value)) {
    if (/^(?:img|image|imageUrl)$/iu.test(key) && typeof item === 'string' && item.trim()) {
      throw new DiagramResourceError();
    }
    checkDiagramData(
      item,
      style || /style|css|color|fill|stroke|filter|shadow|background|font|themeVariables/iu.test(key),
      visited,
    );
  }
}

export async function assertMermaidResourcePolicy(
  mermaid: typeof import('mermaid').default,
  source: string,
): Promise<void> {
  checkHtmlResources(source);
  const parsed = await mermaid.parse(source);
  checkDiagramData(parsed.config);
  const { db } = await mermaid.mermaidAPI.getDiagramFromText(source);
  checkDiagramData(db);
  for (const key of DIAGRAM_DATA_READERS) {
    const read = Reflect.get(db, key);
    if (typeof read === 'function' && (read.length === 0 || OPTIONAL_FILTER_READERS.has(key))) {
      checkDiagramData(read.call(db), /Config|Options|Style|TodayMarker/u.test(key));
    }
  }
}

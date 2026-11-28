import { beforeEach, describe, expect, it } from 'vitest';
import mermaid from 'mermaid';
import { assertMermaidResourcePolicy, mermaidResourceConfig } from './mermaidResourcePolicy';

describe('Mermaid resource policy with the real parser', () => {
  beforeEach(() => {
    mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', ...mermaidResourceConfig });
  });

  it.each([
    'flowchart LR\nA@{img: "https://example.com/pixel.png", label: "Image"}',
    'flowchart LR\nA@{img: "data:image/png;base64,AAAA", label: "Image"}',
    '%%{init: {"themeCSS": "rect { fill: url(https://example.com/style.svg); }"}}%%\nflowchart LR\nA --> B',
    '%%{init: {"themeCSS": "@import \\"https://example.com/font.css\\";"}}%%\nflowchart LR\nA --> B',
    'flowchart LR\nA["<span style=\'background-image:image-set(&quot;https://example.com/pixel.png&quot; 1x)\'>Text</span>"]',
    'flowchart LR\nA["<svg><style>@import \'https://example.com/style.css\';</style><text>Text</text></svg>"] --> B',
    'flowchart LR\nA["<svg><style>text { fill: url(https://example.com/paint.svg); }</style><text>Text</text></svg>"] --> B',
    'flowchart LR\nA["<svg><style>@font-face { font-family: network; src: url(https://example.com/font.woff2); }</style><text>Text</text></svg>"] --> B',
    'block-beta\nA["Text"]\nclassDef external fill:url(https://example.com/paint.svg)\nclass A external',
    'block-beta\nA["Text"]\nstyle A background-image:image-set("https://example.com/pixel.png" 1x)',
    'block-beta\nA["Text"]\nclassDef external fill:u\\72l(https://example.com/paint.svg)\nclass A external',
    'C4Context\nPerson(user, "User")\nSystem(reader, "Reader")\nRel(user, reader, "Reads")\nUpdateRelStyle(user, reader, $lineColor="url(https://example.com/paint.svg)")',
    'C4Context\nPerson(user, "User")\nSystem(reader, "Reader")\nRel(user, reader, "Reads")\nUpdateElementStyle(reader, $bgColor="url(https://example.com/paint.svg)")',
  ])('rejects resources before rendering: %s', async (source) => {
    await expect(mermaid.parse(source)).resolves.toBeTruthy();
    await expect(assertMermaidResourcePolicy(mermaid, source)).rejects.toMatchObject({ name: 'DiagramResourceError' });
  });

  it.each([
    'flowchart LR\nA["Documentation: https://example.com"] --> B',
    'flowchart LR\nA --> B\nclassDef reading fill:#fff,color:#222',
    'flowchart LR\nA["$$\\frac{1}{2} + \\sqrt{x}$$"] --> B',
    'architecture-beta\ngroup api(cloud)[API]\nservice db(database)[Database] in api',
    'block-beta\nA["Text"]\nclassDef reading fill:#fff,color:#222\nclass A reading',
    'C4Context\nPerson(user, "User")\nSystem(reader, "Reader")\nRel(user, reader, "Reads")\nUpdateElementStyle(reader, $bgColor="#fff", $fontColor="#222")',
  ])('keeps ordinary text, safe styles, mathematics, and built-in icons supported: %s', async (source) => {
    await expect(assertMermaidResourcePolicy(mermaid, source)).resolves.toBeUndefined();
  });

  it('rejects HTML image labels and keeps sanitization protected from diagram configuration', async () => {
    const source =
      '%%{init: {"dompurifyConfig": {"ADD_TAGS": ["img"], "FORBID_TAGS": []}}}%%\nflowchart LR\nA["<img src=\'https://example.com/pixel.png\'>"] --> B';
    await expect(assertMermaidResourcePolicy(mermaid, source)).rejects.toMatchObject({ name: 'DiagramResourceError' });
    const diagram = await mermaid.mermaidAPI.getDiagramFromText(source);
    const read = Reflect.get(diagram.db, 'getData') as () => { nodes: Array<{ label: string }> };
    expect(read.call(diagram.db).nodes[0]?.label).not.toContain('<img');
    expect(mermaid.mermaidAPI.getConfig().dompurifyConfig?.FORBID_TAGS).toContain('img');
  });

  it('allows the parser to remove unsafe font overrides while keeping its safe fallback', async () => {
    const source =
      '---\nconfig:\n  themeVariables:\n    fontFamily: "network; src: url(https://example.com/font.woff2)"\n---\nflowchart LR\nA --> B';
    await expect(assertMermaidResourcePolicy(mermaid, source)).resolves.toBeUndefined();
    expect(mermaid.mermaidAPI.getConfig().themeVariables?.fontFamily).not.toContain('url(');
  });

  it('checks closure-held style data without invoking methods that require arguments or unreviewed getters', async () => {
    const invoked: string[] = [];
    const runtime = {
      parse: async () => ({ config: {} }),
      mermaidAPI: {
        getDiagramFromText: async () => ({
          db: {
            getNodes: (_id: string) => {
              invoked.push('getNodes');
            },
            getRemoteResource: () => {
              invoked.push('getRemoteResource');
            },
            getStyles: () => 'rect { fill: url(https://example.com/paint.svg); }',
          },
        }),
      },
    } as unknown as typeof mermaid;
    await expect(assertMermaidResourcePolicy(runtime, 'flowchart LR\nA --> B')).rejects.toMatchObject({
      name: 'DiagramResourceError',
    });
    expect(invoked).toEqual([]);
  });
});

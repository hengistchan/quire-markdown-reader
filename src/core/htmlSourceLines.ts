interface HtmlTagRange {
  name: string;
  nameEnd: number;
  startLine: number;
  endLine: number;
}

const VOID_TAGS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
]);
const RAW_TEXT_TAGS = new Set([
  'script',
  'style',
  'textarea',
  'title',
  'xmp',
  'plaintext',
  'noembed',
  'noframes',
  'iframe',
]);

// Annotate the original tags without adding wrappers that could change HTML layout.
export function addHtmlSourceLines(content: string, map: [number, number]): string {
  const tags: HtmlTagRange[] = [];
  const openTags: HtmlTagRange[] = [];
  const tagPattern = /<!--[\s\S]*?-->|<(\/?)([A-Za-z][\w:-]*)\b(?:"[^"]*"|'[^']*'|[^'">])*>/gu;
  let line = map[0] + 1;
  let cursor = 0;
  let rawTextTag: string | undefined;
  for (const match of content.matchAll(tagPattern)) {
    line += content.slice(cursor, match.index).split('\n').length - 1;
    const tagLine = line;
    line += match[0].split('\n').length - 1;
    cursor = match.index + match[0].length;
    const name = match[2]?.toLowerCase();
    if (!name) continue;
    if (rawTextTag) {
      if (!match[1] || name !== rawTextTag) continue;
      rawTextTag = undefined;
    }
    if (match[1]) {
      const openingIndex = openTags.findLastIndex((tag) => tag.name === name);
      if (openingIndex >= 0) {
        for (const tag of openTags.splice(openingIndex)) tag.endLine = line;
      }
      continue;
    }
    const tag: HtmlTagRange = {
      name,
      nameEnd: match.index + 1 + name.length,
      startLine: tagLine,
      endLine: map[1],
    };
    tags.push(tag);
    if (VOID_TAGS.has(name) || /\/\s*>$/u.test(match[0])) tag.endLine = line;
    else {
      openTags.push(tag);
      if (RAW_TEXT_TAGS.has(name)) rawTextTag = name;
    }
  }

  let annotated = '';
  cursor = 0;
  for (const tag of tags) {
    annotated += content.slice(cursor, tag.nameEnd);
    // First attributes win in HTML parsing, so source-provided values cannot override these.
    annotated += ` data-source-line-start="${tag.startLine}" data-source-line-end="${tag.endLine}"`;
    cursor = tag.nameEnd;
  }
  return annotated + content.slice(cursor);
}

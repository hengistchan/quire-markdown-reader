import { useDeferredValue, useMemo, useState, type RefObject } from 'react';
import { searchMarkdown } from '../../../core/search';
import type { DocumentSearchResult, WorkspaceFile, WorkspaceSnapshot } from '../../../shared/types';

function clearSearchHighlights(article: HTMLElement): void {
  for (const mark of article.querySelectorAll('mark[data-quire-search-hit]')) {
    mark.replaceWith(document.createTextNode(mark.textContent ?? ''));
  }
  article.normalize();
}

function matchOffsets(text: string, needle: string): number[] {
  const offsets: number[] = [];
  let index = text.indexOf(needle);
  while (index >= 0) {
    offsets.push(index);
    index = text.indexOf(needle, index + needle.length);
  }
  return offsets;
}

function revealSearchResult(article: HTMLElement, result: DocumentSearchResult, query: string, source: string): void {
  clearSearchHighlights(article);
  const candidates = [...article.querySelectorAll<HTMLElement>('[data-source-line-start]')]
    .filter((element) => {
      const start = Number(element.dataset.sourceLineStart);
      const end = Number(element.dataset.sourceLineEnd);
      return start <= result.lineNumber && end >= result.lineNumber;
    })
    .sort((left, right) => {
      const leftSpan = Number(left.dataset.sourceLineEnd) - Number(left.dataset.sourceLineStart);
      const rightSpan = Number(right.dataset.sourceLineEnd) - Number(right.dataset.sourceLineStart);
      return leftSpan - rightSpan;
    });
  const target = candidates[0] ?? (result.headingId ? document.getElementById(result.headingId) : undefined) ?? article;
  target.scrollIntoView({ behavior: 'smooth', block: 'center' });

  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return;
  const sourceLines = source.split('\n');
  const sourceStartLine = Number(target.dataset.sourceLineStart) || 1;
  const sourceEndLine = Number(target.dataset.sourceLineEnd) || sourceLines.length;
  const sourceStart = sourceLines.slice(0, sourceStartLine - 1).reduce((offset, line) => offset + line.length + 1, 0);
  const sourceText = sourceLines
    .slice(sourceStartLine - 1, sourceEndLine)
    .join('\n')
    .toLocaleLowerCase();
  const sourceMatches = matchOffsets(sourceText, needle);
  const occurrence = sourceMatches.indexOf(result.startOffset - sourceStart);
  const walker = article.ownerDocument.createTreeWalker(target, NodeFilter.SHOW_TEXT);
  const textNodes: Text[] = [];
  let node = walker.nextNode();
  while (node) {
    if (!node.parentElement?.closest('button, script, style, .header-anchor, .diagram-toolbar, .embed-shell'))
      textNodes.push(node as Text);
    node = walker.nextNode();
  }
  const renderedText = textNodes
    .map((textNode) => textNode.data)
    .join('')
    .toLocaleLowerCase();
  const renderedMatches = matchOffsets(renderedText, needle);
  // Hidden source text, such as a link destination, must not select another visible hit.
  if (occurrence < 0 || sourceMatches.length !== renderedMatches.length) return;
  const matchIndex = renderedMatches[occurrence];
  if (matchIndex === undefined) return;
  const matchEnd = matchIndex + query.trim().length;
  let renderedOffset = 0;
  let firstMark: HTMLElement | undefined;
  for (const textNode of textNodes) {
    const nodeEnd = renderedOffset + textNode.length;
    const start = Math.max(matchIndex, renderedOffset);
    const end = Math.min(matchEnd, nodeEnd);
    if (start < end) {
      const range = article.ownerDocument.createRange();
      range.setStart(textNode, start - renderedOffset);
      range.setEnd(textNode, end - renderedOffset);
      const mark = article.ownerDocument.createElement('mark');
      mark.dataset.quireSearchHit = 'true';
      range.surroundContents(mark);
      firstMark ??= mark;
    }
    renderedOffset = nodeEnd;
    if (renderedOffset >= matchEnd) break;
  }
  firstMark?.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

interface ReaderSearchOptions {
  source: string;
  workspace?: WorkspaceSnapshot;
  articleRef: RefObject<HTMLElement | null>;
  closeOverlay(): void;
  openWorkspaceFile(file: WorkspaceFile): void;
}

export function useReaderSearch(options: ReaderSearchOptions) {
  const [commandQuery, setCommandQuery] = useState('');
  const [fileFilter, setFileFilter] = useState('');
  const deferredQuery = useDeferredValue(commandQuery);
  const deferredFileFilter = useDeferredValue(fileFilter);
  const commandMatches = useMemo(
    () => searchMarkdown(options.source, deferredQuery, 8),
    [deferredQuery, options.source],
  );
  const workspaceMatches = useMemo(() => {
    const needle = deferredQuery.trim().toLocaleLowerCase();
    if (!needle || !options.workspace) return [];
    return options.workspace.files.filter((file) => file.path.toLocaleLowerCase().includes(needle)).slice(0, 8);
  }, [deferredQuery, options.workspace]);
  const filteredFiles = useMemo(() => {
    const needle = deferredFileFilter.trim().toLowerCase();
    if (!needle || !options.workspace) return [];
    return options.workspace.files.filter((file) => file.path.toLowerCase().includes(needle));
  }, [deferredFileFilter, options.workspace]);

  const jumpToSearchResult = (result: DocumentSearchResult) => {
    const query = commandQuery;
    options.closeOverlay();
    setCommandQuery('');
    requestAnimationFrame(() => {
      if (options.articleRef.current) revealSearchResult(options.articleRef.current, result, query, options.source);
    });
  };

  const openWorkspaceSearchResult = (file: WorkspaceFile) => {
    options.closeOverlay();
    setCommandQuery('');
    options.openWorkspaceFile(file);
  };

  return {
    commandQuery,
    setCommandQuery,
    fileFilter,
    setFileFilter,
    commandMatches,
    workspaceMatches,
    filteredFiles,
    jumpToSearchResult,
    openWorkspaceSearchResult,
  };
}

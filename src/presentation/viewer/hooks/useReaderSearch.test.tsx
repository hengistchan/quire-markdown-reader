import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useReaderSearch } from './useReaderSearch';

let article: HTMLElement;
const originalScrollIntoView = HTMLElement.prototype.scrollIntoView;

beforeEach(() => {
  article = document.createElement('article');
  document.body.append(article);
  HTMLElement.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    callback(0);
    return 1;
  });
});

afterEach(() => {
  article.remove();
  HTMLElement.prototype.scrollIntoView = originalScrollIntoView;
  vi.unstubAllGlobals();
});

function search(source: string, query: string) {
  const { result } = renderHook(() =>
    useReaderSearch({
      source,
      articleRef: { current: article },
      closeOverlay: vi.fn(),
      openWorkspaceFile: vi.fn(),
    }),
  );
  act(() => result.current.setCommandQuery(query));
  return result;
}

describe('useReaderSearch highlighting', () => {
  it('distinguishes repeated matches on one line and clears the preceding highlight', () => {
    article.innerHTML = '<p data-source-line-start="1" data-source-line-end="1">needle needle needle</p>';
    const result = search('needle needle needle', 'needle');
    act(() => result.current.jumpToSearchResult(result.current.commandMatches[1]!));
    expect(article.innerHTML).toContain('needle <mark data-quire-search-hit="true">needle</mark> needle');

    act(() => result.current.setCommandQuery('needle'));
    act(() => result.current.jumpToSearchResult(result.current.commandMatches[2]!));
    expect(article.querySelectorAll('mark')).toHaveLength(1);
    expect(article.innerHTML).toContain('needle needle <mark data-quire-search-hit="true">needle</mark>');
  });

  it('uses the source offset within a multiline block rather than the first block match', () => {
    article.innerHTML =
      '<h1 data-source-line-start="1" data-source-line-end="1">needle</h1><p data-source-line-start="3" data-source-line-end="4">needle\nneedle needle</p>';
    const result = search('# needle\n\nneedle\nneedle needle', 'needle');
    act(() => result.current.jumpToSearchResult(result.current.commandMatches[3]!));
    expect(article.querySelector('p')?.innerHTML).toBe(
      'needle\nneedle <mark data-quire-search-hit="true">needle</mark>',
    );
    expect(article.querySelector('h1 mark')).toBeNull();
  });

  it('highlights a match split across inline text nodes without removing their markup', () => {
    article.innerHTML = '<p data-source-line-start="1" data-source-line-end="1">needle <strong>nee</strong>dle</p>';
    const result = search('needle needle', 'needle');
    act(() => result.current.jumpToSearchResult(result.current.commandMatches[1]!));
    expect([...article.querySelectorAll('mark')].map((mark) => mark.textContent).join('')).toBe('needle');
    expect(article.querySelector('strong mark')?.textContent).toBe('nee');
    expect(article.textContent).toBe('needle needle');
  });

  it('does not mark a different visible occurrence when the source-only match has no counterpart', () => {
    article.innerHTML = '<p data-source-line-start="1" data-source-line-end="1">needle</p>';
    const result = search('needle needle', 'needle');
    act(() => result.current.jumpToSearchResult(result.current.commandMatches[1]!));
    expect(article.querySelector('mark')).toBeNull();
  });

  it('preserves Unicode offsets when selecting CJK matches split across inline nodes', () => {
    article.innerHTML = '<p data-source-line-start="1" data-source-line-end="1">😀 中文 <strong>中</strong>文 中文</p>';
    const result = search('😀 中文 中文 中文', '中文');
    act(() => result.current.jumpToSearchResult(result.current.commandMatches[1]!));
    expect([...article.querySelectorAll('mark')].map((mark) => mark.textContent).join('')).toBe('中文');
    expect(article.querySelector('strong mark')?.textContent).toBe('中');
    expect(article.innerHTML).toContain('😀 中文 <strong><mark');
    expect(article.textContent).toBe('😀 中文 中文 中文');
  });

  it('does not mistake a link destination for the next visible match', () => {
    article.innerHTML = '<p data-source-line-start="1" data-source-line-end="1"><a href="needle">needle</a> needle</p>';
    const result = search('[needle](needle) needle', 'needle');
    act(() => result.current.jumpToSearchResult(result.current.commandMatches[1]!));
    expect(article.querySelector('mark')).toBeNull();
    expect(article.textContent).toBe('needle needle');
  });
});

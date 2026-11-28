import { describe, expect, it } from 'vitest';
import { MemoryImportedDocumentRegistry } from './importedDocumentRegistry';

describe('MemoryImportedDocumentRegistry', () => {
  it('keeps imported documents recoverable within the current reader session', () => {
    const registry = new MemoryImportedDocumentRegistry();
    const document = { title: 'Pasted.md', markdown: '# Pasted' };

    const sessionId = registry.put(document, 'session-1');

    expect(sessionId).toBe('session-1');
    expect(registry.get(sessionId)).toEqual(document);
    registry.remove(sessionId);
    expect(registry.get(sessionId)).toBeUndefined();
  });

  it('clears all session-only imports', () => {
    const registry = new MemoryImportedDocumentRegistry();
    registry.put({ title: 'A.md', markdown: 'A' }, 'a');
    registry.put({ title: 'B.md', markdown: 'B' }, 'b');

    registry.clear();

    expect(registry.get('a')).toBeUndefined();
    expect(registry.get('b')).toBeUndefined();
  });

  it('keeps recently used and active imports within entry and byte budgets', () => {
    const registry = new MemoryImportedDocumentRegistry(2, 100);
    registry.put({ title: 'A', markdown: 'A' }, 'a');
    registry.put({ title: 'B', markdown: 'B' }, 'b');
    registry.get('a');
    registry.put({ title: 'C', markdown: 'C' }, 'c');
    expect(registry.get('b')).toBeUndefined();
    expect(registry.get('a')).toBeDefined();

    registry.put({ title: 'Large', markdown: 'x'.repeat(200) }, 'large');
    expect(registry.get('a')).toBeUndefined();
    expect(registry.get('c')).toBeUndefined();
    expect(registry.get('large')).toBeDefined();
    registry.remove('large');
    registry.put({ title: 'D', markdown: 'D' }, 'd');
    registry.put({ title: 'E', markdown: 'E' }, 'e');
    expect(registry.get('d')).toBeDefined();
    expect(registry.get('e')).toBeDefined();
  });

  it('releases imports no longer reachable from reader history', () => {
    const registry = new MemoryImportedDocumentRegistry();
    registry.put({ title: 'A', markdown: 'A' }, 'a');
    registry.put({ title: 'B', markdown: 'B' }, 'b');
    registry.retain(new Set(['b']));

    expect(registry.get('a')).toBeUndefined();
    expect(registry.get('b')).toBeDefined();
  });
});

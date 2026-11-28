import { sameNavigationTarget, type NavigationTarget } from '../../domain/navigation/navigationTarget';
import type { BrowserHistoryEntry, BrowserHistoryPort } from './browserHistory';

export interface NavigationSnapshot {
  current?: NavigationTarget;
  canGoBack: boolean;
  canGoForward: boolean;
}

export type NavigationIntent = 'push' | 'replace' | 'traverse';

export type NavigationListener = (snapshot: NavigationSnapshot, intent: NavigationIntent) => void;

export class NavigationController {
  private target?: NavigationTarget;
  private index: number;
  private maxIndex: number;
  private readonly listeners = new Set<NavigationListener>();
  private unsubscribeHistory?: () => void;
  private readonly entries = new Map<number, NavigationTarget | undefined>();

  constructor(private readonly history: BrowserHistoryPort) {
    const entry = history.current();
    this.target = entry.target;
    this.index = entry.index;
    this.maxIndex = entry.maxIndex;
    this.entries.set(entry.index, entry.target);
  }

  start(): void {
    if (this.unsubscribeHistory) return;
    const entry = this.history.current();
    this.target = entry.target;
    this.index = entry.index;
    this.maxIndex = entry.maxIndex;
    this.entries.set(entry.index, entry.target);
    this.history.replace(entry);
    this.unsubscribeHistory = this.history.subscribe((next) => this.traverse(next));
  }

  dispose(): void {
    this.unsubscribeHistory?.();
    this.unsubscribeHistory = undefined;
    this.listeners.clear();
  }

  importedSessionIds(): ReadonlySet<string> {
    return new Set(
      [...this.entries.values()].flatMap((target) =>
        target?.document.kind === 'imported' ? [target.document.sessionId] : [],
      ),
    );
  }

  current(): NavigationSnapshot {
    return this.snapshot();
  }

  push(target: NavigationTarget): void {
    this.start();
    if (sameNavigationTarget(this.target, target)) {
      this.replace(target);
      return;
    }
    const previousTarget = this.target;
    for (const index of this.entries.keys()) if (index > this.index) this.entries.delete(index);
    this.entries.set(this.index, previousTarget);
    this.index += 1;
    this.maxIndex = this.index;
    this.history.replace({ target: previousTarget, index: this.index - 1, maxIndex: this.maxIndex });
    this.target = target;
    this.entries.set(this.index, target);
    this.history.push({ target, index: this.index, maxIndex: this.maxIndex });
    this.notify('push');
  }

  replace(target: NavigationTarget): void {
    this.start();
    this.target = target;
    this.entries.set(this.index, target);
    this.history.replace({ target, index: this.index, maxIndex: this.maxIndex });
    this.notify('replace');
  }

  pushFragment(fragment?: string): NavigationTarget | undefined {
    if (!this.target) return undefined;
    const target = { ...this.target, fragment };
    this.push(target);
    return target;
  }

  back(): void {
    this.history.back();
  }

  forward(): void {
    this.history.forward();
  }

  subscribe(listener: NavigationListener): () => void {
    this.start();
    this.listeners.add(listener);
    listener(this.snapshot(), 'replace');
    return () => this.listeners.delete(listener);
  }

  private traverse(entry: BrowserHistoryEntry): void {
    this.target = entry.target;
    this.index = entry.index;
    this.maxIndex = Math.max(this.maxIndex, entry.maxIndex);
    this.entries.set(entry.index, entry.target);
    this.notify('traverse');
  }

  private snapshot(): NavigationSnapshot {
    return {
      current: this.target,
      canGoBack: this.index > 0,
      canGoForward: this.index < this.maxIndex,
    };
  }

  private notify(intent: NavigationIntent): void {
    const snapshot = this.snapshot();
    for (const listener of this.listeners) listener(snapshot, intent);
  }
}

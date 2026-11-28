import { enhanceCodeBlocks, type CodeEnhancementLabels, type CodeEnhancementOptions } from './codeEnhancements';
import { enhanceDiagrams, type DiagramEnhancementLabels } from './diagramEnhancements';
import { enhanceEmbeds, type EmbedEnhancementLabels, type EmbedEnhancementOptions } from './embedEnhancements';

export interface DocumentEnhancementLabels
  extends CodeEnhancementLabels, DiagramEnhancementLabels, EmbedEnhancementLabels {}

export interface DocumentEnhancementOptions extends CodeEnhancementOptions, EmbedEnhancementOptions {}

export function enhanceDocument(
  article: HTMLElement,
  labels: DocumentEnhancementLabels,
  options: DocumentEnhancementOptions = {},
): () => void {
  const cleanups = [
    enhanceCodeBlocks(article, labels, options),
    enhanceDiagrams(article, labels),
    enhanceEmbeds(article, labels, options),
  ];
  return () => cleanups.forEach((fn) => fn());
}

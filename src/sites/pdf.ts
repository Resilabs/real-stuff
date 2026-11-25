import type { PageContext } from '../engine/context';
import { deepQueryAll } from '../engine/dom';

/**
 * Online PDF tools (paid tier in the reference product). Their AI assistants
 * are hidden by cosmetic rules. Adobe Acrobat builds its interface from web
 * components, so the same selectors are also applied inside shadow roots,
 * which stylesheet rules cannot reach.
 */

const ACROBAT_SHADOW_TARGETS = [
  'div[data-test-id="readAloudStart"]',
  'div[data-test-id="assistant"]',
  'div[data-testid="skinny-rail-button-verb-outline"]',
  '[data-test-id="verb-tile-verb-doc-podcast-button"]',
  '[data-test-id="verb-tile-verb-knowledge-workspace-button"]',
  '[data-test-id="verb-tile-verb-creation-button"]',
  '[data-test-id="verb-tile-verb-qanda-button"]',
  '[data-test-id="verb-tile-verb-outline-button"]',
  '[data-test-id="dp-stylize-pdf"]',
  '[data-test-id="file-type-express-radio"]',
  '[data-testid="podcast-option-convo"]',
  '[data-testid="auto-summary-card"]',
  '[data-testid="genai-assistant-button"]',
  '[data-testid="Open generative summary"]',
  '[data-testid="Open AI Assistant"]',
  '[data-testid="ai-assistant-accordion"]',
  '[class*="GenAIAutoSummaryProgress_"]',
  '[class*="GenAIAutoSummary_"]',
].join(',');

export function pdfModule(ctx: PageContext): void {
  const host = location.hostname;
  if (host !== 'acrobat.adobe.com' && !host.endsWith('.acrobat.adobe.com')) return;
  ctx.scanner.add(() => {
    for (const node of deepQueryAll(document, ACROBAT_SHADOW_TARGETS)) {
      // Light-DOM matches are already covered by the stylesheet; this is for shadow trees.
      if (node.getRootNode() === document) continue;
      ctx.hider.hide(node, 'rule', 'ai-feature');
    }
  });
}

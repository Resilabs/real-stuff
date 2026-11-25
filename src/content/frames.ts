import { boot } from './boot';

/**
 * Embedded frames on Microsoft 365 and Adobe Acrobat, where the editors live
 * in iframes on a different origin from the page that hosts them. The top
 * frame is already covered by content.js.
 */
if (window.top !== window) boot({ only: ['microsoft365', 'pdf'] });

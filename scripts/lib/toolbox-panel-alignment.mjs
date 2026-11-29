import assert from 'node:assert/strict';

/** Measure painted edges after layout, including the panel with actual content. */
export async function assertToolboxPanelAlignment(page) {
  const edges = await page.locator('[data-page="tools"]').evaluate(root => {
    const rail = root.querySelector('nav[aria-label="工具功能"]');
    const editor = rail.nextElementSibling;
    const heading = [...editor.querySelectorAll('.toolbox-embedded-toolbar:has(> .min-w-0), h2')]
      .find(node => node.getBoundingClientRect().height > 1 && node.getBoundingClientRect().width > 1);
    const box = node => {
      const { top, bottom, left, right } = node.getBoundingClientRect();
      return { top, bottom, left, right };
    };
    return {
      rail: box(rail), editor: box(editor), directoryHeading: box(rail.querySelector('[role="tablist"]')),
      editorHeading: box(heading.tagName === 'H2' ? heading.parentElement : heading),
      back: box(root.querySelector('.sub-page-back')), feedback: box(root.querySelector('.public-contact-trigger')),
      pageWidth: root.clientWidth,
    };
  });
  const equal = (a, b, label) => assert.ok(Math.abs(a - b) <= 1.5, `${label}: ${a} vs ${b}`);
  equal(edges.rail.bottom, edges.editor.top, 'tabs above editor');
  equal(edges.rail.left, edges.editor.left, 'tabs and editor start');
  equal(edges.rail.right, edges.editor.right, 'tabs and editor end');
  equal(edges.rail.left, edges.pageWidth - edges.editor.right, 'outer gutters');
  equal(edges.back.left, edges.rail.left, 'back button and directory');
  equal(edges.feedback.right, edges.editor.right, 'feedback button and editor');
  return edges;
}

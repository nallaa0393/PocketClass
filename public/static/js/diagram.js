// Renders a lesson diagram spec (compare / flow / stack / callout) as semantic
// HTML. Every diagram ships a linear text equivalent for screen readers.

import { esc } from './core.js'

function compare(d, accent) {
  return `<div class="dg dg-compare" style="--dg-accent:${accent}">
    <div class="dg-col dg-left">
      <div class="dg-h">${esc(d.left.title)}</div>
      ${d.left.items.map((i) => `<div class="dg-item">${esc(i)}</div>`).join('')}
    </div>
    <div class="dg-vs" aria-hidden="true">vs</div>
    <div class="dg-col dg-right">
      <div class="dg-h">${esc(d.right.title)}</div>
      ${d.right.items.map((i) => `<div class="dg-item">${esc(i)}</div>`).join('')}
    </div>
  </div>`
}

function flow(d, accent) {
  const n = d.steps.length
  return `<div class="dg dg-flow" style="--dg-accent:${accent}">
    ${d.steps
      .map(
        (s, i) => `<div class="dg-step">
          <div class="dg-node"><span class="dg-n">${i + 1}</span></div>
          <div class="dg-step-body">
            <div class="dg-h">${esc(s.label)}</div>
            <div class="dg-d">${esc(s.detail)}</div>
          </div>
          ${i < n - 1 ? '<div class="dg-link" aria-hidden="true"></div>' : ''}
        </div>`,
      )
      .join('')}
  </div>`
}

function stack(d, accent) {
  return `<div class="dg dg-stack" style="--dg-accent:${accent}">
    ${d.layers
      .map(
        (l, i) => `<div class="dg-layer" style="--i:${i}">
          <div class="dg-h">${esc(l.label)}</div>
          <div class="dg-d">${esc(l.detail)}</div>
        </div>`,
      )
      .join('')}
  </div>`
}

function callout(d, accent) {
  return `<div class="dg dg-callout" style="--dg-accent:${accent}">
    <div class="dg-glyph" aria-hidden="true">${esc(d.glyph || '·')}</div>
    <div class="dg-points">
      ${d.points.map((p) => `<div class="dg-point"><div class="dg-h">${esc(p.label)}</div><div class="dg-d">${esc(p.detail)}</div></div>`).join('')}
    </div>
  </div>`
}

/** Renders a diagram. `accent` is any CSS colour; defaults to the copper accent. */
export function renderDiagram(spec, accent = 'var(--accent)') {
  if (!spec || !spec.kind) return ''
  switch (spec.kind) {
    case 'compare': return compare(spec, accent)
    case 'flow': return flow(spec, accent)
    case 'stack': return stack(spec, accent)
    case 'callout': return callout(spec, accent)
    default: return ''
  }
}

/** Linear text equivalent, as list items (for the screen-reader/transcript view). */
export function diagramTextList(spec) {
  if (!spec) return []
  switch (spec.kind) {
    case 'compare':
      return [`${spec.left.title}: ${spec.left.items.join('; ')}`, `In contrast — ${spec.right.title}: ${spec.right.items.join('; ')}`]
    case 'flow':
      return spec.steps.map((s, i) => `${i + 1}. ${s.label} — ${s.detail}`)
    case 'stack':
      return spec.layers.map((s) => `${s.label} — ${s.detail}`)
    case 'callout':
      return spec.points.map((s) => `${s.label} — ${s.detail}`)
    default:
      return []
  }
}

import type { Graph } from './graph.ts'
import { truncate } from './names.ts'

const uml = (code: number): string => `<U+${code.toString(16).toUpperCase().padStart(4, '0')}>`

/** Keep PlantUML from reading names as markup: tags, quotes, and doubled creole markers. */
export function escapePlantUml(text: string): string {
  return text.replace(/(_{2,}|\*{2,}|\/{2,}|-{2,})|[<>"~\\[\]\r\n]/g, (match, run?: string) =>
    run ? [...run].map((c) => uml(c.charCodeAt(0))).join('') : uml(match.charCodeAt(0)),
  )
}

/** PlantUML fails on the whole file when one declaration runs to thousands of characters. */
const PLANTUML_NAME_MAX = 600

/**
 * A quoted class name. Over-long ones are cut in the middle. PlantUML takes a
 * trailing "<...>" for generic parameters even when escaped, so a space follows it.
 */
function plantUmlName(name: string): string {
  return `"${escapePlantUml(truncate(name, PLANTUML_NAME_MAX))}${name.endsWith('>') ? ' ' : ''}"`
}

const MERMAID_NAMED: Record<string, string> = { '<': '#lt;', '>': '#gt;', '"': '#quot;', '&': '#amp;' }

/** Mermaid entity codes for everything its class diagram grammar could claim. */
export function escapeMermaid(text: string): string {
  return text.replace(/[<>"&#;:`~{}[\]()|*_\\\r\n]/g, (c) => MERMAID_NAMED[c] ?? `#${c.charCodeAt(0)};`)
}

export function toPlantUml(graph: Graph, horizontal = false): string {
  const lines = ['@startuml', 'set separator none', 'hide empty members']
  if (horizontal) lines.push('left to right direction')
  for (const node of graph.nodes) {
    const keyword = node.stereotypes.includes('enum') ? 'enum' : 'class'
    const generic = node.params.length ? `<${node.params.join(', ')}>` : ''
    const tags = node.stereotypes
      .filter((s) => s !== 'enum' && s !== 'template')
      .map((s) => ` <<${s}>>`)
      .join('')
    const head = `${keyword} ${plantUmlName(node.name)} as ${node.key}${generic}${tags}`
    if (node.members.length === 0) lines.push(head)
    else lines.push(`${head} {`, ...node.members.map((m) => `  {field} ${escapePlantUml(truncate(m, PLANTUML_NAME_MAX))}`), '}')
  }
  for (const e of graph.edges) {
    const arrow = e.kind === 'generalization' ? '<|--' : '<..'
    // The leading stereotype is ours and stays literal; the rest comes from the binary.
    const [, tag = '', rest = ''] = /^(<<(?:bind|virtual)>>)?([\s\S]*)$/.exec(e.label)!
    const label = tag + escapePlantUml(rest)
    lines.push(`${e.to} ${arrow} ${e.from}${label ? ` : ${label}` : ''}`)
  }
  lines.push('@enduml', '')
  return lines.join('\n')
}

export function toMermaid(graph: Graph, horizontal = false): string {
  const lines = ['classDiagram', `  direction ${horizontal ? 'LR' : 'TB'}`]
  for (const node of graph.nodes) {
    const params = node.params.length ? `<${node.params.join(', ')}>` : ''
    lines.push(`  class ${node.key}["${escapeMermaid(node.name + params)}"]`)
    // Mermaid allows one annotation per class.
    const tag = node.stereotypes.includes('abstract') ? 'abstract' : node.stereotypes[0]
    if (tag) lines.push(`  <<${tag}>> ${node.key}`)
    for (const m of node.members) lines.push(`  ${node.key} : ${escapeMermaid(m)}`)
  }
  for (const e of graph.edges) {
    const label = e.label ? ` : ${escapeMermaid(e.label.replaceAll('<<virtual>>', 'virtual').replace(/^<<bind>>/, 'bind'))}` : ''
    lines.push(
      `  ${e.to} ${e.kind === 'generalization' ? '<|--' : '<..'} ${e.from}${label}`,
    )
  }
  lines.push('')
  const text = lines.join('\n')
  const warning = mermaidLimit(text, graph.edges.length)
  return warning ? text.replace('classDiagram\n', `classDiagram\n  %% ${warning}\n`) : text
}

/** Mermaid's defaults, which a diagram cannot raise for itself */
const MERMAID_MAX_TEXT = 50_000
const MERMAID_MAX_EDGES = 500

/** Why a stock Mermaid renderer will refuse this file, if it will */
export function mermaidLimit(text: string, edges: number): string | null {
  const over = [
    text.length > MERMAID_MAX_TEXT && `maxTextSize (${MERMAID_MAX_TEXT} characters)`,
    edges > MERMAID_MAX_EDGES && `maxEdges (${MERMAID_MAX_EDGES})`,
  ].filter(Boolean)
  return over.length ? `Too large for Mermaid's default ${over.join(' and ')}. Raise it in mermaid.initialize.` : null
}

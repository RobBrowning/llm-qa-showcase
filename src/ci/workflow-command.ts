/**
 * Builds GitHub Actions workflow commands (`::warning title=...::message`)
 * with the escaping the runner expects. Properties are split on commas and
 * end at `::`, so a raw comma or colon in a title cuts it short (issue #2).
 * Escapes match the runner's own: data gets %, CR and LF; properties also
 * get colon and comma. `%` goes first so the other escapes are not doubled.
 */

export type Annotation = 'notice' | 'warning' | 'error';

export function escapeData(s: string): string {
  return s.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
}

export function escapeProperty(s: string): string {
  return escapeData(s).replace(/:/g, '%3A').replace(/,/g, '%2C');
}

export function workflowCommand(command: Annotation, properties: Record<string, string>, message: string): string {
  const props = Object.entries(properties)
    .map(([k, v]) => `${k}=${escapeProperty(v)}`)
    .join(',');
  return `::${command}${props ? ` ${props}` : ''}::${escapeData(message)}`;
}

import { formatFindingComment, type Finding } from './inline-findings.js';

export interface ChangedFile {
  filename: string;
  /** Set when the file was renamed; the path a finding may cite. */
  previous_filename?: string;
  /** Absent for binary files and diffs GitHub considers too large. */
  patch?: string;
}

const HUNK_HEADER = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

/**
 * New-side line numbers GitHub accepts for a RIGHT-side review comment:
 * every added or context row inside a hunk of the file's patch.
 */
export function commentableLines(patch: string | undefined): Set<number> {
  const lines = new Set<number>();
  let next = 0;
  for (const row of (patch ?? '').split('\n')) {
    const header = row.match(HUNK_HEADER);
    if (header) {
      next = Number(header[1]);
      continue;
    }
    if (next === 0 || row.startsWith('-') || row.startsWith('\\')) continue;
    lines.add(next);
    next++;
  }
  return lines;
}

export function splitByDiff(
  findings: Finding[],
  files: ChangedFile[],
): { inDiff: Finding[]; outside: Finding[] } {
  // Findings may cite a pre-rename path; GitHub anchors line comments on the
  // new path, so map the old path to the same patch and rewrite on match.
  const byPath = new Map<string, { target: string; lines: Set<number> }>();
  for (const f of files) {
    const entry = { target: f.filename, lines: commentableLines(f.patch) };
    byPath.set(f.filename, entry);
    // A same-named path elsewhere in the diff (rename + new file) wins.
    if (f.previous_filename && f.previous_filename !== f.filename && !byPath.has(f.previous_filename)) {
      byPath.set(f.previous_filename, entry);
    }
  }
  const inDiff: Finding[] = [];
  const outside: Finding[] = [];
  for (const f of findings) {
    const match = byPath.get(f.file);
    if (match?.lines.has(f.line)) {
      inDiff.push(match.target === f.file ? f : { ...f, file: match.target });
    } else {
      outside.push(f);
    }
  }
  return { inDiff, outside };
}

/** Markdown for findings that cannot be posted as line comments. */
export function findingsSection(findings: Finding[]): string {
  if (findings.length === 0) return '';
  const rows = findings.map((f) => `- \`${f.file}:${f.line}\` ${formatFindingComment(f)}`);
  return ['### Findings not posted inline', '', ...rows].join('\n');
}

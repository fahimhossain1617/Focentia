const TOOL_CALL_LINE_RE =
  /^\s*(?:open_page|show_action_button|create_note|append_note|edit_note|notes_save|notes_organize_tree|notes_search|notes_delete|notes_create_folder|planner_add_tasks|planner_list_tasks|planner_update_task|planner_delete_task|planner_save_routine_template|focus_start|focus_control|timelog_list_subjects|timelog_log_minutes|timelog_add_subject|timelog_delete_log|mind_add_item|mind_delete_item|learning_create_roadmap|reminders_manage|blocker_open_picker|settings_update)\s*\([\s\S]*?\)\s*;?\s*$/gim;

const TOOL_CALL_INLINE_RE =
  /\b(?:open_page|show_action_button|create_note|append_note|edit_note|notes_save|notes_organize_tree|planner_add_tasks|focus_start|blocker_open_picker)\s*\([^)]*\)/gi;

export interface SanitizeOverlayOptions {
  isStreaming?: boolean;
  isProgrammingRequest?: boolean;
  stripValidDiagramCards?: boolean;
}

function unescapeJsonStringLiteral(rawEscaped: string): string {
  return rawEscaped.replace(/\\(["\\/bfnrt]|u[0-9a-fA-F]{4})/g, (match, esc: string) => {
    switch (esc) {
      case '"':
        return '"';
      case '\\':
        return '\\';
      case '/':
        return '/';
      case 'b':
        return '\b';
      case 'f':
        return '\f';
      case 'n':
        return '\n';
      case 'r':
        return '\r';
      case 't':
        return '\t';
      default:
        if (esc.startsWith('u') && esc.length === 5) {
          const code = Number.parseInt(esc.slice(1), 16);
          return Number.isFinite(code) ? String.fromCharCode(code) : match;
        }
        return match;
    }
  });
}

function extractDiagramFields(candidate: string): { memoryTrick?: string; followUp?: string } {
  const trimmed = candidate.trim();
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const memoryTrick =
          typeof parsed.memoryTrick === 'string' && parsed.memoryTrick.trim()
            ? parsed.memoryTrick.trim()
            : undefined;
        const followUp =
          typeof parsed.followUp === 'string' && parsed.followUp.trim()
            ? parsed.followUp.trim()
            : undefined;
        return { memoryTrick, followUp };
      }
    } catch {
      // Fall through to regex extraction for truncated/malformed JSON
    }
  }

  const trickMatch = /(?:^|[\{,])\s*"memoryTrick"\s*:\s*"((?:\\.|[^"\\])*)"/.exec(candidate);
  const followMatch = /(?:^|[\{,])\s*"followUp"\s*:\s*"((?:\\.|[^"\\])*)"/.exec(candidate);
  const memoryTrick = trickMatch?.[1]
    ? unescapeJsonStringLiteral(trickMatch[1]).trim() || undefined
    : undefined;
  const followUp = followMatch?.[1]
    ? unescapeJsonStringLiteral(followMatch[1]).trim() || undefined
    : undefined;
  return { memoryTrick, followUp };
}

function formatExtractedDiagramProse(
  fields: { memoryTrick?: string; followUp?: string },
  contextHint: string
): string {
  const parts: string[] = [];
  const sample = `${fields.memoryTrick || ''}${fields.followUp || ''}${contextHint}`;
  const isBangla = /[\u0980-\u09FF]/.test(sample);
  if (fields.memoryTrick) {
    parts.push(
      isBangla
        ? `**মনে রাখার কৌশল:** ${fields.memoryTrick}`
        : `**Memory Tip:** ${fields.memoryTrick}`
    );
  }
  if (fields.followUp) {
    parts.push(fields.followUp);
  }
  return parts.join('\n\n');
}

function isDiagramSchemaPayload(candidate: string): boolean {
  if (
    !candidate.includes('"layout"') &&
    !candidate.includes('"nodes"') &&
    !candidate.includes('"edges"')
  ) {
    return false;
  }

  const trimmed = candidate.trim();
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return false;
      const hasKnownLayout =
        typeof parsed.layout === 'string' &&
        /^(?:tree|converging|roadmap)$/i.test(parsed.layout.trim());
      const hasAnyLayoutKey = typeof parsed.layout === 'string';
      const hasNodesOrEdges = Array.isArray(parsed.nodes) || Array.isArray(parsed.edges);
      const hasBothNodesAndEdges = Array.isArray(parsed.nodes) && Array.isArray(parsed.edges);
      const hasMeta =
        typeof parsed.title === 'string' ||
        typeof parsed.memoryTrick === 'string' ||
        typeof parsed.followUp === 'string';
      return (
        (hasKnownLayout && (hasNodesOrEdges || hasMeta)) ||
        (hasAnyLayoutKey && hasNodesOrEdges) ||
        (hasBothNodesAndEdges && hasMeta)
      );
    } catch {
      // Fall through to truncated/malformed heuristic
    }
  }

  const hasKnownLayout = /"layout"\s*:\s*"(?:tree|converging|roadmap)"/i.test(candidate);
  const hasLayoutKey = /"layout"\s*:/i.test(candidate);
  const hasNodesKey = /"nodes"\s*:\s*\[/i.test(candidate);
  const hasEdgesKey = /"edges"\s*:\s*\[/i.test(candidate);
  const hasTitleOrTip = /"(?:title|memoryTrick|followUp)"\s*:/i.test(candidate);

  return (
    hasKnownLayout ||
    (hasLayoutKey && (hasNodesKey || hasEdgesKey || hasTitleOrTip)) ||
    (hasNodesKey && (hasEdgesKey || hasTitleOrTip))
  );
}

function looksLikeStreamingDiagramJsonStart(candidate: string): boolean {
  const trimmed = candidate.trim();
  if (!trimmed.startsWith('{')) return false;
  if (/^\{\s*(?:"(?:l(?:a(?:y(?:o(?:u(?:t)?)?)?)?)?)?)?$/.test(trimmed)) {
    return true;
  }
  if (
    /^\{\s*"layout"\s*:\s*(?:"(?:t(?:r(?:e(?:e)?)?)?|c(?:o(?:n(?:v(?:e(?:r(?:g(?:i(?:n(?:g)?)?)?)?)?)?)?)?)?|r(?:o(?:a(?:d(?:m(?:a(?:p)?)?)?)?)?)?)?)?$/.test(
      trimmed
    )
  ) {
    return true;
  }
  return /^\{\s*"layout"\s*:\s*"(?:tree|converging|roadmap)"[\s\S]*$/i.test(trimmed);
}

function isValidCompleteDiagramJson(candidate: string): boolean {
  const trimmed = candidate.trim();
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) return false;
  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    return Boolean(
      parsed &&
        typeof parsed === 'object' &&
        !Array.isArray(parsed) &&
        typeof parsed.layout === 'string' &&
        /^(?:tree|converging|roadmap)$/i.test(parsed.layout.trim()) &&
        typeof parsed.title === 'string' &&
        parsed.title.trim().length > 0 &&
        Array.isArray(parsed.nodes) &&
        parsed.nodes.length > 0
    );
  } catch {
    return false;
  }
}

function findMatchingBraceEnd(text: string, openIdx: number): number {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = openIdx; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function stripBareDiagramJsonInText(
  text: string,
  options: SanitizeOverlayOptions,
  contextHint: string
): string {
  if (!text.includes('{')) return text;

  let out = '';
  let i = 0;
  while (i < text.length) {
    const braceIdx = text.indexOf('{', i);
    if (braceIdx === -1) {
      out += text.slice(i);
      break;
    }

    // Only treat `{` as a potential bare JSON object when preceded by start or whitespace/punctuation
    const prevCh = braceIdx > 0 ? text[braceIdx - 1] : '';
    if (prevCh && !/[\s:(\[,]/.test(prevCh)) {
      out += text.slice(i, braceIdx + 1);
      i = braceIdx + 1;
      continue;
    }

    const endIdx = findMatchingBraceEnd(text, braceIdx);
    if (endIdx !== -1) {
      const candidate = text.slice(braceIdx, endIdx + 1);
      if (isDiagramSchemaPayload(candidate)) {
        const before = (out + text.slice(i, braceIdx)).replace(/[ \t]+$/, '');
        const extracted = formatExtractedDiagramProse(
          extractDiagramFields(candidate),
          before || contextHint
        );
        out = before;
        if (extracted) {
          if (out.length > 0 && !out.endsWith('\n\n')) {
            out += out.endsWith('\n') ? '\n' : '\n\n';
          }
          out += extracted;
          const afterRest = text.slice(endIdx + 1);
          if (afterRest.trim().length > 0 && !/^\s*\n\n/.test(afterRest)) {
            out += '\n\n';
          }
        }
        i = endIdx + 1;
        // Skip leading horizontal spaces immediately after stripped JSON
        while (i < text.length && (text[i] === ' ' || text[i] === '\t')) i++;
        continue;
      }
      out += text.slice(i, braceIdx + 1);
      i = braceIdx + 1;
      continue;
    }

    // Unclosed `{` reaching end of text (e.g., streaming or truncated mid-JSON)
    const trailing = text.slice(braceIdx);
    const shouldStripTrailing =
      isDiagramSchemaPayload(trailing) ||
      (Boolean(options.isStreaming) &&
        !options.isProgrammingRequest &&
        looksLikeStreamingDiagramJsonStart(trailing));

    if (shouldStripTrailing) {
      const before = (out + text.slice(i, braceIdx)).replace(/[ \t]+$/, '');
      const extracted = formatExtractedDiagramProse(
        extractDiagramFields(trailing),
        before || contextHint
      );
      out = before;
      if (extracted) {
        if (out.length > 0 && !out.endsWith('\n\n')) {
          out += out.endsWith('\n') ? '\n' : '\n\n';
        }
        out += extracted;
      }
      i = text.length;
      break;
    }

    out += text.slice(i, braceIdx + 1);
    i = braceIdx + 1;
  }

  return out;
}

function stripBaseToolAndTitleSyntax(raw: string, isStreaming: boolean): string {
  let text = raw.normalize('NFC');
  text = text.replace(/\s*\[TITLE:\s*[^\]]*\]\s*/gi, '');
  if (isStreaming) {
    text = text.replace(/\s*\[(?:T(?:I(?:T(?:L(?:E(?::[^\]]*)?)?)?)?)?)?$/i, '');
  } else {
    text = text.replace(/\s*\[TITLE:\s*[^\]]*\]?\s*/gi, '');
  }
  text = text.replace(
    /```(?:json|tool_code|tool|javascript|ts)?\s*\{[\s\S]*?(?:"(?:tool|function|action)"|"(?:name)"\s*:\s*"(?:open_page|show_action_button|create_note|append_note|edit_note|notes_save|notes_organize_tree|notes_search|notes_delete|notes_create_folder|planner_add_tasks|planner_list_tasks|planner_update_task|planner_delete_task|planner_save_routine_template|focus_start|focus_control|timelog_[^"]*|mind_[^"]*|learning_[^"]*|reminders_[^"]*|blocker_[^"]*|settings_update|glory_create_pdf)")[\s\S]*?\}\s*```/gi,
    ''
  );
  text = text.replace(TOOL_CALL_LINE_RE, '');
  text = text.replace(TOOL_CALL_INLINE_RE, '');
  return text;
}

/**
 * Defensive sanitizer for overlay/Notch output and any leaked diagram JSON across
 * fenced blocks (```diagram, ```json, ```) and bare/truncated JSON payloads.
 * Preserves normal programming JSON and (when stripValidDiagramCards is false) valid ```diagram blocks.
 */
export function sanitizeOverlayAndLeakedJson(
  raw: string,
  options: SanitizeOverlayOptions = {}
): string {
  if (typeof raw !== 'string') return '';
  const isStreaming = Boolean(options.isStreaming);
  const isProgrammingRequest = Boolean(options.isProgrammingRequest);
  const stripValidDiagramCards = Boolean(options.stripValidDiagramCards);

  const text = stripBaseToolAndTitleSyntax(raw, isStreaming);
  if (!text) return '';

  const segments: Array<{ kind: 'text' | 'safeFence'; value: string }> = [];
  const fenceOpenRe = /^[ \t]*```([a-zA-Z0-9_-]*)[^\n]*$/gm;
  let cursor = 0;

  while (cursor < text.length) {
    fenceOpenRe.lastIndex = cursor;
    const openMatch = fenceOpenRe.exec(text);
    if (!openMatch) {
      segments.push({ kind: 'text', value: text.slice(cursor) });
      break;
    }

    if (openMatch.index > cursor) {
      segments.push({ kind: 'text', value: text.slice(cursor, openMatch.index) });
    }

    const fenceLang = (openMatch[1] || '').toLowerCase();
    const afterOpenLineIdx = text.indexOf('\n', openMatch.index);
    const bodyStart = afterOpenLineIdx === -1 ? text.length : afterOpenLineIdx + 1;

    const closeRe = /^[ \t]*```[ \t]*$/gm;
    closeRe.lastIndex = bodyStart;
    const closeMatch = afterOpenLineIdx === -1 ? null : closeRe.exec(text);

    const isDiagramFenceLang = fenceLang === 'diagram' || fenceLang === 'glory-diagram';
    const isJsonOrUntaggedFence =
      fenceLang === '' ||
      fenceLang === 'json' ||
      fenceLang === 'javascript' ||
      fenceLang === 'js' ||
      fenceLang === 'ts';

    if (!closeMatch) {
      const body = text.slice(bodyStart);
      const shouldStripUnclosed =
        (isDiagramFenceLang && (stripValidDiagramCards || !isStreaming)) ||
        (isDiagramFenceLang && isStreaming && stripValidDiagramCards) ||
        (isJsonOrUntaggedFence &&
          (isDiagramSchemaPayload(body) ||
            (isStreaming && !isProgrammingRequest && looksLikeStreamingDiagramJsonStart(body))));

      if (shouldStripUnclosed) {
        const extracted = formatExtractedDiagramProse(extractDiagramFields(body), text);
        if (extracted) {
          segments.push({ kind: 'text', value: `\n\n${extracted}` });
        }
      } else {
        segments.push({ kind: 'safeFence', value: text.slice(openMatch.index) });
      }
      cursor = text.length;
      break;
    }

    const body = text.slice(bodyStart, closeMatch.index);
    const fullFence = text.slice(openMatch.index, closeMatch.index + closeMatch[0].length);

    let shouldStripClosed = false;
    if (isDiagramFenceLang) {
      shouldStripClosed = stripValidDiagramCards || !isValidCompleteDiagramJson(body);
    } else if (isJsonOrUntaggedFence) {
      shouldStripClosed = isDiagramSchemaPayload(body);
    }

    if (shouldStripClosed) {
      const extracted = formatExtractedDiagramProse(extractDiagramFields(body), text);
      if (extracted) {
        segments.push({ kind: 'text', value: `\n\n${extracted}\n\n` });
      }
    } else {
      segments.push({ kind: 'safeFence', value: fullFence });
    }

    cursor = closeMatch.index + closeMatch[0].length;
  }

  const rebuilt = segments
    .map((seg) =>
      seg.kind === 'safeFence'
        ? seg.value
        : stripBareDiagramJsonInText(seg.value, options, text)
    )
    .join('');

  return rebuilt.replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * Strips any accidental tool syntax, JSON tool payloads, leaked diagram JSON, or [TITLE: ...] tags
 * from assistant text before displaying or copying.
 */
export function stripToolSyntaxFromText(
  raw: string,
  isStreaming = false,
  options?: Pick<SanitizeOverlayOptions, 'isProgrammingRequest' | 'stripValidDiagramCards'>
): string {
  if (typeof raw !== 'string') return '';
  return sanitizeOverlayAndLeakedJson(raw, {
    isStreaming,
    isProgrammingRequest: options?.isProgrammingRequest,
    stripValidDiagramCards: options?.stripValidDiagramCards ?? false,
  });
}

/**
 * Closes unclosed inline/block Markdown markers during live streaming
 * so raw `**` or `` ` `` symbols never flash before the closing token arrives.
 */
export function prepareStreamingMarkdown(
  raw: string,
  options?: Pick<SanitizeOverlayOptions, 'isProgrammingRequest' | 'stripValidDiagramCards'>
): string {
  let text = stripToolSyntaxFromText(raw, true, options);
  if (!text) return '';

  // Close unclosed fenced code block
  const fenceMatches = text.match(/```/g);
  if (fenceMatches && fenceMatches.length % 2 === 1) {
    text += '\n```';
  }

  // Close trailing unclosed bold `**` on the last non-empty line
  const lastNewline = text.lastIndexOf('\n');
  const head = lastNewline >= 0 ? text.slice(0, lastNewline + 1) : '';
  let tail = lastNewline >= 0 ? text.slice(lastNewline + 1) : text;

  const boldMatches = tail.match(/\*\*/g);
  if (boldMatches && boldMatches.length % 2 === 1) {
    if (tail.endsWith('**')) {
      tail = tail.slice(0, -2);
    } else if (tail.endsWith('*')) {
      tail = `${tail.slice(0, -1)}**`;
    } else {
      tail = `${tail}**`;
    }
  } else if (tail.endsWith('*') && !tail.endsWith('**')) {
    // Prevent a dangling single trailing `*` from rendering before the second `*` arrives
    tail = tail.slice(0, -1);
  }

  return `${head}${tail}`;
}

/**
 * Formats an entire assistant message into clean, readable plain text
 * with line breaks preserved, zero raw `**` / `#` / tool syntax, and readable lists/tables.
 */
function formatDiagramBlockAsPlainLines(rawJson: string): string[] {
  const trimmed = rawJson.trim();
  if (!trimmed) return [];
  try {
    const parsed = JSON.parse(trimmed) as {
      title?: string;
      subtitle?: string;
      nodes?: Array<{ label?: string; subtitle?: string; order?: number }>;
      memoryTrick?: string;
    };
    const result: string[] = [];
    if (typeof parsed.title === 'string' && parsed.title.trim()) {
      result.push(parsed.title.trim());
    }
    if (typeof parsed.subtitle === 'string' && parsed.subtitle.trim()) {
      result.push(parsed.subtitle.trim());
    }
    if (Array.isArray(parsed.nodes) && parsed.nodes.length > 0) {
      const sorted = [...parsed.nodes].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      sorted.forEach((node, idx) => {
        const label = typeof node?.label === 'string' ? node.label.trim() : '';
        const sub = typeof node?.subtitle === 'string' ? node.subtitle.trim() : '';
        if (label && sub) {
          result.push(`${idx + 1}. ${label} — ${sub}`);
        } else if (label) {
          result.push(`${idx + 1}. ${label}`);
        }
      });
    }
    if (typeof parsed.memoryTrick === 'string' && parsed.memoryTrick.trim()) {
      result.push(parsed.memoryTrick.trim());
    }
    return result;
  } catch {
    return [];
  }
}

export function formatMessageForCopy(raw: string): string {
  const cleaned = stripToolSyntaxFromText(raw, false);
  if (!cleaned) return '';

  const lines = cleaned.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  let inCodeFence = false;
  let inDiagramFence = false;
  let diagramBuffer: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    const fenceMatch = line.match(/^\s*```([^\s`]*)/);
    if (fenceMatch) {
      if (!inCodeFence && !inDiagramFence) {
        const fenceLang = (fenceMatch[1] || '').toLowerCase();
        if (fenceLang === 'diagram' || fenceLang === 'glory-diagram') {
          inDiagramFence = true;
          diagramBuffer = [];
        } else {
          inCodeFence = true;
        }
      } else if (inDiagramFence) {
        const readableLines = formatDiagramBlockAsPlainLines(diagramBuffer.join('\n'));
        if (readableLines.length > 0) {
          out.push(...readableLines);
        }
        inDiagramFence = false;
        diagramBuffer = [];
      } else {
        inCodeFence = false;
      }
      continue;
    }

    if (inDiagramFence) {
      diagramBuffer.push(line);
      continue;
    }

    if (inCodeFence) {
      out.push(line);
      continue;
    }

    // Horizontal rule divider -> blank line separator
    if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      if (out.length > 0 && out[out.length - 1] !== '') {
        out.push('');
      }
      continue;
    }

    // Markdown table alignment row (|---|---|) -> skip
    if (/^\s*\|?(?:\s*:?-+:?\s*\|)+\s*:?-*:?\s*\|?\s*$/.test(line)) {
      continue;
    }

    // Markdown table data/header row -> "Col 1  |  Col 2"
    if (/^\s*\|.*\|\s*$/.test(line)) {
      const cells = line
        .trim()
        .replace(/^\|/, '')
        .replace(/\|$/, '')
        .split('|')
        .map((c) => stripInlineMarkdown(c.trim()));
      out.push(cells.join(' | '));
      continue;
    }

    // Headings (#, ##, ###, ####)
    const headingMatch = line.match(/^\s{0,3}#{1,6}\s+(.*)$/);
    if (headingMatch) {
      out.push(stripInlineMarkdown(headingMatch[1].trim()));
      continue;
    }

    // Blockquote
    const quoteMatch = line.match(/^\s*>\s?(.*)$/);
    if (quoteMatch) {
      out.push(stripInlineMarkdown(quoteMatch[1]));
      continue;
    }

    // Unordered bullets (- or *)
    const bulletMatch = line.match(/^(\s*)[-*+]\s+(.*)$/);
    if (bulletMatch) {
      const indent = bulletMatch[1].length >= 2 ? '  ' : '';
      out.push(`${indent}• ${stripInlineMarkdown(bulletMatch[2])}`);
      continue;
    }

    out.push(stripInlineMarkdown(line));
  }

  return out
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .normalize('NFC');
}

function stripInlineMarkdown(text: string): string {
  return text
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)')
    .replace(/\*\*([\s\S]+?)\*\*/g, '$1')
    .replace(/__([\s\S]+?)__/g, '$1')
    .replace(/\*([^*\n]+?)\*/g, '$1')
    .replace(/_([^_\n]+?)_/g, '$1')
    .replace(/~~([^~]+?)~~/g, '$1')
    .replace(/`([^`\n]+?)`/g, '$1')
    .replace(/\*\*/g, '');
}

/**
 * Fallback interceptor if a model accidentally leaks `open_page(page="notes")`
 * or `show_action_button(target="focus", label="...")` inside plain text.
 */
export function extractLeakedButtonCalls(
  raw: string
): Array<{ target: string; label?: string }> {
  if (!raw || typeof raw !== 'string') return [];
  const results: Array<{ target: string; label?: string }> = [];
  const re = /\b(?:open_page|show_action_button)\s*\(([^)]+)\)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw)) !== null) {
    const argText = m[1] || '';
    const targetMatch = argText.match(/(?:page|target)\s*[:=]\s*["']([^"']+)["']/i);
    const labelMatch = argText.match(/label\s*[:=]\s*["']([^"']+)["']/i);
    if (targetMatch?.[1]) {
      results.push({
        target: targetMatch[1].trim(),
        label: labelMatch?.[1]?.trim(),
      });
    }
  }
  return results;
}

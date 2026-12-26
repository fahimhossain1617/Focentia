const TOOL_CALL_LINE_RE =
  /^\s*(?:open_page|show_action_button|create_note|append_note|edit_note|notes_save|notes_organize_tree|notes_search|notes_delete|notes_create_folder|planner_add_tasks|planner_list_tasks|planner_update_task|planner_delete_task|planner_save_routine_template|focus_start|focus_control|timelog_list_subjects|timelog_log_minutes|timelog_add_subject|timelog_delete_log|mind_add_item|mind_delete_item|learning_create_roadmap|reminders_manage|blocker_open_picker|settings_update)\s*\([\s\S]*?\)\s*;?\s*$/gim;

const TOOL_CALL_INLINE_RE =
  /\b(?:open_page|show_action_button|create_note|append_note|edit_note|notes_save|notes_organize_tree|planner_add_tasks|focus_start|blocker_open_picker)\s*\([^)]*\)/gi;

/**
 * Strips any accidental tool syntax, JSON tool payloads, or [TITLE: ...] tags
 * from assistant text before displaying or copying.
 */
export function stripToolSyntaxFromText(raw: string, isStreaming = false): string {
  if (typeof raw !== 'string') return '';
  let text = raw.normalize('NFC');
  text = text.replace(/\s*\[TITLE:\s*[^\]]*\]\s*/gi, '');
  if (isStreaming) {
    text = text.replace(/\s*\[(?:T(?:I(?:T(?:L(?:E(?::[^\]]*)?)?)?)?)?)?$/i, '');
  } else {
    text = text.replace(/\s*\[TITLE:\s*[^\]]*\]?\s*/gi, '');
  }
  text = text.replace(/```(?:json|tool_code|tool|javascript|ts)?\s*\{[\s\S]*?"(?:tool|function|name|action)"[\s\S]*?\}\s*```/gi, '');
  text = text.replace(TOOL_CALL_LINE_RE, '');
  text = text.replace(TOOL_CALL_INLINE_RE, '');
  return text.replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * Closes unclosed inline/block Markdown markers during live streaming
 * so raw `**` or `` ` `` symbols never flash before the closing token arrives.
 */
export function prepareStreamingMarkdown(raw: string): string {
  let text = stripToolSyntaxFromText(raw, true);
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
export function formatMessageForCopy(raw: string): string {
  const cleaned = stripToolSyntaxFromText(raw, false);
  if (!cleaned) return '';

  const lines = cleaned.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  let inCodeFence = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (/^\s*```/.test(line)) {
      inCodeFence = !inCodeFence;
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

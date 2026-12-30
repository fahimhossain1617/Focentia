package com.focentia.app.notch

import org.json.JSONArray
import org.json.JSONObject
import java.text.Normalizer

/**
 * Pure Kotlin defensive output sanitizer for Android Floating Notch & Screen-Share overlay.
 * Strips leaked [TITLE: ...], tool call syntax, and any fenced (```diagram, ```json, ```)
 * or bare/truncated diagram JSON payloads, while preserving memoryTrick & followUp as clean prose
 * and keeping legitimate programming JSON intact.
 */
object NotchOutputSanitizer {

    private val TITLE_COMPLETE_REGEX = Regex("\\s*\\[TITLE:\\s*[^\\]]*\\]\\s*", RegexOption.IGNORE_CASE)
    private val TITLE_LENIENT_REGEX = Regex("\\s*\\[TITLE:\\s*[^\\]]*\\]?\\s*", RegexOption.IGNORE_CASE)
    private val TITLE_STREAMING_TAIL_REGEX = Regex("\\s*\\[(?:T(?:I(?:T(?:L(?:E(?::[^\\]]*)?)?)?)?)?)?$", RegexOption.IGNORE_CASE)

    private val TOOL_JSON_FENCE_REGEX = Regex(
        "```(?:json|tool_code|tool|javascript|ts)?\\s*\\{[\\s\\S]*?(?:\"(?:tool|function|action)\"|\"(?:name)\"\\s*:\\s*\"(?:open_page|show_action_button|create_note|append_note|edit_note|notes_save|notes_organize_tree|notes_search|notes_delete|notes_create_folder|planner_add_tasks|planner_list_tasks|planner_update_task|planner_delete_task|planner_save_routine_template|focus_start|focus_control|timelog_[^\"\\r\\n]*|mind_[^\"\\r\\n]*|learning_[^\"\\r\\n]*|reminders_[^\"\\r\\n]*|blocker_[^\"\\r\\n]*|settings_update|glory_create_pdf)\")[\\s\\S]*?\\}\\s*```",
        RegexOption.IGNORE_CASE,
    )

    private val TOOL_CALL_LINE_REGEX = Regex(
        "^\\s*(?:open_page|show_action_button|create_note|append_note|edit_note|notes_save|notes_organize_tree|notes_search|notes_delete|notes_create_folder|planner_add_tasks|planner_list_tasks|planner_update_task|planner_delete_task|planner_save_routine_template|focus_start|focus_control|timelog_list_subjects|timelog_log_minutes|timelog_add_subject|timelog_delete_log|mind_add_item|mind_delete_item|learning_create_roadmap|reminders_manage|blocker_open_picker|settings_update)\\s*\\([\\s\\S]*?\\)\\s*;?\\s*$",
        setOf(RegexOption.IGNORE_CASE, RegexOption.MULTILINE),
    )

    private val TOOL_CALL_INLINE_REGEX = Regex(
        "\\b(?:open_page|show_action_button|create_note|append_note|edit_note|notes_save|notes_organize_tree|planner_add_tasks|focus_start|blocker_open_picker)\\s*\\([^)]*\\)",
        RegexOption.IGNORE_CASE,
    )

    private val FENCE_OPEN_REGEX = Regex("^[ \\t]*```([a-zA-Z0-9_-]*)[^\\n]*$", RegexOption.MULTILINE)
    private val FENCE_CLOSE_REGEX = Regex("^[ \\t]*```[ \\t]*$", RegexOption.MULTILINE)

    private val KNOWN_LAYOUT_REGEX = Regex("\"layout\"\\s*:\\s*\"(?:tree|converging|roadmap)\"", RegexOption.IGNORE_CASE)
    private val LAYOUT_KEY_REGEX = Regex("\"layout\"\\s*:", RegexOption.IGNORE_CASE)
    private val NODES_KEY_REGEX = Regex("\"nodes\"\\s*:\\s*\\[", RegexOption.IGNORE_CASE)
    private val EDGES_KEY_REGEX = Regex("\"edges\"\\s*:\\s*\\[", RegexOption.IGNORE_CASE)
    private val TITLE_OR_TIP_REGEX = Regex("\"(?:title|memoryTrick|followUp)\"\\s*:", RegexOption.IGNORE_CASE)

    private val STREAMING_PREFIX_1_REGEX = Regex("^\\{\\s*(?:\"(?:l(?:a(?:y(?:o(?:u(?:t)?)?)?)?)?)?)?$")
    private val STREAMING_PREFIX_2_REGEX = Regex("^\\{\\s*\"layout\"\\s*:\\s*(?:\"(?:t(?:r(?:e(?:e)?)?)?|c(?:o(?:n(?:v(?:e(?:r(?:g(?:i(?:n(?:g)?)?)?)?)?)?)?)?)?|r(?:o(?:a(?:d(?:m(?:a(?:p)?)?)?)?)?)?)?)?$")
    private val STREAMING_PREFIX_3_REGEX = Regex("^\\{\\s*\"layout\"\\s*:\\s*\"(?:tree|converging|roadmap)\"[\\s\\S]*$", RegexOption.IGNORE_CASE)

    private val MEMORY_TRICK_REGEX = Regex("(?:^|[\\{,])\\s*\"memoryTrick\"\\s*:\\s*\"((?:\\\\.|[^\"\\\\])*)\"")
    private val FOLLOW_UP_REGEX = Regex("(?:^|[\\{,])\\s*\"followUp\"\\s*:\\s*\"((?:\\\\.|[^\"\\\\])*)\"")
    private val JSON_ESCAPE_REGEX = Regex("\\\\([\"\\\\/bfnrt]|u[0-9a-fA-F]{4})")

    private val BANGLA_CHAR_REGEX = Regex("[\\u0980-\\u09FF]")
    private val MULTI_NEWLINE_REGEX = Regex("\\n{3,}")

    private data class Segment(val isSafeFence: Boolean, val value: String)
    private data class DiagramFields(val memoryTrick: String?, val followUp: String?)

    fun sanitize(raw: String, isStreaming: Boolean = false): String {
        if (raw.isEmpty()) return ""
        var text = Normalizer.normalize(raw, Normalizer.Form.NFC)
        text = TITLE_COMPLETE_REGEX.replace(text, "")
        text = if (isStreaming) {
            TITLE_STREAMING_TAIL_REGEX.replace(text, "")
        } else {
            TITLE_LENIENT_REGEX.replace(text, "")
        }
        text = TOOL_JSON_FENCE_REGEX.replace(text, "")
        text = TOOL_CALL_LINE_REGEX.replace(text, "")
        text = TOOL_CALL_INLINE_REGEX.replace(text, "")
        if (text.isBlank()) return ""

        val segments = ArrayList<Segment>()
        var cursor = 0
        while (cursor < text.length) {
            val openMatch = FENCE_OPEN_REGEX.find(text, cursor)
            if (openMatch == null) {
                segments.add(Segment(isSafeFence = false, value = text.substring(cursor)))
                break
            }

            if (openMatch.range.first > cursor) {
                segments.add(Segment(isSafeFence = false, value = text.substring(cursor, openMatch.range.first)))
            }

            val fenceLang = openMatch.groupValues[1].lowercase()
            val afterOpenLineIdx = text.indexOf('\n', openMatch.range.first)
            val bodyStart = if (afterOpenLineIdx == -1) text.length else afterOpenLineIdx + 1

            val closeMatch = if (afterOpenLineIdx == -1) null else FENCE_CLOSE_REGEX.find(text, bodyStart)

            val isDiagramFenceLang = fenceLang == "diagram" || fenceLang == "glory-diagram"
            val isJsonOrUntaggedFence = fenceLang.isEmpty() ||
                fenceLang == "json" ||
                fenceLang == "javascript" ||
                fenceLang == "js" ||
                fenceLang == "ts"

            if (closeMatch == null) {
                val body = text.substring(bodyStart)
                val shouldStripUnclosed = isDiagramFenceLang ||
                    (isJsonOrUntaggedFence &&
                        (isDiagramSchemaPayload(body) ||
                            (isStreaming && looksLikeStreamingDiagramJsonStart(body))))
                if (shouldStripUnclosed) {
                    val extracted = formatExtractedDiagramProse(extractDiagramFields(body), text)
                    if (extracted.isNotEmpty()) {
                        segments.add(Segment(isSafeFence = false, value = "\n\n$extracted"))
                    }
                } else {
                    segments.add(Segment(isSafeFence = true, value = text.substring(openMatch.range.first)))
                }
                break
            }

            val body = text.substring(bodyStart, closeMatch.range.first)
            val fullFence = text.substring(openMatch.range.first, closeMatch.range.last + 1)
            val shouldStripClosed = isDiagramFenceLang ||
                (isJsonOrUntaggedFence && isDiagramSchemaPayload(body))

            if (shouldStripClosed) {
                val extracted = formatExtractedDiagramProse(extractDiagramFields(body), text)
                if (extracted.isNotEmpty()) {
                    segments.add(Segment(isSafeFence = false, value = "\n\n$extracted\n\n"))
                }
            } else {
                segments.add(Segment(isSafeFence = true, value = fullFence))
            }

            cursor = closeMatch.range.last + 1
        }

        val rebuilt = StringBuilder()
        for (seg in segments) {
            if (seg.isSafeFence) {
                rebuilt.append(seg.value)
            } else {
                rebuilt.append(stripBareDiagramJson(seg.value, isStreaming, text))
            }
        }

        return MULTI_NEWLINE_REGEX.replace(rebuilt.toString(), "\n\n").trim()
    }

    private fun stripBareDiagramJson(text: String, isStreaming: Boolean, contextHint: String): String {
        if (!text.contains('{')) return text
        val out = StringBuilder()
        var i = 0
        while (i < text.length) {
            val braceIdx = text.indexOf('{', i)
            if (braceIdx == -1) {
                out.append(text, i, text.length)
                break
            }

            val prevCh = if (braceIdx > 0) text[braceIdx - 1] else '\u0000'
            if (prevCh != '\u0000' && prevCh != ' ' && prevCh != '\t' && prevCh != '\n' && prevCh != '\r' &&
                prevCh != ':' && prevCh != '(' && prevCh != '[' && prevCh != ','
            ) {
                out.append(text, i, braceIdx + 1)
                i = braceIdx + 1
                continue
            }

            val endIdx = findMatchingBraceEnd(text, braceIdx)
            if (endIdx != -1) {
                val candidate = text.substring(braceIdx, endIdx + 1)
                if (isDiagramSchemaPayload(candidate)) {
                    out.append(text, i, braceIdx)
                    trimTrailingHorizontalWhitespace(out)
                    val extracted = formatExtractedDiagramProse(
                        extractDiagramFields(candidate),
                        if (out.isNotEmpty()) out.toString() else contextHint,
                    )
                    if (extracted.isNotEmpty()) {
                        ensureParagraphBreak(out)
                        out.append(extracted)
                        val rest = text.substring(endIdx + 1)
                        if (rest.trim().isNotEmpty() && !rest.trimStart().startsWith("\n\n")) {
                            out.append("\n\n")
                        }
                    }
                    i = endIdx + 1
                    while (i < text.length && (text[i] == ' ' || text[i] == '\t')) i++
                    continue
                }
                out.append(text, i, braceIdx + 1)
                i = braceIdx + 1
                continue
            }

            val trailing = text.substring(braceIdx)
            val shouldStripTrailing = isDiagramSchemaPayload(trailing) ||
                (isStreaming && looksLikeStreamingDiagramJsonStart(trailing))
            if (shouldStripTrailing) {
                out.append(text, i, braceIdx)
                trimTrailingHorizontalWhitespace(out)
                val extracted = formatExtractedDiagramProse(
                    extractDiagramFields(trailing),
                    if (out.isNotEmpty()) out.toString() else contextHint,
                )
                if (extracted.isNotEmpty()) {
                    ensureParagraphBreak(out)
                    out.append(extracted)
                }
                break
            }

            out.append(text, i, braceIdx + 1)
            i = braceIdx + 1
        }
        return out.toString()
    }

    private fun trimTrailingHorizontalWhitespace(sb: StringBuilder) {
        while (sb.isNotEmpty()) {
            val ch = sb[sb.length - 1]
            if (ch == ' ' || ch == '\t') {
                sb.deleteCharAt(sb.length - 1)
            } else {
                break
            }
        }
    }

    private fun ensureParagraphBreak(sb: StringBuilder) {
        if (sb.isEmpty()) return
        val len = sb.length
        if (len >= 2 && sb[len - 1] == '\n' && sb[len - 2] == '\n') return
        if (sb[len - 1] == '\n') {
            sb.append('\n')
        } else {
            sb.append("\n\n")
        }
    }

    private fun findMatchingBraceEnd(text: String, openIdx: Int): Int {
        var depth = 0
        var inString = false
        var escaped = false
        for (i in openIdx until text.length) {
            val ch = text[i]
            if (inString) {
                if (escaped) {
                    escaped = false
                } else if (ch == '\\') {
                    escaped = true
                } else if (ch == '"') {
                    inString = false
                }
                continue
            }
            when (ch) {
                '"' -> inString = true
                '{' -> depth++
                '}' -> {
                    depth--
                    if (depth == 0) return i
                }
            }
        }
        return -1
    }

    private fun isDiagramSchemaPayload(candidate: String): Boolean {
        if (!candidate.contains("\"layout\"") &&
            !candidate.contains("\"nodes\"") &&
            !candidate.contains("\"edges\"")
        ) {
            return false
        }
        val trimmed = candidate.trim()
        if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
            try {
                val obj = JSONObject(trimmed)
                val layout = obj.optString("layout", "").trim().lowercase()
                val hasKnownLayout = layout == "tree" || layout == "converging" || layout == "roadmap"
                val hasAnyLayoutKey = obj.has("layout") && obj.opt("layout") is String
                val nodes = obj.opt("nodes")
                val edges = obj.opt("edges")
                val hasNodesOrEdges = nodes is JSONArray || edges is JSONArray
                val hasBothNodesAndEdges = nodes is JSONArray && edges is JSONArray
                val hasMeta = obj.has("title") || obj.has("memoryTrick") || obj.has("followUp")
                return (hasKnownLayout && (hasNodesOrEdges || hasMeta)) ||
                    (hasAnyLayoutKey && hasNodesOrEdges) ||
                    (hasBothNodesAndEdges && hasMeta)
            } catch (_: Throwable) {
                // Fall through to truncated/malformed heuristic
            }
        }

        val hasKnownLayout = KNOWN_LAYOUT_REGEX.containsMatchIn(candidate)
        val hasLayoutKey = LAYOUT_KEY_REGEX.containsMatchIn(candidate)
        val hasNodesKey = NODES_KEY_REGEX.containsMatchIn(candidate)
        val hasEdgesKey = EDGES_KEY_REGEX.containsMatchIn(candidate)
        val hasTitleOrTip = TITLE_OR_TIP_REGEX.containsMatchIn(candidate)
        return hasKnownLayout ||
            (hasLayoutKey && (hasNodesKey || hasEdgesKey || hasTitleOrTip)) ||
            (hasNodesKey && (hasEdgesKey || hasTitleOrTip))
    }

    private fun looksLikeStreamingDiagramJsonStart(candidate: String): Boolean {
        val trimmed = candidate.trim()
        if (!trimmed.startsWith("{")) return false
        return STREAMING_PREFIX_1_REGEX.matches(trimmed) ||
            STREAMING_PREFIX_2_REGEX.matches(trimmed) ||
            STREAMING_PREFIX_3_REGEX.matches(trimmed)
    }

    private fun extractDiagramFields(candidate: String): DiagramFields {
        val trimmed = candidate.trim()
        if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
            try {
                val obj = JSONObject(trimmed)
                val trick = if (obj.has("memoryTrick") && !obj.isNull("memoryTrick")) {
                    obj.optString("memoryTrick", "").trim().ifEmpty { null }
                } else null
                val followUp = if (obj.has("followUp") && !obj.isNull("followUp")) {
                    obj.optString("followUp", "").trim().ifEmpty { null }
                } else null
                return DiagramFields(memoryTrick = trick, followUp = followUp)
            } catch (_: Throwable) {
                // Fall through to regex extraction
            }
        }

        val trickMatch = MEMORY_TRICK_REGEX.find(candidate)
        val followMatch = FOLLOW_UP_REGEX.find(candidate)
        val trick = trickMatch?.groupValues?.getOrNull(1)?.let { unescapeJsonStringLiteral(it).trim().ifEmpty { null } }
        val followUp = followMatch?.groupValues?.getOrNull(1)?.let { unescapeJsonStringLiteral(it).trim().ifEmpty { null } }
        return DiagramFields(memoryTrick = trick, followUp = followUp)
    }

    private fun unescapeJsonStringLiteral(rawEscaped: String): String {
        return JSON_ESCAPE_REGEX.replace(rawEscaped) { m ->
            val esc = m.groupValues[1]
            when (esc) {
                "\"" -> "\""
                "\\" -> "\\"
                "/" -> "/"
                "b" -> "\b"
                "f" -> "\u000C"
                "n" -> "\n"
                "r" -> "\r"
                "t" -> "\t"
                else -> if (esc.startsWith("u") && esc.length == 5) {
                    esc.substring(1).toIntOrNull(16)?.toChar()?.toString() ?: m.value
                } else {
                    m.value
                }
            }
        }
    }

    private fun formatExtractedDiagramProse(fields: DiagramFields, contextHint: String): String {
        val parts = ArrayList<String>(2)
        val sample = (fields.memoryTrick ?: "") + (fields.followUp ?: "") + contextHint
        val isBangla = BANGLA_CHAR_REGEX.containsMatchIn(sample)
        if (!fields.memoryTrick.isNullOrEmpty()) {
            parts.add(
                if (isBangla) {
                    "**মনে রাখার কৌশল:** ${fields.memoryTrick}"
                } else {
                    "**Memory Tip:** ${fields.memoryTrick}"
                },
            )
        }
        if (!fields.followUp.isNullOrEmpty()) {
            parts.add(fields.followUp)
        }
        return parts.joinToString("\n\n")
    }
}

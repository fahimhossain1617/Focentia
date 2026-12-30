package com.focentia.app.notch

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.text.Normalizer

class NotchOutputSanitizerTest {

    private fun nfc(s: String): String = Normalizer.normalize(s, Normalizer.Form.NFC)

    private fun assertContainsNfc(haystack: String, needle: String) {
        val normHaystack = nfc(haystack)
        val normNeedle = nfc(needle)
        assertTrue("Expected <$normHaystack> to contain <$normNeedle>", normHaystack.contains(normNeedle))
    }

    private val biologyPayloadJson = """
        {"layout": "converging", "title": "শারীরবৃত্তীয় সমস্যার আন্তঃসম্পর্ক", "nodes": [{"id": "n1", "label": "উচ্চ রক্তচাপ", "group": "কারণ", "order": 1}, {"id": "n2", "label": "ডায়াবেটিস", "group": "কারণ", "order": 2}, {"id": "n3", "label": "কিডনি ও চোখের জটিলতা", "group": "ফলাফল", "order": 3, "accent": true}], "edges": [{"from": "n1", "to": "n3", "label": "ধমনীর চাপ"}, {"from": "n2", "to": "n3", "label": "গ্লুকোজ বৃদ্ধি"}], "memoryTrick": "রক্তচাপ আর গ্লুকোজ নিয়ন্ত্রণে থাকলে কিডনি ও চোখ সুস্থ থাকে।", "followUp": "তুমি কি এই সৃজনশীল প্রশ্নের খ ও গ অংশও বুঝতে চাও?"}
    """.trimIndent()

    private fun assertNoLeakedDiagramJson(output: String) {
        assertFalse("Output must not contain '{': $output", output.contains("{"))
        assertFalse("Output must not contain '\"layout\"': $output", output.contains("\"layout\""))
        assertFalse("Output must not contain '\"nodes\"': $output", output.contains("\"nodes\""))
        assertFalse("Output must not contain '\"edges\"': $output", output.contains("\"edges\""))
    }

    @Test
    fun stripsRawBiologyQ1PayloadAndPreservesMemoryTrickAndFollowUp() {
        val raw = "সৃজনশীল (ক): শর্করা জাতীয় খাদ্য কম খাওয়া উচিত।\n\n$biologyPayloadJson"
        val cleaned = NotchOutputSanitizer.sanitize(raw, isStreaming = false)

        assertNoLeakedDiagramJson(cleaned)
        assertContainsNfc(cleaned, "সৃজনশীল (ক): শর্করা জাতীয় খাদ্য কম খাওয়া উচিত।")
        assertContainsNfc(cleaned, "রক্তচাপ আর গ্লুকোজ নিয়ন্ত্রণে থাকলে কিডনি ও চোখ সুস্থ থাকে।")
        assertContainsNfc(cleaned, "তুমি কি এই সৃজনশীল প্রশ্নের খ ও গ অংশও বুঝতে চাও?")
    }

    @Test
    fun stripsFencedJsonBiologyQ1Payload() {
        val raw = """
            প্রথম প্রশ্নের উত্তর: ইনসুলিনের অভাবে রক্তে গ্লুকোজ বেড়ে যায়।

            ```json
            $biologyPayloadJson
            ```
        """.trimIndent()

        val cleaned = NotchOutputSanitizer.sanitize(raw, isStreaming = false)
        assertNoLeakedDiagramJson(cleaned)
        assertContainsNfc(cleaned, "ইনসুলিনের অভাবে রক্তে গ্লুকোজ বেড়ে যায়।")
        assertContainsNfc(cleaned, "রক্তচাপ আর গ্লুকোজ নিয়ন্ত্রণে থাকলে কিডনি ও চোখ সুস্থ থাকে।")
        assertContainsNfc(cleaned, "তুমি কি এই সৃজনশীল প্রশ্নের খ ও গ অংশও বুঝতে চাও?")
    }

    @Test
    fun stripsFencedDiagramBiologyQ1Payload() {
        val raw = """
            ```diagram
            $biologyPayloadJson
            ```
        """.trimIndent()

        val cleaned = NotchOutputSanitizer.sanitize(raw, isStreaming = false)
        assertNoLeakedDiagramJson(cleaned)
        assertContainsNfc(cleaned, "রক্তচাপ আর গ্লুকোজ নিয়ন্ত্রণে থাকলে কিডনি ও চোখ সুস্থ থাকে।")
        assertContainsNfc(cleaned, "তুমি কি এই সৃজনশীল প্রশ্নের খ ও গ অংশও বুঝতে চাও?")
    }

    @Test
    fun stripsStreamingTruncatedMidJsonAndPreservesReadableText() {
        val truncatedBare = "রক্তে গ্লুকোজ বেড়ে গেলে কিডনির ওপর চাপ পড়ে।\n\n{\"layout\": \"converging\", \"title\": \"শারীরবৃত্তীয় সমস্যার আন্তঃসম্পর্ক\", \"nodes\": [{\"id\": \"n1\""
        val cleanedBare = NotchOutputSanitizer.sanitize(truncatedBare, isStreaming = true)
        assertNoLeakedDiagramJson(cleanedBare)
        assertContainsNfc(cleanedBare, "রক্তে গ্লুকোজ বেড়ে গেলে কিডনির ওপর চাপ পড়ে।")

        val truncatedWithValidTrick = "রক্তে গ্লুকোজ বেড়ে গেলে কিডনির ওপর চাপ পড়ে।\n\n{\"layout\": \"converging\", \"title\": \"শারীরবৃত্তীয় সমস্যার আন্তঃসম্পর্ক\", \"memoryTrick\": \"নিয়মিত ব্যায়াম ও পরিমিত খাদ্য রক্তের গ্লুকোজ \\\"স্বাভাবিক\\\" রাখে।\", \"nodes\": [{\"id\": \"n1\""
        val cleanedWithTrick = NotchOutputSanitizer.sanitize(truncatedWithValidTrick, isStreaming = true)
        assertNoLeakedDiagramJson(cleanedWithTrick)
        assertContainsNfc(cleanedWithTrick, "নিয়মিত ব্যায়াম ও পরিমিত খাদ্য রক্তের গ্লুকোজ \"স্বাভাবিক\" রাখে।")

        val earlyStreamingBrace = "সংক্ষেপে উত্তর নিচে দেওয়া হলো:\n\n{\"layout"
        val cleanedEarly = NotchOutputSanitizer.sanitize(earlyStreamingBrace, isStreaming = true)
        assertNoLeakedDiagramJson(cleanedEarly)
        assertContainsNfc(cleanedEarly, "সংক্ষেপে উত্তর নিচে দেওয়া হলো:")
    }

    @Test
    fun preservesNormalProgrammingJsonRequestedInCode() {
        val programmingReply = """
            এখানে একটি সাধারণ `package.json` উদাহরণ দেওয়া হলো:

            ```json
            {
              "name": "focentia-app",
              "version": "1.0.0",
              "dependencies": {
                "react": "^19.2.8"
              }
            }
            ```
        """.trimIndent()

        val cleaned = NotchOutputSanitizer.sanitize(programmingReply, isStreaming = false)
        assertContainsNfc(cleaned, "\"name\": \"focentia-app\"")
        assertContainsNfc(cleaned, "\"react\": \"^19.2.8\"")
        assertContainsNfc(cleaned, "```json")
    }

    @Test
    fun stripsTitleTagsAndToolSyntax() {
        val raw = "হ্যালো! আজকের পড়া শুরু করি।\nopen_page(page=\"notes\")\n[TITLE: Biology Study]"
        val cleaned = NotchOutputSanitizer.sanitize(raw, isStreaming = false)
        assertFalse(cleaned.contains("[TITLE:"))
        assertFalse(cleaned.contains("open_page("))
        assertContainsNfc(cleaned, "হ্যালো! আজকের পড়া শুরু করি।")
    }
}

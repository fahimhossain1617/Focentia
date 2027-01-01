package com.focentia.app.notch

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.text.InputType
import android.text.SpannableStringBuilder
import android.text.Spanned
import android.text.style.BackgroundColorSpan
import android.text.style.RelativeSizeSpan
import android.text.style.StyleSpan
import android.text.style.TypefaceSpan
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.webkit.WebView
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import java.util.Calendar
import kotlin.math.roundToInt

/**
 * Modular builder for the "Glory AI" section inside Android Focentia Notch (Sections 2–6).
 * Strictly preserves Focentia glass tokens, omits characters inside chat, hides user words in
 * Screen Share pill, uses 3x10 dots.js view, and renders a 16:9 Silk Wave + 5 action buttons.
 */
object NotchGloryAiPanelBuilder {

    private var votedMap = HashMap<String, String>()

    fun clearVolatileCaches() {
        votedMap.clear()
    }

    fun build(
        context: Context,
        holder: FrameLayout,
        store: NotchStore,
        palette: NotchPalette,
        isBn: Boolean,
        voiceEngine: NotchVoiceEngine,
        waveWebView: WebView?,
        existingDotMatrixView: NotchDotMatrixView? = null,
        isReadingMarked: Boolean = false,
        onDotMatrixCreated: (NotchDotMatrixView?) -> Unit = {},
        inlineNotice: String? = null,
        onDismissNotice: () -> Unit = {},
        onRequestFocusable: (Boolean) -> Unit,
        onOpenRouteInApp: (String) -> Unit,
        onCollapsePanel: (stopShare: Boolean) -> Unit,
        onSendPromptWithScreen: (String) -> Unit,
        onOpenVoice: () -> Unit,
        onStopVoice: () -> Unit,
        onToggleScreenShare: () -> Unit,
        onTapPencil: () -> Unit,
        initialDraftText: String = "",
        onDraftChanged: (String) -> Unit = {},
        onToggleDictation: () -> Unit = {},
        isHistoryOpen: Boolean = false,
        onToggleHistory: () -> Unit = {},
        onNewChat: () -> Unit = {},
        onSelectChat: (NotchAiChatSummary) -> Unit = {},
    ) {
        fun dp(v: Int): Int = TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            v.toFloat(),
            context.resources.displayMetrics
        ).roundToInt()

        val snap = store.loadAiSnapshot()
        val voiceOpen = voiceEngine.isVoiceOpen
        val isSharing = NotchScreenShareManager.isSharing
        val dm = context.resources.displayMetrics
        val panelW = (dm.widthPixels * 0.92f).roundToInt().coerceAtMost(dp(440))
        val userBubbleMaxW = ((panelW - dp(32)) * 0.82f).roundToInt().coerceAtLeast(dp(160))

        fun addUserBubble(
            container: LinearLayout,
            textContent: String,
            maxLinesLimit: Int = Int.MAX_VALUE,
            bottomMarginDp: Int = 6,
        ) {
            val row = LinearLayout(context).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.END
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                ).apply {
                    bottomMargin = dp(bottomMarginDp)
                }
            }
            val bubble = TextView(context).apply {
                text = textContent
                gravity = Gravity.START
                setTextColor(palette.onAccent)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
                setPadding(dp(10), dp(6), dp(10), dp(6))
                maxWidth = userBubbleMaxW
                if (maxLinesLimit != Int.MAX_VALUE) {
                    maxLines = maxLinesLimit
                    ellipsize = android.text.TextUtils.TruncateAt.END
                }
                background = GradientDrawable().apply {
                    cornerRadius = dp(14).toFloat()
                    setColor(palette.accent)
                }
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                ).apply {
                    marginStart = dp(28)
                }
            }
            row.addView(bubble)
            container.addView(row)
        }

        val root = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.WRAP_CONTENT,
            )
        }

        // MODE A: Section E4 Listening Pill (height 60dp inside outer 30dp glass panel, "Listening..." left;
        // mic 20dp, 3x10 dot matrix, stop button 36dp right; chat turns directly under it, max 40% screen height)
        if (isSharing) {
            val pillRow = LinearLayout(context).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                minimumHeight = dp(60)
                setPadding(dp(18), dp(0), dp(12), dp(0))
                background = null
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    dp(60),
                )
            }

            val statusRow = LinearLayout(context).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
            }
            if (snap.isThinking || snap.isTyping) {
                statusRow.addView(NotchLatticeLoaderView(context, palette.accent, cellSizeDp = 3.2f, gapDp = 1.4f).apply {
                    layoutParams = LinearLayout.LayoutParams(
                        LinearLayout.LayoutParams.WRAP_CONTENT,
                        LinearLayout.LayoutParams.WRAP_CONTENT,
                    ).apply { marginEnd = dp(8) }
                })
            }
            val pillTextColor = if (palette.isDark) Color.parseColor("#F5F7FA") else Color.parseColor("#111827")
            val isActivelyCapturingPill =
                voiceEngine.voiceState == NotchVoiceEngine.VoiceState.LISTENING ||
                    voiceEngine.voiceState == NotchVoiceEngine.VoiceState.STARTING
            val statusTv = TextView(context).apply {
                text = when {
                    voiceEngine.errorMessage != null -> voiceEngine.errorMessage
                    isReadingMarked -> if (isBn) "পড়ছি…" else "Reading..."
                    voiceEngine.isTranscribing -> if (isBn) "বুঝছি…" else "Transcribing…"
                    snap.isThinking || snap.isTyping -> snap.statusText.ifBlank {
                        if (isBn) "ভাবছি…" else "Thinking…"
                    }
                    voiceEngine.followUpPrompt != null -> voiceEngine.followUpPrompt
                    isActivelyCapturingPill -> if (isBn) "শুনছি..." else "Listening..."
                    else -> if (isBn) "মাইক বন্ধ" else "Mic off"
                }
                setTextColor(if (voiceEngine.errorMessage != null) Color.parseColor("#EF4444") else pillTextColor)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
                typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
                maxLines = 1
                layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
            }
            statusRow.addView(statusTv)
            pillRow.addView(statusRow)

            // E4: Mic 20dp
            pillRow.addView(FrameLayout(context).apply {
                val sz = dp(32)
                layoutParams = LinearLayout.LayoutParams(sz, sz).apply { marginEnd = dp(8) }
                isClickable = true
                addView(NotchIconView(context, NotchIconKind.MIC).apply {
                    setTint(if (isActivelyCapturingPill) pillTextColor else palette.textMuted)
                    layoutParams = FrameLayout.LayoutParams(dp(20), dp(20), Gravity.CENTER)
                })
                setOnClickListener {
                    if (voiceEngine.isVoiceOpen) voiceEngine.toggleMicPause() else onOpenVoice()
                }
            })

            // E4: Exact 3x10 dot matrix (reuse cached instance so RMS smoothing never resets mid-speech)
            val dotColor = if (palette.isDark) Color.parseColor("#8AAEE0") else Color.parseColor("#1E3A5F")
            val dotView = (existingDotMatrixView?.also {
                (it.parent as? ViewGroup)?.removeView(it)
                it.setDotColor(dotColor)
            } ?: NotchDotMatrixView(
                context = context,
                dotColor = dotColor,
            )).apply {
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                ).apply {
                    marginEnd = dp(10)
                }
            }
            onDotMatrixCreated(dotView)
            pillRow.addView(dotView)

            // E4: Stop button 36dp right
            val stopShareBtn = FrameLayout(context).apply {
                val sz = dp(36)
                layoutParams = LinearLayout.LayoutParams(sz, sz)
                background = GradientDrawable().apply {
                    shape = GradientDrawable.OVAL
                    setColor(if (palette.isDark) Color.parseColor("#3A67B0") else Color.parseColor("#223A5E"))
                }
                isClickable = true
                addView(View(context).apply {
                    background = GradientDrawable().apply {
                        cornerRadius = dp(3).toFloat()
                        setColor(Color.WHITE)
                    }
                    layoutParams = FrameLayout.LayoutParams(dp(12), dp(12), Gravity.CENTER)
                })
                GlassCurvedRimDrawable.attachPressFeedback(this)
                setOnClickListener {
                    onStopVoice()
                    onToggleScreenShare()
                }
            }
            pillRow.addView(stopShareBtn)
            root.addView(pillRow)

            // E4 + Issue 7D: Unified glass card reply area directly below pill (no nested double box)
            val recentMsgs = snap.messages.takeLast(8)
            val liveText = voiceEngine.liveTranscript.trim()
            val showLiveText = liveText.isNotBlank() && recentMsgs.lastOrNull()?.content != liveText
            val isThinkingPending = snap.isThinking || (snap.isTyping && snap.streamingText.isBlank())
            val hasError = snap.errorText.isNotBlank() && !snap.isThinking && !snap.isTyping
            val hasBody = recentMsgs.isNotEmpty() || showLiveText || snap.streamingText.isNotBlank() ||
                !inlineNotice.isNullOrBlank() || isThinkingPending || hasError
            if (hasBody) {
                root.addView(View(context).apply {
                    setBackgroundColor(if (palette.isDark) Color.argb(36, 138, 174, 224) else Color.argb(28, 34, 58, 94))
                    layoutParams = LinearLayout.LayoutParams(
                        LinearLayout.LayoutParams.MATCH_PARENT,
                        dp(1),
                    ).apply {
                        marginStart = dp(16)
                        marginEnd = dp(16)
                    }
                })
                val pillMaxBodyH = (dm.heightPixels * 0.40f).roundToInt().coerceAtLeast(dp(160))
                val bodyScroll = object : ScrollView(context) {
                    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
                        val capped = MeasureSpec.makeMeasureSpec(pillMaxBodyH, MeasureSpec.AT_MOST)
                        super.onMeasure(widthMeasureSpec, capped)
                    }
                }.apply {
                    isVerticalScrollBarEnabled = false
                    overScrollMode = View.OVER_SCROLL_NEVER
                    background = null
                    layoutParams = LinearLayout.LayoutParams(
                        LinearLayout.LayoutParams.MATCH_PARENT,
                        LinearLayout.LayoutParams.WRAP_CONTENT,
                    )
                }
                val bodyCol = LinearLayout(context).apply {
                    orientation = LinearLayout.VERTICAL
                    setPadding(dp(16), dp(10), dp(16), dp(14))
                }
                if (!inlineNotice.isNullOrBlank()) {
                    bodyCol.addView(TextView(context).apply {
                        text = inlineNotice
                        gravity = Gravity.START
                        setTextColor(palette.accent)
                        setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f)
                        typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
                        setPadding(0, 0, 0, dp(4))
                    })
                }
                for (msg in recentMsgs) {
                    if (msg.role == "user") {
                        addUserBubble(bodyCol, msg.content, bottomMarginDp = 6)
                    } else {
                        bodyCol.addView(TextView(context).apply {
                            text = formatMarkdownToSpannable(msg.content, palette.isDark)
                            gravity = Gravity.START
                            setTextColor(palette.textPrimary)
                            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f)
                            setLineSpacing(dp(2).toFloat(), 1.15f)
                            setPadding(0, dp(2), 0, dp(6))
                        })
                    }
                }
                if (showLiveText) {
                    addUserBubble(bodyCol, liveText, maxLinesLimit = 3, bottomMarginDp = 6)
                }
                if (isThinkingPending) {
                    val thinkRow = LinearLayout(context).apply {
                        orientation = LinearLayout.HORIZONTAL
                        gravity = Gravity.START or Gravity.CENTER_VERTICAL
                        setPadding(0, dp(2), 0, if (snap.streamingText.isNotBlank()) dp(6) else dp(2))
                    }
                    thinkRow.addView(NotchLatticeLoaderView(context, palette.accent, cellSizeDp = 3.5f, gapDp = 1.2f).apply {
                        layoutParams = LinearLayout.LayoutParams(
                            LinearLayout.LayoutParams.WRAP_CONTENT,
                            LinearLayout.LayoutParams.WRAP_CONTENT,
                        ).apply { marginEnd = dp(8) }
                    })
                    thinkRow.addView(TextView(context).apply {
                        text = snap.statusText.ifBlank { if (isBn) "ভাবছি…" else "Thinking…" }
                        setTextColor(palette.textSecondary)
                        setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f)
                        typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
                    })
                    bodyCol.addView(thinkRow)
                }
                if (snap.streamingText.isNotBlank()) {
                    bodyCol.addView(TextView(context).apply {
                        text = formatMarkdownToSpannable(snap.streamingText, palette.isDark, isStreaming = true)
                        gravity = Gravity.START
                        setTextColor(palette.textPrimary)
                        setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f)
                        setLineSpacing(dp(2).toFloat(), 1.15f)
                    })
                }
                if (hasError) {
                    bodyCol.addView(TextView(context).apply {
                        text = snap.errorText
                        gravity = Gravity.START
                        setTextColor(palette.warning)
                        setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
                        setPadding(0, dp(4), 0, 0)
                    })
                }
                bodyScroll.addView(bodyCol)
                bodyScroll.post { bodyScroll.fullScroll(View.FOCUS_DOWN) }
                root.addView(bodyScroll)
            }

            holder.removeAllViews()
            holder.addView(root)
            return
        }

        // MODE B: Seamless Voice Interface (Issue 4)
        // Clean, uncluttered spacing: centered status -> live text / transcript ->
        // full-width 188dp transparent Silk Wave -> 3-button bottom row [Screen Share] [Mic] [Close].
        if (voiceOpen) {
            val isSharingNow = NotchScreenShareManager.isSharing

            // Centered status text — label & mic button highlight always match real capture state
            val isActivelyCapturing =
                voiceEngine.voiceState == NotchVoiceEngine.VoiceState.LISTENING ||
                    voiceEngine.voiceState == NotchVoiceEngine.VoiceState.STARTING
            val cardStatusText = voiceEngine.errorMessage
                ?: snap.errorText.takeIf { it.isNotBlank() }
                ?: when {
                    voiceEngine.isTranscribing -> if (isBn) "তোমার কথা বুঝতেছি…" else "Transcribing…"
                    snap.isThinking -> snap.statusText.ifBlank { if (isBn) "ভাবছি…" else "Thinking…" }
                    snap.isTyping -> if (isBn) "উত্তর লিখছি…" else "Responding…"
                    voiceEngine.followUpPrompt != null -> voiceEngine.followUpPrompt
                    isActivelyCapturing -> if (isBn) "শুনছি…" else "Listening..."
                    voiceEngine.isManuallyPaused || voiceEngine.isMicPaused -> if (isBn) "মাইক বন্ধ" else "Mic off"
                    else -> if (isBn) "মাইক বন্ধ" else "Mic off"
                }
            root.addView(TextView(context).apply {
                text = cardStatusText
                gravity = Gravity.CENTER
                setTextColor(
                    if (voiceEngine.errorMessage != null || snap.errorText.isNotBlank()) Color.parseColor("#EF4444")
                    else palette.textSecondary
                )
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 14.5f)
                typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
                setPadding(dp(16), dp(18), dp(16), dp(6))
            })

            val liveText = voiceEngine.liveTranscript.trim()
            val showLiveText = liveText.isNotBlank() && snap.messages.lastOrNull()?.content != liveText

            // Latest user/assistant turns (right-aligned user bubbles, left-aligned AI replies) + live transcript
            if (snap.messages.isNotEmpty() || snap.streamingText.isNotBlank() || showLiveText) {
                val bodyMaxH = dp(180)
                val transcriptScroll = object : ScrollView(context) {
                    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
                        super.onMeasure(widthMeasureSpec, MeasureSpec.makeMeasureSpec(bodyMaxH, MeasureSpec.AT_MOST))
                    }
                }.apply {
                    isVerticalScrollBarEnabled = false
                    overScrollMode = View.OVER_SCROLL_NEVER
                }
                val transcriptBox = LinearLayout(context).apply {
                    orientation = LinearLayout.VERTICAL
                    setPadding(dp(16), dp(4), dp(16), dp(4))
                }
                for ((idx, msg) in snap.messages.takeLast(4).withIndex()) {
                    val isUser = msg.role == "user"
                    if (isUser) {
                        addUserBubble(transcriptBox, msg.content, bottomMarginDp = 6)
                    } else {
                        transcriptBox.addView(TextView(context).apply {
                            text = formatMarkdownToSpannable(msg.content, palette.isDark)
                            gravity = Gravity.START
                            setTextColor(palette.textPrimary)
                            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f)
                            setLineSpacing(dp(2).toFloat(), 1.15f)
                            setPadding(0, dp(2), 0, dp(2))
                        })
                        val actionsRow = LinearLayout(context).apply {
                            orientation = LinearLayout.HORIZONTAL
                            gravity = Gravity.START or Gravity.CENTER_VERTICAL
                            setPadding(0, dp(2), 0, dp(4))
                        }
                        fun actBtn(kind: NotchIconKind, active: Boolean = false, onClick: () -> Unit) {
                            actionsRow.addView(FrameLayout(context).apply {
                                val sz = dp(32)
                                layoutParams = LinearLayout.LayoutParams(sz, sz).apply { marginEnd = dp(4) }
                                isClickable = true
                                addView(NotchIconView(context, kind).apply {
                                    setTint(if (active) palette.accent else palette.textMuted)
                                    layoutParams = FrameLayout.LayoutParams(dp(16), dp(16), Gravity.CENTER)
                                })
                                setOnClickListener { onClick() }
                            })
                        }
                        actBtn(NotchIconKind.COPY) {
                            val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                            cm?.setPrimaryClip(ClipData.newPlainText("Glory Reply", msg.content))
                            Toast.makeText(context.applicationContext, if (isBn) "কপি হয়েছে" else "Copied", Toast.LENGTH_SHORT).show()
                        }
                        actBtn(NotchIconKind.SHARE) {
                            try {
                                val shareIntent = Intent(Intent.ACTION_SEND).apply {
                                    type = "text/plain"
                                    putExtra(Intent.EXTRA_TEXT, msg.content)
                                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                                }
                                context.startActivity(Intent.createChooser(shareIntent, if (isBn) "শেয়ার" else "Share").apply {
                                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                                })
                            } catch (_: Throwable) {}
                        }
                        actBtn(NotchIconKind.RETRY) {
                            val recentSlice = snap.messages.takeLast(4)
                            val prevUser = recentSlice.take(idx).lastOrNull { it.role == "user" }?.content
                            if (!prevUser.isNullOrBlank() && !NotchJobManager.hasActiveJob()) {
                                onSendPromptWithScreen(prevUser)
                            }
                        }
                        actBtn(NotchIconKind.LIKE, votedMap[msg.id] == "up") {
                            votedMap[msg.id] = if (votedMap[msg.id] == "up") "" else "up"
                        }
                        actBtn(NotchIconKind.DISLIKE, votedMap[msg.id] == "down") {
                            votedMap[msg.id] = if (votedMap[msg.id] == "down") "" else "down"
                        }
                        transcriptBox.addView(actionsRow)
                        transcriptBox.addView(TextView(context).apply {
                            text = if (isBn) "AI ভুল করতে পারে। গুরুত্বপূর্ণ তথ্য যাচাই করুন।" else "AI can make mistakes. Check important info."
                            gravity = Gravity.START
                            setTextColor(palette.textMuted)
                            setTextSize(TypedValue.COMPLEX_UNIT_SP, 10.5f)
                            setPadding(0, 0, 0, dp(4))
                        })
                    }
                }
                if (showLiveText) {
                    addUserBubble(transcriptBox, liveText, maxLinesLimit = 3, bottomMarginDp = 4)
                }
                if (snap.streamingText.isNotBlank()) {
                    transcriptBox.addView(TextView(context).apply {
                        text = formatMarkdownToSpannable(snap.streamingText, palette.isDark, isStreaming = true)
                        gravity = Gravity.START
                        setTextColor(palette.textPrimary)
                        setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f)
                        setLineSpacing(dp(2).toFloat(), 1.15f)
                    })
                }
                transcriptScroll.addView(transcriptBox)
                transcriptScroll.post { transcriptScroll.fullScroll(View.FOCUS_DOWN) }
                root.addView(transcriptScroll)
            }

            // Retry button when microphone / job error is shown
            if (voiceEngine.errorMessage != null || snap.errorText.isNotBlank()) {
                val retryChip = TextView(context).apply {
                    text = if (isBn) "আবার চেষ্টা করো" else "Retry"
                    setTextColor(Color.WHITE)
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
                    typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
                    gravity = Gravity.CENTER
                    setPadding(dp(18), dp(8), dp(18), dp(8))
                    background = GradientDrawable().apply {
                        cornerRadius = dp(999).toFloat()
                        setColor(palette.accent)
                    }
                    layoutParams = LinearLayout.LayoutParams(
                        LinearLayout.LayoutParams.WRAP_CONTENT,
                        LinearLayout.LayoutParams.WRAP_CONTENT,
                    ).apply {
                        gravity = Gravity.CENTER_HORIZONTAL
                        topMargin = dp(4)
                    }
                    setOnClickListener {
                        if (voiceEngine.errorMessage != null) {
                            onOpenVoice()
                        } else {
                            NotchJobManager.retryLastError(context, store)
                        }
                    }
                }
                root.addView(retryChip)
            }

            // C3/C4: Seamless 152dp transparent wave canvas; negative margins & 10dp horizontal padding prevent peak clipping
            val waveHolder = FrameLayout(context).apply {
                setPadding(dp(10), 0, dp(10), 0)
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    dp(152),
                ).apply {
                    topMargin = dp(-20)
                    bottomMargin = dp(-42)
                }
                isClickable = false
                isFocusable = false
                background = null
            }
            if (waveWebView != null) {
                if (waveWebView.parent !== waveHolder) {
                    (waveWebView.parent as? ViewGroup)?.removeView(waveWebView)
                }
                waveWebView.setBackgroundColor(Color.TRANSPARENT)
                waveWebView.scaleX = 0.90f
                waveWebView.scaleY = 0.75f
                waveWebView.layoutParams = FrameLayout.LayoutParams(
                    FrameLayout.LayoutParams.MATCH_PARENT,
                    FrameLayout.LayoutParams.MATCH_PARENT,
                    Gravity.CENTER,
                )
                if (waveWebView.parent == null) {
                    waveHolder.addView(waveWebView)
                }
            }
            root.addView(waveHolder)

            // Issue 4: Clean 3-button bottom row [44dp Screen Share] [56dp Mic] [44dp Close X]
            val micRow = LinearLayout(context).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER
                clipChildren = false
                clipToPadding = false
                elevation = dp(4).toFloat()
                setPadding(dp(16), dp(0), dp(16), dp(16))
            }
            val bottomShareBtn = FrameLayout(context).apply {
                val sz = dp(44)
                layoutParams = LinearLayout.LayoutParams(sz, sz).apply {
                    marginEnd = dp(20)
                }
                clipChildren = false
                clipToPadding = false
                background = if (isSharingNow) {
                    GradientDrawable().apply {
                        shape = GradientDrawable.OVAL
                        setColor(palette.accent)
                    }
                } else {
                    GlassCurvedRimDrawable(isDark = palette.isDark, density = dm.density, isCapsule = false)
                }
                isClickable = true
                addView(NotchIconView(context, NotchIconKind.SCREEN_SHARE).apply {
                    setTint(if (isSharingNow) Color.WHITE else palette.textPrimary)
                    layoutParams = FrameLayout.LayoutParams(dp(20), dp(20), Gravity.CENTER)
                })
                if (isSharingNow) {
                    addView(View(context).apply {
                        val dotPx = dp(8)
                        layoutParams = FrameLayout.LayoutParams(dotPx, dotPx, Gravity.TOP or Gravity.END).apply {
                            topMargin = dp(2)
                            marginEnd = dp(2)
                        }
                        background = GradientDrawable().apply {
                            shape = GradientDrawable.OVAL
                            setColor(Color.parseColor("#EF4444"))
                            setStroke(dp(1), Color.WHITE)
                        }
                    })
                }
                GlassCurvedRimDrawable.attachPressFeedback(this)
                setOnClickListener { onToggleScreenShare() }
            }
            val centerMicBtn = FrameLayout(context).apply {
                val sz = dp(56)
                layoutParams = LinearLayout.LayoutParams(sz, sz).apply {
                    marginEnd = dp(20)
                }
                background = GradientDrawable().apply {
                    shape = GradientDrawable.OVAL
                    setColor(if (isActivelyCapturing) palette.accent else palette.softTint)
                }
                isClickable = true
                addView(NotchIconView(context, NotchIconKind.MIC).apply {
                    setTint(if (isActivelyCapturing) Color.WHITE else palette.textPrimary)
                    layoutParams = FrameLayout.LayoutParams(dp(22), dp(22), Gravity.CENTER)
                })
                GlassCurvedRimDrawable.attachPressFeedback(this)
                setOnClickListener { voiceEngine.toggleMicPause() }
            }
            val closeVoiceBtn = FrameLayout(context).apply {
                val sz = dp(44)
                layoutParams = LinearLayout.LayoutParams(sz, sz)
                background = GlassCurvedRimDrawable(isDark = palette.isDark, density = dm.density, isCapsule = false)
                isClickable = true
                addView(NotchIconView(context, NotchIconKind.CLOSE).apply {
                    setTint(palette.textPrimary)
                    layoutParams = FrameLayout.LayoutParams(dp(18), dp(18), Gravity.CENTER)
                })
                GlassCurvedRimDrawable.attachPressFeedback(this)
                setOnClickListener { onStopVoice() }
            }
            micRow.addView(bottomShareBtn)
            micRow.addView(centerMicBtn)
            micRow.addView(closeVoiceBtn)
            root.addView(micRow)

            holder.removeAllViews()
            holder.addView(root)
            return
        }

        val hasConversation = snap.messages.isNotEmpty() || snap.isThinking || snap.isTyping
        val chatMaxH = (dm.heightPixels * 0.42f).roundToInt().coerceAtLeast(dp(180))

        // Top compact AI action bar: New chat & Chats (history) — matches app header
        val aiHeaderRow = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            ).apply {
                bottomMargin = dp(6)
            }
        }
        val activeAssistantLabel = "${snap.assistantName.ifBlank { "Glory" }} AI"
        aiHeaderRow.addView(TextView(context).apply {
            text = if (isHistoryOpen) (if (isBn) "পূর্ববর্তী চ্যাট" else "Chats") else activeAssistantLabel
            setTextColor(palette.textSecondary)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        })
        // New chat button
        aiHeaderRow.addView(FrameLayout(context).apply {
            val sz = dp(30)
            layoutParams = LinearLayout.LayoutParams(sz, sz).apply { marginEnd = dp(4) }
            background = GradientDrawable().apply {
                shape = GradientDrawable.OVAL
                setColor(palette.softTint)
            }
            isClickable = true
            addView(NotchIconView(context, NotchIconKind.PLUS).apply {
                setTint(palette.textPrimary)
                layoutParams = FrameLayout.LayoutParams(dp(15), dp(15), Gravity.CENTER)
            })
            GlassCurvedRimDrawable.attachPressFeedback(this)
            setOnClickListener { onNewChat() }
        })
        // Chats history toggle button
        aiHeaderRow.addView(FrameLayout(context).apply {
            val sz = dp(30)
            layoutParams = LinearLayout.LayoutParams(sz, sz)
            background = GradientDrawable().apply {
                shape = GradientDrawable.OVAL
                setColor(if (isHistoryOpen) palette.accent else palette.softTint)
            }
            isClickable = true
            addView(NotchIconView(context, if (isHistoryOpen) NotchIconKind.CLOSE else NotchIconKind.TASKS).apply {
                setTint(if (isHistoryOpen) palette.onAccent else palette.textPrimary)
                layoutParams = FrameLayout.LayoutParams(dp(15), dp(15), Gravity.CENTER)
            })
            GlassCurvedRimDrawable.attachPressFeedback(this)
            setOnClickListener { onToggleHistory() }
        })
        root.addView(aiHeaderRow)

        if (isHistoryOpen) {
            val historyScroll = object : ScrollView(context) {
                override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
                    val capped = MeasureSpec.makeMeasureSpec(chatMaxH, MeasureSpec.AT_MOST)
                    super.onMeasure(widthMeasureSpec, capped)
                }
            }.apply {
                isVerticalScrollBarEnabled = false
                overScrollMode = View.OVER_SCROLL_NEVER
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                ).apply { bottomMargin = dp(4) }
            }
            val historyList = LinearLayout(context).apply {
                orientation = LinearLayout.VERTICAL
                layoutParams = FrameLayout.LayoutParams(
                    FrameLayout.LayoutParams.MATCH_PARENT,
                    FrameLayout.LayoutParams.WRAP_CONTENT,
                )
            }
            // 1. New chat row
            historyList.addView(TextView(context).apply {
                text = if (isBn) "+ নতুন চ্যাট" else "+ New chat"
                setTextColor(palette.onAccent)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f)
                typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
                setPadding(dp(12), dp(8), dp(12), dp(8))
                background = GradientDrawable().apply {
                    cornerRadius = dp(12).toFloat()
                    setColor(palette.accent)
                }
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                ).apply { bottomMargin = dp(6) }
                isClickable = true
                setOnClickListener { onNewChat() }
            })
            // 2. Previous chats
            if (snap.recentChats.isEmpty()) {
                historyList.addView(TextView(context).apply {
                    text = if (isBn) "কোনো আগের চ্যাট নেই" else "No previous chats yet"
                    setTextColor(palette.textMuted)
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
                    setPadding(dp(4), dp(8), dp(4), dp(8))
                })
            } else {
                for (chat in snap.recentChats) {
                    val isCurrent = chat.id == snap.sessionId
                    historyList.addView(TextView(context).apply {
                        text = chat.title
                        maxLines = 1
                        ellipsize = android.text.TextUtils.TruncateAt.END
                        setTextColor(if (isCurrent) palette.accent else palette.textPrimary)
                        setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f)
                        typeface = if (isCurrent) Typeface.DEFAULT_BOLD else Typeface.DEFAULT
                        setPadding(dp(10), dp(7), dp(10), dp(7))
                        background = GradientDrawable().apply {
                            cornerRadius = dp(10).toFloat()
                            setColor(if (isCurrent) palette.softTint else Color.TRANSPARENT)
                        }
                        layoutParams = LinearLayout.LayoutParams(
                            LinearLayout.LayoutParams.MATCH_PARENT,
                            LinearLayout.LayoutParams.WRAP_CONTENT,
                        ).apply { bottomMargin = dp(2) }
                        isClickable = true
                        setOnClickListener { onSelectChat(chat) }
                    })
                }
            }
            // 3. View usage (no assistant picker or notification switches)
            historyList.addView(TextView(context).apply {
                text = if (isBn) "ব্যবহার দেখুন" else "View usage"
                setTextColor(palette.textSecondary)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
                typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
                setPadding(dp(10), dp(8), dp(10), dp(6))
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                ).apply { topMargin = dp(4) }
                isClickable = true
                setOnClickListener {
                    onCollapsePanel(false)
                    onOpenRouteInApp("ai-agent?usage=1")
                }
            })

            historyScroll.addView(historyList)
            root.addView(historyScroll)
            holder.removeAllViews()
            holder.addView(root)
            return
        }

        if (!hasConversation) {
            val fallbackGreeting = defaultGreeting(isBn)
            val greetingTv = TextView(context).apply {
                text = snap.greeting.ifBlank { fallbackGreeting }
                setTextColor(palette.textPrimary)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f)
                typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
                gravity = Gravity.CENTER
                setPadding(dp(8), dp(26), dp(8), dp(26))
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                )
            }
            root.addView(greetingTv)
        } else {
            val msgScroll = object : ScrollView(context) {
                override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
                    val capped = MeasureSpec.makeMeasureSpec(chatMaxH, MeasureSpec.AT_MOST)
                    super.onMeasure(widthMeasureSpec, capped)
                }
            }.apply {
                isVerticalScrollBarEnabled = false
                overScrollMode = View.OVER_SCROLL_NEVER
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                ).apply {
                    bottomMargin = dp(8)
                }
            }

            val msgList = LinearLayout(context).apply {
                orientation = LinearLayout.VERTICAL
                layoutParams = FrameLayout.LayoutParams(
                    FrameLayout.LayoutParams.MATCH_PARENT,
                    FrameLayout.LayoutParams.WRAP_CONTENT,
                )
            }

            for (msg in snap.messages.takeLast(20)) {
                val isUser = msg.role == "user"
                if (isUser) {
                    addUserBubble(msgList, msg.content, bottomMarginDp = 6)
                } else {
                    val row = LinearLayout(context).apply {
                        orientation = LinearLayout.HORIZONTAL
                        gravity = Gravity.START
                        layoutParams = LinearLayout.LayoutParams(
                            LinearLayout.LayoutParams.MATCH_PARENT,
                            LinearLayout.LayoutParams.WRAP_CONTENT,
                        ).apply {
                            bottomMargin = dp(6)
                        }
                    }
                    val bubble = TextView(context).apply {
                        text = formatMarkdownToSpannable(msg.content, palette.isDark)
                        gravity = Gravity.START
                        setTextColor(palette.textPrimary)
                        setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
                        setLineSpacing(dp(2).toFloat(), 1.15f)
                        setPadding(dp(2), dp(2), dp(2), dp(2))
                        layoutParams = LinearLayout.LayoutParams(
                            LinearLayout.LayoutParams.WRAP_CONTENT,
                            LinearLayout.LayoutParams.WRAP_CONTENT,
                        ).apply {
                            marginEnd = dp(8)
                        }
                    }
                    row.addView(bubble)
                    msgList.addView(row)
                }
            }

            if (snap.isThinking && snap.streamingText.isBlank()) {
                val thinkRow = LinearLayout(context).apply {
                    orientation = LinearLayout.HORIZONTAL
                    gravity = Gravity.CENTER_VERTICAL
                    setPadding(dp(2), dp(4), dp(2), dp(4))
                }
                thinkRow.addView(NotchLatticeLoaderView(context, palette.accent).apply {
                    layoutParams = LinearLayout.LayoutParams(
                        LinearLayout.LayoutParams.WRAP_CONTENT,
                        LinearLayout.LayoutParams.WRAP_CONTENT,
                    ).apply { marginEnd = dp(8) }
                })
                thinkRow.addView(TextView(context).apply {
                    text = snap.statusText.ifBlank { if (isBn) "ভাবছি…" else "Thinking…" }
                    setTextColor(palette.textSecondary)
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
                    typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
                })
                msgList.addView(thinkRow)
            }

            if (snap.streamingText.isNotBlank()) {
                msgList.addView(TextView(context).apply {
                    text = formatMarkdownToSpannable(snap.streamingText, palette.isDark, isStreaming = true)
                    setTextColor(palette.textPrimary)
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
                    setLineSpacing(dp(2).toFloat(), 1.15f)
                    setPadding(dp(2), dp(2), dp(2), dp(4))
                })
            }

            if (snap.errorText.isNotBlank() && !snap.isThinking && !snap.isTyping) {
                msgList.addView(TextView(context).apply {
                    text = snap.errorText
                    setTextColor(palette.warning)
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
                    setPadding(dp(2), dp(2), dp(2), dp(4))
                })
            }

            msgScroll.addView(msgList)
            msgScroll.post { msgScroll.fullScroll(View.FOCUS_DOWN) }
            root.addView(msgScroll)
        }

        // Upward Attachment Menu (+ menu mirroring main app options)
        val plusMenu = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            visibility = View.GONE
            setPadding(dp(8), dp(6), dp(8), dp(6))
            background = GradientDrawable().apply {
                cornerRadius = dp(14).toFloat()
                setColor(palette.panelSurface)
                setStroke(dp(1), palette.borderStroke)
            }
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            ).apply {
                bottomMargin = dp(6)
            }
        }

        val plusOptions = listOf(
            Pair(if (isBn) "ক্যামেরা" else "Camera", "ai-agent?pick=camera"),
            Pair(if (isBn) "ছবি" else "Photos", "ai-agent?pick=image"),
            Pair("PDF", "ai-agent?pick=pdf"),
            Pair(if (isBn) "অডিও" else "Audio", "ai-agent?pick=audio"),
            Pair("Google Drive", "ai-agent?pick=drive"),
            Pair("YouTube", "ai-agent?pick=youtube"),
        )
        for ((label, route) in plusOptions) {
            plusMenu.addView(TextView(context).apply {
                text = label
                setTextColor(palette.textPrimary)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
                setPadding(dp(8), dp(6), dp(8), dp(6))
                isClickable = true
                setOnClickListener {
                    plusMenu.visibility = View.GONE
                    onRequestFocusable(false)
                    onCollapsePanel(false)
                    onOpenRouteInApp(route)
                }
            })
        }
        root.addView(plusMenu)

        if (!inlineNotice.isNullOrBlank()) {
            root.addView(TextView(context).apply {
                text = inlineNotice
                setTextColor(palette.textPrimary)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f)
                setPadding(dp(10), dp(6), dp(10), dp(6))
                background = GradientDrawable().apply {
                    cornerRadius = dp(12).toFloat()
                    setColor(palette.softTint)
                    setStroke(dp(1), palette.borderStroke)
                }
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                ).apply { bottomMargin = dp(6) }
                isClickable = true
                setOnClickListener { onDismissNotice() }
            })
        }

        // Section B: Composer Bar ([ capsule: + "Ask AI" ... mic/send ] gap 8dp [ 40dp circle button in 48dp touch area ])
        val barRow = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            clipChildren = false
            clipToPadding = false
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            )
        }

        val composerTextColor = if (palette.isDark) Color.parseColor("#F5F7FA") else Color.parseColor("#111827")
        val composerHintColor = if (palette.isDark) Color.parseColor("#94A3B8") else Color.parseColor("#52627A")

        val pill = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            minimumHeight = dp(56)
            setPadding(dp(18), dp(0), dp(10), dp(0))
            background = GlassCurvedRimDrawable(isDark = palette.isDark, density = dm.density, isCapsule = true)
            layoutParams = LinearLayout.LayoutParams(0, dp(56), 1f)
        }

        fun iconBtn(kind: NotchIconKind, tint: Int, bg: Int = Color.TRANSPARENT, btnDp: Int = 40, iconDp: Int = 22, onClick: () -> Unit): FrameLayout {
            return FrameLayout(context).apply {
                val px = dp(btnDp)
                layoutParams = LinearLayout.LayoutParams(px, px)
                if (bg != Color.TRANSPARENT) {
                    background = GradientDrawable().apply {
                        shape = GradientDrawable.OVAL
                        setColor(bg)
                    }
                }
                isClickable = true
                isFocusable = false
                addView(NotchIconView(context, kind).apply {
                    setTint(tint)
                    layoutParams = FrameLayout.LayoutParams(dp(iconDp), dp(iconDp), Gravity.CENTER)
                })
                GlassCurvedRimDrawable.attachPressFeedback(this)
                setOnClickListener { onClick() }
            }
        }

        val plusBtn = iconBtn(NotchIconKind.PLUS, composerTextColor, Color.TRANSPARENT, btnDp = 28, iconDp = 22) {
            plusMenu.visibility = if (plusMenu.visibility == View.VISIBLE) View.GONE else View.VISIBLE
        }

        val isDictating = voiceEngine.isDictationActive
        val isDictationTranscribing = isDictating && voiceEngine.isTranscribing

        val inputEt = EditText(context).apply {
            hint = when {
                snap.isLimitExhausted -> if (isBn) "সীমা শেষ" else "Limit reached"
                isDictationTranscribing -> if (isBn) "লেখা হচ্ছে…" else "Transcribing…"
                isDictating -> if (isBn) "শুনছি… (থামাতে ট্যাপ)" else "Listening… (tap to stop)"
                else -> "Ask AI"
            }
            if (initialDraftText.isNotEmpty()) {
                setText(initialDraftText)
                setSelection(initialDraftText.length)
            }
            setHintTextColor(if (isDictating) palette.accent else composerHintColor)
            setTextColor(composerTextColor)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
            background = null
            isEnabled = !snap.isLimitExhausted
            isSingleLine = true
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES
            imeOptions = EditorInfo.IME_ACTION_SEND
            setPadding(0, 0, 0, 0)
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply {
                marginStart = dp(12)
                marginEnd = dp(8)
            }
        }

        val submitPrompt = {
            val txt = inputEt.text?.toString()?.trim().orEmpty()
            if (txt.isNotEmpty() && !snap.isLimitExhausted && !NotchJobManager.hasActiveJob()) {
                inputEt.setText("")
                onDraftChanged("")
                onRequestFocusable(false)
                try {
                    val imm = context.getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager
                    imm?.hideSoftInputFromWindow(inputEt.windowToken, 0)
                } catch (_: Throwable) {
                }
                onSendPromptWithScreen(txt)
            }
        }

        inputEt.setOnFocusChangeListener { _, hasFocus ->
            onRequestFocusable(hasFocus)
        }
        inputEt.setOnClickListener {
            onRequestFocusable(true)
            inputEt.requestFocus()
            try {
                val imm = context.getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager
                imm?.showSoftInput(inputEt, InputMethodManager.SHOW_IMPLICIT)
            } catch (_: Throwable) {
            }
        }
        inputEt.setOnEditorActionListener { _, actionId, _ ->
            if (actionId == EditorInfo.IME_ACTION_SEND) {
                submitPrompt()
                true
            } else false
        }

        val busyNow = snap.isThinking || snap.isTyping || NotchJobManager.hasActiveJob()
        val hasInitialText = initialDraftText.trim().isNotEmpty()
        // B3 PHONE: Inside capsule right side has ONLY dictation mic (or Send/Stop when text/busy/dictating).
        val rightCapsuleBtn = when {
            busyNow -> iconBtn(NotchIconKind.STOP, palette.onAccent, palette.accent, btnDp = 40, iconDp = 18) {
                NotchAiHttpClient.cancelActive()
                NotchEventBridge.notifyAiStopRequested()
                val cur = store.loadAiSnapshot()
                store.saveAiSnapshot(cur.copy(isThinking = false, isTyping = false, streamingText = "", statusText = ""))
                NotchEventBridge.notifyAiStateUpdated()
            }
            isDictating -> iconBtn(NotchIconKind.STOP, palette.onAccent, palette.accent, btnDp = 40, iconDp = 18) {
                onToggleDictation()
            }
            hasInitialText -> iconBtn(NotchIconKind.SEND, palette.onAccent, palette.accent, btnDp = 40, iconDp = 20) {
                val txt = inputEt.text?.toString()?.trim().orEmpty()
                if (txt.isNotEmpty()) submitPrompt() else onToggleDictation()
            }
            else -> iconBtn(NotchIconKind.MIC, composerTextColor, Color.TRANSPARENT, btnDp = 40, iconDp = 22) {
                val txt = inputEt.text?.toString()?.trim().orEmpty()
                if (txt.isNotEmpty()) submitPrompt() else onToggleDictation()
            }
        }

        val rightCapsuleIcon = rightCapsuleBtn.getChildAt(0) as? NotchIconView
        if (!busyNow && !isDictating) {
            inputEt.addTextChangedListener(object : android.text.TextWatcher {
                override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
                override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {
                    onDraftChanged(s?.toString().orEmpty())
                    val hasText = !s.isNullOrBlank()
                    if (hasText) {
                        rightCapsuleBtn.background = GradientDrawable().apply {
                            shape = GradientDrawable.OVAL
                            setColor(palette.accent)
                        }
                        rightCapsuleIcon?.setKind(NotchIconKind.SEND)
                        rightCapsuleIcon?.setTint(palette.onAccent)
                    } else {
                        rightCapsuleBtn.background = null
                        rightCapsuleIcon?.setKind(NotchIconKind.MIC)
                        rightCapsuleIcon?.setTint(composerTextColor)
                    }
                }
                override fun afterTextChanged(s: android.text.Editable?) {}
            })
        }

        pill.addView(plusBtn)
        pill.addView(inputEt)
        pill.addView(rightCapsuleBtn)

        // B2/B3 PHONE: Separate 40dp circle button inside 48dp touch area holding VOICE MODE (waveform).
        // No X on phone; close by outside touch or back (rules in G).
        val voiceCircleTouch = FrameLayout(context).apply {
            val touchPx = dp(48)
            layoutParams = LinearLayout.LayoutParams(touchPx, touchPx).apply {
                marginStart = dp(4)
            }
            isClickable = true
            isFocusable = false
            val visualCircle = FrameLayout(context).apply {
                val sz = dp(40)
                layoutParams = FrameLayout.LayoutParams(sz, sz, Gravity.CENTER)
                background = GlassCurvedRimDrawable(isDark = palette.isDark, density = dm.density, isCapsule = false)
                addView(NotchIconView(context, NotchIconKind.VOICE_WAVE).apply {
                    setTint(composerTextColor)
                    layoutParams = FrameLayout.LayoutParams(dp(22), dp(22), Gravity.CENTER)
                })
            }
            addView(visualCircle)
            GlassCurvedRimDrawable.attachPressFeedback(visualCircle)
            setOnClickListener {
                if (voiceOpen) onStopVoice() else onOpenVoice()
            }
        }

        barRow.addView(pill)
        barRow.addView(voiceCircleTouch)
        root.addView(barRow)

        holder.addView(root)
    }

    private val INLINE_TOKEN_REGEX = Regex("`([^`\\n]+)`|\\*\\*\\*([^\\n]+?)\\*\\*\\*|\\*\\*([^\\n]+?)\\*\\*|(?<!\\*)\\*([^\\*\\n]+?)\\*(?!\\*)")
    private val HEADING_REGEX = Regex("^(#{1,6})\\s+(.+)$")
    private val BULLET_REGEX = Regex("^([ \\t]*)[-*]\\s+(.*)$")

    fun formatMarkdownToSpannable(
        text: String,
        isDark: Boolean = false,
        isStreaming: Boolean = false,
    ): CharSequence {
        val sanitized = NotchOutputSanitizer.sanitize(text, isStreaming = isStreaming)
        val builder = SpannableStringBuilder()
        val lines = sanitized.replace("\r\n", "\n").split('\n')
        val codeBg = if (isDark) Color.argb(44, 138, 174, 224) else Color.argb(28, 34, 58, 94)
        var inCodeFence = false

        for (rawLine in lines) {
            val trimmed = rawLine.trim()
            if (trimmed.startsWith("```")) {
                inCodeFence = !inCodeFence
                continue
            }
            if (builder.isNotEmpty()) {
                builder.append('\n')
            }
            if (inCodeFence) {
                val start = builder.length
                builder.append(rawLine)
                builder.setSpan(TypefaceSpan("monospace"), start, builder.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
                builder.setSpan(BackgroundColorSpan(codeBg), start, builder.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
                continue
            }

            val headingMatch = HEADING_REGEX.matchEntire(trimmed)
            if (headingMatch != null) {
                val level = headingMatch.groupValues[1].length
                val content = headingMatch.groupValues[2].trim()
                val start = builder.length
                appendInlineMarkdown(builder, content, codeBg)
                val end = builder.length
                if (end > start) {
                    builder.setSpan(StyleSpan(Typeface.BOLD), start, end, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
                    builder.setSpan(
                        RelativeSizeSpan(if (level <= 2) 1.12f else 1.05f),
                        start,
                        end,
                        Spanned.SPAN_EXCLUSIVE_EXCLUSIVE,
                    )
                }
                continue
            }

            val bulletMatch = BULLET_REGEX.matchEntire(rawLine)
            if (bulletMatch != null) {
                val indent = bulletMatch.groupValues[1]
                val body = bulletMatch.groupValues[2]
                builder.append(indent).append("• ")
                appendInlineMarkdown(builder, body, codeBg)
                continue
            }

            appendInlineMarkdown(builder, rawLine, codeBg)
        }
        return builder
    }

    private fun appendInlineMarkdown(builder: SpannableStringBuilder, line: String, codeBg: Int) {
        var cursor = 0
        for (match in INLINE_TOKEN_REGEX.findAll(line)) {
            if (match.range.first > cursor) {
                builder.append(line, cursor, match.range.first)
            }
            val start = builder.length
            when {
                match.groups[1] != null -> {
                    builder.append(match.groupValues[1])
                    builder.setSpan(TypefaceSpan("monospace"), start, builder.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
                    builder.setSpan(BackgroundColorSpan(codeBg), start, builder.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
                }
                match.groups[2] != null -> {
                    builder.append(match.groupValues[2])
                    builder.setSpan(StyleSpan(Typeface.BOLD_ITALIC), start, builder.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
                }
                match.groups[3] != null -> {
                    builder.append(match.groupValues[3])
                    builder.setSpan(StyleSpan(Typeface.BOLD), start, builder.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
                }
                match.groups[4] != null -> {
                    builder.append(match.groupValues[4])
                    builder.setSpan(StyleSpan(Typeface.ITALIC), start, builder.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
                }
            }
            cursor = match.range.last + 1
        }
        if (cursor < line.length) {
            builder.append(line, cursor, line.length)
        }
    }

    private fun defaultGreeting(isBn: Boolean): String {
        val h = Calendar.getInstance().get(Calendar.HOUR_OF_DAY)
        return when {
            h in 5..11 -> if (isBn) "সুপ্রভাত, শুরু করি?" else "Good morning, ready to start?"
            h in 12..14 -> if (isBn) "শুভ দুপুর, শুরু করি?" else "Good noon, ready to focus?"
            h in 15..17 -> if (isBn) "এখন কী পড়বে?" else "Afternoon, what's next?"
            h in 18..20 -> if (isBn) "দিনটা কেমন গেল?" else "Good evening, how did it go?"
            else -> if (isBn) "রাত জাগছ? কী করছ?" else "Hey night owl, still up?"
        }
    }
}

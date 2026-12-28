---
description: Mandatory acceptance rules for adding or updating Figi mascot videos in Focentia
---

# Figi Video Acceptance & Integration Rules

**MANDATORY RULE FOR EVERY AI AGENT (CURRENT & FUTURE CHATS):**
Whenever the user provides a new Figi video (or asks to add/enable any video from `figi_AI/` or elsewhere), you **MUST** read and enforce every rule in this document **BEFORE** copying any file to `frontend/public/media/videos/` or adding it to `frontend/src/components/ai-agent/figiConfig.ts`.

If a video fails **any** of the mandatory checks below, you **MUST REJECT IT** and report the exact reason(s) to the user. **Never** add a video that causes a visual jump, snap, scale shift, or unnatural transition.

---

## 1. The Master Pose Requirement (`belly` Pose)

Every Figi video clip MUST seamlessly connect to the resting neutral state (`idle_base` / `figi_idle_sheet.webp`) and to other clips. Therefore, every clip MUST use the **`belly` master pose**:
- **Posture:** Standing straight, centered in frame.
- **Orientation:** Facing directly front toward the camera.
- **Hands:** Both hands resting naturally in front of the belly.
- **Eyes:** Eyes open, looking forward.
- **Expression:** Neutral, calm, friendly resting expression.

### Start & End Boundary Rule (Zero-Jump Contract)
- **Start (`0.0s`):** The very first frame(s) of the video MUST be in the exact `belly` master pose.
- **End (`trimEnd`):** The very last frame(s) of the video MUST return to and hold the exact `belly` master pose.
- **Why:** `FigiPlayer.tsx` and `useFigiController.ts` transition between `idle_base` and video clips at clip boundaries. Any mismatch in pose, head tilt, hand position, or eye state at the start or end will cause an immediate, unnatural visual snap.

---

## 2. Intermediate Neutral Points (`neutralTimesSec`)

- **Requirement:** Whenever possible, the video should briefly pass through the `belly` master pose at one or more intermediate timestamps (recorded in `neutralTimesSec` in `figiConfig.ts`).
- **Why:** When Figi needs to interrupt an idle animation to switch to `working` (`thinking`), `voiceListening`, or another state, `useFigiController.ts` waits up to `neutralWaitMaxMs` (`1500ms`) for a neutral timestamp so the cut is invisible and natural.

---

## 3. Visual Framing, Scale & Background Consistency

Every video is rendered inside a circular avatar container (`FIGI_CIRCLE_BG_COLOR: #0B1650`, `FIGI_CIRCLE_RING_COLOR: #3A67B0`).
- **Character Scale:** Figi's size (head-to-body ratio and height in frame) MUST match the existing accepted clips (`figi_normal_movement.mp4`, `figi_playful.mp4`, `figi_thinking.mp4`, `figi_good_morning.mp4`).
- **Centering:** Figi MUST remain centered horizontally and vertically in the same anchor position as `figi_idle_sheet.webp` / `figi-poster.webp`.
- **Background:** Background color, lighting, and tone MUST match `#0B1650` cleanly with no jarring color shifts, borders, watermarks, or camera shake.
- **No Cutoffs:** Hands, head, or props must not clip awkwardly against the circular mask edge.

---

## 4. Technical & Format Specifications

- **Format:** `.mp4` (H.264 / web-compatible).
- **Duration:** Typically **5.5s to 8.7s** (matching existing clips: `5.542s` – `8.708s`).
- **Trimming:** `trimStart` should be `0` and `trimEnd` should be the exact clean end timestamp where the `belly` master pose is held.
- **Naming:** `figi_<descriptive_name>.mp4` inside `frontend/public/media/videos/`.

---

## 5. Mandatory Pre-Acceptance Verification Workflow

Before adding any new video, every agent MUST follow these steps in order:

1. **Inspect the Video:** Check the start frame (`0.0s`), end frame, intermediate neutral poses, framing, scale, background color, and duration.
2. **Compare Against Existing Accepted Clips:** Verify that transitioning from `idle_base` -> `new_clip` -> `idle_base` looks **100% natural** (identical to the 6 currently accepted clips).
3. **Pass/Fail Decision:**
   - **PASS:** Copy to `frontend/public/media/videos/`, register in `FIGI_CLIPS` with accurate `trimStart`, `trimEnd`, `startPose: 'belly'`, `endPose: 'belly'`, and `neutralTimesSec`, and add to the appropriate `FIGI_POOLS` array in `frontend/src/components/ai-agent/figiConfig.ts`.
   - **FAIL (REJECT):** Do **NOT** copy the file or edit `figiConfig.ts`. Inform the user clearly which rule(s) failed (e.g., wrong start/end pose, different scale/centering, background mismatch, or unnatural transition).

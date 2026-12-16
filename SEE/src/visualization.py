"""
visualization.py
-----------------
Draws what the pipeline is actually seeing/deciding, directly on the video
frame: eye/mouth/head-pose landmarks as dots, and a metrics panel (EAR, MAR,
PERCLOS, head pose, current state, active warnings).

This is a debug/demo window, not the final dashboard (that's the separate
React app reading dashboard_state.json) - but it's essential for confirming
the CV pipeline is actually tracking correctly before you trust its output.
"""

import cv2
from features import (
    RIGHT_EYE, LEFT_EYE,
    MOUTH_LEFT_CORNER, MOUTH_RIGHT_CORNER, MOUTH_TOP_INNER, MOUTH_BOTTOM_INNER,
    HEAD_POSE_LANDMARKS,
)

STATE_COLORS = {
    "SAFE": (0, 200, 0),        # green, BGR
    "WARNING": (0, 165, 255),   # orange
    "CRITICAL": (0, 0, 255),    # red
}


def draw_landmarks(frame, landmarks, frame_w, frame_h):
    """Draws colored dots on the specific landmarks the pipeline actually uses,
    not the full 478-point mesh, so it's clear WHAT is being tracked."""
    if landmarks is None:
        return frame
    for idx in RIGHT_EYE + LEFT_EYE:
        lm = landmarks[idx]
        cv2.circle(frame, (int(lm.x * frame_w), int(lm.y * frame_h)), 2, (0, 255, 0), -1)
    for idx in [MOUTH_LEFT_CORNER, MOUTH_RIGHT_CORNER, MOUTH_TOP_INNER, MOUTH_BOTTOM_INNER]:
        lm = landmarks[idx]
        cv2.circle(frame, (int(lm.x * frame_w), int(lm.y * frame_h)), 2, (0, 0, 255), -1)
    for idx in HEAD_POSE_LANDMARKS:
        lm = landmarks[idx]
        cv2.circle(frame, (int(lm.x * frame_w), int(lm.y * frame_h)), 3, (0, 255, 255), -1)
    return frame


def draw_overlay_panel(frame, features, temporal_state, fusion_result, quality, face_valid):
    """Semi-transparent left-side panel with all live numbers + state + warnings."""
    h, w = frame.shape[:2]
    panel_w = min(300, w)

    overlay = frame.copy()
    cv2.rectangle(overlay, (0, 0), (panel_w, h), (0, 0, 0), -1)
    frame = cv2.addWeighted(overlay, 0.45, frame, 0.55, 0)

    state = fusion_result.state.value
    color = STATE_COLORS.get(state, (255, 255, 255))

    lines = [
        (f"STATE: {state}", color, 0.8, 2),
        (f"Score: {fusion_result.score:.0f}/100", (255, 255, 255), 0.6, 1),
        ("", (255, 255, 255), 0.3, 1),
    ]

    if face_valid:
        lines += [
            (f"EAR: {features.ear:.2f}", (255, 255, 255), 0.55, 1),
            (f"MAR: {features.mar:.2f}", (255, 255, 255), 0.55, 1),
            (f"Yaw:{features.yaw:.0f} Pitch:{features.pitch:.0f} Roll:{features.roll:.0f}",
             (255, 255, 255), 0.5, 1),
        ]
    else:
        lines.append(("NO FACE DETECTED", (0, 0, 255), 0.6, 2))

    lines += [
        (f"PERCLOS: {temporal_state.perclos:.1f}%", (255, 255, 255), 0.55, 1),
        (f"Blinks: {temporal_state.blink_rate_per_min}/min", (255, 255, 255), 0.5, 1),
        (f"Yawns (10min): {temporal_state.yawn_count_window}", (255, 255, 255), 0.5, 1),
        ("", (255, 255, 255), 0.3, 1),
    ]

    if temporal_state.is_microsleep:
        lines.append(("!! MICROSLEEP !!", (0, 0, 255), 0.6, 2))
    if temporal_state.is_drowsy_head_nod:
        lines.append(("DROWSY HEAD-NOD", (0, 0, 255), 0.55, 2))
    if temporal_state.is_yawning:
        lines.append(("Yawning...", (0, 165, 255), 0.55, 1))
    if temporal_state.is_looking_away:
        lines.append(("Looking away (sustained)", (0, 165, 255), 0.5, 1))

    lines += [
        ("", (255, 255, 255), 0.3, 1),
        (f"Brightness: {quality.mean_brightness:.0f} usable={quality.is_usable}",
         (170, 170, 170), 0.45, 1),
    ]

    y = 24
    for text, color, scale, thickness in lines:
        if text:
            cv2.putText(frame, text, (10, y), cv2.FONT_HERSHEY_SIMPLEX, scale, color, thickness, cv2.LINE_AA)
        y += int(24 * max(scale, 0.4)) + 4

    return frame

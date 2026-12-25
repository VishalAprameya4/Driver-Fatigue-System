import cv2
import mediapipe as mp
import numpy as np
import time
import sys
from collections import deque

mp_fm   = mp.solutions.face_mesh
mp_hd   = mp.solutions.hands
mp_ps   = mp.solutions.pose
mp_sg   = mp.solutions.selfie_segmentation
mp_draw = mp.solutions.drawing_utils
mp_sty  = mp.solutions.drawing_styles

face_mesh = mp_fm.FaceMesh(max_num_faces=4, refine_landmarks=True,
                            min_detection_confidence=0.4, min_tracking_confidence=0.4)
hands     = mp_hd.Hands(max_num_hands=4, min_detection_confidence=0.4,
                         min_tracking_confidence=0.4)
pose      = mp_ps.Pose(model_complexity=2, enable_segmentation=True,
                        min_detection_confidence=0.4, min_tracking_confidence=0.4)
seg       = mp_sg.SelfieSegmentation(model_selection=1)

def _cv(frame):
    gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
    blurred = gray.copy()
    for _ in range(15):
        blurred = cv2.GaussianBlur(blurred, (21, 21), 0)
    left  = cv2.resize(gray, (640, 480))
    right = cv2.flip(left, 1)
    stereo = cv2.StereoSGBM_create(
        minDisparity=0, numDisparities=128, blockSize=11,
        P1=8*3*121, P2=32*3*121, mode=cv2.STEREO_SGBM_MODE_SGBM_3WAY)
    disp = stereo.compute(left, right)
    disp_vis = cv2.normalize(disp, None, 0, 255, cv2.NORM_MINMAX).astype(np.uint8)
    edges = cv2.Canny(blurred, 30, 120)
    sx = cv2.Sobel(blurred, cv2.CV_64F, 1, 0, ksize=7)
    sy = cv2.Sobel(blurred, cv2.CV_64F, 0, 1, ksize=7)
    sobel = cv2.normalize(cv2.magnitude(sx, sy), None, 0, 255, cv2.NORM_MINMAX).astype(np.uint8)
    contours, _ = cv2.findContours(edges, cv2.RETR_TREE, cv2.CHAIN_APPROX_NONE)
    hull_frame = frame.copy()
    for cnt in contours:
        if len(cnt) >= 5:
            cv2.drawContours(hull_frame, [cv2.convexHull(cnt)], -1, (0, 255, 0), 1)
    return disp_vis, sobel, edges, hull_frame

fps_history = deque(maxlen=60)

def _hud(frame, fps, fw, fh):
    avg = np.mean(fps_history) if fps_history else 0
    cv2.putText(frame, f"FPS: {fps:.1f}  avg: {avg:.1f}",
                (10, fh - 10), cv2.FONT_HERSHEY_SIMPLEX,
                0.55, (0, 255, 0), 1, cv2.LINE_AA)

def main():
    cap = cv2.VideoCapture(0)
    cap.set(cv2.CAP_PROP_FRAME_WIDTH, 1280)
    cap.set(cv2.CAP_PROP_FRAME_HEIGHT, 720)
    if not cap.isOpened():
        sys.exit(1)

    fw = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    fh = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    pw, ph = fw // 5, fh // 5
    t_prev = time.perf_counter()

    while True:
        ret, frame = cap.read()
        if not ret:
            time.sleep(0.01)
            continue

        t_now = time.perf_counter()
        fps = 1.0 / max(t_now - t_prev, 1e-9)
        t_prev = t_now
        fps_history.append(fps)

        rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)

        fm_res  = face_mesh.process(rgb)
        hd_res  = hands.process(rgb)
        ps_res  = pose.process(rgb)
        seg_res = seg.process(rgb)

        if fm_res.multi_face_landmarks:
            for lm in fm_res.multi_face_landmarks:
                try:
                    mp_draw.draw_landmarks(frame, lm, mp_fm.FACEMESH_TESSELATION,
                        None, mp_sty.get_default_face_mesh_tesselation_style())
                    mp_draw.draw_landmarks(frame, lm, mp_fm.FACEMESH_IRISES,
                        None, mp_sty.get_default_face_mesh_iris_connections_style())
                except: pass

        if hd_res.multi_hand_landmarks:
            for hl in hd_res.multi_hand_landmarks:
                try:
                    mp_draw.draw_landmarks(frame, hl, mp_hd.HAND_CONNECTIONS,
                        mp_sty.get_default_hand_landmarks_style(),
                        mp_sty.get_default_hand_connections_style())
                except: pass

        if ps_res.pose_landmarks:
            try:
                mp_draw.draw_landmarks(frame, ps_res.pose_landmarks,
                    mp_ps.POSE_CONNECTIONS,
                    mp_sty.get_default_pose_landmarks_style())
            except: pass

        if seg_res.segmentation_mask is not None:
            try:
                mask = (seg_res.segmentation_mask < 0.4).astype(np.uint8)
                frame[mask == 1] = (frame[mask == 1] * 0.15).astype(np.uint8)
            except: pass

        disp_vis, sobel, edges, hulls = _cv(frame)

        def panel(src, r, c):
            try:
                s = cv2.resize(src, (pw, ph))
                if len(s.shape) == 2:
                    s = cv2.cvtColor(s, cv2.COLOR_GRAY2BGR)
                y1 = fh - ph*(r+1); x1 = fw - pw*(c+1)
                if y1 >= 0 and x1 >= 0:
                    frame[y1:y1+ph, x1:x1+pw] = s
            except: pass

        panel(disp_vis, 0, 0)
        panel(sobel,    0, 1)
        panel(edges,    0, 2)
        panel(hulls,    0, 3)

        _hud(frame, fps, fw, fh)

        cv2.imshow("Camera", frame)
        if cv2.waitKey(1) & 0xFF in (ord('q'), ord('Q'), 27):
            break

    cap.release()
    cv2.destroyAllWindows()
    face_mesh.close(); hands.close(); pose.close(); seg.close()

if __name__ == "__main__":
    main()
"""
vehicle_sim.py
--------------
Real-time closed-loop highway vehicle dynamics, NPC traffic, Forward AEB collision
avoidance, Lane-Keeping Assist (LKA), and Autonomous Roadside Safe-Parking System.

Coordinate convention:
- Lanes (X lateral meters):
    Lane 0 (Fast / Left):      -3.6 m
    Lane 1 (Center):            0.0 m
    Lane 2 (Slow / Right):     +3.6 m
    Lane 3 (Emergency Shoulder): +7.4 m
- Traffic longitudinal positions (rel_z in meters relative to ego car, + ahead, - behind).
"""

from dataclasses import dataclass, field, asdict
from enum import Enum
import math
from typing import Optional

from fusion import DriverRiskState


LANE_CENTERS = [-3.6, 0.0, 3.6, 7.4]
ROAD_LEFT_EDGE = -5.1
ROAD_RIGHT_EDGE = 8.4


class ControlMode(str, Enum):
    PARKED_STANDBY = "PARKED_STANDBY"
    MANUAL = "MANUAL"
    ASSISTED_LKA = "ASSISTED_LKA"
    SLEEP_ASSIST = "SLEEP_ASSIST"
    AUTONOMOUS_BRAKE = "AUTONOMOUS_BRAKE"
    SAFE_PARK_SCAN = "SAFE_PARK_SCAN"
    SAFE_PARK_MERGE = "SAFE_PARK_MERGE"
    PARKED_SAFE = "PARKED_SAFE"
    DEGRADED_ASSIST = "DEGRADED_ASSIST"


@dataclass
class NpcVehicle:
    id: str
    lane: int
    x: float
    rel_z: float          # meters relative to ego (+ ahead, - behind)
    speed_kmh: float
    vehicle_type: str     # "sedan", "suv", "truck"
    color: str
    braking: bool = False


@dataclass
class VehicleState:
    control_mode: str = ControlMode.MANUAL.value
    speed_kmh: float = 0.0
    target_speed_kmh: float = 82.0
    x_m: float = 0.0
    heading_deg: float = 0.0
    steering_wheel_deg: float = 0.0
    current_lane: int = 1
    target_lane: int = 1
    distance_m: float = 0.0
    hazard_lights: bool = False
    brake_lights: bool = False
    left_blinker: bool = False
    right_blinker: bool = False
    lka_active: bool = False
    aeb_active: bool = False
    safe_park_active: bool = False
    safe_park_status: str = ""
    parked_safely: bool = False
    front_clearance_m: float = 120.0
    right_front_clearance_m: float = 120.0
    right_rear_clearance_m: float = 120.0
    right_lane_clear: bool = True
    npc_vehicles: list[dict] = field(default_factory=list)


class HighwayVehicleSimulator:
    def __init__(
        self,
        cruise_speed_kmh: float = 82.0,
        warning_speed_cap_kmh: float = 50.0,
        degraded_speed_cap_kmh: float = 42.0,
    ):
        self.cruise_speed_kmh = cruise_speed_kmh
        self.warning_speed_cap_kmh = warning_speed_cap_kmh
        self.degraded_speed_cap_kmh = degraded_speed_cap_kmh
        self.reset()

    def reset(self) -> None:
        self.ego_x = 0.0
        self.ego_speed_kmh = 72.0
        self.ego_heading_deg = 0.0
        self.ego_distance_m = 0.0
        self.steering_wheel_deg = 0.0
        self.control_mode = ControlMode.MANUAL
        self.parked_safely = False
        self._safe_park_latched = False
        self.npcs = self._initial_traffic()

    @staticmethod
    def _initial_traffic() -> list[NpcVehicle]:
        return [
            NpcVehicle("npc-1", 0, LANE_CENTERS[0], 55.0, 92.0, "suv", "#38BDF8"),
            NpcVehicle("npc-2", 0, LANE_CENTERS[0], -28.0, 90.0, "sedan", "#818CF8"),
            NpcVehicle("npc-3", 1, LANE_CENTERS[1], 72.0, 80.0, "sedan", "#94A3B8"),
            NpcVehicle("npc-4", 2, LANE_CENTERS[2], 42.0, 68.0, "truck", "#F59E0B"),
            NpcVehicle("npc-5", 2, LANE_CENTERS[2], -26.0, 74.0, "sedan", "#22D3EE"),
            NpcVehicle("npc-6", 1, LANE_CENTERS[1], -38.0, 82.0, "suv", "#A78BFA"),
        ]

    def spawn_scenario(self, scenario: str) -> str:
        if scenario == "right_lane_blocker":
            self.npcs = [n for n in self.npcs if n.id != "npc-blocker"]
            # Spawn beside ego in Lane 2; matches speed until Safe-Park begins, then pulls ahead past +18m
            self.npcs.append(
                NpcVehicle("npc-blocker", 2, LANE_CENTERS[2], -5.0, max(36.0, self.ego_speed_kmh), "truck", "#F97316")
            )
            return "Spawned right-lane blocker truck in Lane 3"
        if scenario == "slow_ahead":
            self.npcs = [n for n in self.npcs if n.id != "npc-slow"]
            lane = self._nearest_driving_lane(self.ego_x)
            self.npcs.append(
                NpcVehicle("npc-slow", lane, LANE_CENTERS[lane], 38.0, 26.0, "truck", "#EF4444", braking=True)
            )
            return "Spawned slow truck 38m ahead for Forward AEB test"
        if scenario == "clear_traffic":
            self.npcs = self._initial_traffic()
            return "Traffic reset to normal density"
        return "Unknown scenario"

    @staticmethod
    def _nearest_driving_lane(x: float) -> int:
        dists = [abs(x - LANE_CENTERS[i]) for i in range(3)]
        return int(dists.index(min(dists)))

    @staticmethod
    def _nearest_lane_including_shoulder(x: float) -> int:
        dists = [abs(x - c) for c in LANE_CENTERS]
        return int(dists.index(min(dists)))

    def _lane_clearances(self, lane_idx: int) -> tuple[float, float, bool]:
        lane_x = LANE_CENTERS[lane_idx]
        front_min = 120.0
        rear_min = 120.0
        for npc in self.npcs:
            if abs(npc.x - lane_x) < 1.9:
                if npc.rel_z >= 0.0:
                    front_min = min(front_min, npc.rel_z)
                else:
                    rear_min = min(rear_min, abs(npc.rel_z))
        # Safe gap thresholds (meters)
        clear = (front_min > 18.0) and (rear_min > 14.0)
        return round(front_min, 1), round(rear_min, 1), clear

    def _front_ego_clearance(self) -> float:
        front_min = 120.0
        for npc in self.npcs:
            if abs(npc.x - self.ego_x) < 1.9 and npc.rel_z > 0.0:
                front_min = min(front_min, npc.rel_z)
        return round(front_min, 1)

    def _step_traffic(self, dt: float) -> None:
        ego_mps = self.ego_speed_kmh / 3.6
        for npc in self.npcs:
            # Blocker truck stays alongside ego during normal cruise, then drives through at 38 km/h
            # once Safe-Park starts so the radar visibly yields for ~3s before the gap opens.
            if npc.id == "npc-blocker":
                if not self._safe_park_latched:
                    npc.speed_kmh = max(38.0, self.ego_speed_kmh)
                else:
                    npc.speed_kmh = 38.0

            npc_mps = npc.speed_kmh / 3.6
            npc.rel_z += (npc_mps - ego_mps) * dt

            # Keep NPCs spacing naturally from ahead NPC in same lane
            npc.braking = False
            for other in self.npcs:
                if other.id == npc.id or abs(other.x - npc.x) > 1.8:
                    continue
                gap = other.rel_z - npc.rel_z
                if 0.0 < gap < 22.0 and npc.speed_kmh > other.speed_kmh:
                    npc.speed_kmh = max(35.0, npc.speed_kmh - 18.0 * dt)
                    npc.braking = True

            # Recycle far-behind or far-ahead NPCs smoothly
            if npc.rel_z < -55.0:
                npc.rel_z = 145.0
                if npc.id == "npc-blocker":
                    npc.speed_kmh = 72.0
            elif npc.rel_z > 160.0:
                npc.rel_z = -48.0

    def step(
        self,
        dt: float,
        risk_state: DriverRiskState,
        physical_steer: float,
        persistent_critical_s: float,
        intervention_latched: bool,
        allow_manual_release: bool,
        sleep_assist: bool = False,
    ) -> VehicleState:
        dt = max(0.01, min(0.1, dt))
        steer_in = max(-1.0, min(1.0, float(physical_steer)))

        current_lane = self._nearest_lane_including_shoulder(self.ego_x)
        front_clear = self._front_ego_clearance()

        if allow_manual_release:
            self._safe_park_latched = False
            self.parked_safely = False

        # Trigger safe parking if full sleep / persistent critical fatigue
        if risk_state == DriverRiskState.CRITICAL and persistent_critical_s >= 2.0:
            self._safe_park_latched = True

        # Determine high-level control mode
        lka_active = False
        aeb_active = False
        hazard_lights = False
        left_blinker = False
        right_blinker = False
        brake_lights = False
        safe_park_status = ""
        target_lane = current_lane
        target_speed = self.cruise_speed_kmh
        effective_steer = steer_in

        if risk_state == DriverRiskState.NO_DRIVER and not self._safe_park_latched:
            self.control_mode = ControlMode.PARKED_STANDBY
            target_speed = 0.0
            effective_steer = 0.0
            brake_lights = True

        elif self.parked_safely and not allow_manual_release:
            self.control_mode = ControlMode.PARKED_SAFE
            target_speed = 0.0
            hazard_lights = True
            brake_lights = True
            effective_steer = max(-0.2, min(0.2, (LANE_CENTERS[3] - self.ego_x) * 0.5))
            target_lane = 3
            safe_park_status = "Vehicle safely parked on roadside shoulder (0 km/h)"

        elif self._safe_park_latched:
            # ── Autonomous Safe Roadside Parking System ──
            hazard_lights = True
            right_blinker = current_lane < 3
            next_lane = min(3, current_lane + 1)
            target_lane = next_lane

            rf_dist, rr_dist, right_clear = self._lane_clearances(next_lane)
            if self.ego_x >= LANE_CENTERS[3] - 0.35:
                # Reached center of shoulder -> align parallel and brake smoothly to 0 km/h
                self.control_mode = ControlMode.SAFE_PARK_MERGE
                target_speed = 0.0
                brake_lights = True
                lat_err = LANE_CENTERS[3] - self.ego_x
                effective_steer = max(-0.5, min(0.5, lat_err * 0.45))
                safe_park_status = "Aligned on shoulder — braking to safe stop"
                if self.ego_speed_kmh <= 0.6 and abs(lat_err) <= 0.35:
                    self.ego_speed_kmh = 0.0
                    self.parked_safely = True
                    self.control_mode = ControlMode.PARKED_SAFE
                    safe_park_status = "Vehicle safely parked on roadside shoulder (0 km/h)"
            elif current_lane < 3 and not right_clear and abs(self.ego_x - LANE_CENTERS[current_lane]) < 1.1:
                # Adjacent lane blocked -> hold current lane and modulate speed to find gap
                self.control_mode = ControlMode.SAFE_PARK_SCAN
                target_speed = 24.0
                brake_lights = self.ego_speed_kmh > 26.0
                lat_err = LANE_CENTERS[current_lane] - self.ego_x
                effective_steer = max(-0.6, min(0.6, lat_err * 0.4))
                safe_park_status = f"Scanning Lane {next_lane + 1} traffic (front {rf_dist:.0f}m / rear {rr_dist:.0f}m) — yielding"
            else:
                # Safe gap confirmed -> merge smoothly one lane right toward shoulder
                self.control_mode = ControlMode.SAFE_PARK_MERGE
                target_speed = 28.0 if next_lane < 3 else 18.0
                brake_lights = self.ego_speed_kmh > target_speed + 2.0
                lat_err = LANE_CENTERS[next_lane] - self.ego_x
                effective_steer = max(-0.65, min(0.65, lat_err * 0.42))
                dest_label = "Emergency Shoulder" if next_lane == 3 else f"Right Lane {next_lane + 1}"
                safe_park_status = f"Gap clear — merging to {dest_label}"

        elif sleep_assist:
            self.control_mode = ControlMode.SLEEP_ASSIST
            target_speed = self.warning_speed_cap_kmh
            target_lane = min(2, current_lane)
            lat_err = LANE_CENTERS[target_lane] - self.ego_x
            effective_steer = max(-0.6, min(0.6, lat_err * 0.45))
            lka_active = True

        elif risk_state == DriverRiskState.CRITICAL:
            self.control_mode = ControlMode.AUTONOMOUS_BRAKE
            target_speed = 28.0
            brake_lights = True
            keep_lane = min(2, current_lane)
            target_lane = keep_lane
            lat_err = LANE_CENTERS[keep_lane] - self.ego_x
            effective_steer = max(-0.6, min(0.6, lat_err * 0.45))
            safe_park_status = "Autonomous emergency braking — preparing safe pullover"

        elif risk_state == DriverRiskState.WARNING or (intervention_latched and not allow_manual_release and risk_state != DriverRiskState.DEGRADED):
            self.control_mode = ControlMode.ASSISTED_LKA
            target_speed = self.warning_speed_cap_kmh
            keep_lane = min(2, current_lane)
            target_lane = keep_lane
            lat_err = LANE_CENTERS[keep_lane] - self.ego_x
            # Lane-keeping assist engages if drifting > 0.45 m from lane center
            if abs(lat_err) > 0.45:
                lka_active = True
                assist_steer = max(-0.7, min(0.7, lat_err * 0.35))
                effective_steer = 0.25 * steer_in + 0.75 * assist_steer
            else:
                effective_steer = steer_in * 0.85

        elif risk_state == DriverRiskState.DEGRADED:
            self.control_mode = ControlMode.DEGRADED_ASSIST
            target_speed = self.degraded_speed_cap_kmh
            keep_lane = min(2, current_lane)
            target_lane = keep_lane
            lat_err = LANE_CENTERS[keep_lane] - self.ego_x
            if abs(lat_err) > 0.50:
                lka_active = True
                effective_steer = 0.35 * steer_in + 0.65 * max(-0.6, min(0.6, lat_err * 0.35))

        else:
            # SAFE or CAUTION -> Full manual physical MPU6050 control
            self.control_mode = ControlMode.MANUAL
            target_speed = self.cruise_speed_kmh
            effective_steer = steer_in
            # Keep shoulder off-limits in normal manual driving unless already merging out
            if self.ego_x > LANE_CENTERS[2] + 1.2 and effective_steer > 0:
                effective_steer = -0.15

        # ── Continuous Forward Collision Avoidance (AEB) ──
        if front_clear < 30.0 and self.ego_speed_kmh > 4.0:
            aeb_active = True
            brake_lights = True
            target_speed = min(target_speed, max(0.0, (front_clear - 11.0) * 2.8))

        # ── Speed Dynamics ──
        if self.ego_speed_kmh < target_speed:
            accel_rate = 14.0  # km/h per sec
            self.ego_speed_kmh = min(target_speed, self.ego_speed_kmh + accel_rate * dt)
        elif self.ego_speed_kmh > target_speed:
            if aeb_active and front_clear < 22.0:
                decel_rate = 46.0
            elif self.control_mode in (ControlMode.AUTONOMOUS_BRAKE, ControlMode.SAFE_PARK_MERGE):
                decel_rate = 32.0
            else:
                decel_rate = 18.0
            self.ego_speed_kmh = max(target_speed, self.ego_speed_kmh - decel_rate * dt)
            if decel_rate >= 18.0:
                brake_lights = True

        # ── Lateral & Heading Kinematics ──
        speed_factor = min(1.0, max(0.0, self.ego_speed_kmh / 35.0))
        lateral_rate_mps = 3.2
        self.ego_x += effective_steer * lateral_rate_mps * speed_factor * dt

        max_x = ROAD_RIGHT_EDGE if (self._safe_park_latched or self.parked_safely) else (LANE_CENTERS[2] + 1.45)
        self.ego_x = max(ROAD_LEFT_EDGE, min(max_x, self.ego_x))

        target_heading = effective_steer * 14.0 * speed_factor
        self.ego_heading_deg += (target_heading - self.ego_heading_deg) * min(1.0, 8.0 * dt)
        self.steering_wheel_deg = round(effective_steer * 140.0, 1)
        self.ego_distance_m += (self.ego_speed_kmh / 3.6) * dt

        # Step NPC traffic
        self._step_traffic(dt)

        # Report radar clearances to adjacent right lane
        adj_lane = min(3, current_lane + 1)
        rf_clear, rr_clear, right_clear = self._lane_clearances(adj_lane)

        return VehicleState(
            control_mode=self.control_mode.value,
            speed_kmh=round(self.ego_speed_kmh, 1),
            target_speed_kmh=round(target_speed, 1),
            x_m=round(self.ego_x, 3),
            heading_deg=round(self.ego_heading_deg, 2),
            steering_wheel_deg=self.steering_wheel_deg,
            current_lane=self._nearest_lane_including_shoulder(self.ego_x),
            target_lane=target_lane,
            distance_m=round(self.ego_distance_m, 1),
            hazard_lights=hazard_lights,
            brake_lights=brake_lights,
            left_blinker=left_blinker,
            right_blinker=right_blinker,
            lka_active=lka_active,
            aeb_active=aeb_active,
            safe_park_active=self._safe_park_latched and not self.parked_safely,
            safe_park_status=safe_park_status,
            parked_safely=self.parked_safely,
            front_clearance_m=front_clear,
            right_front_clearance_m=rf_clear,
            right_rear_clearance_m=rr_clear,
            right_lane_clear=right_clear,
            npc_vehicles=[asdict(n) for n in self.npcs],
        )

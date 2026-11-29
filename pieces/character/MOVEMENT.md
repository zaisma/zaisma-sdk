# The character's movement, written down

How `@zaisma/character` moves a character, so another engine moves one the same way. Every number is a setting (its `piece.json` names and defaults); `define.js` is this, in code. Units: metres, seconds, radians, +Y up; a character faces +Z at a yaw of 0, and forward at yaw `a` is `(sin a, 0, cos a)`.

## The shape

An upright capsule: radius `character_radius_m` (0.3), height `character_height_m` (1.5), its feet at the character's position. A level is triangles (boxes turned into twelve, meshes as they are).

## One fixed step

A step of `t` seconds (1/30 by default), from the state and the input alone, in this order:

1. **Timers:** the stun and each slot's cooldown count down a tick.
2. **Casting:** a cast counts a tick, and ends after `windup + active + recovery`. With none running and no stun, the first pressed slot whose ability is off cooldown (and on the ground, unless it may be cast in the air) starts: its cooldown is set, and with `isFacingView` the character turns at once to where the player looks.
3. **Where the player wants to go:** forward `f = (sin v, cos v)` and right `r = (-cos v, sin v)` from the view's yaw `v`; `wish = f × moveY + r × moveX`, kept to length 1. Top speed is `walk_speed_m_per_sec × walkSpeedPct / 100`, times `sprint_speed_pct / 100` when sprinting, times the ability's `movementSpeedPct / 100` while casting, and 0 while stunned or at 0 health.
4. **Speeding up and slowing down:** the ground velocity moves toward `wish × top speed` by at most `rate × t`, where `rate` is `max(walk, 0.5) / speed_up_duration_sec` when that's faster than now, else `/ slow_down_duration_sec`; in the air times `air_control_pct / 100`. Stunned, `rate` is `max(speed now, walk) / knockback_slow_down_duration_sec` toward a stop (a tenth of it in the air). Through an ability's hit window with a lunge, the ground velocity is the facing times `lungeSpeedMPerSec`.
5. **Facing:** toward the view's yaw with `isFacingView`, else toward where it goes when it's moving (not stunned, not casting), at most `turn_speed_deg_per_sec × t`, the short way round.
6. **Jumping:** a press keeps the jump wanted for `jump_buffer_duration_sec`. A first jump is allowed on the ground, or within `ledge_grace_duration_sec` of leaving it; more jumps in the air up to `maximum_jump_count`, on a press. Gravity `g = 2 × max(jump_height_m, 0.5) / jump_rise_duration_sec²`; a jump's speed up is `sqrt(2 × g × jump_height_m × jumpHeightPct / 100)`.
7. **Falling:** the speed up drops by `g × t`, never below `-maximum_fall_speed_m_per_sec`. The step moves up and down by the average of the speed before and after, so a jump reaches its height exactly.
8. **Moving through the level:** the travel is cut into hops of at most `0.45 × radius`; after each hop the capsule is pushed out of the level, deepest overlap first, up to six times: for each nearby triangle, the nearest pair of points between it and the capsule's upright middle line (three rounds of nearest point on the triangle, then clamped to the line); an overlap is `radius - distance`. Ground (a push whose up part is at least `cos(maximum_slope_deg)`) lifts it straight up by `overlap / up part`; anything else pushes it along the push. Pushes pointing down past -0.3 are a ceiling, the rest walls.
9. **Steps:** on the ground, against a wall and not jumping, it tries again from where it started: up by `step_height_m`, along by the travel, down by `step_height_m + 0.02`; that's kept when it lands on ground further along.
10. **Staying on the ground:** on the ground before, off it now, not jumping and not rising, it looks down `step_height_m + 0.05` and keeps to ground it finds there.
11. **Walls and ceilings** take away the velocity going into them; ground stops a fall.
12. **Out of the level:** below the level's `fallOutHeightM`, it's put back at its start, still.

A character's start is `startPositionsM[n % count]`, `n` being its id's characters folded as `n = (n × 31 + code) mod 1000003`.

## Hits

An ability's hit is a sphere (`radiusM`) or a box (`sizeM`, turned with the attacker), its middle `forwardM` ahead of the attacker's feet along its facing and `upM` above them. It touches a target whose capsule's middle line comes within the sphere's radius plus the capsule's (for a box, checked at five heights along the line). A target is hit once a cast, by at most `maximumTargetCount`: health down by `damage_point_count` (never below 0), velocity set to `knockbackMPerSec` away from the attacker along the ground and `knockUpMPerSec` up, stunned for `stunDurationSec`.

## The camera

Its pivot is `camera_height_m` above the feet, and `camera_shoulder_offset_m` to the view's right while the shoulder is locked (eased in at a rate of 12 a second). It looks along `(sin yaw × cos pitch, sin pitch, cos yaw × cos pitch)` from `distance` behind the pivot, pitch kept within the minimum and maximum. The distance eases to the zoom at a rate of 14 a second, and a ray from the pivot backward stops it 0.25 m short of anything in the way. At the nearest zoom, with first person on, it's at the pivot with no shoulder: the character's eyes.

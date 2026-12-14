// The look, part four: the scoring machine. The CRT monitors over the lanes draw every bowler's sheet in green
// phosphor and play a little cartoon for a strike, a spare or a gutter, as 1980s scoring systems did; the strip at the
// top of the screen is the same machine's amber readout for whoever's up. Both are drawn from one sheet:
// { laneNumber, frameNumber, rows: [{ title, color, frames: [{ marks, total }], total, isNow }] }.
import { drawDots, printable, textWidthPx } from "./pixel-font.js";

const GREEN = "#5dff8a";
const GREEN_DIM = "#1f7a3e";
const AMBER = "#ffb44a";
const AMBER_DIM = "#7a4a16";
/** How long a call's cartoon plays on the monitors, seconds. */
export const CARTOON_DURATION_SEC = 2.8;

/** A frame's marks as the boxes show them: a strike in the second box outside the tenth. */
function boxMarks(frame, frameIndex) {
  if (frameIndex < 9 && frame.marks[0] === "X") return ["", "X"];
  const count = frameIndex === 9 ? 3 : 2;
  return Array.from({ length: count }, (_, boxIndex) => frame.marks[boxIndex] ?? "");
}

/** Scanlines and a soft dark edge over a screen, so it reads as glass. */
function glassOver(context, widthPx, heightPx) {
  context.fillStyle = "rgba(0, 0, 0, 0.28)";
  for (let yPx = 0; yPx < heightPx; yPx += 3) context.fillRect(0, yPx, widthPx, 1);
  const edge = context.createRadialGradient(widthPx / 2, heightPx / 2, heightPx * 0.35, widthPx / 2, heightPx / 2, widthPx * 0.62);
  edge.addColorStop(0, "rgba(0,0,0,0)");
  edge.addColorStop(1, "rgba(0,0,0,0.55)");
  context.fillStyle = edge;
  context.fillRect(0, 0, widthPx, heightPx);
}

/** A pin in blocks, its foot at (xPx, yPx), sizePx tall, tipped over by tipRad. */
function blockPin(context, xPx, yPx, sizePx, tipRad = 0, color = "#ffffff") {
  context.save();
  context.translate(xPx, yPx);
  context.rotate(tipRad);
  const unit = sizePx / 10;
  context.fillStyle = color;
  context.fillRect(-unit * 1.5, -unit * 10, unit * 3, unit * 2);
  context.fillRect(-unit, -unit * 8, unit * 2, unit * 2);
  context.fillRect(-unit * 2, -unit * 6, unit * 4, unit * 6);
  context.fillStyle = "#ff3b3b";
  context.fillRect(-unit, -unit * 7.5, unit * 2, unit * 0.8);
  context.restore();
}

/** The cartoon for a call, elapsedSec into it: the ball rolls in, the pins go, the word flashes. */
function drawCartoon(context, call, elapsedSec, widthPx, heightPx) {
  context.fillStyle = "#040a1e";
  context.fillRect(0, 0, widthPx, heightPx);
  const floorPx = heightPx * 0.72;
  context.fillStyle = "#3a2410";
  context.fillRect(0, floorPx, widthPx, heightPx - floorPx);
  context.fillStyle = "#6a4420";
  for (let xPx = 0; xPx < widthPx; xPx += 24) context.fillRect(xPx, floorPx, 2, heightPx - floorPx);
  const pinsXPx = widthPx * 0.66;
  const isGutter = call === "gutter";
  const knockShare = Math.max(0, Math.min(1, (elapsedSec - 0.55) / 0.5));
  // The pins: in their triangle seen side on, flying apart once the ball arrives.
  const pinCount = call === "spare" ? 3 : 10;
  for (let pinIndex = 0; pinIndex < pinCount; pinIndex += 1) {
    const rowPx = (pinIndex % 4) * 22;
    const baseXPx = pinsXPx + rowPx + (pinIndex >> 2) * 9;
    const flyAngle = (pinIndex / pinCount) * Math.PI - Math.PI / 2;
    const isFlying = !isGutter && knockShare > 0;
    const xPx = baseXPx + (isFlying ? Math.cos(flyAngle) * 220 * knockShare : 0);
    const yPx = floorPx - (isFlying ? Math.sin(flyAngle + Math.PI / 2) * 160 * knockShare - 140 * knockShare * knockShare : 0);
    blockPin(context, xPx, Math.min(floorPx, yPx), 46, isFlying ? knockShare * (pinIndex % 2 ? 6 : -6) : 0);
  }
  // The ball, rolling in from the left; for a gutter it drops off the bottom edge before the pins.
  const rollShare = Math.min(1, elapsedSec / 0.6);
  const ballXPx = -30 + rollShare * (pinsXPx - 10);
  const ballYPx = isGutter ? floorPx - 16 + Math.max(0, elapsedSec - 0.4) * 260 : floorPx - 16;
  if (elapsedSec < 1.4) {
    context.fillStyle = "#7a3cff";
    context.fillRect(ballXPx - 16, ballYPx - 16, 32, 32);
    context.fillStyle = "#3a1a8a";
    context.fillRect(ballXPx + 4, ballYPx - 8, 6, 6);
  }
  // A burst of lines from the pins.
  if (!isGutter && knockShare > 0 && knockShare < 1) {
    context.strokeStyle = "#ffd23a";
    context.lineWidth = 6;
    for (let lineIndex = 0; lineIndex < 10; lineIndex += 1) {
      const angle = (lineIndex / 10) * Math.PI * 2;
      context.beginPath();
      context.moveTo(pinsXPx + 30 + Math.cos(angle) * 50 * knockShare, floorPx - 40 + Math.sin(angle) * 50 * knockShare);
      context.lineTo(pinsXPx + 30 + Math.cos(angle) * 130 * knockShare, floorPx - 40 + Math.sin(angle) * 130 * knockShare);
      context.stroke();
    }
  }
  // The word, flashing through the house colours.
  if (elapsedSec > 0.75) {
    const word = { strike: "Strike!", spare: "Spare!", gutter: "Gutter", double: "Double!", turkey: "Turkey!" }[call] ?? "";
    const flashColors = ["#ffd23a", "#ff4fa8", "#3be3ff", "#ffffff"];
    const color = flashColors[Math.floor(elapsedSec / 0.14) % flashColors.length];
    const dotPx = Math.min(12, Math.floor((widthPx * 0.9) / (word.length * 6)));
    drawDots(context, word, widthPx / 2 + 4, heightPx * 0.16 + 4, dotPx, "#000000", "center");
    drawDots(context, word, widthPx / 2, heightPx * 0.16, dotPx, color, "center");
  }
}

/** The monitor over the lanes: every bowler's sheet, or the cartoon while a call plays. */
export function drawMonitor(context, sheet, call = null, callElapsedSec = 0) {
  const widthPx = context.canvas.width;
  const heightPx = context.canvas.height;
  if (call && callElapsedSec < CARTOON_DURATION_SEC) {
    drawCartoon(context, call, callElapsedSec, widthPx, heightPx);
    glassOver(context, widthPx, heightPx);
    return;
  }
  context.fillStyle = "#021a0d";
  context.fillRect(0, 0, widthPx, heightPx);
  drawDots(context, `Lane ${sheet.laneNumber}`, 16, 14, 3, AMBER);
  drawDots(context, sheet.frameNumber ? `Frame ${sheet.frameNumber}` : "Strike Night", widthPx - 16, 14, 3, AMBER, "right");
  const rows = sheet.rows.length ? sheet.rows : [{ title: "", color: GREEN, frames: Array.from({ length: 10 }, () => ({ marks: [], total: null })), total: 0, isNow: false }];
  const topPx = 50;
  const rowHeightPx = Math.min(80, (heightPx - topPx - 10) / rows.length);
  const nameWidthPx = 80;
  const totalWidthPx = 52;
  const frameWidthPx = (widthPx - 20 - nameWidthPx - totalWidthPx) / 10;
  rows.forEach((row, rowIndex) => {
    const yPx = topPx + rowIndex * rowHeightPx;
    if (row.isNow) {
      context.fillStyle = "#0a3d1e";
      context.fillRect(6, yPx, widthPx - 12, rowHeightPx - 6);
    }
    context.fillStyle = row.color;
    context.fillRect(12, yPx + 8, 8, 8);
    drawDots(context, printable(row.title).slice(0, 4), 26, yPx + 6, 3, row.isNow ? GREEN : GREEN_DIM);
    row.frames.forEach((frame, frameIndex) => {
      const leftPx = 10 + nameWidthPx + frameIndex * frameWidthPx;
      context.strokeStyle = GREEN_DIM;
      context.lineWidth = 1;
      context.strokeRect(leftPx + 0.5, yPx + 0.5, frameWidthPx - 3, rowHeightPx - 9);
      const marks = boxMarks(frame, frameIndex);
      marks.forEach((mark, boxIndex) => {
        const boxXPx = leftPx + frameWidthPx - 3 - (marks.length - boxIndex) * 12;
        drawDots(context, mark, boxXPx + 1, yPx + 4, 2, GREEN);
      });
      if (frame.total !== null && frame.total !== undefined && rowHeightPx > 34) drawDots(context, String(frame.total), leftPx + frameWidthPx / 2 - 1, yPx + rowHeightPx - 26, 2, GREEN, "center");
    });
    drawDots(context, String(row.total), widthPx - 14, yPx + Math.max(6, rowHeightPx / 2 - 14), 3, row.isNow ? GREEN : GREEN_DIM, "right");
  });
  glassOver(context, widthPx, heightPx);
}

/**
 * The amber strip at the top of the screen, for the bowler up: their lane, name, ten frames and total, each in its
 * own lit box. Drawn into a canvas widthPx by heightPx (the page's pixels times its scale).
 */
export function drawStrip(context, sheet) {
  const widthPx = context.canvas.width;
  const heightPx = context.canvas.height;
  context.clearRect(0, 0, widthPx, heightPx);
  const row = sheet.rows.find((each) => each.isNow) ?? sheet.rows[0];
  if (!row) return;
  const dotPx = Math.max(2, Math.floor(heightPx / 22));
  const box = (leftPx, boxWidthPx) => {
    context.fillStyle = "rgba(14, 8, 4, 0.92)";
    context.fillRect(leftPx, 0, boxWidthPx, heightPx);
    context.strokeStyle = AMBER;
    context.lineWidth = Math.max(2, dotPx * 0.8);
    context.strokeRect(leftPx + context.lineWidth / 2, context.lineWidth / 2, boxWidthPx - context.lineWidth, heightPx - context.lineWidth);
  };
  const gapPx = dotPx * 2;
  const name = printable(row.title).slice(0, 8);
  const laneWidthPx = textWidthPx(`Lane ${sheet.laneNumber}`, dotPx) + dotPx * 8;
  const nameWidthPx = Math.max(textWidthPx("Player", dotPx), textWidthPx(name, dotPx)) + dotPx * 8;
  const totalWidthPx = textWidthPx("300", dotPx * 1.4) + dotPx * 8;
  const isNarrow = widthPx < laneWidthPx + nameWidthPx + totalWidthPx + dotPx * 120;
  let leftPx = 0;
  const middlePx = heightPx / 2 - dotPx * 3.5;
  if (!isNarrow) {
    box(leftPx, laneWidthPx);
    drawDots(context, `Lane ${sheet.laneNumber}`, leftPx + laneWidthPx / 2, middlePx, dotPx, AMBER, "center");
    leftPx += laneWidthPx + gapPx;
  }
  box(leftPx, nameWidthPx);
  context.fillStyle = row.color;
  drawDots(context, name, leftPx + nameWidthPx / 2, middlePx, dotPx, row.color, "center");
  leftPx += nameWidthPx + gapPx;
  const framesWidthPx = widthPx - leftPx - totalWidthPx - gapPx;
  box(leftPx, framesWidthPx);
  const frameWidthPx = framesWidthPx / 10;
  const markDotPx = Math.max(1, Math.floor(dotPx * 0.75));
  row.frames.forEach((frame, frameIndex) => {
    const frameLeftPx = leftPx + frameIndex * frameWidthPx;
    if (frameIndex > 0) {
      context.fillStyle = AMBER_DIM;
      context.fillRect(frameLeftPx, dotPx * 2, Math.max(1, dotPx * 0.5), heightPx - dotPx * 4);
    }
    const marks = boxMarks(frame, frameIndex).join(" ").trim();
    const isUp = row.isNow && sheet.upFrameIndex === frameIndex;
    if (isUp) {
      context.fillStyle = "rgba(255, 180, 74, 0.16)";
      context.fillRect(frameLeftPx + dotPx, dotPx * 1.5, frameWidthPx - dotPx * 2, heightPx - dotPx * 3);
    }
    drawDots(context, marks, frameLeftPx + frameWidthPx / 2, dotPx * 3, markDotPx, AMBER, "center");
    if (frame.total !== null && frame.total !== undefined) drawDots(context, String(frame.total), frameLeftPx + frameWidthPx / 2, heightPx - dotPx * 3 - markDotPx * 7, markDotPx, AMBER, "center");
  });
  leftPx += framesWidthPx + gapPx;
  box(leftPx, totalWidthPx);
  drawDots(context, String(row.total), leftPx + totalWidthPx / 2, heightPx / 2 - dotPx * 1.4 * 3.5, dotPx * 1.4, AMBER, "center");
}

/** The lane as the monitor draws it: its length and half width, metres, the deck behind the head pin, and where the arrows sit. */
const MAP_LANE_LENGTH_M = 18.29;
const MAP_LANE_HALF_WIDTH_M = 0.527;
const MAP_DECK_LENGTH_M = 0.95;
const MAP_ARROWS_M = 4.6;
/** How much of the screen's height the deck gets, so the pins read as a rack and not a smudge. */
const MAP_DECK_SHARE = 0.2;

/** The lane monitor's still parts (the lane, its boards and arrows, and the glass), drawn once for each size. */
let laneMapStill = null;

/** The lane monitor's measures for a canvas widthPx by heightPx: where the lane is, and how a place on it is drawn. */
function laneMapMeasures(widthPx, heightPx) {
  const scalePx = Math.max(1, Math.round(widthPx / 80));
  const padPx = 6 * scalePx;
  const laneWidthPx = widthPx - padPx * 2;
  const deckTopPx = padPx + 4 * scalePx;
  const headPinPx = deckTopPx + (heightPx - padPx * 2) * MAP_DECK_SHARE;
  const foulLinePx = heightPx - padPx;
  const xOf = (xM) => widthPx / 2 + (xM / MAP_LANE_HALF_WIDTH_M) * (laneWidthPx / 2);
  const yOf = (zM) => {
    const travelledM = -zM;
    if (travelledM <= MAP_LANE_LENGTH_M) return foulLinePx - (travelledM / MAP_LANE_LENGTH_M) * (foulLinePx - headPinPx);
    return headPinPx - ((travelledM - MAP_LANE_LENGTH_M) / MAP_DECK_LENGTH_M) * (headPinPx - deckTopPx);
  };
  return { scalePx, padPx, laneWidthPx, deckTopPx, headPinPx, foulLinePx, xOf, yOf };
}

/** The still parts for this size: the screen with the lane on it, and the glass laid over everything. */
function laneMapStillFor(widthPx, heightPx) {
  if (laneMapStill?.widthPx === widthPx && laneMapStill.heightPx === heightPx) return laneMapStill;
  const { scalePx, padPx, laneWidthPx, deckTopPx, headPinPx, foulLinePx, xOf, yOf } = laneMapMeasures(widthPx, heightPx);
  const lane = Object.assign(document.createElement("canvas"), { width: widthPx, height: heightPx });
  const context = lane.getContext("2d");
  context.fillStyle = "#021a0d";
  context.fillRect(0, 0, widthPx, heightPx);
  context.fillStyle = "#06301a";
  context.fillRect(padPx, deckTopPx, laneWidthPx, foulLinePx - deckTopPx);
  context.fillStyle = "#0b4224";
  for (let boardIndex = 1; boardIndex < 8; boardIndex += 1) context.fillRect(Math.round(padPx + (laneWidthPx * boardIndex) / 8), deckTopPx, scalePx, foulLinePx - deckTopPx);
  context.fillStyle = GREEN_DIM;
  context.fillRect(padPx - scalePx, deckTopPx, scalePx, foulLinePx - deckTopPx);
  context.fillRect(padPx + laneWidthPx, deckTopPx, scalePx, foulLinePx - deckTopPx);
  context.fillRect(padPx, foulLinePx, laneWidthPx, scalePx);
  context.fillRect(padPx, headPinPx + 3 * scalePx, laneWidthPx, scalePx);
  const arrowsYPx = yOf(-MAP_ARROWS_M);
  for (let arrowIndex = -3; arrowIndex <= 3; arrowIndex += 1) {
    const arrowXPx = xOf((arrowIndex / 3.5) * MAP_LANE_HALF_WIDTH_M);
    const tipYPx = arrowsYPx - (3 - Math.abs(arrowIndex)) * 3 * scalePx;
    context.fillRect(arrowXPx - scalePx, tipYPx, scalePx * 2, scalePx * 2);
    context.fillRect(arrowXPx - scalePx * 2, tipYPx + scalePx * 2, scalePx, scalePx);
    context.fillRect(arrowXPx + scalePx, tipYPx + scalePx * 2, scalePx, scalePx);
  }
  const glass = Object.assign(document.createElement("canvas"), { width: widthPx, height: heightPx });
  glassOver(glass.getContext("2d"), widthPx, heightPx);
  laneMapStill = { widthPx, heightPx, lane, glass };
  return laneMapStill;
}

/**
 * The lane's monitor: the lane from above, the foul line at the bottom and the pins at the top, as tall as the
 * canvas. Across it the lane is drawn wider than it is long, so a bend shows. map is play.js's laneMap(): the planned
 * line dotted, the last throw's path in amber, this throw's in bright green with the ball at its end, the pins up
 * bright and the ones down dim, and the angle the ball came into the pins at.
 */
export function drawLaneMap(context, map) {
  const widthPx = context.canvas.width;
  const heightPx = context.canvas.height;
  const still = laneMapStillFor(widthPx, heightPx);
  const { scalePx, padPx, xOf, yOf } = laneMapMeasures(widthPx, heightPx);
  context.drawImage(still.lane, 0, 0);
  const line = (pointsM, color, dashPx = null, lineWidthPx = 2) => {
    if (!pointsM || pointsM.length < 2) return;
    context.strokeStyle = color;
    context.lineWidth = lineWidthPx * scalePx;
    context.lineJoin = "round";
    context.lineCap = "round";
    context.setLineDash(dashPx ? [dashPx * scalePx, dashPx * scalePx] : []);
    context.beginPath();
    pointsM.forEach((point, index) => (index ? context.lineTo(xOf(point.xM), yOf(point.zM)) : context.moveTo(xOf(point.xM), yOf(point.zM))));
    context.stroke();
    context.setLineDash([]);
  };
  line(map.lastPathPointsM, AMBER_DIM, null, 2);
  line(map.planPointsM, GREEN, 3, 1);
  line(map.pathPointsM, GREEN, null, 2);
  if (map.ballM) {
    context.fillStyle = "#e9ffe9";
    context.beginPath();
    context.arc(xOf(map.ballM.xM), yOf(map.ballM.zM), 3 * scalePx, 0, Math.PI * 2);
    context.fill();
  }
  // The rack from above: the pins up, bright, and the ones still on the deck but down, dim.
  for (const pin of map.pins) {
    if (!pin.isOnDeck) continue;
    const pinXPx = xOf(Math.max(-MAP_LANE_HALF_WIDTH_M, Math.min(MAP_LANE_HALF_WIDTH_M, pin.xM)));
    const pinYPx = yOf(Math.max(-MAP_LANE_LENGTH_M - MAP_DECK_LENGTH_M, pin.zM));
    context.fillStyle = pin.isStanding ? "#e9ffe9" : GREEN_DIM;
    const sizePx = (pin.isStanding ? 5 : 3) * scalePx;
    context.fillRect(Math.round(pinXPx - sizePx / 2), Math.round(pinYPx - sizePx / 2), sizePx, sizePx);
  }
  // Its angle into the pins, once it's there: green when it came in at a strong angle.
  if (map.entryDeg !== null && map.entryDeg !== undefined) drawDots(context, `${map.entryDeg.toFixed(1)}°`, widthPx / 2, heightPx - padPx - 14 * scalePx, scalePx, map.entryDeg >= 3.2 ? GREEN : AMBER, "center");
  context.drawImage(still.glass, 0, 0);
}

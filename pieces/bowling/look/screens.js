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
  const boxCount = frameIndex === 9 ? 3 : 2;
  return Array.from({ length: boxCount }, (_, boxIndex) => frame.marks[boxIndex] ?? "");
}

/** Scanlines and a soft dark edge over a screen, so it reads as glass. */
function glassOver(drawingContext, widthPx, heightPx) {
  drawingContext.fillStyle = "rgba(0, 0, 0, 0.28)";
  for (let yPx = 0; yPx < heightPx; yPx += 3) drawingContext.fillRect(0, yPx, widthPx, 1);
  const edge = drawingContext.createRadialGradient(widthPx / 2, heightPx / 2, heightPx * 0.35, widthPx / 2, heightPx / 2, widthPx * 0.62);
  edge.addColorStop(0, "rgba(0,0,0,0)");
  edge.addColorStop(1, "rgba(0,0,0,0.55)");
  drawingContext.fillStyle = edge;
  drawingContext.fillRect(0, 0, widthPx, heightPx);
}

/** A pin in blocks, its foot at (xPx, yPx), sizePx tall, tipped over by tipRad. */
function blockPin(drawingContext, xPx, yPx, sizePx, tipRad = 0, color = "#ffffff") {
  drawingContext.save();
  drawingContext.translate(xPx, yPx);
  drawingContext.rotate(tipRad);
  const unitPx = sizePx / 10;
  drawingContext.fillStyle = color;
  drawingContext.fillRect(-unitPx * 1.5, -unitPx * 10, unitPx * 3, unitPx * 2);
  drawingContext.fillRect(-unitPx, -unitPx * 8, unitPx * 2, unitPx * 2);
  drawingContext.fillRect(-unitPx * 2, -unitPx * 6, unitPx * 4, unitPx * 6);
  drawingContext.fillStyle = "#ff3b3b";
  drawingContext.fillRect(-unitPx, -unitPx * 7.5, unitPx * 2, unitPx * 0.8);
  drawingContext.restore();
}

/** The cartoon for a call, elapsedSec into it: the ball rolls in, the pins go, the word flashes. */
function drawCartoon(drawingContext, call, elapsedSec, widthPx, heightPx) {
  drawingContext.fillStyle = "#040a1e";
  drawingContext.fillRect(0, 0, widthPx, heightPx);
  const floorPx = heightPx * 0.72;
  drawingContext.fillStyle = "#3a2410";
  drawingContext.fillRect(0, floorPx, widthPx, heightPx - floorPx);
  drawingContext.fillStyle = "#6a4420";
  for (let xPx = 0; xPx < widthPx; xPx += 24) drawingContext.fillRect(xPx, floorPx, 2, heightPx - floorPx);
  const pinsXPx = widthPx * 0.66;
  const isGutter = call === "gutter";
  const knockShareNumber = Math.max(0, Math.min(1, (elapsedSec - 0.55) / 0.5));
  // The pins: in their triangle seen side on, flying apart once the ball arrives.
  const pinCount = call === "spare" ? 3 : 10;
  for (let pinIndex = 0; pinIndex < pinCount; pinIndex += 1) {
    const rowPx = (pinIndex % 4) * 22;
    const baseXPx = pinsXPx + rowPx + (pinIndex >> 2) * 9;
    const flyAngleRad = (pinIndex / pinCount) * Math.PI - Math.PI / 2;
    const isFlying = !isGutter && knockShareNumber > 0;
    const xPx = baseXPx + (isFlying ? Math.cos(flyAngleRad) * 220 * knockShareNumber : 0);
    const yPx = floorPx - (isFlying ? Math.sin(flyAngleRad + Math.PI / 2) * 160 * knockShareNumber - 140 * knockShareNumber * knockShareNumber : 0);
    blockPin(drawingContext, xPx, Math.min(floorPx, yPx), 46, isFlying ? knockShareNumber * (pinIndex % 2 ? 6 : -6) : 0);
  }
  // The ball, rolling in from the left; for a gutter it drops off the bottom edge before the pins.
  const rollShareNumber = Math.min(1, elapsedSec / 0.6);
  const ballXPx = -30 + rollShareNumber * (pinsXPx - 10);
  const ballYPx = isGutter ? floorPx - 16 + Math.max(0, elapsedSec - 0.4) * 260 : floorPx - 16;
  if (elapsedSec < 1.4) {
    drawingContext.fillStyle = "#7a3cff";
    drawingContext.fillRect(ballXPx - 16, ballYPx - 16, 32, 32);
    drawingContext.fillStyle = "#3a1a8a";
    drawingContext.fillRect(ballXPx + 4, ballYPx - 8, 6, 6);
  }
  // A burst of lines from the pins.
  if (!isGutter && knockShareNumber > 0 && knockShareNumber < 1) {
    drawingContext.strokeStyle = "#ffd23a";
    drawingContext.lineWidth = 6;
    for (let lineIndex = 0; lineIndex < 10; lineIndex += 1) {
      const angleRad = (lineIndex / 10) * Math.PI * 2;
      drawingContext.beginPath();
      drawingContext.moveTo(pinsXPx + 30 + Math.cos(angleRad) * 50 * knockShareNumber, floorPx - 40 + Math.sin(angleRad) * 50 * knockShareNumber);
      drawingContext.lineTo(pinsXPx + 30 + Math.cos(angleRad) * 130 * knockShareNumber, floorPx - 40 + Math.sin(angleRad) * 130 * knockShareNumber);
      drawingContext.stroke();
    }
  }
  // The word, flashing through the house colours.
  if (elapsedSec > 0.75) {
    const word = { strike: "Strike!", spare: "Spare!", gutter: "Gutter", double: "Double!", turkey: "Turkey!" }[call] ?? "";
    const flashColors = ["#ffd23a", "#ff4fa8", "#3be3ff", "#ffffff"];
    const color = flashColors[Math.floor(elapsedSec / 0.14) % flashColors.length];
    const dotPx = Math.min(12, Math.floor((widthPx * 0.9) / (word.length * 6)));
    drawDots(drawingContext, word, widthPx / 2 + 4, heightPx * 0.16 + 4, dotPx, "#000000", "center");
    drawDots(drawingContext, word, widthPx / 2, heightPx * 0.16, dotPx, color, "center");
  }
}

/** The monitor over the lanes: every bowler's sheet, or the cartoon while a call plays. */
export function drawMonitor(drawingContext, sheet, call = null, callElapsedSec = 0) {
  const widthPx = drawingContext.canvas.width;
  const heightPx = drawingContext.canvas.height;
  if (call && callElapsedSec < CARTOON_DURATION_SEC) {
    drawCartoon(drawingContext, call, callElapsedSec, widthPx, heightPx);
    glassOver(drawingContext, widthPx, heightPx);
    return;
  }
  drawingContext.fillStyle = "#021a0d";
  drawingContext.fillRect(0, 0, widthPx, heightPx);
  drawDots(drawingContext, `Lane ${sheet.laneNumber}`, 16, 14, 3, AMBER);
  drawDots(drawingContext, sheet.frameNumber ? `Frame ${sheet.frameNumber}` : "Strike Night", widthPx - 16, 14, 3, AMBER, "right");
  const rows = sheet.rows.length ? sheet.rows : [{ title: "", color: GREEN, frames: Array.from({ length: 10 }, () => ({ marks: [], total: null })), total: 0, isNow: false }];
  const topPx = 50;
  const rowHeightPx = Math.min(80, (heightPx - topPx - 10) / rows.length);
  const nameWidthPx = 80;
  const totalWidthPx = 52;
  const frameWidthPx = (widthPx - 20 - nameWidthPx - totalWidthPx) / 10;
  rows.forEach((row, rowIndex) => {
    const yPx = topPx + rowIndex * rowHeightPx;
    if (row.isNow) {
      drawingContext.fillStyle = "#0a3d1e";
      drawingContext.fillRect(6, yPx, widthPx - 12, rowHeightPx - 6);
    }
    drawingContext.fillStyle = row.color;
    drawingContext.fillRect(12, yPx + 8, 8, 8);
    drawDots(drawingContext, printable(row.title).slice(0, 4), 26, yPx + 6, 3, row.isNow ? GREEN : GREEN_DIM);
    row.frames.forEach((frame, frameIndex) => {
      const leftPx = 10 + nameWidthPx + frameIndex * frameWidthPx;
      drawingContext.strokeStyle = GREEN_DIM;
      drawingContext.lineWidth = 1;
      drawingContext.strokeRect(leftPx + 0.5, yPx + 0.5, frameWidthPx - 3, rowHeightPx - 9);
      const marks = boxMarks(frame, frameIndex);
      marks.forEach((mark, boxIndex) => {
        const boxXPx = leftPx + frameWidthPx - 3 - (marks.length - boxIndex) * 12;
        drawDots(drawingContext, mark, boxXPx + 1, yPx + 4, 2, GREEN);
      });
      if (frame.total !== null && frame.total !== undefined && rowHeightPx > 34) drawDots(drawingContext, String(frame.total), leftPx + frameWidthPx / 2 - 1, yPx + rowHeightPx - 26, 2, GREEN, "center");
    });
    drawDots(drawingContext, String(row.total), widthPx - 14, yPx + Math.max(6, rowHeightPx / 2 - 14), 3, row.isNow ? GREEN : GREEN_DIM, "right");
  });
  glassOver(drawingContext, widthPx, heightPx);
}

/**
 * The amber strip at the top of the screen, for the bowler up: their lane, name, ten frames and total, each in its
 * own lit box. Drawn into a canvas widthPx by heightPx (the page's pixels times its scale).
 */
export function drawStrip(drawingContext, sheet) {
  const widthPx = drawingContext.canvas.width;
  const heightPx = drawingContext.canvas.height;
  drawingContext.clearRect(0, 0, widthPx, heightPx);
  const row = sheet.rows.find((each) => each.isNow) ?? sheet.rows[0];
  if (!row) return;
  const dotPx = Math.max(2, Math.floor(heightPx / 22));
  const box = (leftPx, boxWidthPx) => {
    drawingContext.fillStyle = "rgba(14, 8, 4, 0.92)";
    drawingContext.fillRect(leftPx, 0, boxWidthPx, heightPx);
    drawingContext.strokeStyle = AMBER;
    drawingContext.lineWidth = Math.max(2, dotPx * 0.8);
    drawingContext.strokeRect(leftPx + drawingContext.lineWidth / 2, drawingContext.lineWidth / 2, boxWidthPx - drawingContext.lineWidth, heightPx - drawingContext.lineWidth);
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
    drawDots(drawingContext, `Lane ${sheet.laneNumber}`, leftPx + laneWidthPx / 2, middlePx, dotPx, AMBER, "center");
    leftPx += laneWidthPx + gapPx;
  }
  box(leftPx, nameWidthPx);
  drawingContext.fillStyle = row.color;
  drawDots(drawingContext, name, leftPx + nameWidthPx / 2, middlePx, dotPx, row.color, "center");
  leftPx += nameWidthPx + gapPx;
  const framesWidthPx = widthPx - leftPx - totalWidthPx - gapPx;
  box(leftPx, framesWidthPx);
  const frameWidthPx = framesWidthPx / 10;
  const markDotPx = Math.max(1, Math.floor(dotPx * 0.75));
  row.frames.forEach((frame, frameIndex) => {
    const frameLeftPx = leftPx + frameIndex * frameWidthPx;
    if (frameIndex > 0) {
      drawingContext.fillStyle = AMBER_DIM;
      drawingContext.fillRect(frameLeftPx, dotPx * 2, Math.max(1, dotPx * 0.5), heightPx - dotPx * 4);
    }
    const marks = boxMarks(frame, frameIndex).join(" ").trim();
    const isUp = row.isNow && sheet.upFrameIndex === frameIndex;
    if (isUp) {
      drawingContext.fillStyle = "rgba(255, 180, 74, 0.16)";
      drawingContext.fillRect(frameLeftPx + dotPx, dotPx * 1.5, frameWidthPx - dotPx * 2, heightPx - dotPx * 3);
    }
    drawDots(drawingContext, marks, frameLeftPx + frameWidthPx / 2, dotPx * 3, markDotPx, AMBER, "center");
    if (frame.total !== null && frame.total !== undefined) drawDots(drawingContext, String(frame.total), frameLeftPx + frameWidthPx / 2, heightPx - dotPx * 3 - markDotPx * 7, markDotPx, AMBER, "center");
  });
  leftPx += framesWidthPx + gapPx;
  box(leftPx, totalWidthPx);
  drawDots(drawingContext, String(row.total), leftPx + totalWidthPx / 2, heightPx / 2 - dotPx * 1.4 * 3.5, dotPx * 1.4, AMBER, "center");
}

/** The lane as the monitor draws it: its length and half width, metres, the deck behind the head pin, and where the arrows sit. */
const MAP_LANE_LENGTH_M = 18.29;
const MAP_LANE_HALF_WIDTH_M = 0.527;
const MAP_DECK_LENGTH_M = 0.95;
const MAP_ARROWS_M = 4.6;
/** How much of the screen's height the deck gets, so the pins read as a rack and not a smudge. */
const MAP_DECK_SHARE_NUMBER = 0.2;

/** The lane monitor's still parts (the lane, its boards and arrows, and the glass), drawn once for each size. */
let laneMapStill = null;

/** The lane monitor's measures for a canvas widthPx by heightPx: where the lane is, and how a place on it is drawn. */
function laneMapMeasures(widthPx, heightPx) {
  const scalePx = Math.max(1, Math.round(widthPx / 80));
  const padPx = 6 * scalePx;
  const laneWidthPx = widthPx - padPx * 2;
  const deckTopPx = padPx + 4 * scalePx;
  const headPinPx = deckTopPx + (heightPx - padPx * 2) * MAP_DECK_SHARE_NUMBER;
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
  const drawingContext = lane.getContext("2d");
  drawingContext.fillStyle = "#021a0d";
  drawingContext.fillRect(0, 0, widthPx, heightPx);
  drawingContext.fillStyle = "#06301a";
  drawingContext.fillRect(padPx, deckTopPx, laneWidthPx, foulLinePx - deckTopPx);
  drawingContext.fillStyle = "#0b4224";
  for (let boardIndex = 1; boardIndex < 8; boardIndex += 1) drawingContext.fillRect(Math.round(padPx + (laneWidthPx * boardIndex) / 8), deckTopPx, scalePx, foulLinePx - deckTopPx);
  drawingContext.fillStyle = GREEN_DIM;
  drawingContext.fillRect(padPx - scalePx, deckTopPx, scalePx, foulLinePx - deckTopPx);
  drawingContext.fillRect(padPx + laneWidthPx, deckTopPx, scalePx, foulLinePx - deckTopPx);
  drawingContext.fillRect(padPx, foulLinePx, laneWidthPx, scalePx);
  drawingContext.fillRect(padPx, headPinPx + 3 * scalePx, laneWidthPx, scalePx);
  const arrowsYPx = yOf(-MAP_ARROWS_M);
  for (let arrowIndex = -3; arrowIndex <= 3; arrowIndex += 1) {
    const arrowXPx = xOf((arrowIndex / 3.5) * MAP_LANE_HALF_WIDTH_M);
    const tipYPx = arrowsYPx - (3 - Math.abs(arrowIndex)) * 3 * scalePx;
    drawingContext.fillRect(arrowXPx - scalePx, tipYPx, scalePx * 2, scalePx * 2);
    drawingContext.fillRect(arrowXPx - scalePx * 2, tipYPx + scalePx * 2, scalePx, scalePx);
    drawingContext.fillRect(arrowXPx + scalePx, tipYPx + scalePx * 2, scalePx, scalePx);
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
export function drawLaneMap(drawingContext, map) {
  const widthPx = drawingContext.canvas.width;
  const heightPx = drawingContext.canvas.height;
  const still = laneMapStillFor(widthPx, heightPx);
  const { scalePx, padPx, xOf, yOf } = laneMapMeasures(widthPx, heightPx);
  drawingContext.drawImage(still.lane, 0, 0);
  const line = (pointsM, color, dashPx = null, lineWidthPx = 2) => {
    if (!pointsM || pointsM.length < 2) return;
    drawingContext.strokeStyle = color;
    drawingContext.lineWidth = lineWidthPx * scalePx;
    drawingContext.lineJoin = "round";
    drawingContext.lineCap = "round";
    drawingContext.setLineDash(dashPx ? [dashPx * scalePx, dashPx * scalePx] : []);
    drawingContext.beginPath();
    pointsM.forEach((point, index) => (index ? drawingContext.lineTo(xOf(point.xM), yOf(point.zM)) : drawingContext.moveTo(xOf(point.xM), yOf(point.zM))));
    drawingContext.stroke();
    drawingContext.setLineDash([]);
  };
  line(map.lastPathPointsM, AMBER_DIM, null, 2);
  line(map.planPointsM, GREEN, 3, 1);
  line(map.pathPointsM, GREEN, null, 2);
  if (map.ballM) {
    drawingContext.fillStyle = "#e9ffe9";
    drawingContext.beginPath();
    drawingContext.arc(xOf(map.ballM.xM), yOf(map.ballM.zM), 3 * scalePx, 0, Math.PI * 2);
    drawingContext.fill();
  }
  // The rack from above: the pins up, bright, and the ones still on the deck but down, dim.
  for (const pin of map.pins) {
    if (!pin.isOnDeck) continue;
    const pinXPx = xOf(Math.max(-MAP_LANE_HALF_WIDTH_M, Math.min(MAP_LANE_HALF_WIDTH_M, pin.xM)));
    const pinYPx = yOf(Math.max(-MAP_LANE_LENGTH_M - MAP_DECK_LENGTH_M, pin.zM));
    drawingContext.fillStyle = pin.isStanding ? "#e9ffe9" : GREEN_DIM;
    const sizePx = (pin.isStanding ? 5 : 3) * scalePx;
    drawingContext.fillRect(Math.round(pinXPx - sizePx / 2), Math.round(pinYPx - sizePx / 2), sizePx, sizePx);
  }
  // Its angle into the pins, once it's there: green when it came in at a strong angle.
  if (map.entryDeg !== null && map.entryDeg !== undefined) drawDots(drawingContext, `${map.entryDeg.toFixed(1)}°`, widthPx / 2, heightPx - padPx - 14 * scalePx, scalePx, map.entryDeg >= 3.2 ? GREEN : AMBER, "center");
  drawingContext.drawImage(still.glass, 0, 0);
}

function clamp(value, low, high) {
  return Math.max(low, Math.min(high, value));
}

function createRng(seed) {
  let state = Number(seed) >>> 0;
  return function rng() {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function parseSkill(raw) {
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0 || value > 1) {
    throw new Error("skill must be a float in [0, 1]");
  }
  return value;
}

function parseSeed(raw) {
  const value = Number(raw);
  if (!Number.isInteger(value)) {
    throw new Error("seed must be an integer");
  }
  return value;
}

function parseMode(raw) {
  if (!["frame", "game", "viz"].includes(raw)) {
    throw new Error("mode must be one of frame, game, or viz");
  }
  return raw;
}

function parseIsLastFrame(raw) {
  if (raw !== "0" && raw !== "1") {
    throw new Error("isLastFrame must be 0 or 1");
  }
  return raw === "1";
}

function firstBallAccuracy(skill, rng) {
  const laneVariation = rng() * 0.1 - 0.05;
  return clamp(0.32 + 0.6 * Math.pow(skill, 0.9) + laneVariation, 0.05, 0.96);
}

function followUpAccuracy(skill, pinsLeft, rng) {
  const easeBonus = (10 - pinsLeft) * 0.018;
  const laneVariation = rng() * 0.08 - 0.04;
  return clamp(0.36 + 0.52 * skill + easeBonus + laneVariation, 0.08, 0.985);
}

function knockDownPins(standingPins, accuracy, rng) {
  let knocked = 0;
  for (let i = 0; i < standingPins; i += 1) {
    if (rng() < accuracy) {
      knocked += 1;
    }
  }
  return knocked;
}

function simulateOpeningRoll(skill, rng) {
  return knockDownPins(10, firstBallAccuracy(skill, rng), rng);
}

function simulateFollowUpRoll(skill, pinsLeft, rng) {
  return knockDownPins(pinsLeft, followUpAccuracy(skill, pinsLeft, rng), rng);
}

function simulateFrame(skill, rng, isLastFrame) {
  const roll1 = simulateOpeningRoll(skill, rng);

  if (!isLastFrame) {
    if (roll1 === 10) {
      return { is_last_frame: false, rolls: [10], roll1: 10 };
    }
    const roll2 = simulateFollowUpRoll(skill, 10 - roll1, rng);
    return { is_last_frame: false, rolls: [roll1, roll2], roll1, roll2 };
  }

  const rolls = [roll1];
  const frame = { is_last_frame: true, rolls, roll1 };

  if (roll1 === 10) {
    const roll2 = simulateOpeningRoll(skill, rng);
    rolls.push(roll2);
    frame.roll2 = roll2;

    const roll3 =
      roll2 === 10
        ? simulateOpeningRoll(skill, rng)
        : simulateFollowUpRoll(skill, 10 - roll2, rng);
    rolls.push(roll3);
    frame.roll3 = roll3;
    return frame;
  }

  const roll2 = simulateFollowUpRoll(skill, 10 - roll1, rng);
  rolls.push(roll2);
  frame.roll2 = roll2;

  if (roll1 + roll2 === 10) {
    const roll3 = simulateOpeningRoll(skill, rng);
    rolls.push(roll3);
    frame.roll3 = roll3;
  }

  return frame;
}

function scoreFrame(rawFrames, index) {
  const current = rawFrames[index].rolls;
  const remainingRolls = [];
  for (let i = index; i < rawFrames.length; i += 1) {
    remainingRolls.push(...rawFrames[i].rolls);
  }

  if (index === 9) {
    return current.reduce((sum, roll) => sum + roll, 0);
  }
  if (current[0] === 10) {
    return 10 + remainingRolls[1] + remainingRolls[2];
  }
  if (current[0] + current[1] === 10) {
    return 10 + remainingRolls[2];
  }
  return current[0] + current[1];
}

function simulateSingleFrame(skill, seed, isLastFrame) {
  const rng = createRng(seed);
  return {
    skill,
    seed,
    ...simulateFrame(skill, rng, isLastFrame),
  };
}

function simulateGame(skill, seed) {
  const rng = createRng(seed);
  const rawFrames = [];

  for (let frameNumber = 1; frameNumber <= 10; frameNumber += 1) {
    rawFrames.push(simulateFrame(skill, rng, frameNumber === 10));
  }

  let cumulativeScore = 0;
  const frames = rawFrames.map((frame, index) => {
    const frameScore = scoreFrame(rawFrames, index);
    cumulativeScore += frameScore;
    return {
      frame_number: index + 1,
      rolls: frame.rolls,
      frame_score: frameScore,
      cumulative_score: cumulativeScore,
    };
  });

  return { skill, seed, total_score: cumulativeScore, frames };
}

function rollSymbol(roll, previous, tenthFill) {
  if (roll === 10) return "X";
  if (previous !== undefined && previous + roll === 10 && !tenthFill) return "/";
  return roll === 0 ? "-" : String(roll);
}

function renderScoreboard(game) {
  const frameCards = game.frames
    .map((frame) => {
      const rolls = frame.rolls;
      let marks = "";

      if (frame.frame_number < 10) {
        if (rolls[0] === 10) {
          marks = "X";
        } else {
          marks = `${rollSymbol(rolls[0])} ${rollSymbol(rolls[1], rolls[0], false)}`;
        }
      } else {
        marks = rolls
          .map((roll, index) => {
            const previous = index === 0 ? undefined : rolls[index - 1];
            const tenthFill = index === 2 && previous === 10;
            if (index === 1 && rolls[0] === 10) {
              return rollSymbol(roll);
            }
            return rollSymbol(roll, previous, tenthFill);
          })
          .join(" ");
      }

      return `<div class="frame"><div class="number">${frame.frame_number}</div><div class="marks">${marks}</div><div class="score">${frame.cumulative_score}</div></div>`;
    })
    .join("");

  return `<div class="board">${frameCards}</div>`;
}

function renderViz(game) {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Bowling Simulation Engine</title>
    <style>
      :root {
        --bg: #f4efe3;
        --ink: #1f2a37;
        --accent: #1d5c63;
        --card: #fffaf0;
        --line: #d3c4a6;
      }
      body {
        margin: 0;
        font-family: Georgia, serif;
        background: radial-gradient(circle at top, #fff8e7 0%, var(--bg) 55%, #e6dcc4 100%);
        color: var(--ink);
      }
      main {
        max-width: 980px;
        margin: 0 auto;
        padding: 32px 20px 48px;
      }
      h1 {
        margin-bottom: 10px;
      }
      .meta {
        color: #425466;
        margin-bottom: 20px;
      }
      .board {
        display: grid;
        grid-template-columns: repeat(10, minmax(0, 1fr));
        gap: 10px;
        margin: 24px 0;
      }
      .frame {
        background: var(--card);
        border: 2px solid var(--line);
        border-radius: 12px;
        padding: 12px;
        box-shadow: 0 8px 24px rgba(31, 42, 55, 0.08);
      }
      .number {
        font-size: 0.8rem;
        color: var(--accent);
        letter-spacing: 0.08em;
      }
      .marks {
        margin-top: 6px;
        font-size: 1.25rem;
        font-weight: 700;
      }
      .score {
        margin-top: 10px;
        font-weight: 700;
      }
      pre {
        overflow-x: auto;
        background: #13212b;
        color: #eef5ff;
        padding: 18px;
        border-radius: 14px;
      }
    </style>
  </head>
  <body>
    <main>
      <h1>Bowling Simulation Engine</h1>
      <div class="meta">skill=${game.skill}, seed=${game.seed}, mode=viz</div>
      ${renderScoreboard(game)}
      <pre>${JSON.stringify(game, null, 2)}</pre>
    </main>
  </body>
</html>`;
}

function jsonResponse(payload, statusCode = 200) {
  return new Response(JSON.stringify(payload, null, 2), {
    status: statusCode,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

export default function handler(request) {
  try {
    const url = new URL(request.url);
    const params = url.searchParams;
    const mode = parseMode(params.get("mode"));
    const skill = parseSkill(params.get("skill"));
    const seed = parseSeed(params.get("seed"));

    if (mode === "frame") {
      const isLastFrame = parseIsLastFrame(params.get("isLastFrame"));
      return jsonResponse(simulateSingleFrame(skill, seed, isLastFrame));
    }

    if (mode === "game") {
      return jsonResponse(simulateGame(skill, seed));
    }

    const game = simulateGame(skill, seed);
    return new Response(renderViz(game), {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  } catch (error) {
    return jsonResponse({ error: error.message || "internal server error" }, 400);
  }
}

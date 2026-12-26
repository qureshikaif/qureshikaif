// Draws the contribution snake and the language bar into dist/.
// Usage: GITHUB_TOKEN=... node .github/scripts/draw.mjs
import { mkdirSync, writeFileSync } from "node:fs";

const LOGIN = "qureshikaif";
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";
// Sized for the README on a desktop; larger when the image is shrunk to a phone.
const TEXT_SIZE = "text{font-size:17px}@media (max-width:600px){text{font-size:25px}}";
const THEMES = {
  light: { text: "#59636e", levels: ["#ebedf0", "#bfdbfe", "#7cb0fb", "#3b82f6", "#1d4ed8"] },
  dark: { text: "#9198a1", levels: ["#161b22", "#1e3a5f", "#1d4ed8", "#3b82f6", "#93c5fd"] },
};
const LEVELS = ["NONE", "FIRST_QUARTILE", "SECOND_QUARTILE", "THIRD_QUARTILE", "FOURTH_QUARTILE"];

const query = `query($login: String!) {
  user(login: $login) {
    contributionsCollection { contributionCalendar {
      totalContributions
      weeks { contributionDays { contributionLevel weekday } }
    } }
    repositories(first: 100, ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC) {
      nodes { languages(first: 20, orderBy: { field: SIZE, direction: DESC }) { edges { size node { name } } } }
    }
  }
}`;

const response = await fetch("https://api.github.com/graphql", {
  method: "POST",
  headers: { Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, "User-Agent": LOGIN },
  body: JSON.stringify({ query, variables: { login: LOGIN } }),
});
const { data, errors } = await response.json();
if (!data?.user) throw new Error(`GitHub API: ${response.status} ${JSON.stringify(errors)}`);

// ---- snake ----------------------------------------------------------------

const PITCH = 18;
const CELL = 14;
const LENGTH = 5;
const STEP = 0.09; // seconds per cell

const { totalContributions, weeks } = data.user.contributionsCollection.contributionCalendar;
const cells = weeks.flatMap((week, x) =>
  week.contributionDays.map((day) => ({ x, y: day.weekday, level: LEVELS.indexOf(day.contributionLevel) }))
);
const distance = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
const same = (a, b) => a.x === b.x && a.y === b.y;

/** Walk to the nearest remaining contribution until none are left, then go home. */
const findPath = () => {
  const home = { x: -1, y: -1 };
  const path = [home];
  const left = new Set(cells.filter((cell) => cell.level > 0));
  while (path.length < 5000) {
    const head = path[path.length - 1];
    for (const cell of left) {
      if (!same(cell, head)) continue;
      cell.eatenAt = path.length - 1;
      left.delete(cell);
    }
    if (!left.size && same(head, home) && path.length > 1) break;
    const target = left.size ? [...left].reduce((a, b) => (distance(head, b) < distance(head, a) ? b : a)) : home;
    const body = path.slice(-LENGTH);
    const moves = [[1, 0], [0, 1], [-1, 0], [0, -1]]
      .map(([x, y]) => ({ x: head.x + x, y: head.y + y }))
      .filter((p) => p.x >= -1 && p.y >= -1 && p.x <= weeks.length && p.y <= 7)
      .filter((p) => !body.some((part) => same(part, p)));
    path.push(moves.reduce((a, b) => (distance(b, target) < distance(a, target) ? b : a)));
  }
  return path;
};

const path = findPath();
const steps = path.length - 1 + 25; // a short rest before starting over
const percent = (step) => `${+((step / steps) * 100).toFixed(3)}%`;
const left = (1000 - weeks.length * PITCH) / 2 + (PITCH - CELL) / 2;
const place = ({ x, y }) => `translate(${x * PITCH}px,${y * PITCH}px)`;
const isCorner = (_, i) => {
  const [a, b, c] = [path[i - 1], path[i], path[i + 1]];
  return !a || !c || a.x + c.x !== 2 * b.x || a.y + c.y !== 2 * b.y;
};
const moves = path
  .map((point, i) => (isCorner(point, i) ? `${percent(i)}{transform:${place(point)}}` : ""))
  .join("");

const drawSnake = ({ text, levels }) => {
  const duration = `${(steps * STEP).toFixed(1)}s`;
  const eaten = cells.filter((cell) => cell.eatenAt !== undefined);
  const css = eaten
    .map(({ eatenAt, level }, i) =>
      `.c${i}{animation-name:c${i}}@keyframes c${i}{0%,${percent(eatenAt)}{fill:${levels[level]}}${percent(eatenAt + 0.5)},98%{fill:${levels[0]}}100%{fill:${levels[level]}}}`
    )
    .join("\n");
  const grid = cells
    .map((cell) => {
      const animated = cell.eatenAt === undefined ? "" : ` class="c c${eaten.indexOf(cell)}"`;
      return `<rect${animated} x="${cell.x * PITCH}" y="${cell.y * PITCH}" width="${CELL}" height="${CELL}" rx="3" fill="${levels[cell.level]}"/>`;
    })
    .join("");
  const snake = Array.from({ length: LENGTH }, (_, i) => {
    const size = CELL + 2 - i * 1.5;
    const offset = (CELL - size) / 2;
    return `<rect class="s" style="animation-delay:${(i * STEP).toFixed(2)}s" x="${offset}" y="${offset}" width="${size}" height="${size}" rx="${size / 3}" fill="#e39148" transform="translate(${-PITCH} ${-PITCH})"/>`;
  }).reverse().join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 200" role="img" aria-label="A snake eating ${totalContributions} contributions">
<style>
${TEXT_SIZE}
.c{animation:${duration} linear infinite}
.s{animation:move ${duration} linear infinite backwards}
@keyframes move{${moves}100%{transform:${place(path[0])}}}
${css}
@media (prefers-reduced-motion:reduce){.c,.s{animation:none}}
</style>
<g transform="translate(${left} 24)">${grid}${snake}</g>
<text x="${left}" y="188" font-family="${FONT}" fill="${text}">${totalContributions} contributions in the last year</text>
</svg>
`;
};

// ---- languages ------------------------------------------------------------

const COLORS = ["#3b82f6", "#e39148", "#14b8a6", "#eab308", "#ef4444", "#94a3b8"];
const SKIP = new Set(["Jupyter Notebook"]); // counts saved output, not code
const RENAME = { SCSS: "CSS" };

const sizes = {};
for (const { languages } of data.user.repositories.nodes) {
  for (const { size, node } of languages.edges) {
    if (SKIP.has(node.name)) continue;
    const name = RENAME[node.name] ?? node.name;
    sizes[name] = (sizes[name] ?? 0) + size;
  }
}
const total = Object.values(sizes).reduce((a, b) => a + b, 0);
const ranked = Object.entries(sizes).sort((a, b) => b[1] - a[1]);
const languages = ranked.slice(0, COLORS.length - 1).map(([name, size]) => ({ name, share: size / total }));
languages.push({ name: "Other", share: 1 - languages.reduce((sum, { share }) => sum + share, 0) });

const drawLanguages = ({ text }) => {
  const width = 1000 - 2 * left;
  let x = 0;
  const bar = languages
    .map(({ share }, i) => {
      const part = `<rect x="${x.toFixed(1)}" width="${Math.max(0, share * width - 3).toFixed(1)}" height="16" fill="${COLORS[i]}"/>`;
      x += share * width;
      return part;
    })
    .join("");
  const legend = languages
    .map(({ name, share }, i) => {
      const [cx, cy] = [(i % 3) * (width / 3), 48 + Math.floor(i / 3) * 32];
      return `<circle cx="${cx + 6}" cy="${cy - 6}" r="6" fill="${COLORS[i]}"/><text x="${cx + 20}" y="${cy}">${name} ${(share * 100).toFixed(1)}%</text>`;
    })
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 108" role="img" aria-label="${languages.map(({ name, share }) => `${name} ${(share * 100).toFixed(1)}%`).join(", ")}">
<style>${TEXT_SIZE}</style>
<clipPath id="r"><rect width="${width - 3}" height="16" rx="8"/></clipPath>
<g transform="translate(${left} 20)" font-family="${FONT}" fill="${text}"><g clip-path="url(#r)">${bar}</g>${legend}</g>
</svg>
`;
};

mkdirSync("dist", { recursive: true });
for (const [name, theme] of Object.entries(THEMES)) {
  writeFileSync(`dist/snake-${name}.svg`, drawSnake(theme));
  writeFileSync(`dist/languages-${name}.svg`, drawLanguages(theme));
}
console.log(`${totalContributions} contributions, ${path.length} steps, ${languages.map((l) => l.name).join(", ")}`);

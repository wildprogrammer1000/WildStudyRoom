import { crown } from "./crown";

const palette: Record<string, string> = {
  x: "#302848",
  v: "#8767f8",
  w: "#ffffff",
  l: "#d4caff",
  p: "#ffabc7",
  s: "#5a439e",
  y: "#ffdc73",
  r: "#f68891",
  t: "#ff545f",
  T: "#d32b48",
  o: "#f4ad72",
  b: "#a06465",
  g: "#68c798",
  G: "#418974",
  h: "#baf0a1",
  d: "#504b6c",
  a: "#9fa0c1",
};
const sprites = {
  crown,
  tomato: [
    "........xx......",
    "....xxx.xGx.....",
    "....xhhxggxxxx..",
    "....xxggggghhx..",
    "...xrtxgxxgxxx..",
    "..xrrxGxttxGttx.",
    ".xrwwtxtrtttttx.",
    ".xrwtrttttttttx.",
    ".xrttttttttttTx.",
    ".xtttttttttttTx.",
    ".xttttttttttTTx.",
    "..xttttttttTTx..",
    "...xTttttTTTx...",
    "....xxTTTTxx....",
    "......xxxx......",
    "................",
  ],
  cat: [
    "..xx........xx..",
    "..xxx......xxx..",
    "..xpxxxxxxxxpx..",
    "..xxxxxxxxxxxx..",
    ".xxxxxxxxxxxxxx.",
    ".xxxyyxxxxyyxxx.",
    ".xxxyyxxxxyyxxx.",
    ".xxxxxxppxxxxxx.",
    "..xxxxxxxxxxxx..",
    "....xxxxxxxx....",
  ],
  seat: [
    "...xxxxxxxxxx...",
    "..xwwwwwwwwwwx..",
    "..xwllllllllvx..",
    "..xwllllllllvx..",
    "..xwllllllllvx..",
    "..xvvvvvvvvvvx..",
    "xx.xxxxxxxxxx.xx",
    "xlx..........xlx",
    "xvxxxxxxxxxxxxvx",
    ".xwwwwwwwwwwlvx.",
    "..xvvvvvvvvvvx..",
    "...xxxxxxxxxx...",
    ".......xx.......",
    "....xxxxxxxx....",
    "....x......x....",
  ],
  clock: [
    ".....xxxxxx.....",
    "...xxllllllxx...",
    "..xllwwwwwwlvx..",
    ".xlwwwwwwwwwvvx.",
    ".xlwwwwxxwwwwvx.",
    "xlwwwwwxxwwwwlvx",
    "xlwwwwwxxwwwwlvx",
    "xlwwwwwxxwwwwlvx",
    "xlwwwwwwxxxwwlvx",
    "xlwwwwwwwxxwwlvx",
    "xvlwwwwwwwwwllsx",
    ".xvlwwwwwwwllsx.",
    ".xvvllwwwwllvsx.",
    "..xvvvvvvvvvsx..",
    "...xxssssssxx...",
    ".....xxxxxx.....",
  ],
  plant: [
    ".........xxx...........",
    "........xhggx..........",
    ".......xhggGx....xx....",
    ".......xhggGx..xxggxx..",
    "..xxxx.xhggGx.xhggggx..",
    ".xhgggxxggGxxxhggGxx...",
    ".xhhggGxxgGxxggGGx.....",
    "..xxgggGxxGxgGGxx......",
    "....xxxxGxGxGxx..xxxx..",
    "......xxGxGxxx.xxhhggx.",
    "...xxxggxxGxxgghggGxx..",
    "..xhgggGxxGxggGGxxx....",
    ".xhggGxx.xGxxxxx.......",
    ".xxxxx...xGx...........",
    ".....xxxxxxxxxxxx......",
    "....xwwwwlllllllvx.....",
    "....xllllllllllvvx.....",
    ".....xxxxxxxxxxxx......",
    "......xwllllllvx.......",
    "......xwllllllvx.......",
    "......xwlllllvvx.......",
    ".......xxxxxxxx........",
  ],
  ticket: [
    "...xxxxxxxxxx...",
    "...xyyyyyyyyx...",
    "...xywwwwwwyx...",
    "...xywxxxxwyx...",
    "...xywwwwwwyx...",
    "...xywxxxxwyx...",
    "...xywwwwwwyx...",
    "...xywxxwwwyx...",
    "...xywwwwwwyx...",
    "...xyyyyyyyyx...",
    "...xyxyyxyxyx...",
    "...xx.xx.x.xx...",
  ],
  door: [
    "...xxxxxxxxxx...",
    "...xllvvvvvsx...",
    "...xlxvvvvvsx...",
    "...xlxvvvvvsx...",
    "...xlxvvvvvsx...",
    "...xlxvvvvvsx...",
    "...xlxvvvyysx...",
    "...xlxvvvyysx...",
    "...xlxvvvvvsx...",
    "...xlxvvvvvsx...",
    "...xlxvvvvvsx...",
    "...xlxvvvvvsx...",
    ".xxxxxxxxxxxxxx.",
  ],
};

export function Pixel({ name }: { name: keyof typeof sprites }) {
  const rows = sprites[name];
  const colors: Record<string, string> = {};
  rows.forEach((row, y) =>
    [...row].forEach((cell, x) => {
      if (cell !== ".") colors[cell] = (colors[cell] || "") + `M${x} ${y}h1v1h-1z`;
    }),
  );
  return (
    <svg
      className={`pixel ${name}`}
      viewBox={`0 0 ${rows[0].length} ${rows.length}`}
      aria-hidden="true"
      shapeRendering="crispEdges"
    >
      {Object.entries(colors).map(([key, path]) => (
        <path key={key} fill={palette[key]} d={path} />
      ))}
    </svg>
  );
}

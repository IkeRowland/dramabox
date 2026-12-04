import { canonicalName } from "../assets/extract-bind";
import { buildShotPrompt } from "../prompts/build";
import { dialogueLines, type LineDelivery } from "../script/dialogue";

export type StoryboardAssetRef = {
  id: string;
  name: string;
};

export type StoryboardSceneRef = {
  id: string;
  name: string;
  placeName?: string | null;
};

export type StoryboardCoverage = "dialogue" | "broll" | "bridge" | "transition";

export type StoryboardPlate = "scene" | "city" | "prop";

export type StoryboardJoin = "cut" | "dissolve" | "match" | "unknown";

export type StoryboardLine = {
  speakerAssetId: string;
  text: string;
  delivery: LineDelivery;
};

export type StoryboardSegment = {
  sceneAssetId: string;
  characterAssetIds: string[];
  propAssetIds: string[];
  shotType: string;
  cameraAngle: string;
  cameraMovement: string;
  atmosphere: string;
  description: string;
  durationMs: number;
  lines: StoryboardLine[];
  coverage: StoryboardCoverage;
  plate: StoryboardPlate;
  join: StoryboardJoin;
  placeName: string | null;
};

type BoundSpeaker = {
  asset: StoryboardAssetRef;
  text: string;
  delivery: LineDelivery;
};

type Piece = {
  pictures: string[];
  lines: BoundSpeaker[];
};

const blockKeys = new Set([
  "Scene",
  "Characters",
  "Props",
  "Shot type",
  "Camera angle",
  "Camera movement",
  "Duration",
  "Atmosphere",
  "Sub-shot",
  "Picture",
  "Line",
  "Cut",
  "Plate",
  "Join",
]);

function collapsedName(value: string): string {
  return canonicalName(value).replace(/\s+/g, " ").trim();
}

function indexAssets(assets: readonly StoryboardAssetRef[]): Map<string, StoryboardAssetRef> {
  const index = new Map<string, StoryboardAssetRef>();
  for (const asset of assets) {
    const key = collapsedName(asset.name);
    if (key === "" || index.has(key)) continue;
    index.set(key, asset);
  }
  return index;
}

function splitNames(value: string): string[] {
  return value
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part !== "");
}

function bindNames(value: string, index: Map<string, StoryboardAssetRef>): StoryboardAssetRef[] {
  const bound: StoryboardAssetRef[] = [];
  for (const name of splitNames(value)) {
    const asset = index.get(collapsedName(name));
    if (!asset || bound.some((item) => item.id === asset.id)) continue;
    bound.push(asset);
  }
  return bound;
}

function parseSpoken(
  value: string,
  script: string,
  characters: Map<string, StoryboardAssetRef>,
): BoundSpeaker | null {
  const match = /^(.+?) says: "([^"]*)"$/.exec(value.trim());
  if (!match) return null;
  const text = match[2];
  if (text === "") return null;
  if (!script.includes(text)) return null;
  const asset = characters.get(collapsedName(match[1]));
  if (!asset) return null;
  return { asset, text, delivery: deliveryFor(script, match[1], text) };
}

function deliveryFor(script: string, name: string, text: string): LineDelivery {
  const speaker = collapsedName(name);
  const spoken = text.trim();
  for (const line of dialogueLines(script)) {
    if (line.text !== spoken) continue;
    if (collapsedName(line.name) !== speaker) continue;
    return line.delivery;
  }
  return "on_camera";
}

function readKey(line: string): { key: string; value: string } | null {
  const index = line.indexOf(":");
  if (index <= 0) return null;
  return { key: line.slice(0, index).trim(), value: line.slice(index + 1).trim() };
}

function blocks(modelText: string): string[][] {
  const lines = modelText.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  const result: string[][] = [];
  let current: string[] | null = null;
  for (const raw of lines) {
    const line = raw.trim();
    if (line === "") continue;
    if (/^Segment:\s*\d+\s*$/.test(line)) {
      if (current) result.push(current);
      current = [];
      continue;
    }
    if (!current) continue;
    current.push(line);
  }
  if (current) result.push(current);
  return result;
}

function piecesFrom(lines: readonly string[], script: string, characters: Map<string, StoryboardAssetRef>): {
  scenes: string[];
  characterLine: string;
  propLine: string;
  shotType: string;
  cameraAngle: string;
  cameraMovement: string;
  atmosphere: string;
  duration: number | null;
  pieces: Piece[];
  plate: StoryboardPlate | null;
  join: StoryboardJoin;
} {
  const scenes: string[] = [];
  let characterLine = "";
  let propLine = "";
  let shotType = "";
  let cameraAngle = "";
  let cameraMovement = "";
  let atmosphere = "";
  let duration: number | null = null;
  let durationSeen = false;
  let openSubshot = false;
  let subshotHasPicture = false;
  let plate: StoryboardPlate | null = null;
  let plateSeen = false;
  let join: StoryboardJoin = "cut";
  const pieces: Piece[] = [{ pictures: [], lines: [] }];

  function current(): Piece {
    return pieces[pieces.length - 1];
  }

  for (const line of lines) {
    const keyed = readKey(line);
    if (!keyed || !blockKeys.has(keyed.key)) continue;
    if (keyed.key === "Scene") {
      scenes.push(keyed.value);
      continue;
    }
    if (keyed.key === "Characters") {
      characterLine = keyed.value;
      continue;
    }
    if (keyed.key === "Props") {
      propLine = keyed.value;
      continue;
    }
    if (keyed.key === "Shot type") {
      shotType = keyed.value;
      continue;
    }
    if (keyed.key === "Camera angle") {
      cameraAngle = keyed.value;
      continue;
    }
    if (keyed.key === "Camera movement") {
      cameraMovement = keyed.value;
      continue;
    }
    if (keyed.key === "Atmosphere") {
      atmosphere = keyed.value;
      continue;
    }
    if (keyed.key === "Duration") {
      durationSeen = true;
      duration = /^\d+$/.test(keyed.value) ? Number(keyed.value) : null;
      continue;
    }
    if (keyed.key === "Sub-shot") {
      openSubshot = true;
      subshotHasPicture = false;
      continue;
    }
    if (keyed.key === "Picture") {
      if (openSubshot && !subshotHasPicture) {
        subshotHasPicture = true;
        if (keyed.value !== "") current().pictures.push(keyed.value);
      }
      continue;
    }
    if (keyed.key === "Line") {
      const spoken = parseSpoken(keyed.value, script, characters);
      if (spoken) current().lines.push(spoken);
      continue;
    }
    if (keyed.key === "Plate") {
      plateSeen = true;
      const parsed = parsePlate(keyed.value);
      plate = parsed;
      continue;
    }
    if (keyed.key === "Join") {
      join = parseJoin(keyed.value);
      continue;
    }
    if (keyed.key === "Cut" && (keyed.value === "reverse" || keyed.value === "close-up")) {
      if (current().pictures.length >= 1) {
        pieces.push({ pictures: [], lines: [] });
        openSubshot = false;
        subshotHasPicture = false;
      }
    }
  }

  return {
    scenes,
    characterLine,
    propLine,
    shotType,
    cameraAngle,
    cameraMovement,
    atmosphere,
    duration: durationSeen ? duration : null,
    pieces,
    plate: plateSeen ? plate : "scene",
    join,
  };
}

function parsePlate(value: string): StoryboardPlate | null {
  const plate = value.trim().toLowerCase();
  if (plate === "scene" || plate === "city" || plate === "prop") return plate;
  return null;
}

function parseJoin(value: string): StoryboardJoin {
  const join = value.trim().toLowerCase();
  if (join === "cut" || join === "dissolve" || join === "match") return join;
  return "unknown";
}

function episodePlaces(scenes: readonly StoryboardSceneRef[]): string[] {
  const places: string[] = [];
  for (const scene of scenes) {
    const place = scene.placeName?.trim() ?? "";
    if (place === "") continue;
    if (places.some((item) => collapsedName(item) === collapsedName(place))) continue;
    places.push(place);
  }
  return places;
}

function indexScenes(scenes: readonly StoryboardSceneRef[]): Map<string, StoryboardSceneRef> {
  const index = new Map<string, StoryboardSceneRef>();
  for (const scene of scenes) {
    const key = collapsedName(scene.name);
    if (key === "" || index.has(key)) continue;
    index.set(key, scene);
  }
  return index;
}

function knownPlace(value: string, places: readonly string[]): string | null {
  const key = collapsedName(value).toLowerCase();
  if (key === "") return null;
  return places.find((place) => collapsedName(place).toLowerCase() === key) ?? null;
}

function cityPlace(
  sceneLine: string,
  scene: StoryboardSceneRef | undefined,
  places: readonly string[],
): string | null {
  if (scene) {
    const named = scene.placeName?.trim() ?? "";
    if (named === "") return null;
    return knownPlace(named, places);
  }
  const head = sceneLine.split(/\s*·\s*/)[0] ?? sceneLine;
  return knownPlace(head, places) ?? knownPlace(sceneLine, places);
}

function keepPiece(
  piece: Piece,
  duration: number,
  scene: StoryboardAssetRef,
  characterLine: string,
  propLine: string,
  shotType: string,
  cameraAngle: string,
  cameraMovement: string,
  atmosphere: string,
  characters: Map<string, StoryboardAssetRef>,
  props: Map<string, StoryboardAssetRef>,
  plate: StoryboardPlate,
  join: StoryboardJoin,
  placeName: string | null,
): StoryboardSegment | null {
  if (piece.pictures.length < 2 || piece.pictures.length > 4) return null;
  const description = piece.pictures
    .map((picture, index) => `Sub-shot ${index + 1}. ${picture}`)
    .join("\n");
  const boundCharacters = bindNames(characterLine, characters);
  for (const line of piece.lines) {
    if (!boundCharacters.some((item) => item.id === line.asset.id)) boundCharacters.push(line.asset);
  }
  const propNames = propLine.trim().toLowerCase() === "none" ? [] : bindNames(propLine, props);
  const prompt = buildShotPrompt(
    description,
    duration * 1000,
    boundCharacters.map((item) => item.name),
    scene.name,
    propNames.map((item) => item.name),
  );
  if (prompt === "") return null;
  return {
    sceneAssetId: scene.id,
    characterAssetIds: boundCharacters.map((item) => item.id),
    propAssetIds: propNames.map((item) => item.id),
    shotType,
    cameraAngle,
    cameraMovement,
    atmosphere,
    description,
    durationMs: duration * 1000,
    lines: piece.lines.map((line) => ({
      speakerAssetId: line.asset.id,
      text: line.text,
      delivery: line.delivery,
    })),
    coverage: piece.lines.length > 0 ? "dialogue" : "broll",
    plate,
    join,
    placeName,
  };
}

export function parseStoryboard(
  modelText: string,
  script: string,
  characters: readonly StoryboardAssetRef[],
  scenes: readonly StoryboardSceneRef[],
  props: readonly StoryboardAssetRef[],
): StoryboardSegment[] {
  const characterIndex = indexAssets(characters);
  const sceneIndex = indexScenes(scenes);
  const propIndex = indexAssets(props);
  const places = episodePlaces(scenes);
  const segments: StoryboardSegment[] = [];
  for (const lines of blocks(modelText)) {
    const block = piecesFrom(lines, script, characterIndex);
    if (block.plate === null) continue;
    const distinct = [...new Set(block.scenes.map((scene) => collapsedName(scene)))];
    if (distinct.length !== 1) continue;
    const scene = sceneIndex.get(distinct[0]);
    const placeName = block.plate === "city" ? cityPlace(distinct[0], scene, places) : null;
    if (block.plate === "city" && placeName === null) continue;
    if (block.plate !== "city" && !scene) continue;
    if (block.duration === null || block.duration < 8 || block.duration > 15) continue;
    const boundScene: StoryboardAssetRef =
      block.plate === "city"
        ? { id: "", name: `${placeName} plate \u00B7 day` }
        : { id: scene?.id ?? "", name: scene?.name ?? "" };
    for (const piece of block.pieces) {
      const kept = keepPiece(
        piece,
        block.duration,
        boundScene,
        block.characterLine,
        block.propLine,
        block.shotType,
        block.cameraAngle,
        block.cameraMovement,
        block.atmosphere,
        characterIndex,
        propIndex,
        block.plate,
        block.join,
        placeName,
      );
      if (kept) segments.push(kept);
    }
  }
  for (let index = 0; index < segments.length; index += 1) {
    const segment = segments[index];
    if (!segment) continue;
    const hasNeighbor = index > 0 && index < segments.length - 1;
    if (segment.join === "unknown" || ((segment.join === "dissolve" || segment.join === "match") && !hasNeighbor)) {
      segment.coverage = "broll";
      segment.lines = [];
      continue;
    }
    if (segment.join === "dissolve" || segment.join === "match") {
      segment.coverage = "transition";
      continue;
    }
    segment.coverage = segment.lines.length > 0 ? "dialogue" : "broll";
  }
  return segments;
}

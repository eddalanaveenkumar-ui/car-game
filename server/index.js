// ============================================================
// AETHER RACERS — FRIEND ROOM SOCKET SERVER
// ------------------------------------------------------------
// Plain WebSocket server (no framework, one dependency: `ws`).
// Deploy on Render as a Web Service:
//   Root Directory : server
//   Build Command  : npm install
//   Start Command  : npm start
//   Health Check   : /health
// Render injects PORT; the server also reads HOST/ALLOWED_ORIGINS.
// ============================================================

import http from "node:http";
import { WebSocketServer } from "ws";

const PORT = Number(process.env.PORT) || 8080;
const HOST = process.env.HOST || "0.0.0.0";

const MIN_PLAYERS = 2;
const MAX_PLAYERS = 8;
const MAX_ROOMS = 500;
const ROOM_TTL_MS = 1000 * 60 * 60 * 2;
const STATE_BROADCAST_MS = 50; // ~20 snapshots per second
const STATE_MIN_INTERVAL_MS = 30; // ignore state spam faster than this
const RESULTS_GRACE_MS = 45000; // auto-finish a race this long after 1st finisher

// Voice chat is peer-to-peer (WebRTC); this server only relays the
// SDP/ICE handshake, so these limits keep that relay tiny and fair.
const VOICE_KINDS = new Set(["offer", "answer", "ice", "bye"]);
const VOICE_BUDGET_MS = 10000;
const VOICE_BUDGET_MSGS = 300;
const VOICE_MAX_PAYLOAD = 24000; // characters, generous for one SDP blob

// A, B, C... without characters that get misread in a room code.
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** @type {Map<string, Room>} */
const rooms = new Map();

let clientSeq = 0;

// ------------------------------------------------------------
// Helpers
// ------------------------------------------------------------

function cleanName(value) {
  const name = String(value ?? "")
    .replace(/[\u0000-\u001f\u007f<>]/g, "")
    .trim()
    .slice(0, 12);

  return name || "Racer";
}

function cleanLevel(value) {
  const level = Math.floor(Number(value));
  if (!Number.isFinite(level)) return 1;
  return Math.min(20, Math.max(1, level));
}

function newRoomCode() {
  for (let attempt = 0; attempt < 500; attempt++) {
    let code = "";
    for (let i = 0; i < 4; i++) {
      code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
    }
    if (!rooms.has(code)) return code;
  }
  return String(Date.now()).slice(-4);
}

function send(client, payload) {
  if (!client || client.ws.readyState !== 1) return;
  try {
    client.ws.send(JSON.stringify(payload));
  } catch (error) {
    // Socket died between the check and the send: the close handler cleans up.
  }
}

function fail(client, message) {
  send(client, { t: "error", message });
}

function roomPayload(room, client) {
  return {
    t: "room",
    code: room.code,
    hostId: room.hostId,
    level: room.level,
    status: room.status,
    you: { id: client.id, slot: client.slot, name: client.name },
    limits: { min: MIN_PLAYERS, max: MAX_PLAYERS },
    players: [...room.players.values()]
      .sort((a, b) => a.slot - b.slot)
      .map((player) => ({
        id: player.id,
        slot: player.slot,
        name: player.name,
        mic: player.voiceMic ? 1 : 0,
      })),
  };
}

function broadcastRoom(room) {
  for (const player of room.players.values()) {
    send(player, roomPayload(room, player));
  }
}

function freeSlot(room) {
  const used = new Set([...room.players.values()].map((p) => p.slot));
  for (let slot = 0; slot < MAX_PLAYERS; slot++) {
    if (!used.has(slot)) return slot;
  }
  return -1;
}

function standings(room) {
  return [...room.players.values()]
    .map((player) => ({
      id: player.id,
      name: player.name,
      slot: player.slot,
      time: player.finishTime,
      finished: player.finished,
      distance: player.lastDistance,
    }))
    .sort((a, b) => {
      if (a.finished && b.finished) return a.time - b.time;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.distance - a.distance;
    })
    .map((entry, index) => ({
      place: index + 1,
      id: entry.id,
      name: entry.name,
      slot: entry.slot,
      time: entry.finished ? Number(entry.time.toFixed(2)) : null,
    }));
}

function finishRoom(room) {
  if (room.status === "results") return;

  room.status = "results";
  room.finishedAt = Date.now();

  if (room.graceTimer) {
    clearTimeout(room.graceTimer);
    room.graceTimer = null;
  }

  const results = { t: "results", standings: standings(room) };

  for (const player of room.players.values()) {
    send(player, results);
  }
}

function maybeFinish(room) {
  if (room.status !== "racing") return;

  const players = [...room.players.values()];

  if (players.length > 0 && players.every((player) => player.finished)) {
    finishRoom(room);
  }
}

function detach(client) {
  const room = client.room;

  if (!room) return;

  room.players.delete(client.id);
  client.room = null;
  client.slot = -1;

  if (room.players.size === 0) {
    if (room.graceTimer) clearTimeout(room.graceTimer);
    rooms.delete(room.code);
    return;
  }

  if (room.hostId === client.id) {
    room.hostId = [...room.players.values()][0].id;
  }

  for (const player of room.players.values()) {
    send(player, { t: "peerLeft", id: client.id, name: client.name });
  }

  broadcastRoom(room);
  maybeFinish(room);
}

// ------------------------------------------------------------
// Message handling
// ------------------------------------------------------------

function handleCreate(client, message) {
  if (client.room) return fail(client, "You are already in a room.");

  if (rooms.size >= MAX_ROOMS) {
    return fail(client, "Server is full. Try again shortly.");
  }

  const code = newRoomCode();

  const room = {
    code,
    level: cleanLevel(message.level),
    hostId: client.id,
    status: "lobby",
    createdAt: Date.now(),
    graceTimer: null,
    players: new Map(),
  };

  rooms.set(code, room);

  client.name = cleanName(message.name);
  client.slot = 0;
  client.room = room;
  room.players.set(client.id, client);

  broadcastRoom(room);
}

function handleJoin(client, message) {
  if (client.room) return fail(client, "You are already in a room.");

  const code = String(message.code ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 4);

  const room = rooms.get(code);

  if (!room) return fail(client, "No room with that code. Check it with your friend.");

  if (room.status !== "lobby") {
    return fail(client, "That race has already started. Ask for a rematch.");
  }

  if (room.players.size >= MAX_PLAYERS) {
    return fail(client, "That room is full (8 racers max).");
  }

  const slot = freeSlot(room);

  if (slot < 0) return fail(client, "That room is full (8 racers max).");

  client.name = cleanName(message.name);
  client.slot = slot;
  client.room = room;
  room.players.set(client.id, client);

  broadcastRoom(room);
}

function handleStart(client) {
  const room = client.room;

  if (!room) return fail(client, "Join a room first.");
  if (room.hostId !== client.id) return fail(client, "Only the host can start the race.");
  if (room.status !== "lobby") return;

  if (room.players.size < MIN_PLAYERS) {
    return fail(client, `You need at least ${MIN_PLAYERS} racers. Invite a friend.`);
  }

  room.status = "racing";
  room.startedAt = Date.now();

  for (const player of room.players.values()) {
    player.finished = false;
    player.finishTime = 0;
    player.lastDistance = 0;
    player.lastStateAt = 0;
  }

  const start = { t: "start", level: room.level, startAt: room.startedAt };

  for (const player of room.players.values()) {
    send(player, start);
  }

  // The stragglers timer starts when the first racer crosses the line,
  // not when the race starts.
  if (room.graceTimer) {
    clearTimeout(room.graceTimer);
    room.graceTimer = null;
  }
}

function handleState(client, message) {
  const room = client.room;

  if (!room || room.status !== "racing") return;

  const now = Date.now();

  if (now - client.lastStateAt < STATE_MIN_INTERVAL_MS) return;

  client.lastStateAt = now;

  const number = (value, limit) => {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return 0;
    return Math.max(-limit, Math.min(limit, parsed));
  };

  client.wire = {
    id: client.id,
    d: number(message.d, 100000),
    lane: number(message.lane, 60),
    sp: number(message.sp, 200),
    dr: message.dr ? 1 : 0,
    bo: message.bo ? 1 : 0,
    lap: number(message.lap, 99),
    f: client.finished ? 1 : 0,
  };

  client.lastDistance = client.wire.d;
}

function handleFinish(client, message) {
  const room = client.room;

  if (!room || room.status !== "racing") return;

  // Once someone is home, give the rest of the room this long.
  if (!room.graceTimer) {
    room.graceTimer = setTimeout(() => finishRoom(room), RESULTS_GRACE_MS);
  }

  if (!client.finished) {
    const time = Number(message.time);

    client.finished = true;
    client.finishTime =
      Number.isFinite(time) && time > 0 && time < 36000 ? time : 36000;

    for (const player of room.players.values()) {
      if (player === client) continue;
      send(player, {
        t: "peerFinish",
        id: client.id,
        time: Number(client.finishTime.toFixed(2)),
      });
    }
  }

  maybeFinish(room);
}

function handleEnd(client) {
  const room = client.room;

  if (!room || room.status !== "racing") return;
  if (room.hostId !== client.id) return fail(client, "Only the host can end the race.");

  finishRoom(room);
}

function handleRematch(client) {
  const room = client.room;

  if (!room) return;
  if (room.hostId !== client.id) return fail(client, "Only the host can start a rematch.");

  room.status = "lobby";
  room.finishedAt = 0;

  if (room.graceTimer) {
    clearTimeout(room.graceTimer);
    room.graceTimer = null;
  }

  for (const player of room.players.values()) {
    player.finished = false;
    player.finishTime = 0;
    player.lastDistance = 0;
    player.lastStateAt = 0;
    player.wire = null;
  }

  broadcastRoom(room);
}

// ------------------------------------------------------------
// Voice chat signaling (relayed, never inspected)
// ------------------------------------------------------------

function voiceBudgetOk(client) {
  const now = Date.now();

  if (now - client.voiceWindowAt > VOICE_BUDGET_MS) {
    client.voiceWindowAt = now;
    client.voiceBudget = 0;
    client.voiceWarned = false;
  }

  client.voiceBudget += 1;
  return client.voiceBudget <= VOICE_BUDGET_MSGS;
}

function handleMic(client, message) {
  const room = client.room;

  if (!room) return;

  const on = message.on ? 1 : 0;

  if (client.voiceMic === on) return;

  client.voiceMic = on;

  // Everyone sees who can be heard right now in the lobby list.
  broadcastRoom(room);
}

function handleVoice(client, message) {
  const room = client.room;

  if (!room) return;

  const kind = String(message.kind ?? "");

  if (!VOICE_KINDS.has(kind)) return;

  const to = String(message.to ?? "");
  const target = room.players.get(to);

  if (!target || target === client) return;

  if (!voiceBudgetOk(client)) {
    // Warn once per window instead of answering every dropped packet.
    if (!client.voiceWarned) {
      client.voiceWarned = true;
      fail(client, "Voice signaling is too chatty — slow down.");
    }
    return;
  }

  let data = null;

  if (kind !== "bye") {
    data = message.data;

    if (!data || typeof data !== "object") return;

    if (JSON.stringify(data).length > VOICE_MAX_PAYLOAD) return;
  }

  send(target, { t: "voice", from: client.id, kind, data });
}

function handleMessage(client, raw) {
  let message;

  try {
    message = JSON.parse(raw.toString());
  } catch (error) {
    return fail(client, "Malformed message.");
  }

  if (!message || typeof message.t !== "string") return;

  switch (message.t) {
    case "create":
      return handleCreate(client, message);
    case "join":
      return handleJoin(client, message);
    case "start":
      return handleStart(client);
    case "state":
      return handleState(client, message);
    case "finish":
      return handleFinish(client, message);
    case "end":
      return handleEnd(client);
    case "rematch":
      return handleRematch(client);
    case "leave":
      return detach(client);
    case "voice":
      return handleVoice(client, message);
    case "mic":
      return handleMic(client, message);
    case "ping": {
      const at = Number(message.at);
      return send(client, {
        t: "pong",
        at: Number.isFinite(at) ? at : 0,
      });
    }
    default:
      return;
  }
}

// ------------------------------------------------------------
// HTTP + WebSocket bootstrap
// ------------------------------------------------------------

const server = http.createServer((request, response) => {
  const headers = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "*",
    "Cache-Control": "no-store",
  };

  if (request.method === "OPTIONS") {
    response.writeHead(204, headers);
    response.end();
    return;
  }

  if (request.url && request.url.startsWith("/health")) {
    response.writeHead(200, { ...headers, "Content-Type": "application/json" });
    response.end(
      JSON.stringify({
        ok: true,
        rooms: rooms.size,
        players: [...rooms.values()].reduce((sum, room) => sum + room.players.size, 0),
        uptime: Math.round(process.uptime()),
      })
    );
    return;
  }

  response.writeHead(200, { ...headers, "Content-Type": "application/json" });
  response.end(
    JSON.stringify({
      name: "aether-racers-socket-server",
      status: "running",
      websocket: "connect with ws:// or wss:// on this same host",
      minPlayers: MIN_PLAYERS,
      maxPlayers: MAX_PLAYERS,
      voice: "webrtc audio between room players, signaling relayed here",
      health: "/health",
    })
  );
});

const wss = new WebSocketServer({ server });

wss.on("connection", (ws) => {
  const client = {
    id: "p" + ++clientSeq,
    ws,
    name: "Racer",
    slot: -1,
    room: null,
    finished: false,
    finishTime: 0,
    lastDistance: 0,
    lastStateAt: 0,
    wire: null,
    alive: true,
    voiceMic: 0,
    voiceBudget: 0,
    voiceWindowAt: 0,
    voiceWarned: false,
  };

  ws.isAlive = true;
  ws.on("pong", () => {
    ws.isAlive = true;
    client.alive = true;
  });

  send(client, {
    t: "welcome",
    id: client.id,
    limits: { min: MIN_PLAYERS, max: MAX_PLAYERS },
    voice: true,
  });

  ws.on("message", (raw) => {
    try {
      handleMessage(client, raw);
    } catch (error) {
      console.error("message error", error);
      fail(client, "Server error handling that message.");
    }
  });

  ws.on("close", () => detach(client));
  ws.on("error", () => detach(client));
});

// Dead sockets (mobile networks are rude) get culled.
const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.isAlive === false) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    try {
      ws.ping();
    } catch (error) {
      ws.terminate();
    }
  }
}, 25000);

// One snapshot broadcast per tick for every racing room.
const snapshots = setInterval(() => {
  for (const room of rooms.values()) {
    if (room.status !== "racing") continue;

    const players = [];

    for (const player of room.players.values()) {
      if (!player.wire) continue;
      players.push({
        ...player.wire,
        f: player.finished ? 1 : 0,
      });
    }

    if (players.length === 0) continue;

    for (const player of room.players.values()) {
      send(player, { t: "states", players });
    }
  }
}, STATE_BROADCAST_MS);

// Abandoned rooms do not leak forever.
const cleanup = setInterval(() => {
  const now = Date.now();

  for (const [code, room] of rooms) {
    if (room.players.size === 0 || now - room.createdAt > ROOM_TTL_MS) {
      if (room.graceTimer) clearTimeout(room.graceTimer);
      rooms.delete(code);
    }
  }
}, 60000);

wss.on("close", () => {
  clearInterval(heartbeat);
  clearInterval(snapshots);
  clearInterval(cleanup);
});

server.listen(PORT, HOST, () => {
  console.log(`Aether Racers socket server listening on ${HOST}:${PORT}`);
});

function shutdown() {
  console.log("shutting down");
  clearInterval(heartbeat);
  clearInterval(snapshots);
  clearInterval(cleanup);
  wss.close();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000);
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

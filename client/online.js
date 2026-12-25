/* The connection to an online room. backend/rooms.py lists every message.
   script.js uses this; games don't need to. */
const Online = (() => {
  const url = window.APP_CONFIG?.WS_URL
    || `${location.protocol === 'file:' ? 'ws://localhost:8000' : location.origin.replace(/^http/, 'ws')}/ws`;

  const WAKE_UP_MS = 90_000;   // a free server that fell asleep needs about a minute to start

  let ws = null;
  let retry = 0;

  const online = {
    you: 0,        // your player id in the room
    room: null,    // the last 'room' message
    on: {},        // script.js puts one function here per message type, plus 'lost'

    get isOwner() { return Boolean(online.room) && online.room.owner === online.you; },
    player: id => online.room?.players.find(p => p.id === id),

    /** Opens a connection and sends the first message, either 'create' or 'join'.
        Keeps trying for a while, because the server may be asleep. */
    connect(first, giveUpAt = Date.now() + WAKE_UP_MS) {
      online.leave();
      const socket = ws = new WebSocket(url);
      let opened = false;
      socket.onopen = () => { opened = true; online.send(first); };
      socket.onmessage = e => {
        for (const message of JSON.parse(e.data)) if (ws === socket) receive(message);
      };
      socket.onclose = () => {
        if (ws !== socket) return;
        if (!opened && navigator.onLine && Date.now() < giveUpAt) {
          retry = setTimeout(() => online.connect(first, giveUpAt), 1500);
          return;
        }
        const wasInRoom = Boolean(online.room);
        reset();
        online.on.lost?.(wasInRoom);
      };
    },

    send(message) {
      if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
    },

    leave() {
      clearTimeout(retry);
      const socket = ws;
      online.send({ type: 'leave' });   // some hosts take 10 seconds to pass on a closed connection
      reset();
      socket?.close();
    }
  };

  function reset() {
    ws = null;
    online.you = 0;
    online.room = null;
  }

  function receive(message) {
    if (message.type === 'joined') online.you = message.you;
    const before = online.room;
    if (message.type === 'room') online.room = message;
    online.on[message.type]?.(message, before);
  }

  // Closing the tab is leaving too.
  window.addEventListener('pagehide', () => online.send({ type: 'leave' }));

  return online;
})();

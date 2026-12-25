/* The connection to an online room. backend/rooms.py lists every message.
   script.js uses this; games don't need to. */
const Online = (() => {
  const url = window.APP_CONFIG?.WS_URL
    || `${location.protocol === 'file:' ? 'ws://localhost:8000' : location.origin.replace(/^http/, 'ws')}/ws`;

  let ws = null;

  const online = {
    you: 0,        // your player id in the room
    room: null,    // the last 'room' message
    on: {},        // script.js puts one function here per message type, plus 'lost'

    get isOwner() { return Boolean(online.room) && online.room.owner === online.you; },
    player: id => online.room?.players.find(p => p.id === id),

    /** Opens a connection and sends the first message, either 'create' or 'join'. */
    connect(first) {
      online.leave();
      const socket = ws = new WebSocket(url);
      socket.onopen = () => online.send(first);
      socket.onmessage = e => {
        for (const message of JSON.parse(e.data)) if (ws === socket) receive(message);
      };
      socket.onclose = () => {
        if (ws !== socket) return;
        const wasInRoom = Boolean(online.room);
        reset();
        online.on.lost?.(wasInRoom);
      };
    },

    send(message) {
      if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
    },

    leave() {
      const socket = ws;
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

  return online;
})();

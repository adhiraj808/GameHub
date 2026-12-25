// Points the page at a different room server than the one in client/config.js.
//   PONG_SERVER_URL=https://your-server.onrender.com npm run build:vercel
const fs = require('fs');
const path = require('path');

const server = (process.env.PONG_SERVER_URL || '').trim().replace(/\/+$/, '');

if (server) {
    const config = { WS_URL: `${server.replace(/^http/, 'ws')}/ws` };
    fs.writeFileSync(
        path.resolve(__dirname, '..', 'client', 'config.js'),
        `window.APP_CONFIG = ${JSON.stringify(config, null, 2)};\n`
    );
    console.log(`The page will use the server at ${server}`);
} else {
    console.log('PONG_SERVER_URL is not set, so client/config.js stays as it is.');
}

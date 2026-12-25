// Points the page at a server hosted elsewhere. Used when the page is on Vercel.
//   PONG_SERVER_URL=https://your-server.onrender.com npm run build:vercel
const fs = require('fs');
const path = require('path');

const server = (process.env.PONG_SERVER_URL || '').trim().replace(/\/+$/, '');
const config = server
    ? { API_URL: `${server}/api`, WS_URL: `${server.replace(/^http/, 'ws')}/ws` }
    : { API_URL: '', WS_URL: '' };

fs.writeFileSync(
    path.resolve(__dirname, '..', 'client', 'config.js'),
    `window.APP_CONFIG = ${JSON.stringify(config, null, 2)};\n`
);

if (server) {
    console.log(`The page will use the server at ${server}`);
} else {
    console.warn('PONG_SERVER_URL is not set. Accounts, leaderboards and online play need it.');
}

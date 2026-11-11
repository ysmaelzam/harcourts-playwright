const net = require('node:net');
const socket = net.connect(3000, '127.0.0.1');
socket.setTimeout(2000);
socket.once('connect', () => { socket.destroy(); process.exit(0); });
socket.once('error', () => process.exit(1));
socket.once('timeout', () => process.exit(1));

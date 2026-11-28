'use strict';
const http = require('node:http');
const auth = require('http-auth');
const router = require('./lib/router');
const { handleServerError } = require('./lib/handler-util');

const port = Number(process.env.PORT || 8003);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT must be an integer between 1 and 65535');
}

const basic = auth.basic({
  realm: 'Enter username and password.',
  file: './users.htpasswd'
});

const server = http.createServer(basic.check((req, res) => {
    router.route(req, res).catch(error => handleServerError(req, res, error));
  }))
  .on('error', error => {
    console.error('Server Error', error);
    process.exitCode = 1;
  })
  .on('clientError', (error, socket) => {
    console.error('Client Error', error);
    if (socket.writable) {
      socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
    } else {
      socket.destroy();
    }
  });

server.requestTimeout = 30_000;
server.headersTimeout = 30_000;
server.listen(port, () => {
  console.info(`Listening on ${port}`);
});

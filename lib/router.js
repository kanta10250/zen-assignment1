'use strict';
const postsHandler = require('./posts-handler');
const util = require('./handler-util');

async function route(req, res) {
  const url = new URL(req.url, 'http://localhost');
  switch (url.pathname) {
    case '/':
      res.writeHead(303, { Location: '/posts' });
      res.end();
      return;
    case '/posts':
      return postsHandler.handle(req, res);
    case '/posts/delete':
      return postsHandler.handleDelete(req, res);
    case '/posts/edit':
      return postsHandler.handleEdit(req, res, url.searchParams);
    case '/logout':
      util.handleLogout(req, res);
      break;
    case '/changeTheme':
      util.handleChangeTheme(req, res);
      break;
    case '/favicon.ico':
      util.handleFavicon(req, res);
      break;
    case '/style.css':
      util.handleStyleCssFile(req, res);
      break;
    case '/nn-chat.js':
      util.handleNnChatJsFile(req, res);
      break;
    default:
      util.handleNotFound(req, res);
      break;
  }
}

module.exports = {
  route
};

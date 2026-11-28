'use strict';
const { randomBytes, timingSafeEqual } = require('node:crypto');
const pug = require('pug');
const Cookies = require('cookies');
const { PrismaClient } = require('@prisma/client');
const util = require('./handler-util');
const { currentThemeKey } = require('../config');

const dayjs = require('dayjs');
const utc = require('dayjs/plugin/utc');
const timezone = require('dayjs/plugin/timezone');
const relativeTime = require('dayjs/plugin/relativeTime');
require('dayjs/locale/ja');
dayjs.locale('ja');
dayjs.extend(utc);
dayjs.extend(timezone);
dayjs.extend(relativeTime);
dayjs.tz.setDefault('Asia/Tokyo');

const tokenLifetimeMs = 30 * 60 * 1000;
const maxBodyBytes = 64 * 1024;

async function readForm(req) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes <= maxBodyBytes) {
      chunks.push(chunk);
    }
  }
  if (bytes > maxBodyBytes) {
    const error = new Error('送信できるデータは64KiBまでです');
    error.statusCode = 413;
    throw error;
  }
  return new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
}

function handleRedirectPosts(req, res) {
  res.writeHead(303, { Location: '/posts' });
  res.end();
}

function createPostsHandler(prisma, { now = Date.now } = {}) {
  const oneTimeTokenMap = new Map();

  function issueToken(user) {
    const timestamp = now();
    for (const [key, token] of oneTimeTokenMap) {
      if (token.expiresAt <= timestamp) {
        oneTimeTokenMap.delete(key);
      }
    }
    const value = randomBytes(32).toString('hex');
    oneTimeTokenMap.set(user, { value, expiresAt: timestamp + tokenLifetimeMs });
    return value;
  }

  function consumeToken(user, value) {
    const token = oneTimeTokenMap.get(user);
    if (!token || token.expiresAt <= now()) {
      oneTimeTokenMap.delete(user);
      return false;
    }
    if (typeof value !== 'string' || !/^[a-f0-9]{64}$/.test(value) ||
        !timingSafeEqual(Buffer.from(token.value), Buffer.from(value))) {
      return false;
    }
    // DB処理を待つ前に消費し、同時送信でも同じトークンを再利用させない。
    oneTimeTokenMap.delete(user);
    return true;
  }

  function safelyHandle(handler) {
    return async (req, res) => {
      try {
        await handler(req, res);
      } catch (error) {
        if (error.statusCode === 413) {
          util.handlePayloadTooLarge(req, res);
        } else {
          util.handleServerError(req, res, error);
        }
      }
    };
  }

  async function handle(req, res) {
    if (req.method === 'GET') {
      const cookies = new Cookies(req, res);
      const currentTheme = cookies.get(currentThemeKey) === 'dark' ? 'dark' : 'light';
      cookies.set(currentThemeKey, currentTheme, { maxAge: 30 * 86400 * 1000 });
      const posts = await prisma.post.findMany({ orderBy: { id: 'asc' } });
      const displayPosts = posts.map(post => ({
        ...post,
        relativeCreatedAt: dayjs(post.createdAt).tz().fromNow(),
        absoluteCreatedAt: dayjs(post.createdAt).tz().format('YYYY年MM月DD日 HH時mm分ss秒')
      }));
      const html = pug.renderFile('./views/posts.pug', {
        currentTheme,
        posts: displayPosts,
        user: req.user,
        oneTimeToken: issueToken(req.user)
      });
      // トークンを含むページがキャッシュされ、使用済みのフォームが復元されるのを防ぐ。
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store'
      });
      res.end(html);
      return;
    }
    if (req.method !== 'POST') {
      util.handleBadRequest(req, res);
      return;
    }

    const params = await readForm(req);
    if (!consumeToken(req.user, params.get('oneTimeToken'))) {
      util.handleBadRequest(req, res, 'フォームが無効です。ページを再読み込みしてください');
      return;
    }
    const content = params.get('content');
    if (!content || !content.trim()) {
      handleRedirectPosts(req, res);
      return;
    }
    await prisma.post.create({ data: { content, postedBy: req.user } });
    handleRedirectPosts(req, res);
  }

  async function handleDelete(req, res) {
    if (req.method !== 'POST') {
      util.handleBadRequest(req, res);
      return;
    }
    const params = await readForm(req);
    const rawId = params.get('id');
    const id = Number(rawId);
    if (!/^[1-9]\d*$/.test(rawId || '') || !Number.isSafeInteger(id) || id > 2147483647) {
      util.handleBadRequest(req, res, '投稿IDが不正です');
      return;
    }
    if (!consumeToken(req.user, params.get('oneTimeToken'))) {
      util.handleBadRequest(req, res, 'フォームが無効です。ページを再読み込みしてください');
      return;
    }
    const post = await prisma.post.findUnique({ where: { id } });
    if (!post) {
      util.handleNotFound(req, res);
      return;
    }
    if (req.user !== post.postedBy && req.user !== 'admin') {
      util.handleForbidden(req, res);
      return;
    }
    await prisma.post.delete({ where: { id } });
    handleRedirectPosts(req, res);
  }

  return { handle: safelyHandle(handle), handleDelete: safelyHandle(handleDelete) };
}

module.exports = {
  ...createPostsHandler(new PrismaClient()),
  createPostsHandler
};
